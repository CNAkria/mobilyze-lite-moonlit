/**
 * @file mobilyze-lite-moonlit/typing-indicator.js
 * @description Built-in replacement for SillyTavern's Extension-TypingIndicator, fused directly
 *              into Mobilyze Lite · Moonlit. Supports:
 *              - Two placement modes: 'chat_bottom' (classic row at bottom of #chat) or
 *                'replace_input' (in-place replacement of #send_textarea inside #send_form during
 *                generation, turning the input bar into a unified thinking capsule with tap-to-edit).
 *              - Custom text templates ({{char}}, {{user}}, {{model}}, {{time}} or whole-line text),
 *                quick presets, live elapsed ticker, and static preview mode.
 */

'use strict';

import { log } from './logger.js';

const MODULE           = 'typing-indicator';
const CHAT_IND_ID      = 'mlm_typing_indicator';
const INBOX_SLOT_ID    = 'mlm_inbox_typing_slot';
const INBOX_ACTIVE_CLS = 'mlm-inbox-typing-active';

let _active                  = false;
let _isGenerating            = false;
let _streamSeen              = false;
let _previewForced           = false;
let _dismissedForCurrentTurn = false;
let _genStartMs              = 0;
let _lastStreamSyncAt        = 0;
let _tickerId                = null;
let _boundEvents             = [];
let _onPreviewChange         = null;

let _options = {
    builtinEnabled:  true,
    placement:       'replace_input', // 'replace_input' | 'chat_bottom'
    customText:      '{{char}} 正在输入...',
    hideOnStream:    false,
    showElapsed:     false,
    modelCustomName: 'Gemini 4 Carbon',
};

function getCtx() {
    return globalThis.SillyTavern?.getContext?.() ?? null;
}

function resolveCharName(ctx) {
    if (ctx?.name2 && String(ctx.name2).trim()) {
        return String(ctx.name2).trim();
    }
    const chat = ctx?.chat;
    if (Array.isArray(chat)) {
        for (let i = chat.length - 1; i >= 0; i--) {
            const m = chat[i];
            if (m && !m.is_user && !m.is_system && String(m.name || '').trim()) {
                return String(m.name).trim();
            }
        }
    }
    return 'AI';
}

function resolveUserName(ctx) {
    if (ctx?.name1 && String(ctx.name1).trim()) {
        return String(ctx.name1).trim();
    }
    return 'User';
}

export function formatTypingParts(rawTemplate, opts = _options, startMs = _genStartMs) {
    const ctx = getCtx();
    const charName = resolveCharName(ctx);
    const userName = resolveUserName(ctx);
    const modelName = String(opts.modelCustomName || 'AI').trim() || 'AI';
    const elapsedSec = startMs ? Math.max(0.1, (Date.now() - startMs) / 1000).toFixed(1) + 's' : '0.0s';

    const tpl = String(rawTemplate ?? '').trim() || '{{char}} 正在输入...';
    const suffixTime = (opts.showElapsed && !/\{\{\s*time\s*\}\}/i.test(tpl)) ? ` (${elapsedSec})` : '';

    const subCommon = (s) => s
        .replace(/\{\{\s*user\s*\}\}/gi, userName)
        .replace(/\{\{\s*model\s*\}\}/gi, modelName)
        .replace(/\{\{\s*time\s*\}\}/gi, elapsedSec);

    const charMatch = tpl.match(/^(.*?)\{\{\s*char\s*\}\}([\s\S]*)$/i);
    if (charMatch) {
        const prefix = subCommon(charMatch[1]);
        const rest = subCommon(charMatch[2].replace(/\{\{\s*char\s*\}\}/gi, charName)) + suffixTime;
        return {
            fullText: prefix + charName + rest,
            charLead: prefix + charName,
            statusTail: rest,
        };
    }

    const full = subCommon(tpl) + suffixTime;
    return { fullText: full, charLead: '', statusTail: full };
}

export function formatTypingTemplate(rawTemplate, opts = _options, startMs = _genStartMs) {
    return formatTypingParts(rawTemplate, opts, startMs).fullText;
}

function removeChatIndicatorNode() {
    document.getElementById(CHAT_IND_ID)?.remove();
}

function removeInboxSlotNode() {
    document.getElementById(INBOX_SLOT_ID)?.remove();
    document.getElementById('send_form')?.classList?.remove(INBOX_ACTIVE_CLS);
}

function removeAllIndicatorNodes() {
    removeChatIndicatorNode();
    removeInboxSlotNode();
}

function syncChatBottomIndicator(text) {
    removeInboxSlotNode();
    const chat = document.getElementById('chat');
    if (!chat) return;

    let el = document.getElementById(CHAT_IND_ID);
    const wasAtBottom = Math.ceil(chat.scrollTop + chat.clientHeight) >= chat.scrollHeight - 24;

    if (!el) {
        el = document.createElement('div');
        el.id = CHAT_IND_ID;
        el.className = 'typing_indicator mlm-typing-indicator';
        const span = document.createElement('span');
        span.className = 'mlm-typing-text';
        span.textContent = text;
        el.appendChild(span);
        chat.appendChild(el);
        if (wasAtBottom) {
            chat.scrollTop = chat.scrollHeight;
        }
    } else {
        if (el.parentElement !== chat || chat.lastElementChild !== el) {
            chat.appendChild(el);
        }
        let span = el.querySelector('.mlm-typing-text');
        if (!span) {
            el.innerHTML = '';
            span = document.createElement('span');
            span.className = 'mlm-typing-text';
            el.appendChild(span);
        }
        if (span.textContent !== text) {
            span.textContent = text;
        }
    }
}

function syncInboxReplaceIndicator(parts) {
    removeChatIndicatorNode();
    const ta = document.getElementById('send_textarea');
    const sendForm = document.getElementById('send_form');
    if (!ta || !ta.parentElement || !sendForm) {
        syncChatBottomIndicator(parts.fullText);
        return;
    }

    sendForm.classList.add(INBOX_ACTIVE_CLS);
    let slot = document.getElementById(INBOX_SLOT_ID);
    if (!slot) {
        slot = document.createElement('div');
        slot.id = INBOX_SLOT_ID;
        slot.className = 'mlm-inbox-typing-slot';
        slot.title = '点按可临时切回输入框打字';

        const main = document.createElement('span');
        main.className = 'mlm-inbox-typing-main';
        const leadEl = document.createElement('span');
        leadEl.className = 'mlm-typing-char-lead';
        const tailEl = document.createElement('span');
        tailEl.className = 'mlm-typing-status-tail';
        main.append(leadEl, tailEl);
        slot.appendChild(main);

        slot.addEventListener('click', (ev) => {
            ev.stopPropagation();
            if (_previewForced) {
                setTypingPreviewForced(false);
                if (typeof _onPreviewChange === 'function') _onPreviewChange(false);
            } else {
                _dismissedForCurrentTurn = true;
                syncIndicatorDom();
            }
            setTimeout(() => {
                document.getElementById('send_textarea')?.focus?.();
            }, 10);
        });

        ta.parentElement.insertBefore(slot, ta);
    } else if (slot.nextElementSibling !== ta) {
        ta.parentElement.insertBefore(slot, ta);
    }

    const leadEl = slot.querySelector('.mlm-typing-char-lead');
    const tailEl = slot.querySelector('.mlm-typing-status-tail');
    if (leadEl) {
        leadEl.style.display = parts.charLead ? 'inline-block' : 'none';
        if (leadEl.textContent !== parts.charLead) leadEl.textContent = parts.charLead;
    }
    if (tailEl && tailEl.textContent !== parts.statusTail) {
        tailEl.textContent = parts.statusTail;
    }
}

function syncIndicatorDom() {
    if (!_active || !_options.builtinEnabled) {
        removeAllIndicatorNodes();
        return;
    }

    const genVisible = _isGenerating && !(_options.hideOnStream && _streamSeen) && !_dismissedForCurrentTurn;
    const shouldShow = _previewForced || genVisible;
    if (!shouldShow) {
        removeAllIndicatorNodes();
        return;
    }

    const parts = formatTypingParts(_options.customText, _options, _genStartMs || Date.now());
    if (_options.placement === 'replace_input') {
        syncInboxReplaceIndicator(parts);
    } else {
        syncChatBottomIndicator(parts.fullText);
    }
}

function startElapsedTickerIfNeeded() {
    stopElapsedTicker();
    const needsTick = _options.showElapsed || /\{\{\s*time\s*\}\}/i.test(String(_options.customText || ''));
    if (!needsTick) return;
    const scheduleNext = () => {
        if ((!_isGenerating && !_previewForced) || !_active) {
            _tickerId = null;
            return;
        }
        const delay = document.hidden ? 1000 : 220;
        _tickerId = setTimeout(() => {
            if ((!_isGenerating && !_previewForced) || !_active) {
                _tickerId = null;
                return;
            }
            syncIndicatorDom();
            scheduleNext();
        }, delay);
    };
    scheduleNext();
}

function stopElapsedTicker() {
    if (_tickerId !== null) {
        clearTimeout(_tickerId);
        _tickerId = null;
    }
}

function onGenStart(type, _params, dryRun) {
    if (dryRun || type === 'quiet' || type === 'impersonate') return;
    _isGenerating = true;
    _streamSeen = false;
    _dismissedForCurrentTurn = false;
    _lastStreamSyncAt = 0;
    _genStartMs = _genStartMs || Date.now();
    syncIndicatorDom();
    startElapsedTickerIfNeeded();
}

function onStreamToken(text) {
    let stateChanged = false;
    if (!_isGenerating) {
        _isGenerating = true;
        _genStartMs = _genStartMs || Date.now();
        stateChanged = true;
    }
    if (!_streamSeen && text && String(text).trim() && String(text) !== '...') {
        _streamSeen = true;
        stateChanged = true;
    }
    if (stateChanged) {
        _lastStreamSyncAt = Date.now();
        syncIndicatorDom();
        startElapsedTickerIfNeeded();
        return;
    }
    // Already active: short-circuit when hidden or dismissed, otherwise throttle DOM sync to 250ms
    if ((_options.hideOnStream && _streamSeen) || _dismissedForCurrentTurn) return;
    const now = Date.now();
    if (now - _lastStreamSyncAt < 250) return;
    _lastStreamSyncAt = now;
    syncIndicatorDom();
}

function onGenEnd() {
    _isGenerating = false;
    _streamSeen = false;
    _dismissedForCurrentTurn = false;
    _genStartMs = 0;
    _lastStreamSyncAt = 0;
    if (!_previewForced) {
        stopElapsedTicker();
    }
    syncIndicatorDom();
}

function bindHostEvents() {
    if (_boundEvents.length > 0) return;
    const ctx = getCtx();
    const eventSource = ctx?.eventSource;
    const eventTypes = ctx?.event_types || ctx?.eventTypes;
    if (!eventSource || !eventTypes) return;

    const pairs = [
        [eventTypes.GENERATION_AFTER_COMMANDS, onGenStart],
        [eventTypes.GENERATION_STARTED,        onGenStart],
        [eventTypes.STREAM_TOKEN_RECEIVED,     onStreamToken],
        [eventTypes.GENERATION_STOPPED,        onGenEnd],
        [eventTypes.GENERATION_ENDED,          onGenEnd],
        [eventTypes.CHAT_CHANGED,              onGenEnd],
    ];

    for (const [evName, handler] of pairs) {
        if (!evName) continue;
        eventSource.on(evName, handler);
        _boundEvents.push({ eventSource, evName, handler });
    }
}

function unbindHostEvents() {
    for (const { eventSource, evName, handler } of _boundEvents) {
        try {
            eventSource.removeListener?.(evName, handler);
            eventSource.off?.(evName, handler);
        } catch {
            // ignore
        }
    }
    _boundEvents = [];
}

export function setTypingPreviewForced(forced, onChangeCb) {
    if (typeof onChangeCb === 'function') _onPreviewChange = onChangeCb;
    _previewForced = Boolean(forced);
    if (_previewForced) {
        _dismissedForCurrentTurn = false;
        if (!_genStartMs) _genStartMs = Date.now();
    }
    syncIndicatorDom();
    if (_previewForced) startElapsedTickerIfNeeded();
    else if (!_isGenerating) stopElapsedTicker();
}

export function isTypingPreviewForced() {
    return _previewForced;
}

export function activateTypingIndicator(opts = {}) {
    _options = {
        builtinEnabled:  opts.builtinEnabled !== false,
        placement:       opts.placement === 'chat_bottom' ? 'chat_bottom' : 'replace_input',
        customText:      opts.customText !== undefined ? String(opts.customText) : '{{char}} 正在输入...',
        hideOnStream:    !!opts.hideOnStream,
        showElapsed:     !!opts.showElapsed,
        modelCustomName: opts.modelCustomName || 'Gemini 4 Carbon',
    };

    if (!_active) {
        _active = true;
        log(MODULE, 'Activated built-in typing indicator', { placement: _options.placement });
    }
    bindHostEvents();
    syncIndicatorDom();
    if (_isGenerating || _previewForced) {
        startElapsedTickerIfNeeded();
    }
}

export function deactivateTypingIndicator() {
    _active = false;
    _isGenerating = false;
    _streamSeen = false;
    _previewForced = false;
    _dismissedForCurrentTurn = false;
    _genStartMs = 0;
    _lastStreamSyncAt = 0;
    stopElapsedTicker();
    unbindHostEvents();
    removeAllIndicatorNodes();
}
