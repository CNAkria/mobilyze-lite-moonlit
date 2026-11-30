/**
 * @file mobilyze-lite-moonlit/mes-meta.js
 * @description Detects left/right avatar float placement (.mlm-avatar-right) and optionally
 *              relocates .mesIDDisplay, .mes_timer, and .tokenCounterDisplay from under the
 *              avatar into a compact horizontal row under the message header action buttons.
 */

'use strict';

import { log } from './logger.js';

const MODULE = 'mes-meta';
const META_ROW_CLASS = 'mlm-mes-meta';
const RIGHT_CLASS = 'mlm-avatar-right';
const STAT_SELECTOR = '.mesIDDisplay, .mes_timer, .tokenCounterDisplay';

let _active = false;
let _relocateEnabled = true;
let _observer = null;
let _observedChat = null;
let _domWatchObserver = null;
let _debounceTimer = null;
let _boundEvents = [];

function isRightFloatedAvatar(mes, wrapper) {
    if (!wrapper) return false;
    const computedFloat = getComputedStyle(wrapper).float;
    if (computedFloat === 'right') return true;
    if (computedFloat === 'left') return false;

    if (mes.getAttribute('is_user') === 'true' && document.body.classList.contains('bubblechat')) {
        const computedDir = getComputedStyle(mes).flexDirection;
        if (computedDir === 'row-reverse') return true;
    }
    return false;
}

function getOrCreateMetaRow(mes) {
    const chName = mes.querySelector('.mes_block > .ch_name');
    if (!chName) return null;

    let row = chName.querySelector(`:scope > .${META_ROW_CLASS}`);
    if (!row) {
        row = document.createElement('div');
        row.className = META_ROW_CLASS;

        const quickActions = chName.querySelector(':scope > .lacommon--quickActions');
        const mesButtons = chName.querySelector(':scope > .mes_buttons');
        const anchor = quickActions || mesButtons || chName.lastElementChild;
        if (anchor && anchor.nextSibling) {
            chName.insertBefore(row, anchor.nextSibling);
        } else {
            chName.appendChild(row);
        }
    }
    return row;
}

function relocateStatsForMessage(mes) {
    const wrapper = mes.querySelector(':scope > .mesAvatarWrapper');
    if (!wrapper) return;

    const isRight = isRightFloatedAvatar(mes, wrapper);
    mes.classList.toggle(RIGHT_CLASS, isRight);

    if (!_relocateEnabled) {
        restoreStatsForMessage(mes);
        return;
    }

    const stats = wrapper.querySelectorAll(`:scope > ${STAT_SELECTOR}`);
    if (!stats.length) return;

    const metaRow = getOrCreateMetaRow(mes);
    if (!metaRow) return;

    stats.forEach((node) => {
        if (!node.dataset.mlmRelocated) {
            node.dataset.mlmRelocated = '1';
        }
        if (node.parentElement !== metaRow) {
            metaRow.appendChild(node);
        }
    });
}

function restoreStatsForMessage(mes) {
    const wrapper = mes.querySelector(':scope > .mesAvatarWrapper');
    const metaRow = mes.querySelector(`.mes_block > .ch_name > .${META_ROW_CLASS}`);
    if (metaRow && wrapper) {
        const stats = Array.from(metaRow.children);
        stats.forEach((node) => {
            delete node.dataset.mlmRelocated;
            wrapper.appendChild(node);
        });
    }
    if (metaRow && metaRow.children.length === 0) {
        metaRow.remove();
    }
}

export function refreshMesMeta() {
    if (!_active) return;
    ensureChatObserver();
    const chat = document.getElementById('chat');
    if (!chat) return;
    chat.querySelectorAll('.mes:not(.smallSysMes)').forEach(relocateStatsForMessage);
}

function scheduleRefresh() {
    if (!_active) return;
    clearTimeout(_debounceTimer);
    _debounceTimer = setTimeout(() => {
        refreshMesMeta();
        if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => {
                if (_active) refreshMesMeta();
            });
        }
    }, 50);
}

function bindHostEvents() {
    if (_boundEvents.length > 0) return;
    const ctx = globalThis.SillyTavern?.getContext?.();
    const eventSource = ctx?.eventSource;
    const eventTypes = ctx?.event_types;
    if (!eventSource || !eventTypes) return;

    const candidateEvents = [
        eventTypes.APP_READY,
        eventTypes.CHARACTER_MESSAGE_RENDERED,
        eventTypes.USER_MESSAGE_RENDERED,
        eventTypes.MESSAGE_SWIPED,
        eventTypes.MESSAGE_UPDATED,
        eventTypes.CHAT_CHANGED,
    ].filter(Boolean);

    for (const eventName of candidateEvents) {
        const handler = () => scheduleRefresh();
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
    if (chat && chat === _observedChat && _observer) {
        return;
    }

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
        for (const m of mutations) {
            if (m.type === 'childList' && m.addedNodes.length > 0) {
                const target = m.target;
                if (target?.classList?.contains(META_ROW_CLASS)) continue;
                scheduleRefresh();
                return;
            }
        }
    });

    _observer.observe(chat, { childList: true, subtree: true });
}

export function activateMesMeta(relocateEnabled) {
    _relocateEnabled = !!relocateEnabled;
    if (_active) {
        bindHostEvents();
        refreshMesMeta();
        return;
    }
    _active = true;
    ensureChatObserver();
    bindHostEvents();
    refreshMesMeta();
    log(MODULE, 'Activated message meta layout manager', { relocateEnabled: _relocateEnabled });
}

export function deactivateMesMeta() {
    if (!_active) return;
    _active = false;
    clearTimeout(_debounceTimer);
    _debounceTimer = null;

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
        chat.querySelectorAll('.mes').forEach((mes) => {
            restoreStatsForMessage(mes);
            mes.classList.remove(RIGHT_CLASS);
        });
    }
    log(MODULE, 'Deactivated message meta layout manager');
}
