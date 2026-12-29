/**
 * @file mobilyze-lite-moonlit/mes-meta.js
 * @description High-performance message header card wrapper (.mlm-header-card), O(1) float side
 *              alignment (.mlm-avatar-right), metadata bar relocation (4-cell with editable custom
 *              model badge when enabled, seamlessly reverting to 3-equal-columns when disabled),
 *              and Scheme B (方案 B) live morphing diamond + bottom scan beam during generation.
 */

'use strict';

import { log }                  from './logger.js';
import { resolveModelIconSpec } from './model-badge.js';
import { ensureScreenshotButtonOnMessage, isMessageScreenshotActive } from './mes-screenshot.js';

const MODULE                = 'mes-meta';
const HEADER_CARD_CLASS     = 'mlm-header-card';
const META_ROW_CLASS        = 'mlm-mes-meta';
const MODEL_ROW_CLASS       = 'mlm-model-row';
const HAS_MODEL_CLASS       = 'mlm-has-model-cell';
const USER_TWO_COL_CLASS    = 'mlm-user-two-col';
const USER_THREE_COL_CLASS  = 'mlm-user-three-col';
const USER_PROMPT_TOK_CLASS = 'mlm-user-prompt-tokens';
const HIDDEN_USER_TMR_CLASS = 'mlm-hidden-user-timer';
const MODEL_CELL_CLASS      = 'mlm-model-cell';
const RIGHT_CLASS           = 'mlm-avatar-right';
const GEN_META_CLASS        = 'mlm-meta-generating';
const DIAMOND_CELL_CLASS    = 'mlm-live-diamond-cell';
const FALLBACK_TMR_CLASS    = 'mlm-fallback-timer';
const HIDDEN_GEN_CLASS      = 'mlm-hidden-during-gen';
const EMPTY_ACT_ROW_CLASS   = 'mlm-actions-row-empty';
const ACT_STYLE_TAG_ID      = 'mlm-hidden-actions-style';
const STAT_SELECTOR         = '.mesIDDisplay, .mes_timer, .tokenCounterDisplay';

export const ACTION_ICON_DEFS = Object.freeze([
    { key: 'translate', label: '翻译 (A文)',      selectors: ['.mes_translate', '.fa-language', '[title*="翻译"]', '[title*="Translate" i]'] },
    { key: 'prompt',    label: '提示词详情 (▤)',  selectors: ['.mes_prompt', '.fa-square-poll-horizontal', '[title="Prompt" i]', '[title*="提示词"]'] },
    { key: 'hide',      label: '显隐 (👁)',       selectors: ['.mes_hide', '.mes_unhide', '.fa-eye', '.fa-eye-slash', '[title*="隐藏"]', '[title*="显示"]', '[title*="Exclude message" i]', '[title*="Include message" i]'] },
    { key: 'embed',     label: '附件 (📎)',       selectors: ['.mes_embed', '.fa-paperclip', '[title*="附件"]', '[title*="Embed" i]'] },
    { key: 'bookmark',  label: '书签 (⚑)',       selectors: ['.mes_create_bookmark', '.mes_bookmark', '.mes_swipe_picker', '.fa-flag-checkered', '.fa-flag', '.fa-bookmark', '[title*="书签"]', '[title*="检查点"]', '[title*="checkpoint" i]', '[data-tooltip*="checkpoint" i]'] },
    { key: 'branch',    label: '分叉 (⑂)',       selectors: ['.mes_create_branch', '.fa-code-branch', '[title*="分支"]', '[title*="分叉"]', '[title*="Branch" i]'] },
    { key: 'cut',        label: '剪刀/截断 (✂)',   selectors: ['.mes_split_chat', '.mes_cut', '.stmb_mes_clip_button', '.fa-scissors', '.fa-cut', '[title*="截断"]', '[title*="剪切"]', '[title*="删除后续"]', '[title*="Split Chat" i]', '[title*="Clip" i]', '[title*="Cut" i]'] },
    { key: 'screenshot', label: '快速截图 (📷)',    selectors: ['.mlm-mes-shot-btn'] },
    { key: 'copy',       label: '复制 (❐)',       selectors: ['.mes_copy', '.fa-copy', '[title*="复制"]', '[title*="Copy" i]'] },
    { key: 'edit',      label: '编辑 (✎)',       selectors: ['.mes_edit', '.fa-pencil', '.fa-pen', '[title*="编辑"]', '[title*="Edit" i]'] },
    { key: 'more',      label: '更多三点 (…)',    selectors: ['.extraMesButtonsHint', '.fa-ellipsis'] },
    { key: 'sd',        label: 'AI配图 (🎨)',    selectors: ['.sd_message_gen', '.sd_illustration_gen', '.fa-paintbrush', '.fa-image', '[title*="Generate Image" i]', '[title*="Illustration" i]'] },
    { key: 'narrate',   label: '朗读 (📢)',      selectors: ['.mes_narrate', '.fa-bullhorn', '[title*="朗读"]', '[title*="Narrate" i]'] },
    { key: 'media',     label: '媒体视图 (🖼)',   selectors: ['.mes_media_gallery', '.mes_media_list', '.fa-photo-film', '.fa-table-cells-large', '[title*="media display" i]'] },
    { key: 'varops',    label: '变量操作 (🧪)',   selectors: ['.mes_var_ops', '.fa-flask', '[title*="Variable" i]'] },
    { key: 'table',     label: '记忆表格 (📊)',   selectors: ['.open_table_by_id', '.fa-table', '[title*="表格"]'] },
]);

let _active          = false;
let _relocateEnabled = true;
let _headerCardOn    = true;
let _liveMotionOn    = true;
let _forceUserLeft   = false;
let _hideAllActions  = false;
let _actionsAutoFit  = true;
let _actionsSize     = 13.5;
let _actionsStyleOn  = false;
let _hiddenActKeys   = [];

let _modelBadgeOn        = true;
let _modelCustomName     = 'Gemini 4 Carbon';
let _modelIconId         = 'builtin:gemini-4color';
let _modelBadgeDisplay   = 'icon_and_name';
let _modelGridMode       = 'smart';
let _modelPreferNative   = false;

let _userShowPromptTokens    = true;
let _userPromptTokenFormat   = 'arrow_full'; // 'arrow_full' | 'plain_full' | 'arrow_k'
let _rippleEnabled           = true;
let _matchCardHeight         = true;
let _ratioMode               = 'fixed'; // 'fixed' | 'natural_fill' | 'square'
let _avatarDesktopW          = 180;
let _avatarDesktopH          = 0;
let _avatarMobileW           = 100;
let _avatarMobileH           = 0;
let _avatarRatio             = 1.5;
let _cardCustomH             = 0;
let _cardWidthPct            = 100;
let _cardResizeObserver      = null;
let _observedCards           = new WeakSet();
let _fontSyncBound           = false;
let _hostRefsLoaded          = false;
let _hostScriptMod           = null;
let _hostItemizedMod         = null;
let _hostOpenAiMod           = null;
let _pendingBackfillIds      = new Set();
let _captureEpoch            = 0;
let _turnTokenCaptured       = false;

let _isGenerating      = false;
let _genStartMs        = 0;
let _genTimerId        = null;
let _streamTickTimer   = null;
let _lastStreamTickAt  = 0;
let _postGenSyncTimer  = null;

let _observer         = null;
let _observedChat     = null;
let _domWatchObserver = null;
let _boundEvents      = [];

function cssEscapeIdent(str) {
    if (globalThis.CSS?.escape) return globalThis.CSS.escape(str);
    return String(str).replace(/[^a-zA-Z0-9_-]/g, '\\$&');
}

function cssEscapeAttrValue(str) {
    return String(str)
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/\r?\n/g, '\\a ');
}

const GENERIC_ACTION_CLASSES = new Set([
    'mes_button',
    'interactable',
    'fa-solid',
    'fa-regular',
    'fa-brands',
    'fa-classic',
    'fa-light',
    'fa-thin',
    'fa-duotone',
    'fa-sharp',
    'fa',
    'fa-fw',
    'fa-lg',
    'fa-2xs',
    'fa-xs',
    'fa-sm',
    'fa-xl',
    'fa-2xl',
    'fa-spin',
    'fa-pulse',
    'menu_button',
    'menu_button_icon',
]);

export function classifyActionButtonElement(el) {
    if (!el || el.classList?.contains('extraMesButtons')) return null;
    for (const def of ACTION_ICON_DEFS) {
        for (const sel of def.selectors) {
            try {
                if (el.matches?.(sel) || el.querySelector?.(sel)) return def.key;
            } catch {}
        }
    }
    if (el.id) return `id:${el.id}`;
    const specificCls = Array.from(el.classList || []).find(c => c && !GENERIC_ACTION_CLASSES.has(c) && !c.startsWith('mlm-'));
    if (specificCls) return `cls:${specificCls}`;
    const innerIcon = el.querySelector?.('i[class], span[class], svg[class]');
    if (innerIcon) {
        const innerCls = Array.from(innerIcon.classList || []).find(c => c && !GENERIC_ACTION_CLASSES.has(c) && !c.startsWith('mlm-'));
        if (innerCls) return `cls:${innerCls}`;
    }
    const title = (el.getAttribute?.('title') || el.getAttribute?.('data-tooltip') || '').trim();
    if (title) return `title:${title}`;
    return null;
}

export function discoverExtraActionButtons() {
    const found = new Map();
    const chat = document.getElementById('chat');
    if (!chat) return [];
    const containers = chat.querySelectorAll('.mes:not(.smallSysMes) .ch_name :is(.mes_buttons, .extraMesButtons, .lacommon--quickActions)');
    const builtinSet = new Set(ACTION_ICON_DEFS.map(d => d.key));
    containers.forEach((box) => {
        const items = box.classList?.contains('extraMesButtons')
            ? Array.from(box.children || [])
            : collectFlattenedActionButtons(box);
        for (const child of items) {
            if (child.classList?.contains('extraMesButtons')) continue;
            const key = classifyActionButtonElement(child);
            if (!key || builtinSet.has(key) || found.has(key)) continue;
            const title = (child.getAttribute('title') || child.getAttribute('data-tooltip') || child.textContent || '').trim();
            const label = title ? title.slice(0, 14) : key.replace(/^(id|cls|title):/, '');
            found.set(key, { key, label: `[扩展] ${label}` });
        }
    });
    return Array.from(found.values());
}

export function buildHiddenActionsCss(hiddenKeys = [], hideAll = false) {
    if (hideAll) {
        return `body.mlm-active #chat .mes:not(.smallSysMes) .ch_name :is(.mes_buttons, .lacommon--quickActions) { display: none !important; }`;
    }
    if (!Array.isArray(hiddenKeys) || hiddenKeys.length === 0) return '';

    const defMap = new Map(ACTION_ICON_DEFS.map(d => [d.key, d.selectors]));
    const rules = [];
    const scopePrefix = 'body.mlm-active #chat .mes:not(.smallSysMes) .ch_name :is(.mes_buttons, .extraMesButtons, .lacommon--quickActions) > :not(.extraMesButtons)';
    const singleGroupGuard = ':not(:has(.mes_button ~ .mes_button))';

    for (const key of hiddenKeys) {
        if (defMap.has(key)) {
            for (const sel of defMap.get(key)) {
                rules.push(`${scopePrefix}${sel}`);
                rules.push(`${scopePrefix}${singleGroupGuard}:has(${sel})`);
            }
        } else if (key.startsWith('id:')) {
            const esc = cssEscapeIdent(key.slice(3));
            rules.push(`${scopePrefix}#${esc}`);
        } else if (key.startsWith('cls:')) {
            const esc = cssEscapeIdent(key.slice(4));
            rules.push(`${scopePrefix}.${esc}`);
            rules.push(`${scopePrefix}${singleGroupGuard}:has(.${esc})`);
        } else if (key.startsWith('title:')) {
            const raw = cssEscapeAttrValue(key.slice(6));
            rules.push(`${scopePrefix}[title="${raw}"]`);
            rules.push(`${scopePrefix}[data-tooltip="${raw}"]`);
            rules.push(`${scopePrefix}${singleGroupGuard}:has([title="${raw}"])`);
            rules.push(`${scopePrefix}${singleGroupGuard}:has([data-tooltip="${raw}"])`);
        }
    }

    return rules.length ? `${rules.join(',\n')} {\n    display: none !important;\n}` : '';
}

function syncHiddenActionsStylesheet() {
    let styleEl = document.getElementById(ACT_STYLE_TAG_ID);
    if (!_active || (!_hideAllActions && (!_hiddenActKeys || _hiddenActKeys.length === 0))) {
        if (styleEl) styleEl.remove();
        return;
    }
    if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = ACT_STYLE_TAG_ID;
        document.head.appendChild(styleEl);
    }

    const css = buildHiddenActionsCss(_hiddenActKeys, _hideAllActions);
    if (styleEl.textContent !== css) {
        styleEl.textContent = css;
    }
}

function isMultiButtonGroupDiv(el) {
    if (!el || el.classList?.contains('mes_button') || el.classList?.contains('extraMesButtons')) return false;
    if (String(el.tagName || '').toUpperCase() !== 'DIV') return false;
    let directMesBtns = 0;
    for (const sub of Array.from(el.children || [])) {
        if (sub?.classList?.contains('mes_button')) {
            directMesBtns++;
            if (directMesBtns >= 2) return true;
        }
    }
    return false;
}

function collectFlattenedActionButtons(row) {
    const buttons = [];
    for (const ch of Array.from(row.children || [])) {
        if (ch.classList?.contains('extraMesButtons') || isMultiButtonGroupDiv(ch)) {
            for (const sub of Array.from(ch.children || [])) buttons.push(sub);
        } else {
            buttons.push(ch);
        }
    }
    return buttons;
}

function isActionButtonVisiblyShown(btn, hiddenSet, ignoreHint = false) {
    if (!btn) return false;
    if (ignoreHint && btn.classList?.contains('extraMesButtonsHint')) return false;
    if (btn.hidden || btn.hasAttribute?.('hidden')) return false;
    if (btn.style?.display === 'none') return false;
    if (btn.classList?.contains('displayNone') || btn.classList?.contains('hidden')) return false;
    if (typeof globalThis.getComputedStyle === 'function') {
        try {
            const cs = globalThis.getComputedStyle(btn);
            if (cs && cs.display === 'none') return false;
        } catch {}
    }
    if (hiddenSet && hiddenSet.size > 0) {
        const k = classifyActionButtonElement(btn);
        if (k && hiddenSet.has(k)) return false;
    }
    return true;
}

export function computeActionRowSafeMaxFs(rowWidth, visibleCount) {
    const w = Number(rowWidth);
    const n = Number(visibleCount);
    if (!Number.isFinite(w) || w <= 24 || !Number.isFinite(n) || n <= 0) return null;
    const slotW = (w - 8) / n;
    return Math.max(8.5, Math.min(24, Math.floor((slotW * 0.64) * 2) / 2));
}

export function syncActionRowAutoFit(chName, opts = null) {
    if (!chName) return [];
    const active = opts?.active ?? _active;
    const autoFit = opts?.actionsAutoFit ?? _actionsAutoFit;
    const hideAll = opts?.hideAllActions ?? _hideAllActions;
    const hiddenSet = new Set(Array.isArray(opts?.hiddenActionKeys) ? opts.hiddenActionKeys : (_hiddenActKeys || []));

    const rows = chName.querySelectorAll(':scope > :is(.mes_buttons, .lacommon--quickActions), :scope > .mlm-header-card > :is(.mes_buttons, .lacommon--quickActions)');
    const results = [];
    rows.forEach((row) => {
        if (!active || !autoFit || hideAll) {
            row.style.removeProperty('--mlm-row-actions-max-fs');
            return;
        }
        const buttons = collectFlattenedActionButtons(row);
        let visibleCount = 0;
        for (const btn of buttons) {
            if (isActionButtonVisiblyShown(btn, hiddenSet, true)) {
                visibleCount++;
            }
        }
        const rowW = row.clientWidth || chName.clientWidth || 0;
        const safeMaxFs = computeActionRowSafeMaxFs(rowW, visibleCount);
        if (safeMaxFs === null) {
            row.style.removeProperty('--mlm-row-actions-max-fs');
            return;
        }
        const prevRaw = row.style.getPropertyValue('--mlm-row-actions-max-fs');
        const prevVal = parseFloat(prevRaw);
        if (!Number.isFinite(prevVal) || Math.abs(prevVal - safeMaxFs) >= 0.5) {
            row.style.setProperty('--mlm-row-actions-max-fs', `${safeMaxFs}px`);
        }
        results.push({ row, rowW, visibleCount, slotW: (rowW - 8) / visibleCount, safeMaxFs });
    });
    return results;
}

function syncEmptyActionRowState(chName) {
    if (!chName) return;
    const rows = chName.querySelectorAll(':scope > :is(.mes_buttons, .lacommon--quickActions), :scope > .mlm-header-card > :is(.mes_buttons, .lacommon--quickActions)');
    const hiddenSet = new Set(_hiddenActKeys || []);
    rows.forEach((row) => {
        if (!_active || (!_hideAllActions && hiddenSet.size === 0)) {
            row.classList.remove(EMPTY_ACT_ROW_CLASS);
            return;
        }
        if (_hideAllActions) {
            row.classList.add(EMPTY_ACT_ROW_CLASS);
            return;
        }
        const buttons = collectFlattenedActionButtons(row);
        if (!buttons.length) {
            row.classList.remove(EMPTY_ACT_ROW_CLASS);
            return;
        }
        const hasAnyVisible = buttons.some((btn) => isActionButtonVisiblyShown(btn, hiddenSet, _actionsAutoFit));
        row.classList.toggle(EMPTY_ACT_ROW_CLASS, !hasAnyVisible);
    });
}

function computeIsRightAvatar(mes) {
    if (mes.getAttribute('is_user') !== 'true') return false;
    if (_forceUserLeft) return false;
    return true;
}

function ensureHeaderCardContainer(chName) {
    if (!chName) return null;
    let card = chName.querySelector(`:scope > .${HEADER_CARD_CLASS}`);
    if (!_headerCardOn) {
        if (card) {
            while (card.firstChild) {
                chName.insertBefore(card.firstChild, card);
            }
            card.remove();
        }
        return chName;
    }

    if (!card) {
        card = document.createElement('div');
        card.className = HEADER_CARD_CLASS;
        const childrenToMove = Array.from(chName.children);
        chName.insertBefore(card, chName.firstChild);
        for (const child of childrenToMove) {
            card.appendChild(child);
        }
    }
    return card;
}

function getOrCreateMetaRow(hostContainer) {
    if (!hostContainer) return null;
    let row = hostContainer.querySelector(`:scope > .${META_ROW_CLASS}`);
    if (!row) {
        row = document.createElement('div');
        row.className = META_ROW_CLASS;
        const quickActions = hostContainer.querySelector(':scope > .lacommon--quickActions');
        const mesButtons = hostContainer.querySelector(':scope > .mes_buttons');
        const anchor = quickActions || mesButtons || hostContainer.lastElementChild;
        if (anchor && anchor.nextSibling) {
            hostContainer.insertBefore(row, anchor.nextSibling);
        } else {
            hostContainer.appendChild(row);
        }
    }
    return row;
}

function resolveDisplayModelNameForMes(mes) {
    if (_modelPreferNative) {
        try {
            const ctx = globalThis.SillyTavern?.getContext?.();
            const rawId = Number(mes.getAttribute('mesid'));
            if (Array.isArray(ctx?.chat) && Number.isFinite(rawId)) {
                const hit = ctx.chat[rawId] || ctx.chat.find(m => Number(m?.mesid) === rawId);
                const nativeModel = String(hit?.extra?.model || '').trim();
                if (nativeModel && nativeModel !== 'custom' && nativeModel !== '?') {
                    return nativeModel;
                }
            }
        } catch {
            // fallback to custom name
        }
    }
    return String(_modelCustomName ?? '').trim();
}

function populateModelCellContent(modelCell, spec, labelText, showIcon, showName) {
    const sig = `${showIcon ? 1 : 0}|${showName ? 1 : 0}|${spec.src}|${spec.tintCss || ''}|${labelText}`;
    if (modelCell.dataset.mlmBadgeSig === sig) {
        return;
    }
    modelCell.dataset.mlmBadgeSig = sig;
    modelCell.title = labelText || spec.label || 'Model';
    modelCell.innerHTML = '';

    if (showIcon) {
        const iconWrap = document.createElement('span');
        iconWrap.className = 'mlm-model-icon';
        const img = document.createElement('img');
        img.className = 'mlm-model-icon-img';
        img.src = spec.src;
        img.alt = '';
        img.decoding = 'async';
        if (spec.tintCss) {
            img.style.filter = spec.tintCss;
        }
        img.addEventListener('error', () => {
            if (spec.fallbackSrc && img.src !== spec.fallbackSrc) {
                img.style.filter = spec.fallbackTintCss || '';
                img.src = spec.fallbackSrc;
            }
        }, { once: true });
        iconWrap.appendChild(img);
        modelCell.appendChild(iconWrap);
    }

    if (showName) {
        const nameSpan = document.createElement('span');
        nameSpan.className = 'mlm-model-name';
        nameSpan.textContent = labelText;
        modelCell.appendChild(nameSpan);
    }
}

function syncModelBadgeCell(mes, hostContainer, metaRow) {
    if (!metaRow) return;
    const isUser = mes.getAttribute('is_user') === 'true';
    let inlineCell = metaRow.querySelector(`:scope > .${MODEL_CELL_CLASS}`);
    let separateRow = hostContainer?.querySelector(`:scope > .${MODEL_ROW_CLASS}`);

    // When disabled or on user messages: cleanly remove both 4th cell & separate row -> AI 3-equal-col / User 2-equal-col
    if (!_modelBadgeOn || isUser) {
        if (inlineCell) inlineCell.remove();
        if (separateRow) separateRow.remove();
        hostContainer?.classList?.remove('mlm-card-4rows');
        metaRow.classList.remove(HAS_MODEL_CLASS);
        delete metaRow.dataset.modelDisplay;
        delete metaRow.dataset.gridMode;
        return;
    }

    const spec = resolveModelIconSpec(_modelIconId);
    const labelText = resolveDisplayModelNameForMes(mes);
    const displayMode = _modelBadgeDisplay || 'icon_and_name';
    const gridMode = _modelGridMode || 'smart';
    const showIcon = displayMode !== 'name_only';
    const showName = displayMode !== 'icon_only' && labelText.length > 0;
    const effectiveDisplay = (!showName && showIcon) ? 'icon_only' : displayMode;

    // Dedicated Separate Row Mode: keep .mlm-mes-meta as 3 equal columns, mount .mlm-model-row directly underneath
    if (gridMode === 'separate_row' && hostContainer) {
        if (inlineCell) inlineCell.remove();
        metaRow.classList.remove(HAS_MODEL_CLASS);
        delete metaRow.dataset.modelDisplay;
        delete metaRow.dataset.gridMode;
        hostContainer.classList.add('mlm-card-4rows');

        if (!separateRow) {
            separateRow = document.createElement('div');
            separateRow.className = MODEL_ROW_CLASS;
        }
        if (metaRow.nextElementSibling !== separateRow) {
            hostContainer.insertBefore(separateRow, metaRow.nextSibling);
        }
        separateRow.dataset.modelDisplay = effectiveDisplay;

        let rowCell = separateRow.querySelector(`:scope > .${MODEL_CELL_CLASS}`);
        if (!rowCell) {
            rowCell = document.createElement('div');
            rowCell.className = MODEL_CELL_CLASS;
            separateRow.appendChild(rowCell);
        }
        populateModelCellContent(rowCell, spec, labelText, showIcon, showName);
        return;
    }

    // Inline 4-Column Modes ('smart' | 'nowrap' | 'equal')
    if (separateRow) separateRow.remove();
    hostContainer?.classList?.remove('mlm-card-4rows');
    metaRow.classList.add(HAS_MODEL_CLASS);
    metaRow.dataset.modelDisplay = effectiveDisplay;
    metaRow.dataset.gridMode = gridMode;

    if (!inlineCell) {
        inlineCell = document.createElement('div');
        inlineCell.className = MODEL_CELL_CLASS;
        metaRow.appendChild(inlineCell);
    } else if (metaRow.lastElementChild !== inlineCell) {
        metaRow.appendChild(inlineCell);
    }

    populateModelCellContent(inlineCell, spec, labelText, showIcon, showName);
}

function clearLiveMotionOnRow(metaRow) {
    if (!metaRow) return;
    metaRow.classList.remove(GEN_META_CLASS);
    metaRow.querySelectorAll(`:scope > .${DIAMOND_CELL_CLASS}, :scope > .${FALLBACK_TMR_CLASS}`).forEach(n => n.remove());
    metaRow.querySelectorAll(`.${HIDDEN_GEN_CLASS}`).forEach(n => n.classList.remove(HIDDEN_GEN_CLASS));
}

function applySchemeBMotionToActiveBotMessage() {
    const chat = document.getElementById('chat');
    if (!chat) return;

    const allMetaRows = chat.querySelectorAll(`.${META_ROW_CLASS}.${GEN_META_CLASS}`);
    if (!_active || !_relocateEnabled || !_liveMotionOn || !_isGenerating) {
        allMetaRows.forEach(clearLiveMotionOnRow);
        return;
    }

    const botMessages = chat.querySelectorAll('.mes:not(.smallSysMes):not([is_user="true"])');
    const targetMes = botMessages.length ? botMessages[botMessages.length - 1] : null;

    allMetaRows.forEach((row) => {
        if (!targetMes || !targetMes.contains(row)) {
            clearLiveMotionOnRow(row);
        }
    });

    if (!targetMes) return;
    processSingleMessage(targetMes);

    const chName = targetMes.querySelector('.mes_block > .ch_name');
    const hostContainer = ensureHeaderCardContainer(chName);
    const metaRow = getOrCreateMetaRow(hostContainer);
    if (!metaRow) return;

    metaRow.classList.add(GEN_META_CLASS);

    // Cell 2: ensure timer exists even before first streaming tick
    const nativeTimer = metaRow.querySelector(':scope > .mes_timer');
    const hasNativeTimerText = nativeTimer && nativeTimer.textContent.trim().length > 0;
    let fallbackTimer = metaRow.querySelector(`:scope > .${FALLBACK_TMR_CLASS}`);

    if (hasNativeTimerText) {
        if (fallbackTimer) fallbackTimer.remove();
        nativeTimer.classList.remove(HIDDEN_GEN_CLASS);
    } else {
        if (nativeTimer) nativeTimer.classList.add(HIDDEN_GEN_CLASS);
        if (!fallbackTimer) {
            fallbackTimer = document.createElement('div');
            fallbackTimer.className = FALLBACK_TMR_CLASS;
            const idNode = metaRow.querySelector(':scope > .mesIDDisplay');
            if (idNode && idNode.nextSibling) {
                metaRow.insertBefore(fallbackTimer, idNode.nextSibling);
            } else {
                const modelCell = metaRow.querySelector(`:scope > .${MODEL_CELL_CLASS}`);
                if (modelCell) metaRow.insertBefore(fallbackTimer, modelCell);
                else metaRow.appendChild(fallbackTimer);
            }
        }
        const elapsedSec = Math.max(0.1, (Date.now() - (_genStartMs || Date.now())) / 1000);
        fallbackTimer.textContent = `${elapsedSec.toFixed(1)}s`;
    }

    // Cell 3 (Scheme B): hide pending/0t token counter and insert morphing diamond BEFORE Cell 4 (.mlm-model-cell)
    const tokNode = metaRow.querySelector(':scope > .tokenCounterDisplay');
    if (tokNode) {
        tokNode.classList.add(HIDDEN_GEN_CLASS);
    }

    const modelCell = metaRow.querySelector(`:scope > .${MODEL_CELL_CLASS}`);
    let diamondCell = metaRow.querySelector(`:scope > .${DIAMOND_CELL_CLASS}`);
    if (!diamondCell) {
        diamondCell = document.createElement('div');
        diamondCell.className = DIAMOND_CELL_CLASS;
        diamondCell.innerHTML = '<span class="mlm-diamond-glyph"></span>';
        if (modelCell) {
            metaRow.insertBefore(diamondCell, modelCell);
        } else {
            metaRow.appendChild(diamondCell);
        }
    } else if (modelCell && diamondCell.nextElementSibling !== modelCell) {
        metaRow.insertBefore(diamondCell, modelCell);
    }
}

function startGenTicker() {
    stopGenTicker();
    const scheduleNext = () => {
        if (!_isGenerating || !_active) {
            _genTimerId = null;
            return;
        }
        const delay = document.hidden ? 1000 : 220;
        _genTimerId = setTimeout(() => {
            if (!_isGenerating || !_active) {
                _genTimerId = null;
                return;
            }
            applySchemeBMotionToActiveBotMessage();
            scheduleNext();
        }, delay);
    };
    scheduleNext();
}

function stopGenTicker() {
    if (_genTimerId !== null) {
        clearTimeout(_genTimerId);
        _genTimerId = null;
    }
}

function trimTrailingPhantomBreaks(mes) {
    if (!mes || (_isGenerating && mes.classList.contains('last_mes'))) return;
    const mesText = mes.querySelector(':scope > .mes_block > .mes_text');
    if (!mesText || mesText.querySelector('.edit_textarea')) return;

    const MEDIA_SEL = 'img, svg, iframe, video, audio, canvas, input, button, select, textarea, hr, table';
    for (const p of Array.from(mesText.querySelectorAll(':scope > p'))) {
        if (!p.textContent.trim() && !p.querySelector(MEDIA_SEL)) {
            p.remove();
        }
    }

    const paras = mesText.querySelectorAll(':scope > p');
    if (!paras.length) return;
    const lastP = paras[paras.length - 1];
    let cur = lastP.lastChild;
    while (cur) {
        if (cur.nodeType === 3 && !cur.nodeValue.trim()) {
            cur = cur.previousSibling;
            continue;
        }
        if (cur.nodeType === 8) {
            cur = cur.previousSibling;
            continue;
        }
        if (cur.nodeType === 1 && cur.tagName === 'BR') {
            const prev = cur.previousSibling;
            cur.remove();
            cur = prev;
            continue;
        }
        break;
    }
}

function processSingleMessage(mes) {
    if (!mes || mes.classList.contains('smallSysMes')) return;
    trimTrailingPhantomBreaks(mes);
    const wrapper = mes.querySelector(':scope > .mesAvatarWrapper');
    if (!wrapper) return;

    const isRight = computeIsRightAvatar(mes);
    mes.classList.toggle(RIGHT_CLASS, isRight);

    const chName = mes.querySelector('.mes_block > .ch_name');
    if (!chName) return;

    const hostContainer = ensureHeaderCardContainer(chName);
    if (isMessageScreenshotActive()) {
        ensureScreenshotButtonOnMessage(mes);
    }
    syncEmptyActionRowState(chName);
    syncActionRowAutoFit(chName);

    if (!_relocateEnabled) {
        restoreStatsForMessage(mes);
        syncAvatarCardAlignment(mes);
        return;
    }

    const metaRow = getOrCreateMetaRow(hostContainer);
    if (!metaRow) {
        syncAvatarCardAlignment(mes);
        return;
    }

    // Relocate stats from wrapper into metaRow ahead of any live diamond or 4th model cell
    const statsInWrapper = wrapper.querySelectorAll(`:scope > ${STAT_SELECTOR}`);
    statsInWrapper.forEach((node) => {
        node.dataset.mlmRelocated = '1';
        const beforeAnchor =
            metaRow.querySelector(`:scope > .${DIAMOND_CELL_CLASS}`)
            || metaRow.querySelector(`:scope > .${MODEL_CELL_CLASS}`);
        if (beforeAnchor) {
            metaRow.insertBefore(node, beforeAnchor);
        } else {
            metaRow.appendChild(node);
        }
    });

    // User messages: hide empty native .mes_timer and apply 3-col (with total uploaded prompt tokens) or 2-col layout
    const isUser = mes.getAttribute('is_user') === 'true';
    metaRow.querySelectorAll(':scope > .mes_timer').forEach((timerEl) => {
        timerEl.classList.toggle(HIDDEN_USER_TMR_CLASS, isUser);
    });
    syncUserPromptTokensCell(mes, metaRow, isUser);

    syncModelBadgeCell(mes, hostContainer, metaRow);
    syncAvatarCardAlignment(mes);
}

function clearFloorAvatarVars(mes) {
    if (!mes?.style) return;
    mes.style.removeProperty('--mlm-floor-avatar-w');
    mes.style.removeProperty('--mlm-floor-avatar-h');
    mes.style.removeProperty('--mlm-active-ava-w');
    mes.style.removeProperty('--mlm-floor-card-min-h');
    mes.style.removeProperty('--mlm-floor-card-h');
}

function setFloorPxVar(mes, propName, pxVal, threshold = 0.25) {
    const prevRaw = mes.style.getPropertyValue(propName);
    const prevNum = parseFloat(prevRaw);
    if (!Number.isFinite(prevNum) || Math.abs(prevNum - pxVal) >= threshold) {
        mes.style.setProperty(propName, `${+pxVal.toFixed(2)}px`);
        return true;
    }
    return false;
}

function ensureCardResizeObserver() {
    if (_cardResizeObserver || typeof ResizeObserver === 'undefined') return;
    _cardResizeObserver = new ResizeObserver((entries) => {
        if (!_active) return;
        for (const entry of entries) {
            const mes = entry.target?._mlmMesRef || entry.target?.closest?.('.mes');
            if (mes && mes.isConnected) {
                syncAvatarCardAlignment(mes);
            }
        }
    });
}

function syncAvatarCardAlignment(mes) {
    if (!mes || mes.classList.contains('smallSysMes')) return;
    const hideAvatars = document.body?.classList?.contains('hideChatAvatars');
    const isUser = mes.getAttribute('is_user') === 'true';
    const hideUser = isUser && document.body?.classList?.contains('mlm-ripple-hide-user');
    const chName = mes.querySelector(':scope > .mes_block > .ch_name');
    const card = _headerCardOn ? chName?.querySelector(`:scope > .${HEADER_CARD_CLASS}`) : null;
    const manualCardH = _cardCustomH > 0 ? _cardCustomH : 0;

    if (!_active || !_rippleEnabled || hideAvatars || hideUser) {
        mes.style.removeProperty('--mlm-floor-avatar-w');
        mes.style.removeProperty('--mlm-floor-avatar-h');
        mes.style.setProperty('--mlm-active-ava-w', '0px');
        if (manualCardH > 0) {
            setFloorPxVar(mes, '--mlm-floor-card-h', manualCardH);
            setFloorPxVar(mes, '--mlm-floor-card-min-h', manualCardH);
        } else {
            mes.style.removeProperty('--mlm-floor-card-h');
            mes.style.removeProperty('--mlm-floor-card-min-h');
        }
        const observeTarget = card || (_actionsAutoFit ? chName : null);
        if (observeTarget) {
            ensureCardResizeObserver();
            if (_cardResizeObserver && !_observedCards.has(observeTarget)) {
                observeTarget._mlmMesRef = mes;
                _observedCards.add(observeTarget);
                _cardResizeObserver.observe(observeTarget);
            }
        }
        syncActionRowAutoFit(chName);
        return;
    }

    const img = mes.querySelector(':scope > .mesAvatarWrapper .avatar img');
    if (img && !img.dataset.mlmDimLoadBound) {
        img.dataset.mlmDimLoadBound = '1';
        img.addEventListener('load', () => {
            if (_active && mes.isConnected) syncAvatarCardAlignment(mes);
        });
    }

    const observeTarget = card || (_actionsAutoFit ? chName : null);
    if (observeTarget) {
        ensureCardResizeObserver();
        if (_cardResizeObserver && !_observedCards.has(observeTarget)) {
            observeTarget._mlmMesRef = mes;
            _observedCards.add(observeTarget);
            _cardResizeObserver.observe(observeTarget);
        }
    }

    const isMobile = window.innerWidth <= 1000;
    const baseW = isMobile ? _avatarMobileW : _avatarDesktopW;
    const manualAvaH = isMobile ? _avatarMobileH : _avatarDesktopH;
    const hasNatural = Boolean(img && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0);
    const rawNatRatio = hasNatural ? (img.naturalHeight / img.naturalWidth) : _avatarRatio;
    const clampedNatRatio = Math.min(2.2, Math.max(0.65, rawNatRatio));

    let effectiveRatio = _avatarRatio;
    if (_ratioMode === 'square') {
        effectiveRatio = 1.0;
    } else if (_ratioMode === 'natural_fill') {
        effectiveRatio = clampedNatRatio;
    }

    const baseRatioH = Math.round(baseW * effectiveRatio);

    // Step 1: Set non-natural avatar width before measuring card height so text wrap is accurate
    if (_ratioMode !== 'natural_fill' || !hasNatural) {
        setFloorPxVar(mes, '--mlm-floor-avatar-w', baseW, 0.5);
        setFloorPxVar(mes, '--mlm-active-ava-w', baseW, 0.5);
    }

    // Step 2: Resolve Glass Panel Height & Avatar Height cleanly (supports all 4 auto/manual combinations)
    let finalH = baseRatioH;

    if (manualCardH > 0 && manualAvaH > 0) {
        // Both manually specified by user -> respect both strictly
        setFloorPxVar(mes, '--mlm-floor-card-h', manualCardH);
        setFloorPxVar(mes, '--mlm-floor-card-min-h', manualCardH);
        finalH = manualAvaH;
    } else if (manualCardH > 0) {
        // Glass panel height manually set, avatar height auto
        setFloorPxVar(mes, '--mlm-floor-card-h', manualCardH);
        setFloorPxVar(mes, '--mlm-floor-card-min-h', manualCardH);
        finalH = _matchCardHeight ? manualCardH : baseRatioH;
    } else if (manualAvaH > 0) {
        // Avatar height manually set, glass panel height auto
        mes.style.removeProperty('--mlm-floor-card-h');
        if (card && _matchCardHeight) {
            setFloorPxVar(mes, '--mlm-floor-card-min-h', manualAvaH);
            const cardRectH = card.getBoundingClientRect().height || card.offsetHeight || 0;
            finalH = cardRectH > 0 ? Math.max(manualAvaH, cardRectH) : manualAvaH;
        } else {
            mes.style.setProperty('--mlm-floor-card-min-h', '0px');
            finalH = manualAvaH;
        }
    } else {
        // Both Auto: card grows to at least baseRatioH, and avatar always fills 100.0% of card exact height
        mes.style.removeProperty('--mlm-floor-card-h');
        if (card && _matchCardHeight) {
            setFloorPxVar(mes, '--mlm-floor-card-min-h', baseRatioH);
            const cardRectH = card.getBoundingClientRect().height || card.offsetHeight || 0;
            finalH = cardRectH > 0 ? Math.max(baseRatioH, cardRectH) : baseRatioH;
        } else {
            setFloorPxVar(mes, '--mlm-floor-card-min-h', baseRatioH);
            finalH = baseRatioH;
        }
    }

    // Step 3: Natural aspect-ratio width adaptation when enabled
    if (_ratioMode === 'natural_fill' && hasNatural) {
        const mesW = mes.clientWidth || window.innerWidth || 390;
        const maxAllowedW = Math.round(Math.min(Math.max(baseW * 1.4, 150), mesW * (isMobile ? 0.42 : 0.32)));
        const minAllowedW = Math.round(Math.max(50, baseW * 0.65));
        const idealW = Math.round(finalH * (img.naturalWidth / img.naturalHeight));
        const targetW = Math.min(maxAllowedW, Math.max(minAllowedW, idealW));
        const widthChanged = setFloorPxVar(mes, '--mlm-floor-avatar-w', targetW, 1.5);
        setFloorPxVar(mes, '--mlm-active-ava-w', targetW, 1.5);
        if (widthChanged && card && _matchCardHeight && manualCardH === 0) {
            const cardHAfterW = card.getBoundingClientRect().height || card.offsetHeight || 0;
            if (cardHAfterW > 0) {
                finalH = Math.max(manualAvaH > 0 ? manualAvaH : baseRatioH, cardHAfterW);
            }
        }
    }

    // Step 4: Apply exact subpixel avatar height so bottom aligns flush with glass panel & hazard bar
    setFloorPxVar(mes, '--mlm-floor-avatar-h', finalH, 0.25);
    syncActionRowAutoFit(chName);
}

function ensureHostPromptRefs() {
    if (_hostRefsLoaded) return;
    _hostRefsLoaded = true;
    // Dynamic host imports (safe no-op in isolated sandboxes)
    import('/script.js').then((m) => {
        _hostScriptMod = m;
        if (_active && _userShowPromptTokens) refreshMesMeta();
    }).catch(() => {});
    import('/scripts/itemized-prompts.js').then((m) => {
        _hostItemizedMod = m;
        if (_active && _userShowPromptTokens) refreshMesMeta();
    }).catch(() => {});
    import('/scripts/openai.js').then((m) => {
        _hostOpenAiMod = m;
    }).catch(() => {});
}

function getHostItemizedPromptsArray() {
    if (Array.isArray(_hostItemizedMod?.itemizedPrompts)) return _hostItemizedMod.itemizedPrompts;
    if (Array.isArray(_hostScriptMod?.itemizedPrompts)) return _hostScriptMod.itemizedPrompts;
    return null;
}

function getHostPromptManagerTotal() {
    const pm = _hostOpenAiMod?.promptManager;
    if (!pm) return 0;
    const direct = Number(pm.tokenUsage);
    if (Number.isFinite(direct) && direct > 0) return Math.round(direct);
    const viaHandler = Number(pm.getTokenHandler?.()?.getTotal?.());
    if (Number.isFinite(viaHandler) && viaHandler > 0) return Math.round(viaHandler);
    const counts = pm.tokenHandler?.counts || pm.getTokenHandler?.()?.counts;
    if (counts && typeof counts === 'object') {
        let sum = 0;
        for (const v of Object.values(counts)) {
            const n = Number(v);
            if (Number.isFinite(n) && n > 0) sum += n;
        }
        if (sum > 0) return Math.round(sum);
    }
    return 0;
}

function extractTextFromPromptPayload(payload) {
    if (!payload) return { text: '', msgCount: 0 };
    if (typeof payload === 'string') return { text: payload, msgCount: 1 };
    const arr = Array.isArray(payload)
        ? payload
        : (Array.isArray(payload.chat) ? payload.chat : (Array.isArray(payload.prompt) ? payload.prompt : null));
    if (!arr) {
        if (typeof payload.prompt === 'string') return { text: payload.prompt, msgCount: 1 };
        if (typeof payload.finalPrompt === 'string') return { text: payload.finalPrompt, msgCount: 1 };
        return { text: '', msgCount: 0 };
    }
    const parts = [];
    let msgCount = 0;
    for (const item of arr) {
        if (!item) continue;
        msgCount++;
        if (typeof item === 'string') {
            parts.push(item);
            continue;
        }
        const c = item.content;
        if (typeof c === 'string') {
            parts.push(c);
        } else if (Array.isArray(c)) {
            for (const sub of c) {
                if (typeof sub === 'string') parts.push(sub);
                else if (typeof sub?.text === 'string') parts.push(sub.text);
            }
        }
        if (Array.isArray(item.tool_calls)) {
            try { parts.push(JSON.stringify(item.tool_calls)); } catch {}
        }
    }
    return { text: parts.join('\n'), msgCount };
}

function estimateTokensFallback(text, msgCount = 0) {
    if (!text) return 0;
    let cjk = 0;
    let other = 0;
    for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i);
        if (code >= 0x2E80 && code <= 0x9FFF) cjk++;
        else other++;
    }
    return Math.max(1, Math.round(cjk * 0.75 + other * 0.28 + msgCount * 3));
}

async function countPromptPayloadTokensAsync(payload, allowLivePm = false) {
    if (allowLivePm) {
        const pmTotal = getHostPromptManagerTotal();
        if (pmTotal > 0) return pmTotal;
    }
    const { text, msgCount } = extractTextFromPromptPayload(payload);
    if (!text) return 0;
    const ctx = globalThis.SillyTavern?.getContext?.();
    if (typeof ctx?.getTokenCountAsync === 'function') {
        try {
            const rawCount = Number(await ctx.getTokenCountAsync(text, 0));
            if (Number.isFinite(rawCount) && rawCount > 0) {
                return Math.round(rawCount + msgCount * 3);
            }
        } catch {}
    }
    return estimateTokensFallback(text, msgCount);
}

function formatPromptTokenBadge(tokens) {
    const n = Math.round(Number(tokens));
    if (!Number.isFinite(n) || n <= 0) return '';
    if (_userPromptTokenFormat === 'plain_full') return `${n}t`;
    if (_userPromptTokenFormat === 'arrow_k') {
        if (n >= 1000) {
            return `↑${(n / 1000).toFixed(1).replace(/\.0$/, '')}kt`;
        }
        return `↑${n}t`;
    }
    return `↑${n}t`;
}

function findLatestUserMessageIndex(chatArr) {
    if (!Array.isArray(chatArr)) return -1;
    for (let i = chatArr.length - 1; i >= 0; i--) {
        const m = chatArr[i];
        if (m && m.is_user && !m.is_system) return i;
    }
    return -1;
}

function findChatEntryForMes(chatArr, mes) {
    if (!Array.isArray(chatArr) || !mes) return { idx: -1, entry: null };
    const rawId = Number(mes.getAttribute('mesid'));
    if (Number.isFinite(rawId)) {
        if (chatArr[rawId] && chatArr[rawId].is_user) {
            return { idx: rawId, entry: chatArr[rawId] };
        }
        const byField = chatArr.findIndex(m => Number(m?.mesid) === rawId && m?.is_user);
        if (byField !== -1) return { idx: byField, entry: chatArr[byField] };
    }
    return { idx: -1, entry: null };
}

function recordPromptTokensOnUserFloor(userIdx, userEntry, totalTokens) {
    const rounded = Math.round(Number(totalTokens));
    if (!userEntry || !Number.isFinite(rounded) || rounded <= 0) return;
    userEntry.extra ??= {};
    userEntry.extra.mlm_prompt_tokens = rounded;

    const chatEl = document.getElementById('chat');
    if (!chatEl) return;
    const mesIdAttr = userEntry.mesid !== undefined ? userEntry.mesid : userIdx;
    const domMes = chatEl.querySelector(`.mes[is_user="true"][mesid="${mesIdAttr}"]`)
        || Array.from(chatEl.querySelectorAll('.mes[is_user="true"]')).pop();
    if (domMes) {
        const metaRow = domMes.querySelector(`.${META_ROW_CLASS}`);
        if (metaRow) syncUserPromptTokensCell(domMes, metaRow, true);
    }
}

async function captureTurnPromptTokens(payload) {
    if (!_active || _turnTokenCaptured) return;
    _turnTokenCaptured = true;
    const myEpoch = ++_captureEpoch;
    const ctx = globalThis.SillyTavern?.getContext?.();
    const chatArr = ctx?.chat;
    const uIdx = findLatestUserMessageIndex(chatArr);
    if (uIdx === -1) return;
    const userEntry = chatArr[uIdx];

    // Prefer zero-overhead live promptManager tokenUsage before falling back to at most 1 tokenization call
    const pmTotal = getHostPromptManagerTotal();
    if (pmTotal > 0) {
        recordPromptTokensOnUserFloor(uIdx, userEntry, pmTotal);
        return;
    }

    const total = await countPromptPayloadTokensAsync(payload, false);
    if (!_active || myEpoch !== _captureEpoch || total <= 0) return;
    recordPromptTokensOnUserFloor(uIdx, userEntry, total);
}

/**
 * Release heavy rawPrompt / finalPrompt / prompts buffers from historical itemizedPrompts
 * so Luker mobile WebView heap does not grow monotonically across turns.
 * - Preserves the latest 2 entries completely untouched.
 * - For older entries, backs up oaiTotalTokens into the corresponding user floor's
 *   extra.mlm_prompt_tokens (if missing), then strips rawPrompt / finalPrompt / prompts[].
 * - Caps total itemizedPrompts length at 40 entries (truncating oldest first).
 */
export function pruneStaleItemizedPrompts(itemizedOverride = null, chatOverride = null) {
    const itemized = Array.isArray(itemizedOverride) ? itemizedOverride : getHostItemizedPromptsArray();
    if (!Array.isArray(itemized) || itemized.length === 0) {
        return { pruned: 0, truncated: 0, backedUp: 0, remaining: 0 };
    }
    const ctx = globalThis.SillyTavern?.getContext?.();
    const chatArr = Array.isArray(chatOverride) ? chatOverride : (Array.isArray(ctx?.chat) ? ctx.chat : null);

    const findPrecedingUserForReply = (replyMesId) => {
        if (!Array.isArray(chatArr) || !Number.isFinite(replyMesId) || replyMesId < 0) return null;
        let replyIdx = -1;
        if (chatArr[replyMesId] && (chatArr[replyMesId].mesid === undefined || Number(chatArr[replyMesId].mesid) === replyMesId)) {
            replyIdx = replyMesId;
        } else {
            replyIdx = chatArr.findIndex((m) => Number(m?.mesid) === replyMesId);
        }
        if (replyIdx <= 0) return null;
        for (let i = replyIdx - 1; i >= 0; i--) {
            const m = chatArr[i];
            if (!m || m.is_system) continue;
            if (m.is_user) return m;
            break;
        }
        return null;
    };

    let pruned = 0;
    let backedUp = 0;
    const keepFullFrom = Math.max(0, itemized.length - 2);
    for (let i = 0; i < keepFullFrom; i++) {
        const it = itemized[i];
        if (!it || typeof it !== 'object') continue;
        const oaiTot = Number(it.oaiTotalTokens);
        if (Number.isFinite(oaiTot) && oaiTot > 0) {
            const userEntry = findPrecedingUserForReply(Number(it.mesId));
            if (userEntry) {
                userEntry.extra ??= {};
                if (!Number(userEntry.extra.mlm_prompt_tokens)) {
                    userEntry.extra.mlm_prompt_tokens = Math.round(oaiTot);
                    backedUp++;
                }
            }
        }
        let touched = false;
        if ('rawPrompt' in it) {
            delete it.rawPrompt;
            touched = true;
        }
        if ('finalPrompt' in it) {
            delete it.finalPrompt;
            touched = true;
        }
        if (Array.isArray(it.prompts) && it.prompts.length > 0) {
            it.prompts.length = 0;
            touched = true;
        }
        if (touched) pruned++;
    }

    let truncated = 0;
    if (itemized.length > 40) {
        truncated = itemized.length - 40;
        itemized.splice(0, truncated);
    }

    return { pruned, truncated, backedUp, remaining: itemized.length };
}

function trySyncFromItemizedForUserIdx(chatArr, uIdx, userEntry) {
    const itemized = getHostItemizedPromptsArray();
    if (!itemized || !itemized.length || !Array.isArray(chatArr)) return 0;

    let replyMesId = -1;
    for (let k = uIdx + 1; k < chatArr.length; k++) {
        const m = chatArr[k];
        if (!m || m.is_system) continue;
        if (m.is_user) break;
        replyMesId = m.mesid !== undefined ? Number(m.mesid) : k;
        break;
    }
    if (replyMesId < 0) return 0;

    const hit = itemized.find(it => Number(it?.mesId) === replyMesId);
    if (!hit) return 0;

    const oaiTot = Number(hit.oaiTotalTokens);
    if (Number.isFinite(oaiTot) && oaiTot > 0) {
        const rounded = Math.round(oaiTot);
        userEntry.extra ??= {};
        userEntry.extra.mlm_prompt_tokens = rounded;
        return rounded;
    }

    const raw = hit.rawPrompt || hit.finalPrompt;
    if (raw && !_pendingBackfillIds.has(replyMesId)) {
        _pendingBackfillIds.add(replyMesId);
        countPromptPayloadTokensAsync(raw, false).then((cnt) => {
            _pendingBackfillIds.delete(replyMesId);
            if (cnt > 0 && _active) {
                recordPromptTokensOnUserFloor(uIdx, userEntry, cnt);
            }
        }).catch(() => {
            _pendingBackfillIds.delete(replyMesId);
        });
    }
    return 0;
}

function syncUserPromptTokensCell(mes, metaRow, isUser) {
    let cell = metaRow.querySelector(`:scope > .${USER_PROMPT_TOK_CLASS}`);
    if (!isUser || !_userShowPromptTokens) {
        if (cell) cell.remove();
        metaRow.classList.remove(USER_THREE_COL_CLASS);
        metaRow.classList.toggle(USER_TWO_COL_CLASS, isUser);
        return;
    }

    ensureHostPromptRefs();
    metaRow.classList.remove(USER_TWO_COL_CLASS);
    metaRow.classList.add(USER_THREE_COL_CLASS);

    if (!cell) {
        cell = document.createElement('div');
        cell.className = USER_PROMPT_TOK_CLASS;
    }
    const tokAnchor = metaRow.querySelector(':scope > .tokenCounterDisplay');
    if (tokAnchor) {
        if (cell.nextElementSibling !== tokAnchor) {
            metaRow.insertBefore(cell, tokAnchor);
        }
    } else if (cell.parentElement !== metaRow) {
        metaRow.appendChild(cell);
    }

    const ctx = globalThis.SillyTavern?.getContext?.();
    const chatArr = ctx?.chat;
    const { idx, entry } = findChatEntryForMes(chatArr, mes);

    let promptTokens = Number(entry?.extra?.mlm_prompt_tokens || entry?.extra?.prompt_tokens || 0);
    if ((!Number.isFinite(promptTokens) || promptTokens <= 0) && entry && idx >= 0) {
        promptTokens = trySyncFromItemizedForUserIdx(chatArr, idx, entry);
    }

    let label = formatPromptTokenBadge(promptTokens);
    if (!label) {
        const latestU = findLatestUserMessageIndex(chatArr);
        if (_isGenerating && idx !== -1 && idx === latestU) {
            label = '↑...';
        } else {
            label = '--';
        }
    }

    if (cell.dataset.mlmRenderedLabel !== label) {
        cell.dataset.mlmRenderedLabel = label;
        if (label.startsWith('↑')) {
            cell.innerHTML = `<span class="mlm-upload-arrow">↑</span><span>${label.slice(1)}</span>`;
        } else {
            cell.textContent = label;
        }
    }
    cell.title = promptTokens > 0
        ? `本轮发送总上下文 Token：${Math.round(promptTokens)}`
        : '本轮发送总上下文 Token（生成请求组装后自动记录）';
}

function restoreStatsForMessage(mes) {
    const wrapper = mes.querySelector(':scope > .mesAvatarWrapper');
    const chName = mes.querySelector('.mes_block > .ch_name');
    if (!chName) return;

    chName.querySelectorAll(`.${MODEL_ROW_CLASS}`).forEach(n => n.remove());

    const metaRow = chName.querySelector(`.${META_ROW_CLASS}`);
    if (metaRow) {
        clearLiveMotionOnRow(metaRow);
        metaRow.querySelectorAll(`:scope > .${MODEL_CELL_CLASS}, :scope > .${USER_PROMPT_TOK_CLASS}`).forEach(n => n.remove());
        metaRow.classList.remove(USER_THREE_COL_CLASS, USER_TWO_COL_CLASS);
        if (wrapper) {
            Array.from(metaRow.querySelectorAll(STAT_SELECTOR)).forEach((node) => {
                delete node.dataset.mlmRelocated;
                node.classList.remove(HIDDEN_USER_TMR_CLASS);
                wrapper.appendChild(node);
            });
        }
        metaRow.remove();
    }

    const card = chName.querySelector(`:scope > .${HEADER_CARD_CLASS}`);
    if (card && !_headerCardOn) {
        while (card.firstChild) {
            chName.insertBefore(card.firstChild, card);
        }
        card.remove();
    }
}

export function refreshMesMeta() {
    if (!_active) return;
    ensureChatObserver();
    const chat = document.getElementById('chat');
    if (!chat) return;
    chat.querySelectorAll('.mes:not(.smallSysMes)').forEach(processSingleMessage);
    applySchemeBMotionToActiveBotMessage();
}

function onGenStart(type, _params, dryRun) {
    if (dryRun || type === 'quiet' || type === 'impersonate') return;
    _turnTokenCaptured = false;
    if (!_isGenerating) {
        _isGenerating = true;
        _genStartMs = Date.now();
    }
    refreshMesMeta();
    applySchemeBMotionToActiveBotMessage();
    if (_liveMotionOn && _relocateEnabled) {
        startGenTicker();
    }
}

function onPromptReadyEvent(eventData) {
    if (!eventData || eventData.dryRun) return;
    captureTurnPromptTokens(eventData.chat || eventData.prompt || eventData);
}

function onGenerateAfterDataEvent(generateData, dryRun) {
    if (dryRun || !generateData) return;
    captureTurnPromptTokens(generateData.prompt || generateData);
}

function onStreamTick() {
    const wasGenerating = _isGenerating;
    if (!_isGenerating) {
        _isGenerating = true;
        _genStartMs = _genStartMs || Date.now();
    }
    const now = Date.now();
    if (!wasGenerating || now - _lastStreamTickAt >= 250) {
        _lastStreamTickAt = now;
        if (_streamTickTimer) {
            clearTimeout(_streamTickTimer);
            _streamTickTimer = null;
        }
        applySchemeBMotionToActiveBotMessage();
        return;
    }
    if (_streamTickTimer) return;
    _streamTickTimer = setTimeout(() => {
        _streamTickTimer = null;
        _lastStreamTickAt = Date.now();
        if (_active && _isGenerating) {
            applySchemeBMotionToActiveBotMessage();
        }
    }, Math.max(20, 250 - (now - _lastStreamTickAt)));
}

function syncLatestTurnFromItemizedOaiTotal() {
    const ctx = globalThis.SillyTavern?.getContext?.();
    const chatArr = ctx?.chat;
    const uIdx = findLatestUserMessageIndex(chatArr);
    if (uIdx < 0 || !chatArr[uIdx]) return false;
    const itemized = getHostItemizedPromptsArray();
    if (!Array.isArray(itemized) || !itemized.length) return false;
    let replyMesId = -1;
    for (let k = uIdx + 1; k < chatArr.length; k++) {
        const m = chatArr[k];
        if (!m || m.is_system) continue;
        if (m.is_user) break;
        replyMesId = m.mesid !== undefined ? Number(m.mesid) : k;
        break;
    }
    if (replyMesId < 0) return false;
    const hit = itemized.find((it) => Number(it?.mesId) === replyMesId);
    const oaiTot = Number(hit?.oaiTotalTokens);
    if (Number.isFinite(oaiTot) && oaiTot > 0) {
        recordPromptTokensOnUserFloor(uIdx, chatArr[uIdx], oaiTot);
        return true;
    }
    return false;
}

function onGenEnd() {
    _isGenerating = false;
    _genStartMs = 0;
    _turnTokenCaptured = false;
    stopGenTicker();
    if (_streamTickTimer) {
        clearTimeout(_streamTickTimer);
        _streamTickTimer = null;
    }
    if (_postGenSyncTimer) {
        clearTimeout(_postGenSyncTimer);
        _postGenSyncTimer = null;
    }
    refreshMesMeta();
    // Pick up itemizedPrompts (oaiTotalTokens) right after finishGenerating() pushes additionalPromptStuff,
    // then prune older heavy rawPrompt/finalPrompt buffers to prevent mobile WebView memory creep.
    _postGenSyncTimer = setTimeout(() => {
        _postGenSyncTimer = null;
        if (!_active) return;
        if (_userShowPromptTokens) {
            syncLatestTurnFromItemizedOaiTotal();
            refreshMesMeta();
        }
        pruneStaleItemizedPrompts();
    }, 120);
}

function onChatChanged() {
    onGenEnd();
    pruneStaleItemizedPrompts();
}

function refreshSingleMesById(mesId) {
    if (!_active) return;
    const id = Number(mesId);
    if (Number.isFinite(id)) {
        const target = document.querySelector(`#chat .mes[mesid="${id}"]`);
        if (target) {
            processSingleMessage(target);
            if (_isGenerating) applySchemeBMotionToActiveBotMessage();
            return;
        }
    }
    refreshMesMeta();
}

function bindHostEvents() {
    if (_boundEvents.length > 0) return;
    const ctx = globalThis.SillyTavern?.getContext?.();
    const eventSource = ctx?.eventSource;
    const eventTypes = ctx?.event_types || ctx?.eventTypes;
    if (!eventSource || !eventTypes) return;

    const map = [
        [eventTypes.APP_READY,                  () => refreshMesMeta()],
        [eventTypes.CHARACTER_MESSAGE_RENDERED, (id) => refreshSingleMesById(id)],
        [eventTypes.USER_MESSAGE_RENDERED,      (id) => refreshSingleMesById(id)],
        [eventTypes.MESSAGE_SWIPED,             (id) => refreshSingleMesById(id)],
        [eventTypes.MESSAGE_UPDATED,            (id) => refreshSingleMesById(id)],
        [eventTypes.CHAT_CHANGED,                 onChatChanged],
        [eventTypes.CHAT_COMPLETION_PROMPT_READY, onPromptReadyEvent],
        [eventTypes.GENERATE_AFTER_DATA,          onGenerateAfterDataEvent],
        [eventTypes.GENERATION_AFTER_COMMANDS,    onGenStart],
        [eventTypes.GENERATION_STARTED,         onGenStart],
        [eventTypes.STREAM_TOKEN_RECEIVED,      onStreamTick],
        [eventTypes.GENERATION_STOPPED,         onGenEnd],
        [eventTypes.GENERATION_ENDED,           onGenEnd],
    ];

    for (const [eventName, handler] of map) {
        if (!eventName) continue;
        eventSource.on(eventName, handler);
        _boundEvents.push({ eventSource, eventName, handler });
    }
}

function unbindHostEvents() {
    for (const { eventSource, eventName, handler } of _boundEvents) {
        try {
            eventSource.removeListener?.(eventName, handler);
            eventSource.off?.(eventName, handler);
        } catch (err) {
            // ignore teardown error
        }
    }
    _boundEvents = [];
}

function ensureChatObserver() {
    const chat = document.getElementById('chat');
    if (chat && chat === _observedChat && _observer) return;

    if (_observer) {
        _observer.disconnect();
        _observer = null;
    }
    _observedChat = chat || null;

    if (!chat) {
        if (!_domWatchObserver && document.body) {
            _domWatchObserver = new MutationObserver(() => {
                if (document.getElementById('chat')) {
                    _domWatchObserver.disconnect();
                    _domWatchObserver = null;
                    refreshMesMeta();
                }
            });
            _domWatchObserver.observe(document.body, { childList: true, subtree: true });
        }
        return;
    }

    if (_domWatchObserver) {
        _domWatchObserver.disconnect();
        _domWatchObserver = null;
    }

    _observer = new MutationObserver((mutations) => {
        const touchedMes = new Set();
        for (const m of mutations) {
            if (m.type !== 'childList' || m.addedNodes.length === 0) continue;
            const target = m.target;
            if (
                target?.classList?.contains(META_ROW_CLASS)
                || target?.classList?.contains(MODEL_ROW_CLASS)
                || target?.classList?.contains(HEADER_CARD_CLASS)
                || target?.classList?.contains(DIAMOND_CELL_CLASS)
                || target?.classList?.contains(MODEL_CELL_CLASS)
                || target?.classList?.contains(USER_PROMPT_TOK_CLASS)
                || target?.closest?.(`.${MODEL_CELL_CLASS}, .${MODEL_ROW_CLASS}, .${USER_PROMPT_TOK_CLASS}, .mes_text, .mes_reasoning_details`)
            ) {
                continue;
            }
            for (const added of m.addedNodes) {
                if (added.nodeType !== 1) continue;
                if (added.classList?.contains('mes')) {
                    touchedMes.add(added);
                } else {
                    const parentMes = added.closest?.('.mes');
                    if (parentMes) touchedMes.add(parentMes);
                    else if (added.querySelectorAll) {
                        added.querySelectorAll('.mes').forEach(el => touchedMes.add(el));
                    }
                }
            }
        }
        if (touchedMes.size > 0) {
            touchedMes.forEach(processSingleMessage);
            if (_isGenerating) applySchemeBMotionToActiveBotMessage();
        }
    });

    _observer.observe(chat, { childList: true, subtree: true });
}

export function activateMesMeta(options = {}) {
    _relocateEnabled   = options.relocateEnabled !== false;
    _headerCardOn      = options.headerCardEnabled !== false;
    _liveMotionOn      = options.liveMetaMotionEnabled !== false;
    _forceUserLeft     = !!options.forceUserAvatarLeft;
    _hideAllActions    = !!options.hideAllActionsRow;
    _actionsAutoFit    = options.actionsAutoFit !== false;
    _actionsSize       = Number(options.actionsSize) || 13.5;
    _actionsStyleOn    = !!options.actionsStyleEnabled;
    _hiddenActKeys     = Array.isArray(options.hiddenActionKeys) ? [...options.hiddenActionKeys] : [];

    _modelBadgeOn      = options.modelBadgeEnabled !== false;
    _modelCustomName   = options.modelCustomName !== undefined ? String(options.modelCustomName) : 'Gemini 4 Carbon';
    _modelIconId       = options.modelIconId || 'builtin:gemini-4color';
    _modelBadgeDisplay = options.modelBadgeDisplay || 'icon_and_name';
    _modelGridMode     = options.modelGridMode || 'smart';
    _modelPreferNative = !!options.modelPreferNativeExtra;

    _userShowPromptTokens  = options.userShowPromptTokens !== false;
    _userPromptTokenFormat = options.userPromptTokenFormat || 'arrow_full';

    _rippleEnabled         = options.rippleAvatarEnabled !== false;
    _matchCardHeight       = options.rippleMatchCardHeight !== false;
    _ratioMode             = options.rippleRatioMode || 'fixed';
    _avatarDesktopW        = Number(options.rippleAvatarWidth) || 180;
    _avatarDesktopH        = Math.max(0, Number(options.rippleAvatarHeight) || 0);
    _avatarMobileW         = Number(options.rippleAvatarMobileWidth) || 100;
    _avatarMobileH         = Math.max(0, Number(options.rippleAvatarMobileHeight) || 0);
    _avatarRatio           = Number(options.rippleAvatarRatio) || 1.5;
    _cardCustomH           = Math.max(0, Number(options.headerCardHeight) || 0);
    _cardWidthPct          = Number(options.headerCardWidth) || 100;

    if (!_fontSyncBound) {
        _fontSyncBound = true;
        const onFontReadyResync = () => {
            if (_active) refreshMesMeta();
        };
        document.fonts?.ready?.then(onFontReadyResync).catch(() => {});
        globalThis.addEventListener?.('mlm:vault-font-loaded', onFontReadyResync);
    }

    if (_active) {
        syncHiddenActionsStylesheet();
        bindHostEvents();
        refreshMesMeta();
        return;
    }
    _active = true;
    syncHiddenActionsStylesheet();
    ensureChatObserver();
    bindHostEvents();
    refreshMesMeta();
    log(MODULE, 'Activated header & meta manager', {
        relocateEnabled: _relocateEnabled,
        headerCardOn: _headerCardOn,
        liveMotionOn: _liveMotionOn,
        modelBadgeOn: _modelBadgeOn,
    });
}

export function deactivateMesMeta() {
    if (!_active) return;
    _active = false;
    _isGenerating = false;
    _turnTokenCaptured = false;
    stopGenTicker();
    if (_streamTickTimer) {
        clearTimeout(_streamTickTimer);
        _streamTickTimer = null;
    }
    if (_postGenSyncTimer) {
        clearTimeout(_postGenSyncTimer);
        _postGenSyncTimer = null;
    }

    if (_observer) {
        _observer.disconnect();
        _observer = null;
    }
    if (_domWatchObserver) {
        _domWatchObserver.disconnect();
        _domWatchObserver = null;
    }
    if (_cardResizeObserver) {
        _cardResizeObserver.disconnect();
        _cardResizeObserver = null;
    }
    _observedCards = new WeakSet();
    _observedChat = null;
    unbindHostEvents();
    document.getElementById(ACT_STYLE_TAG_ID)?.remove();

    const chat = document.getElementById('chat');
    if (chat) {
        const prevCardFlag = _headerCardOn;
        _headerCardOn = false;
        chat.querySelectorAll('.mes').forEach((mes) => {
            clearFloorAvatarVars(mes);
            mes.querySelectorAll(`.${EMPTY_ACT_ROW_CLASS}`).forEach(r => r.classList.remove(EMPTY_ACT_ROW_CLASS));
            mes.querySelectorAll('.mes_buttons, .lacommon--quickActions').forEach(r => r.style.removeProperty('--mlm-row-actions-max-fs'));
            restoreStatsForMessage(mes);
            mes.classList.remove(RIGHT_CLASS);
        });
        _headerCardOn = prevCardFlag;
    }
    log(MODULE, 'Deactivated header & meta manager');
}
