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

import { log } from './logger.js';
import { openFloorNavigator } from './floor-navigator.js';
import { openChatManager, closeChatManager, configureNativeChatManagerHook } from './chat-manager.js';

const MODULE       = 'top-bar';
const STATE_LS_KEY = 'mlm_topbar_panel_state_v1';

const ID_TRIGGER     = 'mlm-topbar-trigger';
const ID_PANEL       = 'mlm-topbar-panel';
const LONG_PRESS_MS  = 430;
const MOVE_CANCEL_PX = 10;

const GROOVE_RING_SVG = `
<svg class="mlm-topbar-ring-svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <circle cx="12" cy="12" r="9.2" fill="none" stroke="currentColor" stroke-width="2.45" />
    <path d="M 12 6.2 A 5.8 5.8 0 0 1 17.8 12" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" opacity="0.74" />
    <path d="M 12 17.8 A 5.8 5.8 0 0 1 6.2 12" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" opacity="0.74" />
    <circle cx="12" cy="12" r="2.35" fill="none" stroke="currentColor" stroke-width="1.7" />
</svg>`.trim();

let _active = false;
let _open = false;
let _connOpen = false;

let _opts = {
    buttonPos: 'end',               // 'end' | 'before_right_nav' | 'start'
    mode: 'overlay',                // 'overlay' | 'push'
    tapMode: 'topbar_then_floor',   // 'topbar_then_floor' | 'floor_then_topbar' | 'topbar_only' | 'floor_only'
    showSearch: true,
    rememberOpen: false,
    autoCloseOutside: true,
    hideLegacy: true,
    upgradeNativeChatManager: true,
};

let _triggerEl = null;
let _panelEl = null;
let _chatTriggerBtnEl = null;
let _chatTriggerNameEl = null;
let _chatTriggerMetaEl = null;
let _searchRowEl = null;
let _searchInputEl = null;
let _searchCountEl = null;
let _connRowEl = null;
let _connSelectWrapEl = null;
let _connSelectEl = null;
let _connStatusEl = null;
let _connApiImgEl = null;

let _pressTimer = null;
let _downX = 0;
let _downY = 0;
let _downTime = 0;
let _movedTooFar = false;
let _longPressFired = false;
let _handledShortTap = false;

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
        id: 'mlm-tb-act-floor',
        icon: 'fa-solid fa-layer-group',
        title: '楼层预览与快速跳转（MLM 楼层面板）',
        allowTemp: true,
        accent: true,
        onClick: () => {
            setOpen(false);
            openFloorNavigator(-1);
        },
    },
    {
        id: 'mlm-tb-act-manager',
        icon: 'fa-solid fa-clock-rotate-left',
        title: '全部近期聊天与记录管理',
        allowTemp: true,
        onClick: () => {
            setOpen(false);
            openChatManager({ tab: 'recent', onChatSwitched: () => syncChatSummaryBar() });
        },
    },
    {
        id: 'mlm-tb-act-conn',
        icon: 'fa-solid fa-plug',
        title: '连接配置 (Connection Profiles)',
        allowTemp: true,
        onClick: () => toggleConnectionRow(),
    },
    {
        id: 'mlm-tb-act-new',
        icon: 'fa-solid fa-comment-medical',
        title: '新建聊天',
        allowTemp: true,
        onClick: () => {
            setOpen(false);
            clickVisibleOption('option_start_new_chat', '/newchat');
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
    for (const def of ACTION_DEFS) {
        const btn = document.getElementById(def.id);
        if (!btn) continue;
        btn.style.display = '';
        btn.classList.toggle('is-disabled', !isInChat && !def.allowTemp);
    }
}

function syncChatSummaryBar() {
    const ctx = getCtx();
    const curName = String(ctx?.getCurrentChatId?.() || '').replace(/\.jsonl$/i, '').trim();
    const isInChat = Boolean(curName);
    const totalFloors = Array.isArray(ctx?.chat) ? ctx.chat.length : 0;
    updateActionDisabledStates(isInChat);

    if (_chatTriggerNameEl) {
        _chatTriggerNameEl.textContent = curName || '未选择聊天 · 点此管理历史对话';
        _chatTriggerNameEl.title = curName || '打开聊天记录管理面板';
    }
    if (_chatTriggerMetaEl) {
        if (isInChat && totalFloors > 0) {
            _chatTriggerMetaEl.textContent = `${totalFloors} 层`;
            _chatTriggerMetaEl.style.display = '';
        } else if (isInChat) {
            _chatTriggerMetaEl.textContent = '管理';
            _chatTriggerMetaEl.style.display = '';
        } else {
            _chatTriggerMetaEl.textContent = '近期';
            _chatTriggerMetaEl.style.display = '';
        }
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

/* ─── Top-Bar Ring Button Gestures (Short-Tap & Long-Press) ──────────────────── */

function clearTriggerPressTimer() {
    if (_pressTimer) {
        clearTimeout(_pressTimer);
        _pressTimer = null;
    }
}

function getTriggerGestureSpec() {
    const mode = _opts.tapMode || 'topbar_then_floor';
    if (mode === 'floor_then_topbar') {
        return {
            primary: () => { setOpen(false); openFloorNavigator(-1); },
            secondary: () => setOpen(!_open),
            title: '短按打开楼层预览面板，长按展开聊天顶栏',
        };
    }
    if (mode === 'floor_only') {
        return {
            primary: () => { setOpen(false); openFloorNavigator(-1); },
            secondary: null,
            title: '打开楼层预览与快速跳转面板',
        };
    }
    if (mode === 'topbar_only') {
        return {
            primary: () => setOpen(!_open),
            secondary: null,
            title: '展开 / 收起聊天顶栏',
        };
    }
    return {
        primary: () => setOpen(!_open),
        secondary: () => { setOpen(false); openFloorNavigator(-1); },
        title: '短按展开聊天顶栏，长按直开楼层预览面板',
    };
}

function syncTriggerTitle() {
    const btn = _triggerEl?.querySelector?.('.mlm-topbar-toggle-btn');
    if (!btn) return;
    const spec = getTriggerGestureSpec();
    btn.title = spec.title;
    btn.setAttribute('aria-label', spec.title);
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
        syncChatSummaryBar();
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
        btn.setAttribute('aria-expanded', 'false');
        btn.setAttribute('aria-controls', ID_PANEL);

        const ico = document.createElement('div');
        ico.className = 'drawer-icon fa-fw closedIcon interactable mlm-topbar-toggle-icon';
        ico.innerHTML = GROOVE_RING_SVG;
        btn.appendChild(ico);

        btn.addEventListener('pointerdown', (ev) => {
            if (ev.button && ev.button !== 0) return;
            clearTriggerPressTimer();
            _downX = Number(ev.clientX || 0);
            _downY = Number(ev.clientY || 0);
            _downTime = Date.now();
            _movedTooFar = false;
            _longPressFired = false;
            _handledShortTap = false;

            const spec = getTriggerGestureSpec();
            if (typeof spec.secondary === 'function') {
                _pressTimer = setTimeout(() => {
                    _pressTimer = null;
                    if (_movedTooFar) return;
                    _longPressFired = true;
                    spec.secondary();
                }, LONG_PRESS_MS);
            }
        });
        btn.addEventListener('pointermove', (ev) => {
            if (!_pressTimer) return;
            if (Math.hypot(Number(ev.clientX || 0) - _downX, Number(ev.clientY || 0) - _downY) > MOVE_CANCEL_PX) {
                _movedTooFar = true;
                clearTriggerPressTimer();
            }
        });
        const onPointerEnd = (ev) => {
            const hadDown = _downTime > 0;
            const elapsed = hadDown ? Date.now() - _downTime : 0;
            clearTriggerPressTimer();
            _downTime = 0;
            if (!hadDown || ev.type === 'pointercancel' || _longPressFired || _movedTooFar) return;
            if (elapsed < LONG_PRESS_MS) {
                _handledShortTap = true;
                getTriggerGestureSpec().primary();
            }
        };
        btn.addEventListener('pointerup', onPointerEnd);
        btn.addEventListener('pointercancel', onPointerEnd);
        btn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            if (_longPressFired) { _longPressFired = false; _handledShortTap = false; return; }
            if (_handledShortTap) { _handledShortTap = false; return; }
            if (_movedTooFar) { _movedTooFar = false; return; }
            getTriggerGestureSpec().primary();
        });
        btn.addEventListener('contextmenu', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
        });

        wrap.appendChild(btn);
        _triggerEl = wrap;
    }
    syncTriggerTitle();
    placeTriggerButton();

    if (!_panelEl || !document.getElementById(ID_PANEL)) {
        document.getElementById(ID_PANEL)?.remove();
        const panel = document.createElement('div');
        panel.id = ID_PANEL;
        panel.setAttribute('role', 'region');
        panel.setAttribute('aria-label', '聊天快捷顶栏');

        // Row 1: Upgraded Chat Manager Trigger Capsule + Quick Actions
        const mainRow = document.createElement('div');
        mainRow.className = 'mlm-tb-row mlm-tb-main-row';

        const selWrap = document.createElement('div');
        selWrap.className = 'mlm-tb-select-wrap';
        const chatBtn = document.createElement('button');
        chatBtn.type = 'button';
        chatBtn.id = 'mlm-topbar-chat-trigger';
        chatBtn.title = '打开聊天记录管理面板（切换 / 重命名 / 导入导出 / 全部近期）';

        const chatIco = document.createElement('i');
        chatIco.className = 'fa-solid fa-folder-open mlm-tb-chat-ico';
        const chatName = document.createElement('span');
        chatName.className = 'mlm-tb-chat-name';
        chatName.textContent = '未选择聊天';
        const chatMeta = document.createElement('span');
        chatMeta.className = 'mlm-tb-chat-meta';
        chatMeta.textContent = '管理';
        const chatChev = document.createElement('i');
        chatChev.className = 'fa-solid fa-chevron-right mlm-tb-chat-chev';

        chatBtn.append(chatIco, chatName, chatMeta, chatChev);
        chatBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            setOpen(false);
            const ctx = getCtx();
            const hasScope = Boolean(ctx?.groupId || (ctx?.characterId !== undefined && ctx?.characterId !== null));
            openChatManager({
                tab: hasScope ? 'current' : 'recent',
                onChatSwitched: () => syncChatSummaryBar(),
            });
        });
        selWrap.appendChild(chatBtn);

        const actionsWrap = document.createElement('div');
        actionsWrap.className = 'mlm-tb-actions';
        for (const def of ACTION_DEFS) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.id = def.id;
            btn.className = 'mlm-tb-btn' + (def.danger ? ' is-danger' : '') + (def.accent ? ' is-accent' : '');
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

        // Row 2: Inline chat search with match count, navigation & handoff to full Floor Navigator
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

        const floorSearchBtn = document.createElement('button');
        floorSearchBtn.type = 'button';
        floorSearchBtn.id = 'mlm-tb-search-floor-btn';
        floorSearchBtn.className = 'mlm-tb-btn mlm-tb-mini-btn is-accent';
        floorSearchBtn.title = '转到全量楼层面板搜索（包含未加载历史）';
        floorSearchBtn.innerHTML = '<i class="fa-solid fa-layer-group"></i>';
        floorSearchBtn.addEventListener('click', () => {
            const q = String(searchInp.value || '').trim();
            setOpen(false);
            openFloorNavigator(-1, q ? { initialQuery: q } : {});
        });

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

        searchRow.append(searchBox, prevBtn, nextBtn, floorSearchBtn, clearBtn);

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
        _chatTriggerBtnEl = chatBtn;
        _chatTriggerNameEl = chatName;
        _chatTriggerMetaEl = chatMeta;
        _searchRowEl = searchRow;
        _searchInputEl = searchInp;
        _searchCountEl = searchCount;
        _connRowEl = connRow;
        _connSelectWrapEl = connSelWrap;
        _connSelectEl = connSel;
        _connStatusEl = connStatus;
        _connApiImgEl = connImg;
    }

    _searchRowEl?.classList.toggle('is-hidden', !_opts.showSearch);
    syncChatSummaryBar();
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
                if (_chatRefreshTimer) clearTimeout(_chatRefreshTimer);
                _chatRefreshTimer = setTimeout(() => {
                    _chatRefreshTimer = null;
                    syncChatSummaryBar();
                }, 150);
            };
            for (const name of [et.CHAT_CHANGED, et.CHAT_DELETED, et.GROUP_CHAT_DELETED, et.MESSAGE_RECEIVED, et.MESSAGE_SENT, et.MESSAGE_DELETED].filter(Boolean)) {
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
            if (!_open || !_opts.autoCloseOutside) return;
            const target = ev.target;
            if (!(target instanceof Element)) return;
            if (target.closest(`#${ID_PANEL}`) || target.closest(`#${ID_TRIGGER}`) || target.closest('#mlm-chat-mgr-panel')) {
                return;
            }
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
            if (_open) {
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
        tapMode: options.tapMode || 'topbar_then_floor',
        showSearch: options.showSearch !== false,
        rememberOpen: Boolean(options.rememberOpen),
        autoCloseOutside: options.autoCloseOutside !== false,
        hideLegacy: options.hideLegacy !== false,
        upgradeNativeChatManager: options.upgradeNativeChatManager !== false,
    };

    const wasActive = _active;
    _active = true;
    ensureDomMounted();
    bindListeners();
    configureNativeChatManagerHook(_opts.upgradeNativeChatManager, () => syncChatSummaryBar());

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
        log(MODULE, 'Activated fused on-demand Chat Top Info Bar (Groove ring + Upgraded Chat Manager)', _opts);
    }
}

export function deactivateTopBar() {
    if (!_active && !_triggerEl && !_panelEl) return;
    _active = false;
    _open = false;
    _stateRestored = false;

    clearTriggerPressTimer();
    if (_searchTimer) { clearTimeout(_searchTimer); _searchTimer = null; }
    if (_statusTimer) { clearTimeout(_statusTimer); _statusTimer = null; }
    if (_chatRefreshTimer) { clearTimeout(_chatRefreshTimer); _chatRefreshTimer = null; }

    clearSearchHighlights();
    unbindListeners();
    configureNativeChatManagerHook(false);
    closeChatManager();

    _triggerEl?.remove();
    _panelEl?.remove();

    _triggerEl = null;
    _panelEl = null;
    _chatTriggerBtnEl = null;
    _chatTriggerNameEl = null;
    _chatTriggerMetaEl = null;
    _searchRowEl = null;
    _searchInputEl = null;
    _searchCountEl = null;
    _connRowEl = null;
    _connSelectWrapEl = null;
    _connSelectEl = null;
    _connStatusEl = null;
    _connApiImgEl = null;

    if (document.body) {
        document.body.classList.remove('mlm-topbar-enabled', 'mlm-topbar-push', 'mlm-topbar-open', 'mlm-topbar-hide-legacy');
    }
    document.documentElement.style.removeProperty('--mlm-topbar-height');
    log(MODULE, 'Deactivated fused Chat Top Info Bar');
}
