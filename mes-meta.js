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

const MODULE                = 'mes-meta';
const HEADER_CARD_CLASS     = 'mlm-header-card';
const META_ROW_CLASS        = 'mlm-mes-meta';
const MODEL_ROW_CLASS       = 'mlm-model-row';
const HAS_MODEL_CLASS       = 'mlm-has-model-cell';
const USER_TWO_COL_CLASS    = 'mlm-user-two-col';
const HIDDEN_USER_TMR_CLASS = 'mlm-hidden-user-timer';
const MODEL_CELL_CLASS      = 'mlm-model-cell';
const RIGHT_CLASS           = 'mlm-avatar-right';
const GEN_META_CLASS        = 'mlm-meta-generating';
const DIAMOND_CELL_CLASS    = 'mlm-live-diamond-cell';
const FALLBACK_TMR_CLASS    = 'mlm-fallback-timer';
const HIDDEN_GEN_CLASS      = 'mlm-hidden-during-gen';
const STAT_SELECTOR         = '.mesIDDisplay, .mes_timer, .tokenCounterDisplay';

let _active          = false;
let _relocateEnabled = true;
let _headerCardOn    = true;
let _liveMotionOn    = true;
let _forceUserLeft   = false;

let _modelBadgeOn        = true;
let _modelCustomName     = 'Gemini 4 Carbon';
let _modelIconId         = 'builtin:gemini-4color';
let _modelBadgeDisplay   = 'icon_and_name';
let _modelGridMode       = 'smart';
let _modelPreferNative   = false;

let _isGenerating    = false;
let _genStartMs      = 0;
let _genTimerId      = null;

let _observer         = null;
let _observedChat     = null;
let _domWatchObserver = null;
let _boundEvents      = [];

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
                img.style.filter = '';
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
    _genTimerId = setInterval(() => {
        if (!_isGenerating || !_active) {
            stopGenTicker();
            return;
        }
        applySchemeBMotionToActiveBotMessage();
    }, 200);
}

function stopGenTicker() {
    if (_genTimerId !== null) {
        clearInterval(_genTimerId);
        _genTimerId = null;
    }
}

function processSingleMessage(mes) {
    if (!mes || mes.classList.contains('smallSysMes')) return;
    const wrapper = mes.querySelector(':scope > .mesAvatarWrapper');
    if (!wrapper) return;

    const isRight = computeIsRightAvatar(mes);
    mes.classList.toggle(RIGHT_CLASS, isRight);

    const chName = mes.querySelector('.mes_block > .ch_name');
    if (!chName) return;

    const hostContainer = ensureHeaderCardContainer(chName);

    if (!_relocateEnabled) {
        restoreStatsForMessage(mes);
        return;
    }

    const metaRow = getOrCreateMetaRow(hostContainer);
    if (!metaRow) return;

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

    // Enforce strict 2-column layout on user messages (SillyTavern keeps an empty .mes_timer in user DOM)
    const isUser = mes.getAttribute('is_user') === 'true';
    metaRow.classList.toggle(USER_TWO_COL_CLASS, isUser);
    metaRow.querySelectorAll(':scope > .mes_timer').forEach((timerEl) => {
        timerEl.classList.toggle(HIDDEN_USER_TMR_CLASS, isUser);
    });

    syncModelBadgeCell(mes, hostContainer, metaRow);
}

function restoreStatsForMessage(mes) {
    const wrapper = mes.querySelector(':scope > .mesAvatarWrapper');
    const chName = mes.querySelector('.mes_block > .ch_name');
    if (!chName) return;

    chName.querySelectorAll(`.${MODEL_ROW_CLASS}`).forEach(n => n.remove());

    const metaRow = chName.querySelector(`.${META_ROW_CLASS}`);
    if (metaRow) {
        clearLiveMotionOnRow(metaRow);
        metaRow.querySelectorAll(`:scope > .${MODEL_CELL_CLASS}`).forEach(n => n.remove());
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
    if (!_isGenerating) {
        _isGenerating = true;
        _genStartMs = Date.now();
    }
    applySchemeBMotionToActiveBotMessage();
    if (_liveMotionOn && _relocateEnabled) {
        startGenTicker();
    }
}

function onStreamTick() {
    if (!_isGenerating) {
        _isGenerating = true;
        _genStartMs = _genStartMs || Date.now();
    }
    applySchemeBMotionToActiveBotMessage();
}

function onGenEnd() {
    _isGenerating = false;
    _genStartMs = 0;
    stopGenTicker();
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
        [eventTypes.CHARACTER_MESSAGE_RENDERED, () => refreshMesMeta()],
        [eventTypes.USER_MESSAGE_RENDERED,      () => refreshMesMeta()],
        [eventTypes.MESSAGE_SWIPED,             () => refreshMesMeta()],
        [eventTypes.MESSAGE_UPDATED,            () => refreshMesMeta()],
        [eventTypes.CHAT_CHANGED,               () => onGenEnd()],
        [eventTypes.GENERATION_AFTER_COMMANDS,  onGenStart],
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
                || target?.closest?.(`.${MODEL_CELL_CLASS}, .${MODEL_ROW_CLASS}, .mes_text, .mes_reasoning_details`)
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

    _modelBadgeOn      = options.modelBadgeEnabled !== false;
    _modelCustomName   = options.modelCustomName !== undefined ? String(options.modelCustomName) : 'Gemini 4 Carbon';
    _modelIconId       = options.modelIconId || 'builtin:gemini-4color';
    _modelBadgeDisplay = options.modelBadgeDisplay || 'icon_and_name';
    _modelGridMode     = options.modelGridMode || 'smart';
    _modelPreferNative = !!options.modelPreferNativeExtra;

    if (_active) {
        bindHostEvents();
        refreshMesMeta();
        return;
    }
    _active = true;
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
    stopGenTicker();

    if (_observer) {
        _observer.disconnect();
        _observer = null;
    }
    if (_domWatchObserver) {
        _domWatchObserver.disconnect();
        _domWatchObserver = null;
    }
    _observedChat = null;
    unbindHostEvents();

    const chat = document.getElementById('chat');
    if (chat) {
        const prevCardFlag = _headerCardOn;
        _headerCardOn = false;
        chat.querySelectorAll('.mes').forEach((mes) => {
            restoreStatsForMessage(mes);
            mes.classList.remove(RIGHT_CLASS);
        });
        _headerCardOn = prevCardFlag;
    }
    log(MODULE, 'Deactivated header & meta manager');
}
