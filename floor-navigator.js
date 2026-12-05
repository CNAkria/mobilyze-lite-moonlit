/**
 * @file mobilyze-lite-moonlit/floor-navigator.js
 * @description Clickable #楼层 (.mesIDDisplay) Floor Preview & Direct Jump Panel.
 *              - Reads all floors (0..N) from SillyTavern.getContext().chat (with DOM fallback)
 *              - Shows collapsed 3-line clean story snippet by default + inline [展开全文 / 收起]
 *              - Supports keyword / #floor search, role filter (全部/仅我/仅AI), sort order, and #0 / #N shortcuts
 *              - Automatically expands SillyTavern/Luker lazy-truncated history via showMoreMessages()
 *                when jumping to an unmounted early floor, then scrolls #chat & flashes the target floor
 */

'use strict';

import { log, warn } from './logger.js';

const MODULE          = 'floor-nav';
const PANEL_ID        = 'mlm-floor-nav-panel';
const BOOKMARK_LS_KEY = 'mlm_floor_bookmarks_v1';

let _active          = false;
let _roleFilter      = 'all'; // 'all' | 'user' | 'bot' | 'starred'
let _sortDesc        = false;
let _searchQuery     = '';
let _currentAnchorId = -1;
let _expandedSet     = new Set();
let _clickBound      = null;
let _escBound        = null;

function getBookmarkChatKey() {
    const ctx = globalThis.SillyTavern?.getContext?.() ?? null;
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

function collectAllFloors() {
    const ctx = globalThis.SillyTavern?.getContext?.() ?? null;
    const chatArr = Array.isArray(ctx?.chat) ? ctx.chat : [];

    const mountedMap = new Map();
    document.querySelectorAll('#chat .mes[mesid]').forEach((el) => {
        const id = Number(el.getAttribute('mesid'));
        if (Number.isFinite(id)) mountedMap.set(id, el);
    });

    const floors = [];

    if (chatArr.length > 0) {
        for (let idx = 0; idx < chatArr.length; idx++) {
            const msg = chatArr[idx];
            if (!msg) continue;
            const floorId = Number.isFinite(Number(msg.mesid)) ? Number(msg.mesid) : idx;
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

    // Fallback when ctx.chat is unavailable (e.g., standalone DOM stage)
    const domNodes = Array.from(document.querySelectorAll('#chat .mes'));
    domNodes.forEach((domEl, fallbackIdx) => {
        const rawId = domEl.getAttribute('mesid');
        const id = rawId !== null ? Number(rawId) : fallbackIdx;
        const isUser = domEl.getAttribute('is_user') === 'true' || domEl.classList.contains('is_user');
        const isSystem = domEl.getAttribute('is_system') === 'true' || domEl.classList.contains('smallSysMes');
        const speaker = (domEl.querySelector('.name_text')?.textContent || (isUser ? '我' : 'AI')).trim();
        const sendDate = (domEl.querySelector('.timestamp')?.textContent || '').trim();
        const tokenStr = (domEl.querySelector('.tokenCounterDisplay')?.textContent || '').trim();
        const fullText = extractCleanFloorText('', domEl);
        const canExpand = fullText.length > 92 || fullText.split('\n').length > 3;

        floors.push({
            id: Number.isFinite(id) ? id : fallbackIdx,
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

async function ensureFloorMountedInDom(targetId) {
    let targetEl = document.querySelector(`#chat .mes[mesid="${targetId}"]`);
    if (targetEl) return targetEl;

    const firstMes = document.querySelector('#chat .mes[mesid]');
    const firstMountedId = firstMes ? Number(firstMes.getAttribute('mesid')) : (targetId + 20);
    const neededCount = Math.max(10, (Number.isFinite(firstMountedId) ? firstMountedId - targetId : 20) + 5);

    // 1. Primary path: SillyTavern / Luker native showMoreMessages(messagesToLoad)
    try {
        const scriptMod = await import('/script.js');
        if (typeof scriptMod?.showMoreMessages === 'function') {
            await scriptMod.showMoreMessages(neededCount);
        }
    } catch (err) {
        warn(MODULE, 'Dynamic import /script.js showMoreMessages fallback triggered', { error: err?.message });
    }

    targetEl = document.querySelector(`#chat .mes[mesid="${targetId}"]`);
    if (targetEl) return targetEl;

    // 2. Fallback path: trigger #show_more_messages iteratively if present
    for (let step = 0; step < 30; step++) {
        const showMoreBtn = document.getElementById('show_more_messages');
        if (!showMoreBtn) break;
        showMoreBtn.click();
        await new Promise(r => setTimeout(r, 45));
        targetEl = document.querySelector(`#chat .mes[mesid="${targetId}"]`);
        if (targetEl) return targetEl;
    }

    return document.querySelector(`#chat .mes[mesid="${targetId}"]`);
}

export async function jumpToFloor(targetId) {
    const id = Number(targetId);
    if (!Number.isFinite(id) || id < 0) return false;

    let targetEl = document.querySelector(`#chat .mes[mesid="${id}"]`);
    if (!targetEl) {
        setStatusNotice(`正在加载历史消息至 #${id}...`);
        targetEl = await ensureFloorMountedInDom(id);
    }

    if (!targetEl) {
        setStatusNotice(`未找到楼层 #${id}，可能超出当前对话范围`);
        globalThis.toastr?.warning?.(`未能定位到楼层 #${id}`, 'Mobilyze Lite');
        return false;
    }

    closeFloorNavigator();

    const alignFloorBelowTopBar = (smooth = false) => {
        const chatEl = document.getElementById('chat');
        const mesNode = document.querySelector(`#chat .mes[mesid="${id}"]`);
        if (!mesNode) return;
        if (chatEl) {
            const chatRect = chatEl.getBoundingClientRect();
            const topHolder = document.getElementById('top-settings-holder') || document.getElementById('top-bar');
            let holderBottom = 0;
            if (topHolder) {
                const topStyle = globalThis.getComputedStyle(topHolder);
                const topRect = topHolder.getBoundingClientRect();
                if (topStyle.display !== 'none' && topStyle.visibility !== 'hidden' && topRect.height > 0 && topRect.top >= -5) {
                    holderBottom = topRect.bottom;
                }
            }
            const visibleTopEdge = (holderBottom > chatRect.top && holderBottom < chatRect.bottom - 80)
                ? holderBottom
                : chatRect.top;
            const mesRect = mesNode.getBoundingClientRect();
            const delta = mesRect.top - visibleTopEdge - 8;
            const targetScrollTop = Math.max(0, Math.round(chatEl.scrollTop + delta));
            if (smooth && Math.abs(delta) < 1800) {
                chatEl.scrollTo({ top: targetScrollTop, behavior: 'smooth' });
            } else {
                chatEl.scrollTop = targetScrollTop;
            }
        } else {
            mesNode.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
        }
    };

    // Align immediately and re-verify after avatar/layout settle so lazy-mounted floors never clip under top bar
    alignFloorBelowTopBar(false);
    setTimeout(() => alignFloorBelowTopBar(false), 120);

    targetEl.classList.remove('mlm-floor-jump-flash');
    void targetEl.offsetWidth;
    targetEl.classList.add('mlm-floor-jump-flash');
    setTimeout(() => {
        targetEl.classList.remove('mlm-floor-jump-flash');
    }, 1700);

    log(MODULE, 'Jumped to floor', { mesid: id });
    return true;
}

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

    // Update role filter & sort chip states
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

        // Prevent accidental jump if user is dragging/selecting text inside expanded floor body
        bodyEl.addEventListener('click', (ev) => {
            const sel = globalThis.getSelection?.()?.toString?.() || '';
            if (sel.length > 0) {
                ev.stopPropagation();
            }
        });

        card.addEventListener('click', () => {
            jumpToFloor(f.id);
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

export function openFloorNavigator(anchorMesId = -1) {
    if (!document.body) return;
    _currentAnchorId = Number.isFinite(Number(anchorMesId)) ? Number(anchorMesId) : -1;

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
                    <input type="text" id="mlm-fn-search" class="mlm-fn-input" placeholder="输入 #楼层号 回车直跳，或搜索台词与剧情内容...">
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
                    <span id="mlm-fn-status">点按任意楼层卡片直接跳转 · 点「展开全文」可在当前面板阅读完整内容</span>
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
                jumpToFloor(Number(m[1]));
                return;
            }
            const firstCard = panel.querySelector('#mlm-fn-list .mlm-fn-item[data-mesid]');
            if (firstCard) {
                jumpToFloor(Number(firstCard.dataset.mesid));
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
            jumpToFloor(0);
        });

        panel.querySelector('#mlm-fn-jump-bottom')?.addEventListener('click', (ev) => {
            const target = Number(ev.currentTarget?.dataset?.jumpId ?? 0);
            jumpToFloor(target);
        });
    }

    applyLukerSafeOverlayBox(panel);
    setStatusNotice('点按任意楼层卡片直接跳转 · 点「展开全文」可在当前面板阅读完整内容');
    renderFloorList();
    panel.classList.add('open');

    // Center the tapped anchor floor inside the scrollable list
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
    if (_active) return;
    _active = true;

    _clickBound = (ev) => {
        if (!_active) return;
        const idCell = ev.target?.closest?.('#chat .mes .mesIDDisplay');
        if (!idCell) return;
        ev.preventDefault();
        ev.stopPropagation();
        const mesEl = idCell.closest('.mes');
        const rawAttr = mesEl?.getAttribute('mesid');
        const mesId = rawAttr !== null && rawAttr !== undefined ? Number(rawAttr) : -1;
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
    log(MODULE, 'Clickable #楼层 floor navigator activated');
}

export function deactivateFloorNavigator() {
    _active = false;
    if (_clickBound) {
        document.removeEventListener('click', _clickBound, true);
        _clickBound = null;
    }
    if (_escBound) {
        document.removeEventListener('keydown', _escBound, true);
        _escBound = null;
    }
    closeFloorNavigator();
}
