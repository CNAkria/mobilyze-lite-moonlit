/**
 * @file mobilyze-lite-moonlit/typing-indicator.js
 * @description Built-in replacement for SillyTavern's Extension-TypingIndicator, fused directly
 *              into Mobilyze Lite · Moonlit. Supports full custom text templates (with optional
 *              {{char}}, {{user}}, {{model}}, {{time}} macros or complete whole-line replacement),
 *              quick presets, live elapsed ticker, and static preview mode.
 */

'use strict';

import { log } from './logger.js';

const MODULE       = 'typing-indicator';
const INDICATOR_ID = 'mlm_typing_indicator';

let _active         = false;
let _isGenerating   = false;
let _streamSeen     = false;
let _previewForced  = false;
let _genStartMs     = 0;
let _tickerId       = null;
let _boundEvents    = [];

let _options = {
    builtinEnabled:  true,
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

export function formatTypingTemplate(rawTemplate, opts = _options, startMs = _genStartMs) {
    const ctx = getCtx();
    const charName = resolveCharName(ctx);
    const userName = resolveUserName(ctx);
    const modelName = String(opts.modelCustomName || 'AI').trim() || 'AI';
    const elapsedSec = startMs ? Math.max(0.1, (Date.now() - startMs) / 1000).toFixed(1) + 's' : '0.0s';

    const tpl = String(rawTemplate ?? '').trim() || '{{char}} 正在输入...';
    let rendered = tpl
        .replace(/\{\{\s*char\s*\}\}/gi, charName)
        .replace(/\{\{\s*user\s*\}\}/gi, userName)
        .replace(/\{\{\s*model\s*\}\}/gi, modelName)
        .replace(/\{\{\s*time\s*\}\}/gi, elapsedSec);

    if (opts.showElapsed && !/\{\{\s*time\s*\}\}/i.test(tpl)) {
        rendered += ` (${elapsedSec})`;
    }
    return rendered;
}

function removeIndicatorNode() {
    document.getElementById(INDICATOR_ID)?.remove();
}

function syncIndicatorDom() {
    if (!_active || !_options.builtinEnabled) {
        removeIndicatorNode();
        return;
    }

    const shouldShow = _previewForced || (_isGenerating && !(_options.hideOnStream && _streamSeen));
    if (!shouldShow) {
        removeIndicatorNode();
        return;
    }

    const chat = document.getElementById('chat');
    if (!chat) return;

    const text = formatTypingTemplate(_options.customText, _options, _genStartMs || Date.now());
    let el = document.getElementById(INDICATOR_ID);
    const wasAtBottom = Math.ceil(chat.scrollTop + chat.clientHeight) >= chat.scrollHeight - 24;

    if (!el) {
        el = document.createElement('div');
        el.id = INDICATOR_ID;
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

function startElapsedTickerIfNeeded() {
    stopElapsedTicker();
    const needsTick = _options.showElapsed || /\{\{\s*time\s*\}\}/i.test(String(_options.customText || ''));
    if (!needsTick) return;
    _tickerId = setInterval(() => {
        if ((!_isGenerating && !_previewForced) || !_active) {
            stopElapsedTicker();
            return;
        }
        syncIndicatorDom();
    }, 200);
}

function stopElapsedTicker() {
    if (_tickerId !== null) {
        clearInterval(_tickerId);
        _tickerId = null;
    }
}

function onGenStart(type, _params, dryRun) {
    if (dryRun || type === 'quiet' || type === 'impersonate') return;
    _isGenerating = true;
    _streamSeen = false;
    _genStartMs = _genStartMs || Date.now();
    syncIndicatorDom();
    startElapsedTickerIfNeeded();
}

function onStreamToken(text) {
    if (!_isGenerating) {
        _isGenerating = true;
        _genStartMs = _genStartMs || Date.now();
    }
    if (text && String(text).trim() && String(text) !== '...') {
        _streamSeen = true;
    }
    syncIndicatorDom();
}

function onGenEnd() {
    _isGenerating = false;
    _streamSeen = false;
    _genStartMs = 0;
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

export function setTypingPreviewForced(forced) {
    _previewForced = Boolean(forced);
    if (_previewForced && !_genStartMs) {
        _genStartMs = Date.now();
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
        customText:      opts.customText !== undefined ? String(opts.customText) : '{{char}} 正在输入...',
        hideOnStream:    !!opts.hideOnStream,
        showElapsed:     !!opts.showElapsed,
        modelCustomName: opts.modelCustomName || 'Gemini 4 Carbon',
    };

    if (!_active) {
        _active = true;
        log(MODULE, 'Activated built-in typing indicator');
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
    _genStartMs = 0;
    stopElapsedTicker();
    unbindHostEvents();
    removeIndicatorNode();
}
