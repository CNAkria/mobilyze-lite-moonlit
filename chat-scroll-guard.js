/**
 * @file mobilyze-lite-moonlit/chat-scroll-guard.js
 * @description Independent smart landing controller decoupled from SillyTavern's native
 *              power_user.auto_scroll_chat_to_bottom:
 *              - Keeps native auto_scroll OFF so AI generation/streaming NEVER hijacks your scroll
 *                while reading earlier floors.
 *              - Automatically lands at the top of the latest floor (or bottom, configurable) ONLY
 *                when cold-starting Luker or entering/switching to a chat.
 *              - Immediately yields on any user touch, pointer, or wheel input.
 */

'use strict';

import { log } from './logger.js';
import { scrollToFloorLocked, cancelActiveFloorLock } from './floor-navigator.js';

const MODULE = 'scroll-guard';

let _active          = false;
let _alignMode       = 'top'; // 'top' (latest floor head below top bar) | 'bottom'
let _scrollOnSend    = false;
let _boundEvents     = [];
let _bootChatObs     = null;
let _bootTimeout     = null;
let _pendingTimer    = null;
let _lastLandedSig   = '';
let _pendingTriggerSeq = 0;

function getCtx() {
    return globalThis.SillyTavern?.getContext?.() ?? null;
}

function getCurrentLandingSignature() {
    const ctx = getCtx();
    const chatId = String(ctx?.getCurrentChatId?.() || ctx?.chatId || '');
    const lastMes = document.querySelector('#chat .mes.last_mes')
        || Array.from(document.querySelectorAll('#chat .mes[mesid]')).at(-1);
    const lastId = lastMes?.getAttribute?.('mesid') ?? '';
    return `${chatId}::${lastId}`;
}

export function landOnLatestFloor({ force = false, alignOverride = null, reason = 'enter' } = {}) {
    if (!_active) return false;
    const chatEl = document.getElementById('chat');
    if (!chatEl) return false;

    const lastMes = chatEl.querySelector(':scope > .mes.last_mes')
        || Array.from(chatEl.querySelectorAll(':scope > .mes[mesid]')).at(-1);
    if (!lastMes) return false;

    const sig = getCurrentLandingSignature();
    if (!force && sig && sig === _lastLandedSig) {
        return false;
    }
    _lastLandedSig = sig;

    const rawId = lastMes.getAttribute('mesid');
    const targetId = rawId !== null && rawId !== '' && Number.isFinite(Number(rawId))
        ? Number(rawId)
        : 'last';

    const align = alignOverride || _alignMode || 'top';
    const ok = scrollToFloorLocked(targetId, {
        align,
        topPadding: 8,
        maxDurationMs: 1450,
        stableMs: 260,
        flash: false,
    });
    if (ok) {
        log(MODULE, 'Landed on latest floor', { reason, targetId, align });
    }
    return ok;
}

function scheduleLandOnLatest(reason = 'chat_changed', { force = false, alignOverride = null } = {}) {
    if (!_active) return;
    const seq = ++_pendingTriggerSeq;
    if (_pendingTimer) {
        clearTimeout(_pendingTimer);
        _pendingTimer = null;
    }

    let attempts = 0;
    const tryLand = () => {
        if (!_active || seq !== _pendingTriggerSeq) return;
        attempts += 1;
        const chatEl = document.getElementById('chat');
        const hasMes = Boolean(chatEl?.querySelector(':scope > .mes[mesid]'));
        if (hasMes) {
            landOnLatestFloor({ force, alignOverride, reason });
            return;
        }
        if (attempts < 25) {
            _pendingTimer = setTimeout(tryLand, 120);
        }
    };

    // Wait briefly for printMessages() DOM commit to complete before landing
    _pendingTimer = setTimeout(tryLand, 90);
}

function stopBootObserver() {
    if (_bootChatObs) {
        _bootChatObs.disconnect();
        _bootChatObs = null;
    }
    if (_bootTimeout) {
        clearTimeout(_bootTimeout);
        _bootTimeout = null;
    }
}

function armColdBootWatch() {
    stopBootObserver();
    if (!_active) return;

    const chatEl = document.getElementById('chat');
    if (chatEl?.querySelector(':scope > .mes[mesid]')) {
        scheduleLandOnLatest('cold_boot_immediate');
        return;
    }

    if (typeof MutationObserver !== 'function') return;
    const watchRoot = chatEl || document.body;
    if (!watchRoot) return;

    _bootChatObs = new MutationObserver(() => {
        if (!_active) {
            stopBootObserver();
            return;
        }
        const curChat = document.getElementById('chat');
        if (curChat?.querySelector(':scope > .mes[mesid]')) {
            stopBootObserver();
            scheduleLandOnLatest('cold_boot_mounted');
        }
    });
    _bootChatObs.observe(watchRoot, { childList: true, subtree: !chatEl });
    _bootTimeout = setTimeout(stopBootObserver, 8000);
}

function bindEvents() {
    if (_boundEvents.length > 0) return;
    const ctx = getCtx();
    const es = ctx?.eventSource;
    const et = ctx?.event_types || ctx?.eventTypes;
    if (!es || !et) return;

    const onChatEnter = () => {
        if (!_active) return;
        _lastLandedSig = '';
        scheduleLandOnLatest('chat_changed', { force: true });
    };

    const onAppReady = () => {
        if (!_active) return;
        scheduleLandOnLatest('app_ready', { force: false });
    };

    const onUserSent = () => {
        if (!_active || !_scrollOnSend) return;
        scheduleLandOnLatest('user_sent', { force: true, alignOverride: 'bottom' });
    };

    // STRICTLY never bind MESSAGE_RECEIVED / GENERATION_ENDED / STREAM_TOKEN_RECEIVED
    const pairs = [
        [et.CHAT_CHANGED, onChatEnter],
        [et.APP_READY, onAppReady],
        [et.MESSAGE_SENT, onUserSent],
    ];
    for (const [name, fn] of pairs) {
        if (!name) continue;
        es.on(name, fn);
        _boundEvents.push({ es, name, fn });
    }
}

function unbindEvents() {
    for (const { es, name, fn } of _boundEvents) {
        try {
            es.removeListener?.(name, fn);
            es.off?.(name, fn);
        } catch {}
    }
    _boundEvents = [];
}

export function activateChatScrollGuard(options = {}) {
    _alignMode = options.alignMode === 'bottom' ? 'bottom' : 'top';
    _scrollOnSend = Boolean(options.scrollOnUserSend);

    const wasActive = _active;
    _active = true;
    bindEvents();
    if (!wasActive) {
        armColdBootWatch();
        log(MODULE, 'Activated auto-latest-on-enter scroll guard', {
            alignMode: _alignMode,
            scrollOnUserSend: _scrollOnSend,
        });
    }
}

export function deactivateChatScrollGuard() {
    _active = false;
    _lastLandedSig = '';
    if (_pendingTimer) {
        clearTimeout(_pendingTimer);
        _pendingTimer = null;
    }
    stopBootObserver();
    unbindEvents();
    cancelActiveFloorLock();
}
