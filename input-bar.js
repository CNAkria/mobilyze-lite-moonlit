/**
 * @file mobilyze-lite-moonlit/input-bar.js
 * @description Runtime controller for Module 10 (#send_form enhancement suite):
 *              1. Zero-JSON custom #send_textarea placeholder (connected & disconnected + macros).
 *              2. Direction A: Single ☰ (#options_button) dark-glass dual-zone tile menu fusing
 *                 Wand (#extensionsMenu) + Session Options (#options) with low-frequency item filtering.
 *              3. Direction D: Smart #rightSendForm state machine (empty -> Continue + swipe/peek
 *                 Impersonate, typing -> full-width Send, generating -> anti-mistouch pulsing Stop).
 */

'use strict';

import { log } from './logger.js';
import { openFloorNavigator } from './floor-navigator.js';
import { openStoryDriverDrawer, isStoryDriverActive } from './story-driver.js';

const MODULE          = 'input-bar';
const MENU_ID         = 'mlm-unified-menu';
const PEEK_BTN_ID     = 'mlm-imp-peek-btn';
const FX_LAYER_ID     = 'mlm-sendform-fx-layer';
const NATIVE_HIDE_CLS = 'mlm-native-opt-hidden';

export const DEFAULT_HIDDEN_OPTION_IDS = Object.freeze([
    'option_toggle_CFG',
    'option_toggle_logprobs',
    'option_convert_to_group',
]);

const KNOWN_SESSION_OPTION_DEFS = Object.freeze([
    { key: '__mlm_floor_nav__',       label: '楼层预览直跳' },
    { key: '__mlm_story_driver__',    label: '剧情推进队列' },
    { key: 'option_toggle_AN',        label: '作者注释' },
    { key: 'option_toggle_CFG',       label: 'CFG 比例' },
    { key: 'option_toggle_logprobs',  label: '词符概率' },
    { key: 'option_back_to_main',     label: '返回到父级聊天' },
    { key: 'option_new_bookmark',     label: '保存检查点' },
    { key: 'option_convert_to_group', label: '转换为群聊' },
    { key: 'option_start_new_chat',   label: '开始新聊天' },
    { key: 'option_close_chat',       label: '关闭聊天' },
    { key: 'option_select_chat',      label: '管理聊天文件' },
    { key: 'option_delete_mes',       label: '删除消息' },
    { key: 'option_search_chat',      label: '当前聊天工具' },
    { key: 'option_regenerate',       label: '重新生成' },
    { key: 'option_impersonate',      label: 'AI 帮答' },
    { key: 'option_continue',         label: '继续' },
]);

let _active = false;
let _opts = {
    placeholderEnabled: false,
    placeholderText: '输入想发送的消息，或输入 /? 获取帮助',
    noConnText: '未连接到 API',
    modelCustomName: 'Gemini 4 Carbon',
    fuseWandEnabled: true,
    hideLowFreqOptions: true,
    hiddenOptionIds: [...DEFAULT_HIDDEN_OPTION_IDS],
    rightToolbarMode: 'smart',
};

let _isGenerating      = false;
let _menuTab           = 'all'; // 'all' | 'wand' | 'opts'
let _showHiddenInPopup = false;
let _origPlaceholder   = null;
let _origConnText      = null;
let _origNoConnText    = null;
let _origDataI18n      = null;

let _taAttrObserver    = null;
let _quickBtnObserver  = null;
let _boundHostEvents   = [];
let _domListeners      = [];
let _touchStartX       = 0;

function resolveMacros(template) {
    const ctx = globalThis.SillyTavern?.getContext?.();
    const charName = String(ctx?.name2 || '角色').trim();
    const userName = String(ctx?.name1 || '你').trim();
    const modelName = String(_opts.modelCustomName || '').trim() || 'AI';
    return String(template ?? '')
        .replace(/\{\{\s*char\s*\}\}/gi, charName)
        .replace(/\{\{\s*user\s*\}\}/gi, userName)
        .replace(/\{\{\s*model\s*\}\}/gi, modelName);
}

/* ─── 1. Custom Placeholder Sync (No locales/zh-cn.json Edit Required) ───────── */

let _isApplyingPlaceholder = false;

function syncPlaceholder() {
    const ta = document.getElementById('send_textarea');
    if (!ta) return;

    if (_origPlaceholder === null) {
        _origPlaceholder = ta.getAttribute('placeholder') ?? '';
        _origConnText    = ta.getAttribute('connected_text') ?? '';
        _origNoConnText  = ta.getAttribute('no_connection_text') ?? '';
        _origDataI18n    = ta.getAttribute('data-i18n');
    }

    if (!_active || !_opts.placeholderEnabled) {
        restorePlaceholder();
        return;
    }

    const sendForm = document.getElementById('send_form');
    const isNoConn = sendForm?.classList?.contains('no-connection') && !_opts.forceConnectedPlaceholder;
    const connResolved = resolveMacros(_opts.placeholderText || '输入想发送的消息...');
    const noConnResolved = resolveMacros(_opts.noConnText || connResolved);
    const desired = isNoConn && _opts.noConnText ? noConnResolved : connResolved;

    _isApplyingPlaceholder = true;
    try {
        // Set empty string instead of removeAttribute('data-i18n'): Luker i18n.js MutationObserver
        // calls splitI18nKeys(el.getAttribute('data-i18n')) on data-i18n removal and throws on null.
        if (ta.hasAttribute('data-i18n') && ta.getAttribute('data-i18n') !== '') {
            ta.setAttribute('data-i18n', '');
        }
        if (ta.getAttribute('connected_text') !== connResolved) ta.setAttribute('connected_text', connResolved);
        if (ta.getAttribute('no_connection_text') !== noConnResolved) ta.setAttribute('no_connection_text', noConnResolved);
        if (ta.getAttribute('placeholder') !== desired) ta.setAttribute('placeholder', desired);
    } finally {
        _isApplyingPlaceholder = false;
    }
}

function restorePlaceholder() {
    const ta = document.getElementById('send_textarea');
    if (!ta || _origPlaceholder === null) return;
    _isApplyingPlaceholder = true;
    try {
        if (_origDataI18n !== null) ta.setAttribute('data-i18n', _origDataI18n);
        if (_origConnText !== null) ta.setAttribute('connected_text', _origConnText);
        if (_origNoConnText !== null) ta.setAttribute('no_connection_text', _origNoConnText);
        ta.setAttribute('placeholder', _origConnText || _origPlaceholder);
    } finally {
        _isApplyingPlaceholder = false;
    }
}

function ensureTextareaAttrObserver() {
    if (_taAttrObserver) return;
    const ta = document.getElementById('send_textarea');
    if (!ta) return;
    _taAttrObserver = new MutationObserver(() => {
        if (_isApplyingPlaceholder || !_active || !_opts.placeholderEnabled) return;
        syncPlaceholder();
    });
    _taAttrObserver.observe(ta, {
        attributes: true,
        attributeFilter: ['placeholder', 'connected_text', 'no_connection_text'],
    });
}

/* ─── 2. Direction D: Right Toolbar Smart State Sync & Native Hat/Continue Detection ─── */

function isNativeBtnEnabled(id, powerUserKey) {
    const el = document.getElementById(id);
    if (!el) return false;
    if (el.classList.contains('displayNone')) return false;
    if (el.style && el.style.display === 'none') return false;
    const pu = globalThis.SillyTavern?.getContext?.()?.powerUserSettings;
    if (pu && typeof pu[powerUserKey] === 'boolean' && pu[powerUserKey] === false) {
        return false;
    }
    return true;
}

function ensureQuickBtnObserver() {
    if (_quickBtnObserver) return;
    const impEl = document.getElementById('mes_impersonate');
    const contEl = document.getElementById('mes_continue');
    if (!impEl && !contEl) return;
    _quickBtnObserver = new MutationObserver(() => {
        if (!_active) return;
        syncRightToolbarState();
    });
    if (impEl) _quickBtnObserver.observe(impEl, { attributes: true, attributeFilter: ['style', 'class'] });
    if (contEl) _quickBtnObserver.observe(contEl, { attributes: true, attributeFilter: ['style', 'class'] });
}

function ensureImpPeekButton(hasImpersonate) {
    const rightForm = document.getElementById('rightSendForm');
    if (!rightForm) return;
    let btn = document.getElementById(PEEK_BTN_ID);
    if (!_active || _opts.rightToolbarMode !== 'smart' || !hasImpersonate) {
        if (btn) btn.remove();
        document.body?.classList?.remove('mlm-imp-peek-open');
        return;
    }
    if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.id = PEEK_BTN_ID;
        btn.className = 'mlm-imp-peek-btn';
        btn.title = '展开 / 收起代写扮演按钮';
        btn.textContent = '‹';
        btn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            const open = document.body.classList.toggle('mlm-imp-peek-open');
            btn.textContent = open ? '›' : '‹';
        });
        rightForm.insertBefore(btn, rightForm.firstChild);
    }
}

export function syncRightToolbarState() {
    if (!document.body) return;
    const hasImp = isNativeBtnEnabled('mes_impersonate', 'quick_impersonate');
    const hasCont = isNativeBtnEnabled('mes_continue', 'quick_continue');

    if (!_active || !_opts.rightToolbarMode || _opts.rightToolbarMode === 'native') {
        delete document.body.dataset.mlmRightMode;
        delete document.body.dataset.mlmInputState;
        delete document.body.dataset.mlmHasImp;
        delete document.body.dataset.mlmHasContinue;
        document.body.dataset.mlmGenerating = (_active && _isGenerating) ? 'true' : 'false';
        document.body.classList.remove('mlm-imp-peek-open');
        ensureImpPeekButton(false);
        return;
    }

    document.body.dataset.mlmRightMode = _opts.rightToolbarMode;
    document.body.dataset.mlmHasImp = hasImp ? 'true' : 'false';
    document.body.dataset.mlmHasContinue = hasCont ? 'true' : 'false';
    document.body.dataset.mlmGenerating = _isGenerating ? 'true' : 'false';
    ensureImpPeekButton(hasImp);

    if (_opts.rightToolbarMode !== 'smart') {
        delete document.body.dataset.mlmInputState;
        return;
    }

    const ta = document.getElementById('send_textarea');
    const hasText = Boolean(ta && ta.value.trim().length > 0);
    const state = _isGenerating ? 'generating' : (hasText ? 'typing' : 'empty');
    document.body.dataset.mlmInputState = state;
    if (state !== 'empty' || !hasImp) {
        document.body.classList.remove('mlm-imp-peek-open');
        const peekBtn = document.getElementById(PEEK_BTN_ID);
        if (peekBtn) peekBtn.textContent = '‹';
    }
}

/* ─── 3. Direction A: Unified Dual-Zone Tile Popup (Wand + Options) ──────────── */

function extractIconHtml(itemEl, fallbackGlyph = '✦') {
    const iconEl = itemEl.querySelector('i, svg, [class*="fa-"], .extensionsMenuExtensionButton');
    if (iconEl) {
        const clone = iconEl.cloneNode(true);
        clone.classList?.remove('fa-lg', 'extensionsMenuExtensionButton');
        return clone.outerHTML;
    }
    if (typeof itemEl.className === 'string' && /\bfa-/.test(itemEl.className)) {
        const i = document.createElement('i');
        i.className = itemEl.className
            .split(/\s+/)
            .filter(c => c.startsWith('fa-') || c === 'fa' || c === 'fas' || c === 'far' || c === 'fab')
            .join(' ');
        return i.outerHTML;
    }
    return `<span>${fallbackGlyph}</span>`;
}

function extractLabelText(itemEl) {
    const span = itemEl.querySelector('span[data-i18n], span:not(.fa-solid):not(.fa)');
    const raw = (span ? span.textContent : itemEl.textContent) || '';
    return raw.replace(/\s+/g, ' ').trim();
}

function isSourceItemAvailable(el) {
    if (!el || el.tagName === 'HR') return false;
    if (el.classList.contains('displayNone')) return false;
    const inlineDisp = el.style?.display;
    if (inlineDisp === 'none') return false;
    return extractLabelText(el).length > 0;
}

function getActiveHiddenSet() {
    if (!_opts.hideLowFreqOptions) return new Set();
    return new Set(Array.isArray(_opts.hiddenOptionIds) ? _opts.hiddenOptionIds : DEFAULT_HIDDEN_OPTION_IDS);
}

function getWandItemKey(el, label) {
    return el?.id ? String(el.id) : `wand:${label}`;
}

function getOptionItemKey(el, label) {
    return el?.id ? String(el.id) : `opt:${label}`;
}

function collectRawWandItems() {
    const out = [];
    const fileInput = document.getElementById('file_form_input');
    const extMenu = document.getElementById('extensionsMenu');
    const topChildren = extMenu ? Array.from(extMenu.children) : [];

    const candidates = [];
    for (const child of topChildren) {
        if (!child || child.classList.contains('displayNone') || child.style?.display === 'none') continue;
        if (child.classList.contains('extension_container')) {
            const inner = Array.from(child.querySelectorAll(':scope > .list-group-item, :scope > div, :scope > a, :scope > button'));
            if (inner.length > 0) {
                for (const sub of inner) candidates.push(sub);
            } else if (extractLabelText(child).length > 0) {
                candidates.push(child);
            }
        } else {
            candidates.push(child);
        }
    }

    const seenEls = new Set();
    let hasFileAttachInExt = false;
    for (const child of candidates) {
        if (seenEls.has(child) || !isSourceItemAvailable(child)) continue;
        seenEls.add(child);
        const label = extractLabelText(child);
        if (/attach|file|附件|文件|上传/i.test(label) || child.id?.includes('attach')) {
            hasFileAttachInExt = true;
        }
        out.push({
            id: child.id || '',
            key: getWandItemKey(child, label),
            label,
            iconHtml: extractIconHtml(child, '🪄'),
            sourceEl: child,
            isDanger: false,
        });
    }

    if (fileInput && !hasFileAttachInExt) {
        out.unshift({
            id: '__mlm_attach_file__',
            key: '__mlm_attach_file__',
            label: '发送图片 / 附件',
            iconHtml: '<i class="fa-solid fa-paperclip"></i>',
            sourceEl: fileInput,
            isDanger: false,
        });
    }
    return out;
}

function collectRawSessionOptionItems() {
    const optsBox = document.querySelector('#options .options-content') || document.getElementById('options');
    if (!optsBox) return [];

    const seenKeys = new Set();
    const out = [];

    for (const rawChild of Array.from(optsBox.children)) {
        if (!rawChild || rawChild.tagName === 'HR') continue;
        if (rawChild.classList.contains('displayNone') || rawChild.style?.display === 'none') continue;
        const targets = (rawChild.id || rawChild.tagName === 'A' || rawChild.tagName === 'BUTTON')
            ? [rawChild]
            : Array.from(rawChild.querySelectorAll(':scope > a[id], :scope > [id]'));

        for (const child of targets) {
            if (!isSourceItemAvailable(child)) continue;
            const label = extractLabelText(child);
            const key = getOptionItemKey(child, label);
            if (seenKeys.has(key)) continue;
            seenKeys.add(key);

            const isDanger = /delete|删除|close|关闭/i.test((child.id || '') + ' ' + label);
            out.push({
                id: child.id || '',
                key,
                label,
                iconHtml: extractIconHtml(child, '☰'),
                sourceEl: child,
                isDanger,
            });
        }
    }
    return out;
}

function collectWandItems() {
    const raw = collectRawWandItems();
    const hiddenSet = getActiveHiddenSet();
    if (_showHiddenInPopup || hiddenSet.size === 0) {
        return { visible: raw, hiddenCount: 0 };
    }
    const visible = [];
    let hiddenCount = 0;
    for (const item of raw) {
        if (hiddenSet.has(item.key)) {
            hiddenCount++;
            continue;
        }
        visible.push(item);
    }
    return { visible, hiddenCount };
}

function collectSessionOptionItems() {
    const raw = [
        {
            id: '__mlm_floor_nav__',
            key: '__mlm_floor_nav__',
            label: '楼层预览直跳',
            iconHtml: '<i class="fa-solid fa-layer-group"></i>',
            onClick: () => openFloorNavigator(-1),
            isDanger: false,
        },
        ...(isStoryDriverActive() ? [{
            id: '__mlm_story_driver__',
            key: '__mlm_story_driver__',
            label: '剧情推进队列',
            iconHtml: '<i class="fa-solid fa-paper-plane"></i>',
            onClick: () => openStoryDriverDrawer('queue'),
            isDanger: false,
        }] : []),
        ...collectRawSessionOptionItems(),
    ];
    const hiddenSet = getActiveHiddenSet();
    if (_showHiddenInPopup || hiddenSet.size === 0) {
        return { visible: raw, hiddenCount: 0 };
    }
    const visible = [];
    let hiddenCount = 0;
    for (const item of raw) {
        if (hiddenSet.has(item.key)) {
            hiddenCount++;
            continue;
        }
        visible.push(item);
    }
    return { visible, hiddenCount };
}

function clearNativeHiddenOptions() {
    document.querySelectorAll(`.${NATIVE_HIDE_CLS}`).forEach(el => {
        el.classList.remove(NATIVE_HIDE_CLS);
    });
}

function syncNativeHiddenOptions() {
    clearNativeHiddenOptions();
    if (!_active || _opts.fuseWandEnabled || !_opts.hideLowFreqOptions) return;
    const hiddenSet = getActiveHiddenSet();
    if (hiddenSet.size === 0) return;

    const optsBox = document.querySelector('#options .options-content') || document.getElementById('options');
    if (optsBox) {
        for (const item of collectRawSessionOptionItems()) {
            if (hiddenSet.has(item.key) && item.sourceEl) {
                item.sourceEl.classList.add(NATIVE_HIDE_CLS);
            }
        }
    }
    for (const item of collectRawWandItems()) {
        if (item.id !== '__mlm_attach_file__' && hiddenSet.has(item.key) && item.sourceEl) {
            item.sourceEl.classList.add(NATIVE_HIDE_CLS);
        }
    }
}

export function discoverLeftMenuItems() {
    const opts = [];
    const seenOpt = new Set();
    for (const item of collectRawSessionOptionItems()) {
        if (!seenOpt.has(item.key)) {
            seenOpt.add(item.key);
            opts.push({ key: item.key, label: item.label });
        }
    }
    for (const def of KNOWN_SESSION_OPTION_DEFS) {
        if (!seenOpt.has(def.key)) {
            seenOpt.add(def.key);
            if (def.key === '__mlm_floor_nav__') opts.unshift({ key: def.key, label: def.label });
            else opts.push({ key: def.key, label: def.label });
        }
    }

    const wand = [];
    const seenWand = new Set();
    for (const item of collectRawWandItems()) {
        if (!seenWand.has(item.key)) {
            seenWand.add(item.key);
            wand.push({ key: item.key, label: item.label });
        }
    }
    return { opts, wand };
}

function closeUnifiedMenu() {
    const menu = document.getElementById(MENU_ID);
    if (menu) menu.classList.remove('open');
    document.getElementById('options_button')?.classList?.remove('mlm-menu-open');
}

function positionUnifiedMenu(menu) {
    const sendForm = document.getElementById('send_form');
    const optBtn = document.getElementById('options_button');
    if (!sendForm || !document.body) return;
    const sfRect = sendForm.getBoundingClientRect();
    const bodyPos = getComputedStyle(document.body).position;
    const htmlZero = document.documentElement.getBoundingClientRect().height < 50;

    // On mobile Luker, <html> has -webkit-transform:translateZ(0) + height:0 while <body> is position:fixed (full viewport).
    // Anchoring via position:absolute inside <body> prevents <html> 0px containing-block from shifting the menu to negative Y.
    if (bodyPos !== 'static' || htmlZero) {
        if (bodyPos === 'static') {
            document.body.style.position = 'relative';
        }
        menu.style.position = 'absolute';
        const bodyRect = document.body.getBoundingClientRect();
        const bottomOffset = Math.max(8, Math.round(bodyRect.bottom - sfRect.top + 6));
        menu.style.bottom = `${bottomOffset}px`;
        menu.style.top = 'auto';
    } else {
        menu.style.position = 'fixed';
        const bottomOffset = Math.max(8, Math.round(window.innerHeight - sfRect.top + 6));
        menu.style.bottom = `${bottomOffset}px`;
        menu.style.top = 'auto';
    }

    if (window.innerWidth > 500 && optBtn) {
        const bRect = optBtn.getBoundingClientRect();
        menu.style.left = `${Math.max(8, Math.round(bRect.left))}px`;
        menu.style.right = 'auto';
        menu.style.width = '380px';
    } else {
        menu.style.left = '8px';
        menu.style.right = '8px';
        menu.style.width = 'auto';
    }
}

function renderUnifiedMenuContent() {
    let menu = document.getElementById(MENU_ID);
    if (!menu) {
        menu = document.createElement('div');
        menu.id = MENU_ID;
        document.body.appendChild(menu);
    }

    const { visible: wandItems, hiddenCount: wandHidden } = collectWandItems();
    const { visible: optItems, hiddenCount: optHidden } = collectSessionOptionItems();
    const hiddenCount = wandHidden + optHidden;

    menu.innerHTML = `
        <div class="mlm-um-header">
            <div class="mlm-um-tabs">
                <button type="button" class="mlm-um-tab ${_menuTab === 'all' ? 'active' : ''}" data-tab="all">双区同屏</button>
                <button type="button" class="mlm-um-tab ${_menuTab === 'wand' ? 'active' : ''}" data-tab="wand">魔法棒 (${wandItems.length})</button>
                <button type="button" class="mlm-um-tab ${_menuTab === 'opts' ? 'active' : ''}" data-tab="opts">会话菜单 (${optItems.length})</button>
            </div>
            <button type="button" class="mlm-um-close" title="关闭面板">✕</button>
        </div>
        <div class="mlm-um-scroll">
            ${_menuTab !== 'opts' ? `
            <div class="mlm-um-section">
                <div class="mlm-um-zone-title wand">
                    <span>✦ 魔法棒 · 扩展与附件</span>
                    <span style="opacity:0.68;font-weight:500;">${wandItems.length} 项</span>
                </div>
                <div class="mlm-um-grid" data-zone="wand" style="margin-top:6px;"></div>
            </div>` : ''}
            ${_menuTab !== 'wand' ? `
            <div class="mlm-um-section">
                <div class="mlm-um-zone-title opts">
                    <span>☰ 会话操作 · 原三横杠菜单</span>
                    <span style="opacity:0.68;font-weight:500;">${optItems.length} 项</span>
                </div>
                <div class="mlm-um-grid" data-zone="opts" style="margin-top:6px;"></div>
            </div>` : ''}
        </div>
        <div class="mlm-um-footer">
            <span>魔法棒与三横杠已融合为单按钮</span>
            ${(hiddenCount > 0 || _showHiddenInPopup) ? `<button type="button" class="mlm-um-more-btn">${_showHiddenInPopup ? '收起低频项' : `展开已收纳低频项 (+${hiddenCount})`}</button>` : '<span></span>'}
        </div>
    `;

    const wandGrid = menu.querySelector('.mlm-um-grid[data-zone="wand"]');
    if (wandGrid) {
        if (!wandItems.length) {
            wandGrid.innerHTML = '<div style="grid-column:1/-1;font-size:11.5px;opacity:0.6;padding:6px 2px;">当前暂无挂载至魔法棒的扩展项</div>';
        } else {
            for (const item of wandItems) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'mlm-um-tile wand-tile';
                btn.title = item.label;
                btn.innerHTML = `<span class="mlm-um-tile-ico">${item.iconHtml}</span><span class="mlm-um-tile-txt"></span>`;
                btn.querySelector('.mlm-um-tile-txt').textContent = item.label;
                btn.addEventListener('click', (ev) => {
                    ev.stopPropagation();
                    closeUnifiedMenu();
                    if (typeof item.onClick === 'function') item.onClick();
                    else item.sourceEl?.click?.();
                });
                wandGrid.appendChild(btn);
            }
        }
    }

    const optsGrid = menu.querySelector('.mlm-um-grid[data-zone="opts"]');
    if (optsGrid) {
        if (!optItems.length) {
            optsGrid.innerHTML = '<div style="grid-column:1/-1;font-size:11.5px;opacity:0.6;padding:6px 2px;">暂无会话菜单项</div>';
        } else {
            for (const item of optItems) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'mlm-um-tile' + (item.isDanger ? ' danger' : '');
                btn.title = item.label;
                btn.innerHTML = `<span class="mlm-um-tile-ico">${item.iconHtml}</span><span class="mlm-um-tile-txt"></span>`;
                btn.querySelector('.mlm-um-tile-txt').textContent = item.label;
                btn.addEventListener('click', (ev) => {
                    ev.stopPropagation();
                    closeUnifiedMenu();
                    if (typeof item.onClick === 'function') item.onClick();
                    else item.sourceEl?.click?.();
                });
                optsGrid.appendChild(btn);
            }
        }
    }

    menu.querySelectorAll('.mlm-um-tab').forEach((tabBtn) => {
        tabBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            _menuTab = tabBtn.dataset.tab || 'all';
            renderUnifiedMenuContent();
        });
    });

    menu.querySelector('.mlm-um-close')?.addEventListener('click', (ev) => {
        ev.stopPropagation();
        closeUnifiedMenu();
    });

    menu.querySelector('.mlm-um-more-btn')?.addEventListener('click', (ev) => {
        ev.stopPropagation();
        _showHiddenInPopup = !_showHiddenInPopup;
        renderUnifiedMenuContent();
    });

    return menu;
}

function toggleUnifiedMenu() {
    let menu = document.getElementById(MENU_ID);
    if (menu && menu.classList.contains('open')) {
        closeUnifiedMenu();
        return;
    }
    // Hide native #options or #extensionsMenu if either happened to be open
    const nativeOpts = document.getElementById('options');
    if (nativeOpts) nativeOpts.style.display = 'none';
    const nativeWand = document.getElementById('extensionsMenu');
    if (nativeWand) nativeWand.style.display = 'none';

    menu = renderUnifiedMenuContent();
    positionUnifiedMenu(menu);
    menu.classList.add('open');
    document.getElementById('options_button')?.classList?.add('mlm-menu-open');
}

/* ─── 4. Event Binding & Lifecycle ───────────────────────────────────────────── */

function addDomListener(target, type, handler, options) {
    if (!target) return;
    target.addEventListener(type, handler, options);
    _domListeners.push({ target, type, handler, options });
}

function clearDomListeners() {
    for (const { target, type, handler, options } of _domListeners) {
        try { target.removeEventListener(type, handler, options); } catch {}
    }
    _domListeners = [];
}

function bindDomAndHostEvents() {
    clearDomListeners();

    // Capture click on #options_button to open fused dual-zone menu when enabled
    addDomListener(document, 'click', (ev) => {
        if (!_active) return;
        const optBtn = ev.target?.closest?.('#options_button');
        if (optBtn && _opts.fuseWandEnabled) {
            ev.preventDefault();
            ev.stopPropagation();
            ev.stopImmediatePropagation();
            toggleUnifiedMenu();
            return;
        }
        const menu = document.getElementById(MENU_ID);
        if (menu?.classList?.contains('open') && !ev.target?.closest?.(`#${MENU_ID}`)) {
            closeUnifiedMenu();
        }
    }, true);

    addDomListener(document, 'keydown', (ev) => {
        if (ev.key !== 'Escape') return;
        const menu = document.getElementById(MENU_ID);
        if (menu?.classList?.contains('open')) {
            closeUnifiedMenu();
        }
    }, true);

    // Track #send_textarea input & swipe gesture on #rightSendForm
    const ta = document.getElementById('send_textarea');
    if (ta) {
        addDomListener(ta, 'input', () => syncRightToolbarState());
        addDomListener(ta, 'change', () => syncRightToolbarState());
        addDomListener(ta, 'focus', () => syncRightToolbarState());
        addDomListener(ta, 'blur', () => syncRightToolbarState());
    }

    const rightForm = document.getElementById('rightSendForm');
    if (rightForm) {
        addDomListener(rightForm, 'touchstart', (ev) => {
            _touchStartX = ev.touches?.[0]?.clientX ?? 0;
        }, { passive: true });
        addDomListener(rightForm, 'touchend', (ev) => {
            if (
                _opts.rightToolbarMode !== 'smart'
                || document.body.dataset.mlmInputState !== 'empty'
                || document.body.dataset.mlmHasImp !== 'true'
            ) {
                return;
            }
            const endX = ev.changedTouches?.[0]?.clientX ?? _touchStartX;
            const dx = endX - _touchStartX;
            if (dx < -22) {
                document.body.classList.add('mlm-imp-peek-open');
                const p = document.getElementById(PEEK_BTN_ID);
                if (p) p.textContent = '›';
            } else if (dx > 22) {
                document.body.classList.remove('mlm-imp-peek-open');
                const p = document.getElementById(PEEK_BTN_ID);
                if (p) p.textContent = '‹';
            }
        }, { passive: true });
    }

    const sheld = document.getElementById('sheld');
    if (sheld) {
        if (sheld.scrollTop !== 0) sheld.scrollTop = 0;
        addDomListener(sheld, 'scroll', () => {
            if (_active && sheld.scrollTop !== 0) sheld.scrollTop = 0;
        }, { passive: true });
    }
    addDomListener(window, 'resize', () => {
        const s = document.getElementById('sheld');
        if (_active && s && s.scrollTop !== 0) s.scrollTop = 0;
    }, { passive: true });

    if (_boundHostEvents.length === 0) {
        const ctx = globalThis.SillyTavern?.getContext?.();
        const eventSource = ctx?.eventSource;
        const eventTypes = ctx?.event_types || ctx?.eventTypes;
        if (eventSource && eventTypes) {
            const onGenStart = (type, _p, dryRun) => {
                if (dryRun || type === 'quiet') return;
                _isGenerating = true;
                syncRightToolbarState();
            };
            const onGenEnd = () => {
                _isGenerating = false;
                syncRightToolbarState();
                syncPlaceholder();
            };
            const onRefresh = () => {
                syncPlaceholder();
                syncRightToolbarState();
            };
            const pairs = [
                [eventTypes.APP_READY,                 onRefresh],
                [eventTypes.SETTINGS_LOADED_AFTER,     onRefresh],
                [eventTypes.CHAT_CHANGED,              onGenEnd],
                [eventTypes.ONLINE_STATUS_CHANGED,     onRefresh],
                [eventTypes.USER_MESSAGE_RENDERED,     () => setTimeout(syncRightToolbarState, 20)],
                [eventTypes.GENERATION_AFTER_COMMANDS, onGenStart],
                [eventTypes.GENERATION_STARTED,        onGenStart],
                [eventTypes.STREAM_TOKEN_RECEIVED,     () => { _isGenerating = true; syncRightToolbarState(); }],
                [eventTypes.GENERATION_STOPPED,        onGenEnd],
                [eventTypes.GENERATION_ENDED,          onGenEnd],
            ];
            for (const [evName, fn] of pairs) {
                if (!evName) continue;
                eventSource.on(evName, fn);
                _boundHostEvents.push({ eventSource, evName, fn });
            }
        }
    }
}

function unbindHostEvents() {
    for (const { eventSource, evName, fn } of _boundHostEvents) {
        try {
            eventSource.removeListener?.(evName, fn);
            eventSource.off?.(evName, fn);
        } catch {}
    }
    _boundHostEvents = [];
}

function ensureSendFormFxLayer() {
    const sendForm = document.getElementById('send_form');
    if (!sendForm) return;
    let layer = document.getElementById(FX_LAYER_ID);
    if (!_active) {
        if (layer) layer.remove();
        return;
    }
    if (!layer) {
        layer = document.createElement('div');
        layer.id = FX_LAYER_ID;
        layer.className = 'mlm-sendform-fx-layer';
        layer.setAttribute('aria-hidden', 'true');
        layer.innerHTML = `
            <div class="mlm-fx-halo-clip"><div class="mlm-fx-halo"></div></div>
            <div class="mlm-fx-ring"></div>
            <div class="mlm-fx-ring-b"></div>
        `;
        sendForm.insertBefore(layer, sendForm.firstChild);
    } else if (layer.parentElement !== sendForm) {
        sendForm.insertBefore(layer, sendForm.firstChild);
    }
}

export function activateInputBar(options = {}) {
    _opts = {
        ..._opts,
        ...options,
        hiddenOptionIds: Array.isArray(options.hiddenOptionIds)
            ? [...options.hiddenOptionIds]
            : (Array.isArray(_opts.hiddenOptionIds) ? _opts.hiddenOptionIds : [...DEFAULT_HIDDEN_OPTION_IDS]),
    };
    _active = true;
    ensureSendFormFxLayer();
    bindDomAndHostEvents();
    ensureTextareaAttrObserver();
    ensureQuickBtnObserver();
    syncPlaceholder();
    syncRightToolbarState();
    syncNativeHiddenOptions();
    if (document.getElementById(MENU_ID)?.classList?.contains('open')) {
        renderUnifiedMenuContent();
    }
    log(MODULE, 'Input bar & unified menu active', { rightMode: _opts.rightToolbarMode, fuseWand: _opts.fuseWandEnabled });
}

export function deactivateInputBar() {
    _active = false;
    _isGenerating = false;
    closeUnifiedMenu();
    clearNativeHiddenOptions();
    document.getElementById(MENU_ID)?.remove();
    document.getElementById(PEEK_BTN_ID)?.remove();
    document.getElementById(FX_LAYER_ID)?.remove();

    if (_taAttrObserver) {
        _taAttrObserver.disconnect();
        _taAttrObserver = null;
    }
    if (_quickBtnObserver) {
        _quickBtnObserver.disconnect();
        _quickBtnObserver = null;
    }
    clearDomListeners();
    unbindHostEvents();
    restorePlaceholder();

    if (document.body) {
        delete document.body.dataset.mlmRightMode;
        delete document.body.dataset.mlmInputState;
        delete document.body.dataset.mlmHasImp;
        delete document.body.dataset.mlmHasContinue;
        delete document.body.dataset.mlmGenerating;
        document.body.classList.remove('mlm-imp-peek-open');
    }
}
