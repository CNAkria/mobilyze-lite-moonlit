/**
 * @file mobilyze-lite-moonlit/top-bar.js
 * @description Fused, conflict-free, on-demand Chat Top Info Bar ported from SillyTavern/Extension-TopInfoBar
 *              and redesigned for Android Luker / narrow screens:
 *              - Inserts a single toggle icon into #top-settings-holder; hidden by default (zero layout shift).
 *              - Floats flush underneath #top-bar in overlay mode (or optional push-down mode).
 *              - Lazy-loads character/group chats only when opened, with abort timeouts on large histories.
 *              - Uses zero-dependency TreeWalker search highlighting with match count and prev/next navigation.
 *              - Syncs bidirectionally with #connection_profiles and displays active API / model status.
 */

'use strict';

import { log, warn } from './logger.js';

const MODULE       = 'top-bar';
const STATE_LS_KEY = 'mlm_topbar_panel_state_v1';

const ID_TRIGGER     = 'mlm-topbar-trigger';
const ID_PANEL       = 'mlm-topbar-panel';
const ID_SIDEBAR     = 'mlm-topbar-sidebar';
const ID_SB_BACKDROP = 'mlm-topbar-sb-backdrop';

let _active = false;
let _open = false;
let _connOpen = false;
let _sidebarOpen = false;

let _opts = {
    buttonPos: 'end',          // 'end' | 'before_right_nav' | 'start'
    mode: 'overlay',           // 'overlay' | 'push'
    showSearch: true,
    rememberOpen: false,
    autoCloseOutside: true,
    hideLegacy: true,
};

let _triggerEl = null;
let _panelEl = null;
let _chatSelectEl = null;
let _searchRowEl = null;
let _searchInputEl = null;
let _searchCountEl = null;
let _connRowEl = null;
let _connSelectWrapEl = null;
let _connSelectEl = null;
let _connStatusEl = null;
let _connApiImgEl = null;
let _sidebarEl = null;
let _sbBackdropEl = null;
let _sbFilterEl = null;
let _sbListEl = null;
let _sbTitleEl = null;

let _cachedSidebarChats = [];
let _chatListReqSeq = 0;
let _sidebarReqSeq = 0;
let _statusReqSeq = 0;
let _searchMatches = [];
let _searchIndex = -1;
let _searchTimer = null;
let _statusTimer = null;
let _chatRefreshTimer = null;

let _boundEvents = [];
let _connObserver = null;
let _connMainSelect = null;
let _connMainChangeHandler = null;
let _apiBlockListeners = [];
let _holderClickHandler = null;
let _holderChildObserver = null;
let _holderChildAttrObserver = null;
let _holderResizeObserver = null;
let _autoFitQueued = false;
let _autoFitEnabled = false;
let _syncingAutoFit = false;
let _docPointerHandler = null;
let _docKeyHandler = null;
let _stateRestored = false;

function getCtx() {
    return globalThis.SillyTavern?.getContext?.() ?? null;
}

export function hasLegacyTopBarInstalled() {
    return Boolean(
        document.getElementById('extensionTopBar')
        || document.getElementById('extensionConnectionProfiles')
    );
}

function readSavedState() {
    try {
        const raw = globalThis.localStorage?.getItem?.(STATE_LS_KEY);
        return raw ? JSON.parse(raw) : {};
    } catch {
        return {};
    }
}

function writeSavedState() {
    try {
        globalThis.localStorage?.setItem?.(STATE_LS_KEY, JSON.stringify({
            open: _opts.rememberOpen ? _open : false,
            connOpen: _connOpen,
        }));
    } catch {
        // ignore storage quota restrictions
    }
}

function syncBodyFlags() {
    if (!document.body) return;
    document.body.classList.toggle('mlm-topbar-enabled', _active);
    document.body.classList.toggle('mlm-topbar-push', _active && _opts.mode === 'push');
    document.body.classList.toggle('mlm-topbar-open', _active && _open);
    document.body.classList.toggle('mlm-topbar-hide-legacy', _active && _opts.hideLegacy);
}

function isDirectSlotElement(node) {
    if (!(node instanceof HTMLElement)) return false;
    const tag = node.tagName;
    if (tag === 'STYLE' || tag === 'SCRIPT' || tag === 'TEMPLATE' || tag === 'LINK') return false;
    if (node.classList.contains('drawer-content')) return false;
    if (node.hidden || node.classList.contains('displayNone') || node.style.display === 'none') return false;
    const cs = getComputedStyle(node);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed') return false;
    return true;
}

function clearHostTopBarAutoFitDecorations() {
    if (typeof document === 'undefined') return;
    const rootStyle = document.documentElement.style;
    rootStyle.removeProperty('--mlm-auto-topbar-icon-size');
    rootStyle.removeProperty('--mlm-auto-topbar-safe-max');
    rootStyle.removeProperty('--mlm-topbar-edge-pad');
    rootStyle.removeProperty('--mlm-topbar-cols');
    const holder = document.getElementById('top-settings-holder');
    if (holder) {
        delete holder.dataset.mlmTbDir;
        delete holder.dataset.mlmTbAutofitFs;
        for (const child of holder.children) {
            if (child instanceof HTMLElement) {
                child.classList.remove('mlm-tb-slot');
            }
        }
    }
}

function rebindHolderChildAttrObserver(holder) {
    if (_holderChildAttrObserver) {
        _holderChildAttrObserver.disconnect();
        _holderChildAttrObserver = null;
    }
    if (!holder || !_autoFitEnabled) return;
    // Shallow per-child plus direct .drawer-icon class observation (no subtree) catches visibility & glyph swaps
    _holderChildAttrObserver = new MutationObserver(() => {
        if (_syncingAutoFit) return;
        scheduleHostTopBarAutoFit();
    });
    for (const child of holder.children) {
        if (child instanceof HTMLElement && !child.classList.contains('drawer-content')) {
            _holderChildAttrObserver.observe(child, { attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
            const iconEl = child.querySelector?.('.drawer-icon');
            if (iconEl && iconEl !== child) {
                _holderChildAttrObserver.observe(iconEl, { attributes: true, attributeFilter: ['class'] });
            }
        }
    }
}

function scheduleHostTopBarAutoFit() {
    if (!_autoFitEnabled || typeof document === 'undefined') return;
    if (_autoFitQueued) return;
    _autoFitQueued = true;
    const run = () => {
        _autoFitQueued = false;
        if (_autoFitEnabled) syncHostTopBarAutoFit();
    };
    if (typeof queueMicrotask === 'function') {
        queueMicrotask(run);
    } else {
        Promise.resolve().then(run);
    }
}

export function syncHostTopBarAutoFit() {
    if (typeof document === 'undefined') return;
    const holder = document.getElementById('top-settings-holder');
    const rootStyle = document.documentElement.style;
    if (!holder) return;

    if (!_autoFitEnabled && !document.body?.classList.contains('mlm-topbar-autofit')) {
        clearHostTopBarAutoFitDecorations();
        return;
    }

    _syncingAutoFit = true;
    try {
        const cs = getComputedStyle(holder);
        const isColumn = Boolean(cs.flexDirection && cs.flexDirection.startsWith('column'));
        const nextDir = isColumn ? 'col' : 'row';
        if (holder.dataset.mlmTbDir !== nextDir) {
            holder.dataset.mlmTbDir = nextDir;
        }

        let visibleCount = 0;
        const visibleSlots = [];
        for (const child of holder.children) {
            if (!(child instanceof HTMLElement)) continue;
            const visible = isDirectSlotElement(child);
            if (visible) {
                visibleCount++;
                visibleSlots.push(child);
                if (!child.classList.contains('mlm-tb-slot')) {
                    child.classList.add('mlm-tb-slot');
                }
            } else if (child.classList.contains('mlm-tb-slot')) {
                child.classList.remove('mlm-tb-slot');
            }
        }

        if (visibleCount <= 0) {
            delete holder.dataset.mlmTbAutofitFs;
            rootStyle.removeProperty('--mlm-auto-topbar-icon-size');
            rootStyle.removeProperty('--mlm-auto-topbar-safe-max');
            rootStyle.removeProperty('--mlm-topbar-edge-pad');
            rootStyle.removeProperty('--mlm-topbar-cols');
            return;
        }

        rootStyle.setProperty('--mlm-topbar-cols', String(visibleCount));

        const holderW = holder.clientWidth || window.innerWidth || 394;
        const holderH = holder.clientHeight || (isColumn ? (window.innerHeight || 853) : 39);

        if (isColumn) {
            // Vertical sidebar (e.g. desktop custom CSS left/right rail):
            // Divide full rail height equally across all icons and auto-scale when rail width or per-slot height gets tight.
            rootStyle.removeProperty('--mlm-topbar-edge-pad');
            const slotH = holderH / visibleCount;
            const comfortByH = (slotH - 8) / 1.12;
            const comfortByW = (holderW - 8) / 1.28;
            const comfortPx = Math.min(comfortByH, comfortByW);
            const safeMaxPx = Math.max(12, Math.min(48, +Math.min((slotH - 2) / 1.05, (holderW - 4) / 1.26).toFixed(1)));
            rootStyle.setProperty('--mlm-auto-topbar-safe-max', `${safeMaxPx}px`);
            if (comfortPx < 33.6) {
                const autoPx = Math.max(12, Math.min(33.6, +comfortPx.toFixed(1)));
                rootStyle.setProperty('--mlm-auto-topbar-icon-size', `${autoPx}px`);
                holder.dataset.mlmTbAutofitFs = '1';
            } else {
                delete holder.dataset.mlmTbAutofitFs;
                rootStyle.removeProperty('--mlm-auto-topbar-icon-size');
            }
            return;
        }

        // Horizontal top bar (mobile Luker portrait/landscape, tablet, desktop default top bar):
        // True equal edge-to-edge gaps via flex: 0 0 auto + justify-content: space-between,
        // with dynamic outer edge padding and guaranteed >= 6px inner spacing even for 9-12 icons on 360px screens.
        const minEdgeTotal = 12; // 6px min left + 6px min right
        const minInnerGap = 6;
        const innerGapCount = Math.max(0, visibleCount - 1);
        const safeAvailW = Math.max(48, holderW - minEdgeTotal - innerGapCount * minInnerGap);
        const safePerSlot = safeAvailW / visibleCount;
        const safeMaxByW = (safePerSlot - 4) / 1.18;
        const safeMaxByH = holderH > 0 ? (holderH - 2) : 48;
        const safeMaxPx = Math.max(12, Math.min(48, +Math.min(safeMaxByW, safeMaxByH).toFixed(1)));
        rootStyle.setProperty('--mlm-auto-topbar-safe-max', `${safeMaxPx}px`);

        const comfortAvailW = Math.max(48, holderW - 16 - innerGapCount * 8);
        const comfortPerSlot = comfortAvailW / visibleCount;
        const comfortByW = (comfortPerSlot - 4) / 1.15;
        const comfortByH = holderH > 0 ? (holderH - 4) : 33.6;
        const slotW = holderW / visibleCount;

        let effectiveIconPx = 24;
        if (slotW < 50 || comfortByW < 33.6 || (holderH > 0 && holderH < 36)) {
            const autoPx = Math.max(12, Math.min(33.6, +Math.min(comfortByW, comfortByH).toFixed(1)));
            rootStyle.setProperty('--mlm-auto-topbar-icon-size', `${autoPx}px`);
            holder.dataset.mlmTbAutofitFs = '1';
            effectiveIconPx = autoPx;
        } else {
            delete holder.dataset.mlmTbAutofitFs;
            rootStyle.removeProperty('--mlm-auto-topbar-icon-size');
            effectiveIconPx = Math.min(28, safeMaxPx);
        }

        const customFsRaw = parseFloat(rootStyle.getPropertyValue('--mlm-host-topbar-icon-size') || '');
        if (document.body?.classList.contains('mlm-topbar-custom-icon-size') && Number.isFinite(customFsRaw) && customFsRaw > 0) {
            effectiveIconPx = Math.min(customFsRaw, safeMaxPx);
        }

        let measuredIconsW = 0;
        let allMeasured = visibleSlots.length > 0;
        for (const slot of visibleSlots) {
            const w = Number(slot.offsetWidth || 0);
            if (w <= 0) {
                allMeasured = false;
                break;
            }
            measuredIconsW += w;
        }
        const estimatedIconsW =
            allMeasured && measuredIconsW > 0 && measuredIconsW < holderW
                ? measuredIconsW
                : visibleCount * (effectiveIconPx * 1.06 + 4);
        const remainingWhitespace = Math.max(0, holderW - estimatedIconsW);
        const estSingleGap = remainingWhitespace / Math.max(1, visibleCount);
        const edgePadPx = Math.max(6, Math.min(16, Math.round(estSingleGap * 0.5)));
        rootStyle.setProperty('--mlm-topbar-edge-pad', `${edgePadPx}px`);
    } finally {
        _holderChildAttrObserver?.takeRecords?.();
        _syncingAutoFit = false;
    }
}

export function ensureHostTopBarChildObserver(enable) {
    _autoFitEnabled = Boolean(enable);
    if (!enable) {
        _autoFitQueued = false;
        if (_holderChildObserver) {
            _holderChildObserver.disconnect();
            _holderChildObserver = null;
        }
        if (_holderChildAttrObserver) {
            _holderChildAttrObserver.disconnect();
            _holderChildAttrObserver = null;
        }
        if (_holderResizeObserver) {
            _holderResizeObserver.disconnect();
            _holderResizeObserver = null;
        }
        clearHostTopBarAutoFitDecorations();
        return;
    }
    syncHostTopBarAutoFit();
    const holder = document.getElementById('top-settings-holder');
    if (!holder) return;
    if (!_holderChildObserver) {
        _holderChildObserver = new MutationObserver(() => {
            rebindHolderChildAttrObserver(holder);
            scheduleHostTopBarAutoFit();
        });
        _holderChildObserver.observe(holder, { childList: true });
    }
    rebindHolderChildAttrObserver(holder);
    if (!_holderResizeObserver && typeof ResizeObserver === 'function') {
        _holderResizeObserver = new ResizeObserver(() => scheduleHostTopBarAutoFit());
        _holderResizeObserver.observe(holder);
    }
}

export function refreshTopBarOffset() {
    if (typeof document === 'undefined') return;
    syncHostTopBarAutoFit();
    const holder = document.getElementById('top-settings-holder');
    const isVerticalRail = holder?.dataset?.mlmTbDir === 'col'
        || Boolean(holder && getComputedStyle(holder).flexDirection?.startsWith('column'));
    const topBarEl = document.getElementById('top-bar') || holder;
    let offset = isVerticalRail ? 0 : 39;
    if (!isVerticalRail && topBarEl) {
        const rect = topBarEl.getBoundingClientRect();
        const cs = getComputedStyle(topBarEl);
        if (cs.display !== 'none' && cs.visibility !== 'hidden' && rect.height > 0 && rect.bottom >= 0) {
            offset = Math.min(120, Math.max(0, Math.round(rect.bottom)));
        } else if (rect.bottom <= 0) {
            offset = 0;
        }
    }
    document.documentElement.style.setProperty('--mlm-topbar-offset', `${offset}px`);
    if (_open && _panelEl) {
        const ph = Math.round(_panelEl.getBoundingClientRect().height);
        document.documentElement.style.setProperty('--mlm-topbar-height', `${ph}px`);
    } else {
        document.documentElement.style.setProperty('--mlm-topbar-height', '0px');
    }
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 4000) {
    const ac = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ac ? setTimeout(() => ac.abort(), timeoutMs) : null;
    try {
        const resp = await fetch(url, ac ? { ...options, signal: ac.signal } : options);
        if (!resp.ok) return null;
        return await resp.json();
    } catch {
        return null;
    } finally {
        if (timer) clearTimeout(timer);
    }
}

async function fetchCharacterChatList(avatar, simple = true, timeoutMs = 4000) {
    if (!avatar) return null;
    const ctx = getCtx();
    const headers = typeof ctx?.getRequestHeaders === 'function'
        ? ctx.getRequestHeaders()
        : { 'Content-Type': 'application/json' };
    const data = await fetchJsonWithTimeout('/api/characters/chats', {
        method: 'POST',
        headers,
        body: JSON.stringify(simple ? { avatar_url: avatar, simple: true } : { avatar_url: avatar }),
    }, timeoutMs);
    return Array.isArray(data) ? data : null;
}

async function fetchGroupChatList(groupId) {
    const ctx = getCtx();
    if (!groupId || !ctx) return [];
    try {
        const mod = await import('../../../group-chats.js');
        if (typeof mod?.getGroupPastChats === 'function') {
            const list = await mod.getGroupPastChats(groupId);
            if (Array.isArray(list)) return list;
        }
    } catch {
        // fall back to group metadata below
    }
    const group = Array.isArray(ctx.groups) ? ctx.groups.find(g => String(g.id) === String(groupId)) : null;
    if (!group || !Array.isArray(group.chats)) return [];
    return group.chats.map(name => ({ file_name: String(name), last_mes: '', mes: '', chat_items: '', file_size: '' }));
}

function parseTimestampMs(raw) {
    if (!raw) return 0;
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw > 1e12 ? raw : raw * 1000;
    const str = String(raw).trim();
    if (!str) return 0;
    if (typeof globalThis.moment === 'function') {
        const m = globalThis.moment(str);
        if (m?.isValid?.()) return m.valueOf();
    }
    // SillyTavern human-readable filename/date form: "2026-12-10@05h31m29s"
    const stMatch = str.match(/(\d{4})-(\d{1,2})-(\d{1,2})[T@\s](\d{1,2})[h:](\d{1,2})(?:[m:](\d{1,2}))?/i);
    if (stMatch) {
        return new Date(
            Number(stMatch[1]),
            Number(stMatch[2]) - 1,
            Number(stMatch[3]),
            Number(stMatch[4]),
            Number(stMatch[5]),
            Number(stMatch[6] || 0),
        ).getTime();
    }
    const parsed = Date.parse(str);
    return Number.isFinite(parsed) ? parsed : 0;
}

function formatShortDate(ms, fallbackRaw) {
    if (!ms) return String(fallbackRaw || '').slice(0, 10);
    const d = new Date(ms);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const nowY = new Date().getFullYear();
    if (y === nowY) {
        const hh = String(d.getHours()).padStart(2, '0');
        const mm = String(d.getMinutes()).padStart(2, '0');
        return `${m}-${day} ${hh}:${mm}`;
    }
    return `${y}-${m}-${day}`;
}

async function openChatById(chatId) {
    const ctx = getCtx();
    if (!ctx || !chatId) return;
    try {
        if (ctx.groupId && typeof ctx.openGroupChat === 'function') {
            await ctx.openGroupChat(ctx.groupId, chatId);
            return;
        }
        if (ctx.characterId !== undefined && ctx.characterId !== null && typeof ctx.openCharacterChat === 'function') {
            await ctx.openCharacterChat(chatId);
        }
    } catch (err) {
        warn(MODULE, 'Failed to switch chat', { chatId, error: err?.message });
    }
}

function clickVisibleOption(id, fallbackSlash = '') {
    const nodes = document.querySelectorAll(`#${id}`);
    for (const el of nodes) {
        if (el instanceof HTMLElement && getComputedStyle(el).display !== 'none') {
            el.click();
            return;
        }
    }
    if (nodes[0] instanceof HTMLElement) {
        nodes[0].click();
        return;
    }
    if (fallbackSlash) {
        getCtx()?.executeSlashCommandsWithOptions?.(fallbackSlash);
    }
}

function closeOpenNativeDrawers() {
    const holder = document.getElementById('top-settings-holder');
    if (!holder) return;
    const openIcons = holder.querySelectorAll(':scope > .drawer:not(#mlm-topbar-trigger) > .drawer-toggle > .drawer-icon.openIcon');
    openIcons.forEach(ico => {
        ico.closest('.drawer-toggle')?.click?.();
    });
}

const ACTION_DEFS = [
    {
        id: 'mlm-tb-act-sidebar',
        icon: 'fa-solid fa-box-archive',
        title: '历史聊天侧栏',
        allowTemp: false,
        onClick: () => toggleSidebar(),
    },
    {
        id: 'mlm-tb-act-conn',
        icon: 'fa-solid fa-plug',
        title: '连接配置 (Connection Profiles)',
        allowTemp: true,
        onClick: () => toggleConnectionRow(),
    },
    {
        id: 'mlm-tb-act-manager',
        icon: 'fa-solid fa-address-book',
        title: '管理聊天文件',
        allowTemp: true,
        onClick: () => {
            setOpen(false);
            clickVisibleOption('option_select_chat');
        },
    },
    {
        id: 'mlm-tb-act-new',
        icon: 'fa-solid fa-comments',
        title: '新建聊天',
        allowTemp: true,
        onClick: () => {
            setOpen(false);
            clickVisibleOption('option_start_new_chat', '/newchat');
        },
    },
    {
        id: 'mlm-tb-act-rename',
        icon: 'fa-solid fa-pen-to-square',
        title: '重命名当前聊天',
        allowTemp: false,
        onClick: async () => {
            const ctx = getCtx();
            const cur = ctx?.getCurrentChatId?.();
            if (!cur || typeof ctx?.renameChat !== 'function') return;
            const next = ctx.Popup?.show?.input
                ? await ctx.Popup.show.input('输入新的聊天名称', null, cur)
                : globalThis.prompt('输入新的聊天名称', cur);
            const trimmed = String(next ?? '').trim();
            if (!trimmed || trimmed === cur) return;
            await ctx.renameChat(cur, trimmed);
            void syncChatDropdown(true);
            if (_sidebarOpen) void populateSidebar();
        },
    },
    {
        id: 'mlm-tb-act-delete',
        icon: 'fa-solid fa-trash',
        title: '删除当前聊天',
        allowTemp: false,
        danger: true,
        onClick: async () => {
            const ctx = getCtx();
            if (!ctx?.getCurrentChatId?.()) return;
            const ok = ctx.Popup?.show?.confirm
                ? await ctx.Popup.show.confirm('确定要删除当前聊天吗？此操作无法撤销。')
                : globalThis.confirm('确定要删除当前聊天吗？');
            if (ok) {
                await ctx.executeSlashCommandsWithOptions?.('/delchat');
                void syncChatDropdown(true);
                if (_sidebarOpen) void populateSidebar();
            }
        },
    },
    {
        id: 'mlm-tb-act-close',
        icon: 'fa-solid fa-xmark',
        title: '关闭当前聊天',
        allowTemp: true,
        onClick: () => {
            setOpen(false);
            clickVisibleOption('option_close_chat', '/closechat');
        },
    },
];

function updateActionDisabledStates(isInChat) {
    if (!_panelEl) return;
    const canRename = typeof getCtx()?.renameChat === 'function';
    for (const def of ACTION_DEFS) {
        const btn = document.getElementById(def.id);
        if (!btn) continue;
        if (def.id === 'mlm-tb-act-rename' && !canRename) {
            btn.style.display = 'none';
            continue;
        }
        btn.style.display = '';
        btn.classList.toggle('is-disabled', !isInChat && !def.allowTemp);
    }
}

async function syncChatDropdown(forceFetch = false) {
    if (!_chatSelectEl) return;
    const ctx = getCtx();
    const curName = String(ctx?.getCurrentChatId?.() || '');
    const isInChat = Boolean(curName);
    updateActionDisabledStates(isInChat);

    _chatSelectEl.textContent = '';
    const initialOpt = document.createElement('option');
    initialOpt.textContent = curName || '未选择聊天';
    initialOpt.value = curName;
    initialOpt.selected = true;
    _chatSelectEl.appendChild(initialOpt);
    _chatSelectEl.disabled = true;

    if (!isInChat || (!_open && !forceFetch)) {
        return;
    }

    const reqId = ++_chatListReqSeq;
    let names = [];
    if (ctx.groupId) {
        const group = Array.isArray(ctx.groups) ? ctx.groups.find(g => String(g.id) === String(ctx.groupId)) : null;
        if (group && Array.isArray(group.chats)) {
            names = group.chats.map(x => String(x).replace(/\.jsonl$/i, ''));
        }
    } else if (ctx.characterId !== undefined && ctx.characterId !== null) {
        const avatar = ctx.characters?.[ctx.characterId]?.avatar;
        const raw = await fetchCharacterChatList(avatar, true, 4000);
        if (reqId !== _chatListReqSeq) return;
        if (Array.isArray(raw)) {
            names = raw.map(x => String(x?.file_name || x || '').replace(/\.jsonl$/i, '')).filter(Boolean);
        }
    }

    if (reqId !== _chatListReqSeq || !_chatSelectEl) return;
    if (names.length > 0) {
        const unique = Array.from(new Set(names)).sort((a, b) => a.localeCompare(b));
        if (curName && !unique.includes(curName)) unique.unshift(curName);
        const frag = document.createDocumentFragment();
        for (const n of unique) {
            const opt = document.createElement('option');
            opt.value = n;
            opt.textContent = n;
            opt.selected = n === curName;
            frag.appendChild(opt);
        }
        _chatSelectEl.textContent = '';
        _chatSelectEl.appendChild(frag);
        _chatSelectEl.disabled = false;
    }
}

/* ─── Zero-Dependency DOM Chat Search Highlighter ────────────────────────────── */

function clearSearchHighlights() {
    const chatEl = document.getElementById('chat');
    if (chatEl) {
        const marks = chatEl.querySelectorAll('mark.mlm-tb-hl');
        const touchedParents = new Set();
        for (const m of marks) {
            const parent = m.parentNode;
            if (!parent) continue;
            parent.replaceChild(document.createTextNode(m.textContent || ''), m);
            touchedParents.add(parent);
        }
        for (const p of touchedParents) {
            try { p.normalize(); } catch { /* ignore */ }
        }
    }
    _searchMatches = [];
    _searchIndex = -1;
    if (_searchCountEl) _searchCountEl.textContent = '';
}

function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function updateSearchCounter() {
    if (!_searchCountEl) return;
    if (!_searchInputEl?.value?.trim()) {
        _searchCountEl.textContent = '';
        return;
    }
    if (_searchMatches.length === 0) {
        _searchCountEl.textContent = '0';
        return;
    }
    _searchCountEl.textContent = `${_searchIndex + 1}/${_searchMatches.length}`;
}

function focusSearchMatch(nextIdx) {
    if (_searchMatches.length === 0) {
        _searchIndex = -1;
        updateSearchCounter();
        return;
    }
    if (_searchIndex >= 0 && _searchMatches[_searchIndex]) {
        _searchMatches[_searchIndex].classList.remove('is-current');
    }
    const len = _searchMatches.length;
    _searchIndex = ((nextIdx % len) + len) % len;
    const target = _searchMatches[_searchIndex];
    if (target && target.isConnected) {
        target.classList.add('is-current');
        const reduced = document.body?.classList.contains('reduced-motion') || document.body?.classList.contains('no_animation');
        target.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
    }
    updateSearchCounter();
}

function runChatSearch(rawQuery) {
    clearSearchHighlights();
    const query = String(rawQuery || '').trim();
    if (!query) return;

    const chatEl = document.getElementById('chat');
    if (!chatEl) return;

    const tokens = query.split(/\s+/).filter(Boolean).slice(0, 6);
    if (!tokens.length) return;
    const regex = new RegExp(`(${tokens.map(escapeRegExp).join('|')})`, 'gi');

    const MAX_HIGHLIGHTS = 400;
    const textBlocks = chatEl.querySelectorAll('.mes_text');
    const found = [];

    for (const block of textBlocks) {
        if (found.length >= MAX_HIGHLIGHTS) break;
        const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
            acceptNode(node) {
                if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
                const tag = node.parentElement?.tagName;
                if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEXTAREA') {
                    return NodeFilter.FILTER_REJECT;
                }
                if (node.parentElement?.classList?.contains('mlm-tb-hl')) {
                    return NodeFilter.FILTER_REJECT;
                }
                return NodeFilter.FILTER_ACCEPT;
            },
        });

        const textNodes = [];
        let cur;
        while ((cur = walker.nextNode())) {
            textNodes.push(cur);
        }

        for (const tn of textNodes) {
            if (found.length >= MAX_HIGHLIGHTS) break;
            const text = tn.nodeValue;
            regex.lastIndex = 0;
            if (!regex.test(text)) continue;
            regex.lastIndex = 0;

            const frag = document.createDocumentFragment();
            let lastIdx = 0;
            let match;
            while ((match = regex.exec(text)) !== null) {
                if (!match[0]) {
                    regex.lastIndex++;
                    continue;
                }
                if (match.index > lastIdx) {
                    frag.appendChild(document.createTextNode(text.slice(lastIdx, match.index)));
                }
                const mark = document.createElement('mark');
                mark.className = 'mlm-tb-hl';
                mark.textContent = match[0];
                frag.appendChild(mark);
                found.push(mark);
                lastIdx = match.index + match[0].length;
                if (found.length >= MAX_HIGHLIGHTS) break;
            }
            if (lastIdx < text.length) {
                frag.appendChild(document.createTextNode(text.slice(lastIdx)));
            }
            tn.parentNode?.replaceChild(frag, tn);
        }
    }

    _searchMatches = found;
    if (found.length > 0) {
        focusSearchMatch(found.length - 1);
    } else {
        updateSearchCounter();
    }
}

/* ─── Connection Profiles Sub-Row ────────────────────────────────────────────── */

function mirrorSelectOptions(src, dst) {
    if (!src || !dst) return;
    const frag = document.createDocumentFragment();
    for (const opt of src.options) {
        const clone = document.createElement('option');
        clone.value = opt.value;
        clone.textContent = opt.textContent;
        clone.disabled = opt.disabled;
        clone.selected = opt.selected;
        frag.appendChild(clone);
    }
    dst.textContent = '';
    dst.appendChild(frag);
    dst.value = src.value;
}

function disconnectConnectionObserver() {
    if (_connObserver) {
        _connObserver.disconnect();
        _connObserver = null;
    }
    if (_connMainSelect && _connMainChangeHandler) {
        _connMainSelect.removeEventListener('change', _connMainChangeHandler);
    }
    _connMainSelect = null;
    _connMainChangeHandler = null;
}

function ensureConnectionSelectBound() {
    const mainSel = document.getElementById('connection_profiles');
    if (!(mainSel instanceof HTMLSelectElement) || !_connSelectEl || !_connSelectWrapEl) {
        _connSelectWrapEl?.classList.add('is-hidden');
        return;
    }
    _connSelectWrapEl.classList.remove('is-hidden');
    if (_connMainSelect !== mainSel) {
        disconnectConnectionObserver();
        _connMainSelect = mainSel;
        _connMainChangeHandler = () => {
            if (_connSelectEl && _connMainSelect) {
                mirrorSelectOptions(_connMainSelect, _connSelectEl);
            }
        };
        mainSel.addEventListener('change', _connMainChangeHandler);
        _connObserver = new MutationObserver(_connMainChangeHandler);
        _connObserver.observe(mainSel, { childList: true, subtree: true, characterData: true });
    }
    mirrorSelectOptions(mainSel, _connSelectEl);
}

async function syncConnectionStatus() {
    if (!_connOpen || !_connStatusEl) return;
    ensureConnectionSelectBound();
    const reqId = ++_statusReqSeq;
    const ctx = getCtx();
    const onlineStatus = ctx?.onlineStatus;
    const mainApi = ctx?.mainApi || '';

    if (!onlineStatus || onlineStatus === 'no_connection') {
        _connStatusEl.classList.add('is-offline');
        _connStatusEl.textContent = '未连接 API';
        _connApiImgEl?.classList.remove('is-visible');
        return;
    }

    const apiBlock = document.getElementById('rm_api_block');
    let apiVal = mainApi;
    let modelVal = String(onlineStatus);
    const cmds = ctx?.SlashCommandParser?.commands;

    try {
        if (typeof cmds?.api?.callback === 'function') {
            const res = await cmds.api.callback({ quiet: 'true' }, '');
            if (res) apiVal = String(res);
        }
    } catch { /* ignore */ }
    try {
        if (typeof cmds?.model?.callback === 'function') {
            const res = await cmds.model.callback({ quiet: 'true' }, '');
            if (res && typeof res === 'string') modelVal = res;
        }
    } catch { /* ignore */ }

    if (reqId !== _statusReqSeq || !_connStatusEl) return;

    let apiLabel = apiVal;
    let modelLabel = modelVal;
    if (apiBlock) {
        const escApi = globalThis.CSS?.escape ? CSS.escape(apiVal) : apiVal.replace(/"/g, '\\"');
        const escModel = globalThis.CSS?.escape ? CSS.escape(modelVal) : modelVal.replace(/"/g, '\\"');
        const apiOpt = apiBlock.querySelector(`select:not(#main_api) option[value="${escApi}"]`)
            || apiBlock.querySelector(`select#main_api option[value="${escApi}"]`);
        if (apiOpt?.textContent) {
            apiLabel = apiOpt.textContent.replace(/[[(].*[\])]/, '').trim() || apiLabel;
        }
        const modelOpt = apiBlock.querySelector(`option[value="${escModel}"]`);
        if (modelOpt?.textContent) {
            modelLabel = modelOpt.textContent.trim() || modelLabel;
        }
    }

    _connStatusEl.classList.remove('is-offline');
    _connStatusEl.textContent = apiLabel ? `${apiLabel} – ${modelLabel}` : modelLabel;
    _connStatusEl.title = _connStatusEl.textContent;

    if (_connApiImgEl && apiVal) {
        const safeApi = encodeURIComponent(apiVal.toLowerCase());
        _connApiImgEl.onerror = () => _connApiImgEl?.classList.remove('is-visible');
        _connApiImgEl.onload = () => _connApiImgEl?.classList.add('is-visible');
        _connApiImgEl.src = `/img/${safeApi}.svg`;
    }
    refreshTopBarOffset();
}

function scheduleConnectionStatusSync() {
    if (!_connOpen) return;
    if (_statusTimer) clearTimeout(_statusTimer);
    _statusTimer = setTimeout(() => {
        _statusTimer = null;
        void syncConnectionStatus();
    }, 350);
}

function toggleConnectionRow(forceState) {
    const next = typeof forceState === 'boolean' ? forceState : !_connOpen;
    _connOpen = next;
    _connRowEl?.classList.toggle('is-visible', _connOpen);
    document.getElementById('mlm-tb-act-conn')?.classList.toggle('is-active', _connOpen);
    writeSavedState();
    if (_connOpen) {
        void syncConnectionStatus();
    }
    refreshTopBarOffset();
}

/* ─── Chat History Side Sheet ────────────────────────────────────────────────── */

function renderSidebarItems() {
    if (!_sbListEl) return;
    const q = String(_sbFilterEl?.value || '').trim().toLowerCase();
    const curChatId = String(getCtx()?.getCurrentChatId?.() || '');
    const list = q
        ? _cachedSidebarChats.filter(c =>
            c.name.toLowerCase().includes(q) || c.preview.toLowerCase().includes(q))
        : _cachedSidebarChats;

    _sbListEl.textContent = '';
    if (!list.length) {
        const empty = document.createElement('div');
        empty.className = 'mlm-tb-sb-empty';
        empty.textContent = q ? '没有匹配的聊天记录' : '暂无历史聊天';
        _sbListEl.appendChild(empty);
        return;
    }

    const frag = document.createDocumentFragment();
    let selectedEl = null;

    for (const item of list) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mlm-tb-sb-item' + (item.name === curChatId ? ' is-selected' : '');

        const row1 = document.createElement('div');
        row1.className = 'mlm-tb-sb-row1';
        const nameEl = document.createElement('span');
        nameEl.className = 'mlm-tb-sb-name';
        nameEl.textContent = item.name;
        nameEl.title = item.name;
        const dateEl = document.createElement('span');
        dateEl.className = 'mlm-tb-sb-date';
        dateEl.textContent = item.dateText;
        row1.append(nameEl, dateEl);

        const row2 = document.createElement('div');
        row2.className = 'mlm-tb-sb-row2';
        const prevEl = document.createElement('span');
        prevEl.className = 'mlm-tb-sb-preview';
        prevEl.textContent = item.preview || '（无预览）';
        const statsEl = document.createElement('span');
        statsEl.className = 'mlm-tb-sb-stats';
        const parts = [];
        if (item.items !== '' && item.items !== undefined && item.items !== null) parts.push(`${item.items}条`);
        if (item.size) parts.push(item.size);
        statsEl.textContent = parts.join(' · ');
        row2.append(prevEl, statsEl);

        btn.append(row1, row2);
        btn.addEventListener('click', async () => {
            if (item.name === curChatId) {
                toggleSidebar(false);
                return;
            }
            toggleSidebar(false);
            setOpen(false);
            await openChatById(item.name);
        });

        if (item.name === curChatId) selectedEl = btn;
        frag.appendChild(btn);
    }

    _sbListEl.appendChild(frag);
    if (selectedEl) {
        selectedEl.scrollIntoView({ block: 'nearest' });
    }
}

async function populateSidebar() {
    if (!_sidebarOpen || !_sbListEl) return;
    const ctx = getCtx();
    const curChatId = ctx?.getCurrentChatId?.();
    if (!curChatId) {
        _cachedSidebarChats = [];
        renderSidebarItems();
        return;
    }

    if (_sbTitleEl) {
        const group = ctx.groupId && Array.isArray(ctx.groups)
            ? ctx.groups.find(g => String(g.id) === String(ctx.groupId))
            : null;
        const charName = group?.name || ctx.characters?.[ctx.characterId]?.name || '历史聊天';
        _sbTitleEl.textContent = `历史聊天 · ${charName}`;
    }

    _sbListEl.innerHTML = '<div class="mlm-tb-sb-empty"><i class="fa-solid fa-spinner fa-spin"></i> 读取聊天列表...</div>';
    const reqId = ++_sidebarReqSeq;

    let raw = [];
    if (ctx.groupId) {
        raw = await fetchGroupChatList(ctx.groupId);
    } else if (ctx.characterId !== undefined && ctx.characterId !== null) {
        const avatar = ctx.characters?.[ctx.characterId]?.avatar;
        // Prefer full metadata with 3.5s mobile safety cutoff; fall back to lightweight simple list
        raw = (await fetchCharacterChatList(avatar, false, 3500))
            || (await fetchCharacterChatList(avatar, true, 4000))
            || [];
    }

    if (reqId !== _sidebarReqSeq || !_sidebarOpen) return;

    _cachedSidebarChats = raw
        .map(entry => {
            const name = String(entry?.file_name || entry || '').replace(/\.jsonl$/i, '');
            const tsMs = parseTimestampMs(entry?.last_mes);
            return {
                name,
                tsMs,
                dateText: formatShortDate(tsMs, entry?.last_mes),
                preview: String(entry?.mes || '').replace(/\s+/g, ' ').trim().slice(0, 120),
                items: entry?.chat_items ?? '',
                size: String(entry?.file_size || ''),
            };
        })
        .filter(x => x.name)
        .sort((a, b) => (b.tsMs - a.tsMs) || a.name.localeCompare(b.name));

    renderSidebarItems();
}

function toggleSidebar(forceState) {
    const next = typeof forceState === 'boolean' ? forceState : !_sidebarOpen;
    _sidebarOpen = next;
    _sidebarEl?.classList.toggle('is-open', _sidebarOpen);
    _sbBackdropEl?.classList.toggle('is-open', _sidebarOpen);
    document.getElementById('mlm-tb-act-sidebar')?.classList.toggle('is-active', _sidebarOpen);
    if (_sidebarOpen) {
        refreshTopBarOffset();
        void populateSidebar();
    } else if (_sbListEl) {
        _sbListEl.textContent = '';
    }
}

/* ─── Open / Close Main Panel ────────────────────────────────────────────────── */

export function setTopBarOpen(nextOpen) {
    setOpen(Boolean(nextOpen));
}

export function isTopBarOpen() {
    return _open;
}

function setOpen(next) {
    if (!_active) return;
    _open = Boolean(next);
    if (_open) {
        closeOpenNativeDrawers();
        refreshTopBarOffset();
    } else {
        toggleSidebar(false);
    }

    _panelEl?.classList.toggle('is-open', _open);
    _triggerEl?.classList.toggle('is-open', _open);
    const toggleBtn = _triggerEl?.querySelector('.mlm-topbar-toggle-btn');
    if (toggleBtn) toggleBtn.setAttribute('aria-expanded', _open ? 'true' : 'false');
    const toggleIcon = _triggerEl?.querySelector('.mlm-topbar-toggle-icon');
    if (toggleIcon) {
        toggleIcon.classList.toggle('openIcon', _open);
        toggleIcon.classList.toggle('closedIcon', !_open);
    }

    syncBodyFlags();
    writeSavedState();

    if (_open) {
        void syncChatDropdown(true);
        if (_connOpen) void syncConnectionStatus();
        requestAnimationFrame(() => refreshTopBarOffset());
    } else {
        document.documentElement.style.setProperty('--mlm-topbar-height', '0px');
    }
}

/* ─── DOM Mounting ───────────────────────────────────────────────────────────── */

function placeTriggerButton() {
    const holder = document.getElementById('top-settings-holder');
    if (!holder || !_triggerEl) return false;
    const pos = _opts.buttonPos || 'end';
    if (pos === 'start') {
        if (holder.firstElementChild !== _triggerEl) {
            holder.insertBefore(_triggerEl, holder.firstElementChild);
        }
    } else if (pos === 'before_right_nav') {
        const rightNav = document.getElementById('rightNavHolder');
        if (rightNav && rightNav.parentElement === holder) {
            if (_triggerEl.nextElementSibling !== rightNav) {
                holder.insertBefore(_triggerEl, rightNav);
            }
        } else if (holder.lastElementChild !== _triggerEl) {
            holder.appendChild(_triggerEl);
        }
    } else if (holder.lastElementChild !== _triggerEl) {
        holder.appendChild(_triggerEl);
    }
    return true;
}

function ensureDomMounted() {
    if (!document.body) return;

    if (!_triggerEl || !document.getElementById(ID_TRIGGER)) {
        document.getElementById(ID_TRIGGER)?.remove();
        const wrap = document.createElement('div');
        wrap.id = ID_TRIGGER;
        wrap.className = 'drawer mlm-topbar-trigger-drawer';

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mlm-topbar-toggle-btn';
        btn.title = '展开 / 收起聊天顶栏';
        btn.setAttribute('aria-label', '展开或收起聊天顶栏');
        btn.setAttribute('aria-expanded', 'false');
        btn.setAttribute('aria-controls', ID_PANEL);

        const ico = document.createElement('div');
        ico.className = 'drawer-icon fa-solid fa-bars-staggered fa-fw closedIcon interactable mlm-topbar-toggle-icon';
        btn.appendChild(ico);

        btn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            setOpen(!_open);
        });

        wrap.appendChild(btn);
        _triggerEl = wrap;
    }
    placeTriggerButton();

    if (!_panelEl || !document.getElementById(ID_PANEL)) {
        document.getElementById(ID_PANEL)?.remove();
        const panel = document.createElement('div');
        panel.id = ID_PANEL;
        panel.setAttribute('role', 'region');
        panel.setAttribute('aria-label', '聊天快捷顶栏');

        // Row 1: Chat selector + quick actions
        const mainRow = document.createElement('div');
        mainRow.className = 'mlm-tb-row mlm-tb-main-row';

        const selWrap = document.createElement('div');
        selWrap.className = 'mlm-tb-select-wrap';
        const chatSel = document.createElement('select');
        chatSel.id = 'mlm-topbar-chat-select';
        chatSel.title = '快速切换聊天记录';
        chatSel.addEventListener('change', async () => {
            const val = chatSel.value;
            if (val && val !== getCtx()?.getCurrentChatId?.()) {
                setOpen(false);
                await openChatById(val);
            }
        });
        selWrap.appendChild(chatSel);

        const actionsWrap = document.createElement('div');
        actionsWrap.className = 'mlm-tb-actions';
        for (const def of ACTION_DEFS) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.id = def.id;
            btn.className = 'mlm-tb-btn' + (def.danger ? ' is-danger' : '');
            btn.title = def.title;
            btn.setAttribute('aria-label', def.title);
            const i = document.createElement('i');
            i.className = def.icon;
            btn.appendChild(i);
            btn.addEventListener('click', (ev) => {
                ev.stopPropagation();
                if (btn.classList.contains('is-disabled')) return;
                void def.onClick();
            });
            actionsWrap.appendChild(btn);
        }

        mainRow.append(selWrap, actionsWrap);

        // Row 2: Inline chat search with match count & navigation
        const searchRow = document.createElement('div');
        searchRow.id = 'mlm-topbar-search-row';
        searchRow.className = 'mlm-tb-row';

        const searchBox = document.createElement('div');
        searchBox.className = 'mlm-tb-search-box';
        const searchIco = document.createElement('i');
        searchIco.className = 'fa-solid fa-magnifying-glass mlm-tb-search-ico';
        const searchInp = document.createElement('input');
        searchInp.id = 'mlm-topbar-search-input';
        searchInp.type = 'search';
        searchInp.placeholder = '在已加载楼层中高亮搜索...';
        searchInp.autocomplete = 'off';
        const searchCount = document.createElement('span');
        searchCount.id = 'mlm-topbar-search-count';
        searchBox.append(searchIco, searchInp, searchCount);

        const prevBtn = document.createElement('button');
        prevBtn.type = 'button';
        prevBtn.className = 'mlm-tb-btn mlm-tb-mini-btn';
        prevBtn.title = '上一处匹配';
        prevBtn.innerHTML = '<i class="fa-solid fa-chevron-up"></i>';
        prevBtn.addEventListener('click', () => focusSearchMatch(_searchIndex - 1));

        const nextBtn = document.createElement('button');
        nextBtn.type = 'button';
        nextBtn.className = 'mlm-tb-btn mlm-tb-mini-btn';
        nextBtn.title = '下一处匹配';
        nextBtn.innerHTML = '<i class="fa-solid fa-chevron-down"></i>';
        nextBtn.addEventListener('click', () => focusSearchMatch(_searchIndex + 1));

        const clearBtn = document.createElement('button');
        clearBtn.type = 'button';
        clearBtn.className = 'mlm-tb-btn mlm-tb-mini-btn';
        clearBtn.title = '清除搜索高亮';
        clearBtn.innerHTML = '<i class="fa-solid fa-eraser"></i>';
        clearBtn.addEventListener('click', () => {
            searchInp.value = '';
            clearSearchHighlights();
        });

        searchInp.addEventListener('input', () => {
            if (_searchTimer) clearTimeout(_searchTimer);
            const val = searchInp.value;
            _searchTimer = setTimeout(() => {
                _searchTimer = null;
                runChatSearch(val);
            }, 260);
        });
        searchInp.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter') {
                ev.preventDefault();
                if (_searchMatches.length === 0) {
                    runChatSearch(searchInp.value);
                } else {
                    focusSearchMatch(ev.shiftKey ? _searchIndex - 1 : _searchIndex + 1);
                }
            }
        });

        searchRow.append(searchBox, prevBtn, nextBtn, clearBtn);

        // Row 3: Connection Profiles collapsible bar
        const connRow = document.createElement('div');
        connRow.id = 'mlm-topbar-conn-row';
        connRow.className = 'mlm-tb-row';

        const connSelWrap = document.createElement('div');
        connSelWrap.className = 'mlm-tb-conn-select-wrap';
        const netIco = document.createElement('i');
        netIco.className = 'fa-solid fa-network-wired mlm-tb-conn-ico';
        const connSel = document.createElement('select');
        connSel.id = 'mlm-topbar-conn-select';
        connSel.title = '切换连接配置';
        connSel.addEventListener('change', () => {
            const mainSel = document.getElementById('connection_profiles');
            if (mainSel instanceof HTMLSelectElement) {
                mainSel.value = connSel.value;
                mainSel.dispatchEvent(new Event('change', { bubbles: true }));
            }
        });
        connSelWrap.append(netIco, connSel);

        const connStatusWrap = document.createElement('div');
        connStatusWrap.className = 'mlm-tb-conn-status-wrap';
        const connStatus = document.createElement('span');
        connStatus.id = 'mlm-topbar-conn-status';
        connStatus.textContent = '读取连接状态...';
        const connImg = document.createElement('img');
        connImg.id = 'mlm-topbar-conn-api-img';
        connImg.alt = '';
        connStatusWrap.append(connStatus, connImg);

        connRow.append(connSelWrap, connStatusWrap);

        panel.append(mainRow, searchRow, connRow);
        document.body.appendChild(panel);

        _panelEl = panel;
        _chatSelectEl = chatSel;
        _searchRowEl = searchRow;
        _searchInputEl = searchInp;
        _searchCountEl = searchCount;
        _connRowEl = connRow;
        _connSelectWrapEl = connSelWrap;
        _connSelectEl = connSel;
        _connStatusEl = connStatus;
        _connApiImgEl = connImg;
    }

    if (!_sbBackdropEl || !document.getElementById(ID_SB_BACKDROP)) {
        document.getElementById(ID_SB_BACKDROP)?.remove();
        const bd = document.createElement('div');
        bd.id = ID_SB_BACKDROP;
        bd.addEventListener('click', () => toggleSidebar(false));
        document.body.appendChild(bd);
        _sbBackdropEl = bd;
    }

    if (!_sidebarEl || !document.getElementById(ID_SIDEBAR)) {
        document.getElementById(ID_SIDEBAR)?.remove();
        const sb = document.createElement('aside');
        sb.id = ID_SIDEBAR;
        sb.setAttribute('aria-label', '历史聊天列表');

        const head = document.createElement('div');
        head.className = 'mlm-tb-sb-head';
        const title = document.createElement('span');
        title.className = 'mlm-tb-sb-title';
        title.textContent = '历史聊天';
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'mlm-tb-btn mlm-tb-mini-btn';
        closeBtn.title = '关闭侧栏';
        closeBtn.innerHTML = '<i class="fa-solid fa-xmark"></i>';
        closeBtn.addEventListener('click', () => toggleSidebar(false));
        head.append(title, closeBtn);

        const filterInp = document.createElement('input');
        filterInp.id = 'mlm-topbar-sb-filter';
        filterInp.type = 'search';
        filterInp.placeholder = '筛选聊天名或末尾消息...';
        filterInp.autocomplete = 'off';
        filterInp.addEventListener('input', () => renderSidebarItems());

        const list = document.createElement('div');
        list.id = 'mlm-topbar-sb-list';

        sb.append(head, filterInp, list);
        document.body.appendChild(sb);

        _sidebarEl = sb;
        _sbTitleEl = title;
        _sbFilterEl = filterInp;
        _sbListEl = list;
    }

    _searchRowEl?.classList.toggle('is-hidden', !_opts.showSearch);
}

/* ─── Global Listeners ───────────────────────────────────────────────────────── */

function bindListeners() {
    if (_boundEvents.length === 0) {
        const ctx = getCtx();
        const es = ctx?.eventSource;
        const et = ctx?.event_types || ctx?.eventTypes;
        if (es && et) {
            const onChatEvent = () => {
                if (!_active) return;
                clearSearchHighlights();
                if (_searchInputEl) _searchInputEl.value = '';
                if (!_open && !_sidebarOpen) return;
                if (_chatRefreshTimer) clearTimeout(_chatRefreshTimer);
                _chatRefreshTimer = setTimeout(() => {
                    _chatRefreshTimer = null;
                    if (_open) void syncChatDropdown(true);
                    if (_sidebarOpen) void populateSidebar();
                }, 180);
            };
            for (const name of [et.CHAT_CHANGED, et.CHAT_DELETED, et.GROUP_CHAT_DELETED].filter(Boolean)) {
                es.on(name, onChatEvent);
                _boundEvents.push({ es, name, fn: onChatEvent });
            }
            if (et.ONLINE_STATUS_CHANGED) {
                es.on(et.ONLINE_STATUS_CHANGED, scheduleConnectionStatusSync);
                _boundEvents.push({ es, name: et.ONLINE_STATUS_CHANGED, fn: scheduleConnectionStatusSync });
            }
        }
    }

    const holder = document.getElementById('top-settings-holder');
    if (holder && !_holderClickHandler) {
        _holderClickHandler = (ev) => {
            if (!_open) return;
            const target = ev.target;
            if (!(target instanceof Element)) return;
            if (target.closest(`#${ID_TRIGGER}`)) return;
            if (target.closest('.drawer-toggle')) {
                setOpen(false);
            }
        };
        holder.addEventListener('click', _holderClickHandler, true);
    }

    if (!_docPointerHandler) {
        _docPointerHandler = (ev) => {
            if (!_open || !_opts.autoCloseOutside || _sidebarOpen) return;
            const target = ev.target;
            if (!(target instanceof Element)) return;
            if (target.closest(`#${ID_PANEL}`) || target.closest(`#${ID_TRIGGER}`) || target.closest(`#${ID_SIDEBAR}`)) {
                return;
            }
            // Keep open while user is actively inspecting search highlights
            if (_searchInputEl && (document.activeElement === _searchInputEl || _searchInputEl.value.trim().length > 0)) {
                return;
            }
            setOpen(false);
        };
        document.addEventListener('pointerdown', _docPointerHandler, { passive: true });
    }

    if (!_docKeyHandler) {
        _docKeyHandler = (ev) => {
            if (ev.key !== 'Escape') return;
            if (_sidebarOpen) {
                toggleSidebar(false);
            } else if (_open) {
                setOpen(false);
            }
        };
        document.addEventListener('keydown', _docKeyHandler);
    }

    if (_apiBlockListeners.length === 0) {
        const apiBlock = document.getElementById('rm_api_block');
        if (apiBlock) {
            apiBlock.querySelectorAll('select').forEach(sel => {
                sel.addEventListener('change', scheduleConnectionStatusSync);
                _apiBlockListeners.push(sel);
            });
        }
    }
}

function unbindListeners() {
    for (const { es, name, fn } of _boundEvents) {
        try {
            es.removeListener?.(name, fn);
            es.off?.(name, fn);
        } catch { /* ignore */ }
    }
    _boundEvents = [];

    if (_holderClickHandler) {
        document.getElementById('top-settings-holder')?.removeEventListener('click', _holderClickHandler, true);
        _holderClickHandler = null;
    }
    if (_docPointerHandler) {
        document.removeEventListener('pointerdown', _docPointerHandler);
        _docPointerHandler = null;
    }
    if (_docKeyHandler) {
        document.removeEventListener('keydown', _docKeyHandler);
        _docKeyHandler = null;
    }
    for (const sel of _apiBlockListeners) {
        sel.removeEventListener('change', scheduleConnectionStatusSync);
    }
    _apiBlockListeners = [];
    disconnectConnectionObserver();
}

export function activateTopBar(options = {}) {
    _opts = {
        buttonPos: options.buttonPos || 'end',
        mode: options.mode === 'push' ? 'push' : 'overlay',
        showSearch: options.showSearch !== false,
        rememberOpen: Boolean(options.rememberOpen),
        autoCloseOutside: options.autoCloseOutside !== false,
        hideLegacy: options.hideLegacy !== false,
    };

    const wasActive = _active;
    _active = true;
    ensureDomMounted();
    bindListeners();

    if (!_stateRestored) {
        _stateRestored = true;
        const saved = readSavedState();
        _connOpen = Boolean(saved.connOpen);
        _connRowEl?.classList.toggle('is-visible', _connOpen);
        document.getElementById('mlm-tb-act-conn')?.classList.toggle('is-active', _connOpen);
        if (_opts.rememberOpen && saved.open) {
            setOpen(true);
        }
    }

    if (!_opts.showSearch && _searchMatches.length > 0) {
        clearSearchHighlights();
    }

    syncBodyFlags();
    refreshTopBarOffset();
    if (!wasActive) {
        log(MODULE, 'Activated fused on-demand Chat Top Info Bar', _opts);
    }
}

export function deactivateTopBar() {
    if (!_active && !_triggerEl && !_panelEl) return;
    _active = false;
    _open = false;
    _sidebarOpen = false;
    _stateRestored = false;

    if (_searchTimer) { clearTimeout(_searchTimer); _searchTimer = null; }
    if (_statusTimer) { clearTimeout(_statusTimer); _statusTimer = null; }
    if (_chatRefreshTimer) { clearTimeout(_chatRefreshTimer); _chatRefreshTimer = null; }

    clearSearchHighlights();
    unbindListeners();

    _triggerEl?.remove();
    _panelEl?.remove();
    _sidebarEl?.remove();
    _sbBackdropEl?.remove();

    _triggerEl = null;
    _panelEl = null;
    _chatSelectEl = null;
    _searchRowEl = null;
    _searchInputEl = null;
    _searchCountEl = null;
    _connRowEl = null;
    _connSelectWrapEl = null;
    _connSelectEl = null;
    _connStatusEl = null;
    _connApiImgEl = null;
    _sidebarEl = null;
    _sbBackdropEl = null;
    _sbFilterEl = null;
    _sbListEl = null;
    _sbTitleEl = null;
    _cachedSidebarChats = [];

    if (document.body) {
        document.body.classList.remove('mlm-topbar-enabled', 'mlm-topbar-push', 'mlm-topbar-open', 'mlm-topbar-hide-legacy');
    }
    document.documentElement.style.removeProperty('--mlm-topbar-height');
    log(MODULE, 'Deactivated fused Chat Top Info Bar');
}
