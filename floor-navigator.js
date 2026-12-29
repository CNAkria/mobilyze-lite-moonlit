/**
 * @file mobilyze-lite-moonlit/floor-navigator.js
 * @description Clickable #楼层 (.mesIDDisplay) Floor Preview & Direct Jump Panel +
 *              Non-invasive #show_more_messages Quick-Expand Bar (+50 / Expand All to #0) +
 *              Closed-Loop Target Lock Stabilizer (eliminates async avatar/illustration/
 *              content-visibility drift and Luker delta mesid shift).
 */

'use strict';

import { log, warn } from './logger.js';

const MODULE          = 'floor-nav';
const PANEL_ID        = 'mlm-floor-nav-panel';
const SHOW_MORE_BAR   = 'mlm-show-more-bar';
const BOOKMARK_LS_KEY = 'mlm_floor_bookmarks_v1';

let _active          = false;
let _roleFilter      = 'all'; // 'all' | 'user' | 'bot' | 'starred'
let _sortDesc        = false;
let _searchQuery     = '';
let _currentAnchorId = -1;
let _expandedSet     = new Set();
let _clickBound      = null;
let _escBound        = null;
let _showMoreObs     = null;
let _showMoreChatEl  = null;
let _expandBusy      = false;
let _scriptModCache  = null;
let _activeLockCleanup = null;

function getCtx() {
    return globalThis.SillyTavern?.getContext?.() ?? null;
}

function getBookmarkChatKey() {
    const ctx = getCtx();
    const key = String(ctx?.chatId || ctx?.name2 || 'default').trim();
    return key || 'default';
}

function loadBookmarkSet() {
    try {
        const raw = globalThis.localStorage?.getItem(BOOKMARK_LS_KEY);
        const map = raw ? JSON.parse(raw) : {};
        const arr = Array.isArray(map?.[getBookmarkChatKey()]) ? map[getBookmarkChatKey()] : [];
        return new Set(arr.map(Number).filter(Number.isFinite));
    } catch {
        return new Set();
    }
}

function saveBookmarkSet(set) {
    try {
        const raw = globalThis.localStorage?.getItem(BOOKMARK_LS_KEY);
        const map = raw ? JSON.parse(raw) : {};
        const key = getBookmarkChatKey();
        const arr = Array.from(set).sort((a, b) => a - b);
        if (arr.length > 0) map[key] = arr;
        else delete map[key];
        globalThis.localStorage?.setItem(BOOKMARK_LS_KEY, JSON.stringify(map));
    } catch {
        // Ignore storage quota errors
    }
}

function toggleFloorBookmark(floorId) {
    const id = Number(floorId);
    if (!Number.isFinite(id)) return false;
    const set = loadBookmarkSet();
    let nowStarred = false;
    if (set.has(id)) {
        set.delete(id);
    } else {
        set.add(id);
        nowStarred = true;
    }
    saveBookmarkSet(set);
    return nowStarred;
}

function applyLukerSafeOverlayBox(el) {
    if (!el || !document.body) return;
    const bodyPos = globalThis.getComputedStyle(document.body).position;
    const htmlZero = document.documentElement.getBoundingClientRect().height < 50;
    if (bodyPos !== 'static' || htmlZero) {
        if (bodyPos === 'static') {
            document.body.style.position = 'relative';
        }
        el.style.position = 'absolute';
    } else {
        el.style.position = 'fixed';
    }
    el.style.top = '0';
    el.style.left = '0';
    el.style.right = '0';
    el.style.bottom = '0';
}

function decodeHtmlEntities(str) {
    return str
        .replace(/&nbsp;/gi, ' ')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .replace(/&amp;/gi, '&');
}

export function extractCleanFloorText(rawMes, domEl = null) {
    let text = String(rawMes ?? '');

    if (text) {
        text = text
            .replace(/<thinking\b[^>]*>[\s\S]*?<\/thinking>/gi, '')
            .replace(/<thought\b[^>]*>[\s\S]*?<\/thought>/gi, '')
            .replace(/<reasoning\b[^>]*>[\s\S]*?<\/reasoning>/gi, '')
            .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
            .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
            .replace(/<!--[\s\S]*?-->/g, '')
            .replace(/<(?:br\s*\/?|\/p|\/div|\/li|\/tr|\/h[1-6]|\/blockquote)>/gi, '\n')
            .replace(/<[^>]+>/g, '');
        text = decodeHtmlEntities(text);
    }

    if (!text.trim() && domEl) {
        const mesTextEl = domEl.querySelector('.mes_text');
        if (mesTextEl) {
            const clone = mesTextEl.cloneNode(true);
            clone.querySelectorAll('style, script, .mes_reasoning').forEach(n => n.remove());
            text = clone.textContent || '';
        }
    }

    const lines = text
        .split(/\r?\n/)
        .map(line => line.replace(/[ \t]+/g, ' ').trim());

    const cleaned = lines
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

    return cleaned || '[空白或纯媒体楼层]';
}

function getVisibleTopEdge(chatEl) {
    if (!chatEl) return 0;
    const chatRect = chatEl.getBoundingClientRect();
    const topHolder = document.getElementById('top-settings-holder') || document.getElementById('top-bar');
    let holderBottom = 0;
    if (topHolder) {
        const topStyle = globalThis.getComputedStyle(topHolder);
        const topRect = topHolder.getBoundingClientRect();
        if (
            topStyle.display !== 'none'
            && topStyle.visibility !== 'hidden'
            && topRect.height > 0
            && topRect.height < 140
            && topRect.top >= -5
        ) {
            holderBottom = topRect.bottom;
        }
    }
    return (holderBottom > chatRect.top && holderBottom < chatRect.bottom - 80)
        ? holderBottom
        : chatRect.top;
}

export function detectCurrentVisibleFloorId() {
    const chatEl = document.getElementById('chat');
    if (!chatEl) return -1;
    const visibleTop = getVisibleTopEdge(chatEl);
    const nodes = chatEl.querySelectorAll(':scope > .mes[mesid]');
    let bestId = -1;
    let bestDist = Infinity;
    for (const node of nodes) {
        const raw = node.getAttribute('mesid');
        if (raw === null || raw === '') continue;
        const id = Number(raw);
        if (!Number.isFinite(id)) continue;
        const rect = node.getBoundingClientRect();
        if (rect.height <= 0) continue;
        // Prefer the floor currently crossing the reading line (visibleTop + 36px)
        const readingLine = visibleTop + 36;
        if (rect.top <= readingLine && rect.bottom >= readingLine) {
            return id;
        }
        const dist = Math.abs(rect.top - visibleTop);
        if (dist < bestDist) {
            bestDist = dist;
            bestId = id;
        }
    }
    return bestId;
}

export function resolveAuthoritativeFloorId(msg, idx) {
    // SillyTavern's chat array index is authoritative; only trust explicit numeric msg.mesid if non-empty
    if (msg && msg.mesid !== null && msg.mesid !== undefined && msg.mesid !== '') {
        const parsed = Number(msg.mesid);
        if (Number.isFinite(parsed) && parsed >= 0) return parsed;
    }
    return idx;
}

function collectAllFloors() {
    const ctx = getCtx();
    const chatArr = Array.isArray(ctx?.chat) ? ctx.chat : [];

    const mountedMap = new Map();
    document.querySelectorAll('#chat .mes[mesid]').forEach((el) => {
        const raw = el.getAttribute('mesid');
        if (raw === null || raw === '') return;
        const id = Number(raw);
        if (Number.isFinite(id)) mountedMap.set(id, el);
    });

    const floors = [];

    if (chatArr.length > 0) {
        for (let idx = 0; idx < chatArr.length; idx++) {
            const msg = chatArr[idx];
            if (!msg) continue;
            const floorId = resolveAuthoritativeFloorId(msg, idx);
            const domEl = mountedMap.get(floorId) || null;
            const isUser = !!msg.is_user;
            const isSystem = !!msg.is_system;
            const speaker = String(
                msg.name
                || (isUser ? ctx?.name1 : ctx?.name2)
                || domEl?.querySelector('.name_text')?.textContent
                || (isUser ? '我' : 'AI'),
            ).trim();
            const sendDate = String(
                msg.send_date
                || domEl?.querySelector('.timestamp')?.textContent
                || '',
            ).trim();
            const tokNum = msg?.extra?.token_count;
            const tokenStr = Number.isFinite(Number(tokNum)) && Number(tokNum) > 0
                ? `${tokNum}t`
                : (domEl?.querySelector('.tokenCounterDisplay')?.textContent?.trim() || '');
            const fullText = extractCleanFloorText(msg.mes, domEl);
            const canExpand = fullText.length > 92 || fullText.split('\n').length > 3;

            floors.push({
                id: floorId,
                msgRef: msg,
                speaker,
                role: isSystem ? 'system' : (isUser ? 'user' : 'bot'),
                sendDate,
                tokenStr,
                isMounted: !!domEl,
                fullText,
                canExpand,
            });
        }
        return floors;
    }

    const domNodes = Array.from(document.querySelectorAll('#chat .mes'));
    domNodes.forEach((domEl, fallbackIdx) => {
        const rawId = domEl.getAttribute('mesid');
        const id = rawId !== null && rawId !== '' ? Number(rawId) : fallbackIdx;
        const isUser = domEl.getAttribute('is_user') === 'true' || domEl.classList.contains('is_user');
        const isSystem = domEl.getAttribute('is_system') === 'true' || domEl.classList.contains('smallSysMes');
        const speaker = (domEl.querySelector('.name_text')?.textContent || (isUser ? '我' : 'AI')).trim();
        const sendDate = (domEl.querySelector('.timestamp')?.textContent || '').trim();
        const tokenStr = (domEl.querySelector('.tokenCounterDisplay')?.textContent || '').trim();
        const fullText = extractCleanFloorText('', domEl);
        const canExpand = fullText.length > 92 || fullText.split('\n').length > 3;

        floors.push({
            id: Number.isFinite(id) ? id : fallbackIdx,
            msgRef: null,
            speaker,
            role: isSystem ? 'system' : (isUser ? 'user' : 'bot'),
            sendDate,
            tokenStr,
            isMounted: true,
            fullText,
            canExpand,
        });
    });

    return floors;
}

function setStatusNotice(text) {
    const el = document.getElementById('mlm-fn-status');
    if (el) el.textContent = text;
}

async function resolveHostScriptModule() {
    if (_scriptModCache) return _scriptModCache;
    for (const specifier of ['../../../../script.js', '../../../script.js', '/script.js']) {
        try {
            const mod = await import(specifier);
            if (typeof mod?.showMoreMessages === 'function') {
                _scriptModCache = mod;
                return mod;
            }
        } catch {
            // try next specifier
        }
    }
    return null;
}

function waitAnimationFrames(count = 1) {
    return new Promise((resolve) => {
        let left = Math.max(1, count);
        const step = () => {
            left -= 1;
            if (left <= 0) resolve();
            else if (typeof requestAnimationFrame === 'function') requestAnimationFrame(step);
            else setTimeout(resolve, 16);
        };
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(step);
        else setTimeout(resolve, 16);
    });
}

function waitMoreMessagesEventOrTimeout(timeoutMs = 1500) {
    return new Promise((resolve) => {
        const ctx = getCtx();
        const es = ctx?.eventSource;
        const evName = ctx?.event_types?.MORE_MESSAGES_LOADED || ctx?.eventTypes?.MORE_MESSAGES_LOADED;
        let done = false;
        const finish = () => {
            if (done) return;
            done = true;
            if (timer) clearTimeout(timer);
            if (es && evName) {
                try { es.removeListener?.(evName, finish); es.off?.(evName, finish); } catch {}
            }
            resolve();
        };
        const timer = setTimeout(finish, timeoutMs);
        if (es && evName) {
            try { es.once?.(evName, finish); } catch {}
        }
    });
}

function getFirstMountedMesId() {
    const firstMes = document.querySelector('#chat .mes[mesid]');
    if (!firstMes) return null;
    const raw = firstMes.getAttribute('mesid');
    if (raw === null || raw === '') return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
}

export function resolvePostLoadTargetId(requestedId, targetMsgRef = null, chatArr = null) {
    const arr = Array.isArray(chatArr) ? chatArr : (Array.isArray(getCtx()?.chat) ? getCtx().chat : []);
    if (targetMsgRef && arr.length > 0) {
        const exactIdx = arr.indexOf(targetMsgRef);
        if (exactIdx >= 0) return exactIdx;
    }
    return requestedId;
}

/**
 * Serially expands older messages via host showMoreMessages() (both local chat_truncation
 * and Luker 2.8.0 server-side delta chunks) without overlapping 45ms blind clicks.
 */
export async function expandHistoryMessages({ targetId = 0, loadCount = null, expandAll = false, targetMsgRef = null } = {}) {
    const scriptMod = await resolveHostScriptModule();
    let stallRounds = 0;

    for (let round = 0; round < 40; round++) {
        const ctx = getCtx();
        const chatLenBefore = Array.isArray(ctx?.chat) ? ctx.chat.length : 0;
        const firstMountedBefore = getFirstMountedMesId();
        const hasShowMoreBtn = Boolean(document.getElementById('show_more_messages'));

        if (!expandAll && loadCount === null) {
            const resolvedNow = resolvePostLoadTargetId(targetId, targetMsgRef);
            const existing = document.querySelector(`#chat .mes[mesid="${resolvedNow}"]`);
            if (existing) {
                return { targetId: resolvedNow, el: existing };
            }
        }

        if (!hasShowMoreBtn && firstMountedBefore !== null && firstMountedBefore <= Math.max(0, targetId)) {
            break;
        }

        let batchCount = 50;
        if (Number.isFinite(Number(loadCount)) && Number(loadCount) > 0) {
            batchCount = Math.round(Number(loadCount));
        } else if (expandAll) {
            if (firstMountedBefore !== null && firstMountedBefore > 0) {
                batchCount = firstMountedBefore + 5;
            } else {
                // Server-side delta mode (firstMounted === 0 but #show_more_messages still present)
                batchCount = 200;
            }
        } else if (firstMountedBefore !== null && firstMountedBefore > targetId) {
            batchCount = Math.max(12, (firstMountedBefore - targetId) + 6);
        }

        if (typeof scriptMod?.showMoreMessages === 'function') {
            await scriptMod.showMoreMessages(batchCount);
        } else {
            const btn = document.getElementById('show_more_messages');
            if (!btn) break;
            const waitDone = waitMoreMessagesEventOrTimeout(900);
            btn.click();
            await waitDone;
        }

        await waitAnimationFrames(2);

        // Single-batch explicit count request finishes after 1 round
        if (Number.isFinite(Number(loadCount)) && Number(loadCount) > 0 && !expandAll) {
            break;
        }

        const firstMountedAfter = getFirstMountedMesId();
        const chatLenAfter = Array.isArray(getCtx()?.chat) ? getCtx().chat.length : 0;
        const stillHasBtn = Boolean(document.getElementById('show_more_messages'));

        if (expandAll && !stillHasBtn && (firstMountedAfter === null || firstMountedAfter <= 0)) {
            break;
        }

        const progressed = (firstMountedAfter !== firstMountedBefore) || (chatLenAfter > chatLenBefore);
        if (!progressed) {
            stallRounds += 1;
            if (stallRounds >= 2) break;
        } else {
            stallRounds = 0;
        }
    }

    const finalId = expandAll ? 0 : resolvePostLoadTargetId(targetId, targetMsgRef);
    const el = document.querySelector(`#chat .mes[mesid="${finalId}"]`)
        || (expandAll ? document.querySelector('#chat .mes[mesid]') : null);
    return { targetId: finalId, el };
}

export function cancelActiveFloorLock() {
    if (typeof _activeLockCleanup === 'function') {
        const fn = _activeLockCleanup;
        _activeLockCleanup = null;
        fn();
    }
}

/**
 * Closed-loop target scroll lock:
 * - Disables overflow-anchor & smooth scroll drift during alignment
 * - Temporarily lifts content-visibility: auto on target + surrounding floors
 * - Continuously re-aligns via ResizeObserver + rAF until target settles within <= 2px for stableMs
 * - Immediately yields on any user touch, pointer, or wheel input
 */
export function scrollToFloorLocked(targetId, {
    align = 'top',          // 'top' | 'bottom'
    topPadding = 8,
    maxDurationMs = 1700,
    stableMs = 280,
    flash = false,
} = {}) {
    cancelActiveFloorLock();

    const chatEl = document.getElementById('chat');
    const findTargetNode = () => {
        if (targetId === 'last') {
            return document.querySelector('#chat .mes.last_mes')
                || Array.from(document.querySelectorAll('#chat .mes[mesid]')).at(-1)
                || null;
        }
        return document.querySelector(`#chat .mes[mesid="${targetId}"]`);
    };

    const initialTarget = findTargetNode();
    if (!initialTarget) return false;

    if (!chatEl) {
        initialTarget.scrollIntoView({ behavior: 'auto', block: align === 'bottom' ? 'end' : 'start' });
        return true;
    }

    const uncontainedNodes = [];
    const markUncontained = (node) => {
        if (!node || !node.classList) return;
        node.classList.add('mlm-cv-uncontain');
        uncontainedNodes.push(node);
    };

    // Uncontain target and +/- 2 neighboring floors so browser computes true heights instead of 640px estimates
    markUncontained(initialTarget);
    let prev = initialTarget.previousElementSibling;
    for (let i = 0; i < 2 && prev; i++) { markUncontained(prev); prev = prev.previousElementSibling; }
    let next = initialTarget.nextElementSibling;
    for (let i = 0; i < 2 && next; i++) { markUncontained(next); next = next.nextElementSibling; }

    chatEl.classList.add('mlm-jump-anchoring');

    let cleaned = false;
    let rafId = null;
    let maxTimer = null;
    let resizeObs = null;
    let stableSince = 0;
    const startTs = Date.now();

    const computeAndApply = () => {
        const mesNode = findTargetNode();
        if (!mesNode) return 0;

        if (align === 'bottom') {
            const maxScroll = Math.max(0, chatEl.scrollHeight - chatEl.clientHeight);
            const delta = maxScroll - chatEl.scrollTop;
            if (Math.abs(delta) > 2) {
                chatEl.scrollTop = maxScroll;
            }
            return delta;
        }

        const visibleTop = getVisibleTopEdge(chatEl);
        const desiredTop = visibleTop + topPadding;
        const mesRect = mesNode.getBoundingClientRect();
        const delta = mesRect.top - desiredTop;
        const maxScroll = Math.max(0, chatEl.scrollHeight - chatEl.clientHeight);
        const nextTop = Math.max(0, Math.min(maxScroll, Math.round(chatEl.scrollTop + delta)));
        const appliedDiff = Math.abs(nextTop - chatEl.scrollTop);
        if (Math.abs(delta) > 2 && appliedDiff >= 1) {
            chatEl.scrollTop = nextTop;
            return delta;
        }
        // If clamped at bottom (target near end of chat) or already within 2px, treat as settled
        return appliedDiff < 1 ? 0 : delta;
    };

    const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        if (rafId !== null) {
            cancelAnimationFrame(rafId);
            rafId = null;
        }
        if (maxTimer !== null) {
            clearTimeout(maxTimer);
            maxTimer = null;
        }
        if (resizeObs) {
            resizeObs.disconnect();
            resizeObs = null;
        }
        chatEl.removeEventListener('touchstart', onUserInteract, true);
        chatEl.removeEventListener('pointerdown', onUserInteract, true);
        chatEl.removeEventListener('wheel', onUserInteract, true);
        chatEl.classList.remove('mlm-jump-anchoring');
        for (const n of uncontainedNodes) {
            n.classList.remove('mlm-cv-uncontain');
        }
        if (_activeLockCleanup === cleanup) {
            _activeLockCleanup = null;
        }
    };

    const onUserInteract = () => {
        cleanup();
    };

    chatEl.addEventListener('touchstart', onUserInteract, { capture: true, passive: true });
    chatEl.addEventListener('pointerdown', onUserInteract, { capture: true, passive: true });
    chatEl.addEventListener('wheel', onUserInteract, { capture: true, passive: true });

    const tick = () => {
        if (cleaned) return;
        const now = Date.now();
        const delta = computeAndApply();
        if (Math.abs(delta) <= 2) {
            if (!stableSince) stableSince = now;
            if (now - stableSince >= stableMs) {
                cleanup();
                return;
            }
        } else {
            stableSince = 0;
        }
        if (now - startTs >= maxDurationMs) {
            cleanup();
            return;
        }
        if (typeof requestAnimationFrame === 'function') {
            rafId = requestAnimationFrame(tick);
        }
    };

    if (typeof ResizeObserver === 'function') {
        resizeObs = new ResizeObserver(() => {
            if (cleaned) return;
            stableSince = 0;
            computeAndApply();
        });
        resizeObs.observe(chatEl);
        for (const n of uncontainedNodes) {
            try { resizeObs.observe(n); } catch {}
        }
    }

    computeAndApply();
    maxTimer = setTimeout(cleanup, maxDurationMs + 80);
    if (typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(tick);
    }

    _activeLockCleanup = cleanup;

    if (flash) {
        initialTarget.classList.remove('mlm-floor-jump-flash');
        void initialTarget.offsetWidth;
        initialTarget.classList.add('mlm-floor-jump-flash');
        setTimeout(() => {
            initialTarget.classList.remove('mlm-floor-jump-flash');
        }, 1700);
    }

    return true;
}

export async function jumpToFloor(targetId, { expandAllToTop = false } = {}) {
    const id = Number(targetId);
    if (!Number.isFinite(id) || id < 0) return false;

    const ctx = getCtx();
    const targetMsgRef = Array.isArray(ctx?.chat) ? (ctx.chat[id] || null) : null;

    let resolvedId = id;
    let targetEl = document.querySelector(`#chat .mes[mesid="${id}"]`);

    if (!targetEl || (expandAllToTop && Boolean(document.getElementById('show_more_messages')))) {
        setStatusNotice(expandAllToTop ? '正在展开全部历史楼层至 #0...' : `正在加载历史消息至 #${id}...`);
        const res = await expandHistoryMessages({
            targetId: id,
            expandAll: expandAllToTop,
            targetMsgRef,
        });
        resolvedId = res.targetId;
        targetEl = res.el;
    }

    if (!targetEl) {
        setStatusNotice(`未找到楼层 #${id}，可能超出当前对话范围`);
        globalThis.toastr?.warning?.(`未能定位到楼层 #${id}`, 'CN的模块化视觉中心');
        return false;
    }

    closeFloorNavigator();
    scrollToFloorLocked(resolvedId, { align: 'top', topPadding: 8, maxDurationMs: 1700, stableMs: 280, flash: true });
    log(MODULE, 'Jumped to floor (closed-loop locked)', { requestedId: id, resolvedId });
    return true;
}

/* ─── Non-Invasive #show_more_messages Quick-Expand Helper Bar ───────────────── */

function syncShowMoreQuickBar() {
    if (!_active || typeof document === 'undefined') {
        document.getElementById(SHOW_MORE_BAR)?.remove();
        return;
    }
    const chatEl = document.getElementById('chat');
    const nativeBtn = document.getElementById('show_more_messages');
    const existingBar = document.getElementById(SHOW_MORE_BAR);

    if (!chatEl || !nativeBtn || nativeBtn.parentElement !== chatEl) {
        existingBar?.remove();
        return;
    }

    let bar = existingBar;
    if (!bar) {
        bar = document.createElement('div');
        bar.id = SHOW_MORE_BAR;
        bar.className = 'mlm-show-more-bar';
        bar.innerHTML = `
            <button type="button" class="mlm-sm-btn" data-mlm-sm="batch50">加载 +50 层</button>
            <button type="button" class="mlm-sm-btn is-top" data-mlm-sm="all_top">⇈ 全部展开并直达 #0 顶楼</button>
        `;

        bar.querySelector('[data-mlm-sm="batch50"]')?.addEventListener('click', async (ev) => {
            ev.stopPropagation();
            if (_expandBusy) return;
            _expandBusy = true;
            const btn = ev.currentTarget;
            const origText = btn.textContent;
            btn.textContent = '加载中...';
            btn.disabled = true;
            try {
                await expandHistoryMessages({ loadCount: 50, expandAll: false });
            } finally {
                _expandBusy = false;
                if (btn.isConnected) {
                    btn.textContent = origText;
                    btn.disabled = false;
                }
                syncShowMoreQuickBar();
            }
        });

        bar.querySelector('[data-mlm-sm="all_top"]')?.addEventListener('click', async (ev) => {
            ev.stopPropagation();
            if (_expandBusy) return;
            _expandBusy = true;
            const btn = ev.currentTarget;
            const origText = btn.textContent;
            btn.textContent = '正在展开全部...';
            btn.disabled = true;
            try {
                await jumpToFloor(0, { expandAllToTop: true });
            } finally {
                _expandBusy = false;
                if (btn.isConnected) {
                    btn.textContent = origText;
                    btn.disabled = false;
                }
                syncShowMoreQuickBar();
            }
        });
    }

    if (nativeBtn.nextElementSibling !== bar) {
        nativeBtn.after(bar);
    }
}

function ensureShowMoreObserver() {
    const chatEl = document.getElementById('chat');
    if (!chatEl) return;
    if (_showMoreChatEl === chatEl && _showMoreObs) {
        syncShowMoreQuickBar();
        return;
    }
    if (_showMoreObs) {
        _showMoreObs.disconnect();
        _showMoreObs = null;
    }
    _showMoreChatEl = chatEl;
    _showMoreObs = new MutationObserver(() => {
        if (_active) syncShowMoreQuickBar();
    });
    _showMoreObs.observe(chatEl, { childList: true });
    syncShowMoreQuickBar();
}

/* ─── Floor List Renderer & Panel ────────────────────────────────────────────── */

function renderFloorList() {
    const panel = document.getElementById(PANEL_ID);
    const listEl = document.getElementById('mlm-fn-list');
    if (!panel || !listEl) return;

    const allFloors = collectAllFloors();
    const totalCount = allFloors.length;
    const maxFloorId = totalCount > 0 ? allFloors[totalCount - 1].id : 0;
    const bookmarkSet = loadBookmarkSet();

    const summaryEl = document.getElementById('mlm-fn-summary-badge');
    if (summaryEl) {
        summaryEl.textContent = _currentAnchorId >= 0
            ? `共 ${totalCount} 层 · 当前 #${_currentAnchorId}`
            : `共 ${totalCount} 层`;
    }

    const starChip = panel.querySelector('.mlm-fn-filter-chip[data-role="starred"]');
    if (starChip) {
        starChip.textContent = bookmarkSet.size > 0 ? `★ 书签 (${bookmarkSet.size})` : '★ 书签';
    }

    const botJumpBtn = document.getElementById('mlm-fn-jump-bottom');
    if (botJumpBtn) {
        botJumpBtn.textContent = `⇊ 尾楼 #${maxFloorId}`;
        botJumpBtn.dataset.jumpId = String(maxFloorId);
    }

    panel.querySelectorAll('.mlm-fn-filter-chip').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.role === _roleFilter);
    });
    const sortBtn = document.getElementById('mlm-fn-sort-btn');
    if (sortBtn) {
        sortBtn.textContent = _sortDesc ? '倒序 ↓' : '正序 ↑';
    }

    const rawQ = _searchQuery.trim();
    const qLower = rawQ.toLowerCase();
    const numMatch = rawQ.match(/^#?\s*(\d+)\s*$/);
    const exactNum = numMatch ? Number(numMatch[1]) : null;

    let filtered = allFloors.filter((f) => {
        if (_roleFilter === 'user' && f.role !== 'user') return false;
        if (_roleFilter === 'bot' && f.role !== 'bot') return false;
        if (_roleFilter === 'starred' && !bookmarkSet.has(f.id)) return false;
        if (!qLower) return true;
        if (exactNum !== null && String(f.id).includes(String(exactNum))) return true;
        return (
            `#${f.id}`.includes(qLower)
            || f.speaker.toLowerCase().includes(qLower)
            || f.fullText.toLowerCase().includes(qLower)
        );
    });

    if (_sortDesc) {
        filtered = filtered.slice().reverse();
    }

    listEl.innerHTML = '';
    if (!filtered.length) {
        listEl.innerHTML = `<div class="mlm-fn-empty">${_roleFilter === 'starred' ? '当前对话尚未收藏任何楼层书签，点击任意楼层卡片上的 ☆ 即可标记重要节点。' : '未找到匹配的楼层，请尝试调整筛选或搜索词。'}</div>`;
        return;
    }

    const frag = document.createDocumentFragment();
    for (const f of filtered) {
        const isCurrent = f.id === _currentAnchorId;
        const isExpanded = _expandedSet.has(f.id);
        const isStarred = bookmarkSet.has(f.id);

        const card = document.createElement('div');
        card.className = `mlm-fn-item role-${f.role}`
            + (isCurrent ? ' is-current' : '')
            + (isExpanded ? ' is-expanded' : '')
            + (isStarred ? ' is-starred' : '');
        card.dataset.mesid = String(f.id);

        const roleLabel = f.role === 'user' ? '我' : (f.role === 'system' ? '系统' : 'AI');
        const unmountedTag = !f.isMounted
            ? `<span class="mlm-fn-unmounted" title="尚未挂载到当前视口，点击将自动加载并跳转">历史可加载</span>`
            : '';

        card.innerHTML = `
            <div class="mlm-fn-item-head">
                <div class="mlm-fn-item-left">
                    <button type="button" class="mlm-fn-star-btn ${isStarred ? 'starred' : ''}" title="标记 / 取消剧情书签">${isStarred ? '★' : '☆'}</button>
                    <span class="mlm-fn-id">#${f.id}</span>
                    <span class="mlm-fn-role ${f.role}">${roleLabel}</span>
                    <span class="mlm-fn-speaker"></span>
                </div>
                <div class="mlm-fn-item-right">
                    ${unmountedTag}
                    ${f.tokenStr ? `<span class="mlm-fn-tok">${f.tokenStr}</span>` : ''}
                    ${f.sendDate ? `<span class="mlm-fn-date"></span>` : ''}
                    <span class="mlm-fn-go-pill">跳转 ↵</span>
                </div>
            </div>
            <div class="mlm-fn-body"></div>
            ${f.canExpand ? `
            <div class="mlm-fn-item-foot">
                <button type="button" class="mlm-fn-expand-btn">${isExpanded ? '收起全文 ▴' : '展开全文 ▾'}</button>
            </div>` : ''}
        `;

        card.querySelector('.mlm-fn-speaker').textContent = f.speaker;
        const dateEl = card.querySelector('.mlm-fn-date');
        if (dateEl) dateEl.textContent = f.sendDate;

        const bodyEl = card.querySelector('.mlm-fn-body');
        bodyEl.textContent = f.fullText;

        const starBtn = card.querySelector('.mlm-fn-star-btn');
        if (starBtn) {
            starBtn.addEventListener('click', (ev) => {
                ev.stopPropagation();
                const nowStar = toggleFloorBookmark(f.id);
                starBtn.classList.toggle('starred', nowStar);
                starBtn.textContent = nowStar ? '★' : '☆';
                card.classList.toggle('is-starred', nowStar);
                const updatedCount = loadBookmarkSet().size;
                if (starChip) starChip.textContent = updatedCount > 0 ? `★ 书签 (${updatedCount})` : '★ 书签';
                if (_roleFilter === 'starred' && !nowStar) {
                    renderFloorList();
                }
            });
        }

        const expBtn = card.querySelector('.mlm-fn-expand-btn');
        if (expBtn) {
            expBtn.addEventListener('click', (ev) => {
                ev.stopPropagation();
                const nowExp = !_expandedSet.has(f.id);
                if (nowExp) _expandedSet.add(f.id);
                else _expandedSet.delete(f.id);
                card.classList.toggle('is-expanded', nowExp);
                expBtn.textContent = nowExp ? '收起全文 ▴' : '展开全文 ▾';
                if (nowExp) {
                    requestAnimationFrame(() => {
                        card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    });
                }
            });
        }

        bodyEl.addEventListener('click', (ev) => {
            const sel = globalThis.getSelection?.()?.toString?.() || '';
            if (sel.length > 0) {
                ev.stopPropagation();
            }
        });

        card.addEventListener('click', () => {
            void jumpToFloor(f.id);
        });

        frag.appendChild(card);
    }

    listEl.appendChild(frag);
}

export function closeFloorNavigator() {
    const panel = document.getElementById(PANEL_ID);
    if (panel) {
        panel.classList.remove('open');
    }
}

export function openFloorNavigator(anchorMesId = -1, { initialQuery = null } = {}) {
    if (!document.body) return;
    const rawAnchor = Number(anchorMesId);
    _currentAnchorId = (Number.isFinite(rawAnchor) && rawAnchor >= 0)
        ? rawAnchor
        : detectCurrentVisibleFloorId();

    let panel = document.getElementById(PANEL_ID);
    if (!panel) {
        panel = document.createElement('div');
        panel.id = PANEL_ID;
        panel.innerHTML = `
            <div class="mlm-fn-sheet" role="dialog" aria-label="楼层预览与快速跳转面板">
                <div class="mlm-fn-topbar">
                    <div class="mlm-fn-title-wrap">
                        <span class="mlm-fn-title">⌖ 楼层预览与快速跳转</span>
                        <span class="mlm-fn-badge" id="mlm-fn-summary-badge"></span>
                    </div>
                    <button type="button" class="mlm-fn-close" id="mlm-fn-close" title="关闭面板">✕</button>
                </div>

                <div class="mlm-fn-search-bar">
                    <input type="text" id="mlm-fn-search" class="mlm-fn-input" placeholder="输入 #楼层号 回车直跳，或搜索全量台词与剧情内容...">
                    <button type="button" class="mlm-fn-direct-btn" id="mlm-fn-direct-btn">直跳</button>
                </div>

                <div class="mlm-fn-toolbar">
                    <div class="mlm-fn-filters">
                        <button type="button" class="mlm-fn-filter-chip active" data-role="all">全部</button>
                        <button type="button" class="mlm-fn-filter-chip" data-role="user">仅看我</button>
                        <button type="button" class="mlm-fn-filter-chip" data-role="bot">仅看AI</button>
                        <button type="button" class="mlm-fn-filter-chip" data-role="starred">★ 书签</button>
                        <button type="button" class="mlm-fn-chip-btn" id="mlm-fn-sort-btn">正序 ↑</button>
                    </div>
                    <div class="mlm-fn-quick-jumps">
                        <button type="button" class="mlm-fn-chip-btn" id="mlm-fn-jump-top">⇈ 顶楼 #0</button>
                        <button type="button" class="mlm-fn-chip-btn" id="mlm-fn-jump-bottom" data-jump-id="0">⇊ 尾楼</button>
                    </div>
                </div>

                <div class="mlm-fn-list" id="mlm-fn-list"></div>

                <div class="mlm-fn-footer">
                    <span id="mlm-fn-status">点按任意楼层卡片精准跳转 · 点「展开全文」可在当前面板阅读完整内容</span>
                </div>
            </div>
        `;
        document.body.appendChild(panel);

        panel.addEventListener('click', (ev) => {
            if (ev.target === panel) closeFloorNavigator();
        });
        panel.querySelector('#mlm-fn-close')?.addEventListener('click', closeFloorNavigator);

        const searchInp = panel.querySelector('#mlm-fn-search');
        const triggerDirectJumpFromInput = () => {
            const val = String(searchInp?.value || '').trim();
            const m = val.match(/^#?\s*(\d+)\s*$/);
            if (m) {
                void jumpToFloor(Number(m[1]));
                return;
            }
            const firstCard = panel.querySelector('#mlm-fn-list .mlm-fn-item[data-mesid]');
            if (firstCard) {
                void jumpToFloor(Number(firstCard.dataset.mesid));
            }
        };

        if (searchInp) {
            searchInp.addEventListener('input', () => {
                _searchQuery = searchInp.value || '';
                renderFloorList();
            });
            searchInp.addEventListener('keydown', (ev) => {
                if (ev.key === 'Enter') {
                    ev.preventDefault();
                    triggerDirectJumpFromInput();
                }
            });
        }
        panel.querySelector('#mlm-fn-direct-btn')?.addEventListener('click', triggerDirectJumpFromInput);

        panel.querySelectorAll('.mlm-fn-filter-chip').forEach((btn) => {
            btn.addEventListener('click', () => {
                _roleFilter = btn.dataset.role || 'all';
                renderFloorList();
            });
        });

        panel.querySelector('#mlm-fn-sort-btn')?.addEventListener('click', () => {
            _sortDesc = !_sortDesc;
            renderFloorList();
        });

        panel.querySelector('#mlm-fn-jump-top')?.addEventListener('click', () => {
            void jumpToFloor(0, { expandAllToTop: true });
        });

        panel.querySelector('#mlm-fn-jump-bottom')?.addEventListener('click', (ev) => {
            const target = Number(ev.currentTarget?.dataset?.jumpId ?? 0);
            void jumpToFloor(target);
        });
    }

    if (typeof initialQuery === 'string') {
        _searchQuery = initialQuery;
        const searchInp = panel.querySelector('#mlm-fn-search');
        if (searchInp) searchInp.value = _searchQuery;
    }

    applyLukerSafeOverlayBox(panel);
    setStatusNotice('点按任意楼层卡片精准跳转 · 点「展开全文」可在当前面板阅读完整内容');
    renderFloorList();
    panel.classList.add('open');

    requestAnimationFrame(() => {
        if (_currentAnchorId < 0) return;
        const listEl = document.getElementById('mlm-fn-list');
        const curCard = listEl?.querySelector(`.mlm-fn-item[data-mesid="${_currentAnchorId}"]`);
        if (listEl && curCard && !_searchQuery.trim()) {
            const targetTop = curCard.offsetTop - Math.round((listEl.clientHeight - curCard.offsetHeight) / 2);
            listEl.scrollTop = Math.max(0, targetTop);
        }
    });
}

export function activateFloorNavigator() {
    if (_active) {
        ensureShowMoreObserver();
        return;
    }
    _active = true;

    _clickBound = (ev) => {
        if (!_active) return;
        const idCell = ev.target?.closest?.('#chat .mes .mesIDDisplay');
        if (!idCell) return;
        ev.preventDefault();
        ev.stopPropagation();
        const mesEl = idCell.closest('.mes');
        const rawAttr = mesEl?.getAttribute('mesid');
        const mesId = rawAttr !== null && rawAttr !== undefined && rawAttr !== '' ? Number(rawAttr) : -1;
        openFloorNavigator(Number.isFinite(mesId) ? mesId : -1);
    };

    document.addEventListener('click', _clickBound, true);

    _escBound = (ev) => {
        if (ev.key !== 'Escape') return;
        const panel = document.getElementById(PANEL_ID);
        if (panel?.classList?.contains('open')) {
            closeFloorNavigator();
        }
    };
    document.addEventListener('keydown', _escBound, true);

    ensureShowMoreObserver();
    log(MODULE, 'Clickable #楼层 floor navigator, precision jump lock & show-more quick bar activated');
}

export function deactivateFloorNavigator() {
    _active = false;
    cancelActiveFloorLock();
    if (_clickBound) {
        document.removeEventListener('click', _clickBound, true);
        _clickBound = null;
    }
    if (_escBound) {
        document.removeEventListener('keydown', _escBound, true);
        _escBound = null;
    }
    if (_showMoreObs) {
        _showMoreObs.disconnect();
        _showMoreObs = null;
    }
    _showMoreChatEl = null;
    document.getElementById(SHOW_MORE_BAR)?.remove();
    closeFloorNavigator();
}
