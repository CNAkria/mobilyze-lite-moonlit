/**
 * @file mobilyze-lite-moonlit/luker-notifier.js
 * @description Fused & fixed Luker Android / Browser Live Thinking & Completion System Notifier.
 *              Fixes all 4 real-device failure causes from standalone luker-live-notifier:
 *              1. Immediate tracking on generation start (optional wait-for-first-token) + inspects
 *                 streamingProcessor.reasoningHandler.reasoning even when STREAM_TOKEN_RECEIVED
 *                 emits empty displayText during long reasoning phases.
 *              2. True background detection via blur/focus/pagehide, bypassing Luker MainActivity's
 *                 1000ms forceWebViewVisibleRunnable fake visibilityState='visible' that caused
 *                 native power-user.js to suppress completion alerts and wipe progress cards.
 *              3. Configurable progress refresh interval (default 2s, deduplicated) to avoid
 *                 Android 12-16 OEM notification rate-limiting, plus targeted post-wipe re-assert.
 *              4. Seamless compatibility with luker-reply-queue bridge & automatic takeover guard.
 */

'use strict';

import { log, warn } from './logger.js';

const MODULE            = 'luker-notifier';
const QUEUE_STATE_EVENT = 'luker_reply_queue:state_changed';
const BADGE_ID          = 'mlm-notifier-badge';

const INLINE_THINK_OPEN_RE   = /<(think|thought|thinking|antThinking)\b[^>]*>/i;
const INLINE_THINK_CLOSED_RE = /<(think|thought|thinking|antThinking)\b[^>]*>([\s\S]*?)<\/\1>/gi;
const INLINE_THINK_TAIL_RE   = /<(think|thought|thinking|antThinking)\b[^>]*>([\s\S]*)$/i;

let _active          = false;
let _tickTimer       = null;
let _testTimer       = null;
let _reassertTimers  = [];
let _webProgressNote = null;
let _lastPushSig     = '';
let _lastPushAt      = 0;
let _isTrulyBg       = false;
let _boundEvents     = [];
let _domCleanups     = [];

let _opts = {
    enabled:            true,
    firstTokenOnly:     false,
    refreshIntervalSec: 1,
    backgroundOnly:     false,
    alertOnComplete:    true,
    alertOnError:       true,
    alertInForeground:  false,
    showFloatingBadge:  false,
    thinkingText:       '正在思考...',
};

const _gen = {
    inProgress:      false,
    genType:         'normal',
    speakerName:     '',
    genStartMs:      0,
    firstTokenMs:    null,
    thinkingStartMs: null,
    bodyStartMs:     null,
    frozenThinkSec:  0,
    reasoningChars:  0,
    bodyChars:       0,
    hasAnyToken:     false,
    streamEventSeen: false,
    lastStreamText:  '',
    stoppedByUser:   false,
};

function getCtx() {
    return globalThis.SillyTavern?.getContext?.() ?? null;
}

export function hasLukerAndroidProgressBridge() {
    return typeof globalThis.LukerAndroid === 'object'
        && globalThis.LukerAndroid !== null
        && typeof globalThis.LukerAndroid.notifyMessageProgress === 'function'
        && typeof globalThis.LukerAndroid.clearMessageProgressNotification === 'function';
}

export function hasLukerAndroidAlertBridge() {
    return typeof globalThis.LukerAndroid === 'object'
        && globalThis.LukerAndroid !== null
        && typeof globalThis.LukerAndroid.notifyMessageFinished === 'function';
}

export function hasLegacyNotifierConflict() {
    return Boolean(document.getElementById('lln-settings-root'));
}

function hasWebNotifications() {
    return typeof globalThis.Notification === 'function';
}

function getQueueBridgeSnapshot() {
    try {
        const snap = globalThis.__LukerReplyQueueBridge?.getSnapshot?.();
        if (snap && typeof snap === 'object') return snap;
    } catch {}
    return null;
}

function resolveThinkingPhrase() {
    const raw = String(_opts.thinkingText || '').trim();
    if (!raw) return '正在思考...';
    const stripped = raw
        .replace(/\{\{\s*(?:char|user|model|time)\s*\}\}/gi, '')
        .replace(/^[\s·•:：\-—|]+/, '')
        .trim();
    return stripped || '正在思考...';
}

function formatCompactSec(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${m}分${String(rem).padStart(2, '0')}秒`;
}

function formatDetailedSec(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    if (s < 60) return `${s} 秒`;
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${m}分${String(rem).padStart(2, '0')}秒（${s}s）`;
}

function countChars(str) {
    return String(str || '').replace(/\s+/g, '').length;
}

function resolveSpeakerName() {
    const ctx = getCtx();
    if (!ctx) return 'Luker';
    if (ctx.name2 && String(ctx.name2).trim()) return String(ctx.name2).trim();
    const chat = ctx.chat;
    if (Array.isArray(chat)) {
        for (let i = chat.length - 1; i >= 0; i--) {
            const m = chat[i];
            if (m && !m.is_user && !m.is_system && String(m.name || '').trim()) {
                return String(m.name).trim();
            }
        }
    }
    return 'Luker';
}

function inspectLiveStream() {
    const ctx = getCtx();
    const sp = ctx?.streamingProcessor;
    const nativeReasoning = String(sp?.reasoningHandler?.reasoning || '');
    let rawText = '';
    if (sp && typeof sp.result === 'string' && sp.result !== '...') {
        rawText = sp.result;
    } else if (_gen.lastStreamText && _gen.lastStreamText !== '...') {
        rawText = _gen.lastStreamText;
    }

    let inlineReasoning = '';
    let strippedBody = rawText;

    if (strippedBody && INLINE_THINK_OPEN_RE.test(strippedBody)) {
        strippedBody = strippedBody.replace(INLINE_THINK_CLOSED_RE, (_m, _tag, inner) => {
            inlineReasoning += inner || '';
            return '';
        });
        const tailMatch = strippedBody.match(INLINE_THINK_TAIL_RE);
        if (tailMatch) {
            inlineReasoning += tailMatch[2] || '';
            strippedBody = strippedBody.slice(0, tailMatch.index);
        }
    }

    strippedBody = strippedBody.replace(/<!--[\s\S]*?-->/g, '');

    const reasoningChars = countChars(nativeReasoning) + countChars(inlineReasoning);
    const bodyChars = countChars(strippedBody);
    const ttftReady = Boolean(sp && Number.isFinite(sp.timeToFirstToken) && sp.timeToFirstToken !== null);
    const hasAnyToken = reasoningChars > 0 || bodyChars > 0 || ttftReady || _gen.streamEventSeen;
    const handlerDurationMs = sp?.reasoningHandler?.getDuration?.();

    return {
        reasoningChars,
        bodyChars,
        hasAnyToken,
        handlerDurationMs: Number.isFinite(handlerDurationMs) && handlerDurationMs > 0 ? handlerDurationMs : null,
        spStartMs: sp?.timeStarted instanceof Date ? sp.timeStarted.getTime() : null,
    };
}

function updateFloatingBadge(text) {
    let el = document.getElementById(BADGE_ID);
    if (!_active || !_opts.enabled || !_opts.showFloatingBadge || !text) {
        if (el) el.remove();
        return;
    }
    if (!el && document.body) {
        el = document.createElement('div');
        el.id = BADGE_ID;
        el.style.cssText = 'position:fixed;top:46px;right:8px;z-index:26000;max-width:calc(100vw - 16px);padding:4px 10px;border-radius:999px;background:rgba(8,12,22,0.88);border:1px solid rgba(0,255,135,0.45);color:#e2fbe8;font-size:11.5px;pointer-events:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:0 4px 16px rgba(0,0,0,0.45);';
        const bodyPos = globalThis.getComputedStyle(document.body).position;
        if (bodyPos !== 'static' || document.documentElement.getBoundingClientRect().height < 50) {
            el.style.position = 'absolute';
        }
        document.body.appendChild(el);
    }
    if (el) el.textContent = text;
}

function closeWebProgress() {
    if (_webProgressNote) {
        try { _webProgressNote.close(); } catch {}
        _webProgressNote = null;
    }
}

function clearProgressNotification() {
    _lastPushSig = '';
    _lastPushAt = 0;
    updateFloatingBadge('');
    closeWebProgress();
    if (hasLukerAndroidProgressBridge()) {
        try { globalThis.LukerAndroid.clearMessageProgressNotification(); } catch {}
    }
}

function pushProgressNotification(title, body, force = false) {
    if (!_active || !_opts.enabled) return;

    updateFloatingBadge(`${title} ｜ ${body}`);

    if (_opts.backgroundOnly && !_isTrulyBg) {
        return;
    }

    const sig = `${title}\n${body}`;
    const now = Date.now();
    const intervalMs = Math.max(1000, Math.round((Number(_opts.refreshIntervalSec) || 1) * 1000));
    const minGapMs = Math.max(450, intervalMs - 220);

    if (!force && sig === _lastPushSig) return;
    if (!force && _lastPushAt && (now - _lastPushAt) < minGapMs) return;

    _lastPushSig = sig;
    _lastPushAt = now;

    if (hasLukerAndroidProgressBridge()) {
        try {
            globalThis.LukerAndroid.notifyMessageProgress(title, body);
            return;
        } catch (err) {
            warn(MODULE, 'LukerAndroid.notifyMessageProgress failed', { error: err?.message });
        }
    }

    if (hasWebNotifications() && Notification.permission === 'granted') {
        try {
            const n = new Notification(title, {
                body,
                tag: 'mlm-luker-live-progress',
                renotify: false,
                silent: true,
            });
            n.onclick = () => globalThis.focus?.();
            _webProgressNote = n;
        } catch {}
    }
}

export function pushLukerAlertNotification(title, body, bypassFgCheck = false) {
    if (!_active || !_opts.enabled) return false;
    clearProgressNotification();

    if (!bypassFgCheck && !_isTrulyBg && !_opts.alertInForeground) {
        return false;
    }

    if (hasLukerAndroidAlertBridge()) {
        try {
            globalThis.LukerAndroid.notifyMessageFinished(title, body);
            return true;
        } catch (err) {
            warn(MODULE, 'LukerAndroid.notifyMessageFinished failed', { error: err?.message });
        }
    }

    if (hasWebNotifications() && Notification.permission === 'granted') {
        try {
            const n = new Notification(title, {
                body,
                tag: 'mlm-luker-live-alert',
                renotify: true,
            });
            n.onclick = () => globalThis.focus?.();
            return true;
        } catch {}
    }
    return false;
}

function buildQueueDecorators(qSnap) {
    if (!qSnap) return { prefix: '', suffix: '' };
    if (!['running', 'cooldown', 'retrying'].includes(qSnap.status)) return { prefix: '', suffix: '' };
    const currentIdx = Math.min(
        qSnap.totalInRun || (qSnap.completedInRun + qSnap.pendingCount + 1),
        (qSnap.completedInRun || 0) + 1,
    );
    const total = Math.max(currentIdx, qSnap.totalInRun || currentIdx);
    const retryTag = qSnap.currentAttempt > 1 ? `·重试${qSnap.currentAttempt - 1}/${qSnap.maxRetries}` : '';
    return {
        prefix: `[队列 ${currentIdx}/${total}${retryTag}] `,
        suffix: qSnap.pendingCount > 0 ? ` ｜ 待发 ${qSnap.pendingCount} 层` : ' ｜ 队列末层',
    };
}

function tickUpdate(force = false) {
    if (!_active || !_opts.enabled) {
        clearProgressNotification();
        stopTicker();
        return;
    }

    const now = Date.now();
    const qSnap = getQueueBridgeSnapshot();

    if (_gen.inProgress) {
        const live = inspectLiveStream();
        if (live.spStartMs && (!_gen.genStartMs || live.spStartMs < _gen.genStartMs)) {
            _gen.genStartMs = live.spStartMs;
        }
        _gen.reasoningChars = Math.max(_gen.reasoningChars, live.reasoningChars);
        _gen.bodyChars = live.bodyChars;

        if (live.hasAnyToken && !_gen.hasAnyToken) {
            _gen.hasAnyToken = true;
            _gen.firstTokenMs = now;
        }

        if (_gen.hasAnyToken && _gen.thinkingStartMs === null && (_gen.reasoningChars > 0 || _gen.bodyChars === 0)) {
            _gen.thinkingStartMs = _gen.firstTokenMs || now;
        }

        if (_gen.bodyChars > 0 && _gen.bodyStartMs === null) {
            _gen.bodyStartMs = now;
            if (_gen.thinkingStartMs !== null) {
                const durMs = live.handlerDurationMs ?? (now - _gen.thinkingStartMs);
                _gen.frozenThinkSec = Math.max(1, Math.round(durMs / 1000));
            }
        } else if (live.handlerDurationMs && _gen.bodyStartMs !== null) {
            _gen.frozenThinkSec = Math.max(1, Math.round(live.handlerDurationMs / 1000));
        }

        const { prefix, suffix } = buildQueueDecorators(qSnap);
        const speaker = _gen.speakerName || resolveSpeakerName();
        const totalSec = Math.max(0, Math.floor((now - (_gen.genStartMs || now)) / 1000));
        const thinkPhrase = resolveThinkingPhrase();

        if (!_gen.hasAnyToken) {
            if (_opts.firstTokenOnly) return;
            pushProgressNotification(
                `${prefix}${speaker}`,
                `时间（${formatCompactSec(totalSec)}），${thinkPhrase} · 等待首字${suffix}`,
                force,
            );
            return;
        }

        if (_gen.bodyChars === 0) {
            const thinkBase = _gen.thinkingStartMs || _gen.firstTokenMs || _gen.genStartMs || now;
            const thinkSec = Math.max(0, Math.floor((now - thinkBase) / 1000));
            const cotInfo = _gen.reasoningChars > 0 ? ` · 思维链 ${_gen.reasoningChars}字` : '';
            pushProgressNotification(
                `${prefix}${speaker}`,
                `时间（${formatCompactSec(thinkSec)}），${thinkPhrase}${cotInfo}${suffix}`,
                force,
            );
            return;
        }

        const streamBase = _gen.firstTokenMs || _gen.genStartMs || now;
        const streamSec = Math.max(0, Math.floor((now - streamBase) / 1000));
        if (_gen.frozenThinkSec > 0) {
            pushProgressNotification(
                `${prefix}${speaker}`,
                `时间（${formatCompactSec(totalSec)}），正在输出正文 · 已出 ${_gen.bodyChars}字（思考 ${_gen.frozenThinkSec}s）${suffix}`,
                force,
            );
        } else {
            pushProgressNotification(
                `${prefix}${speaker}`,
                `时间（${formatCompactSec(streamSec)}），正在回复 · 已出 ${_gen.bodyChars}字${suffix}`,
                force,
            );
        }
        return;
    }

    if (qSnap && (qSnap.status === 'cooldown' || qSnap.status === 'retrying')) {
        const { prefix } = buildQueueDecorators(qSnap);
        const remain = Math.max(0, Math.ceil(Number(qSnap.cooldownRemainingSec) || 0));
        if (qSnap.status === 'cooldown') {
            pushProgressNotification(
                `${prefix}本层通过 · 等待下一层`,
                `时间（${remain}s），冷却中（剩余待发 ${qSnap.pendingCount} 层）`,
                force,
            );
        } else {
            pushProgressNotification(
                `${prefix}异常准备重试`,
                `时间（${remain}s），${qSnap.lastErrorReason || '回复异常'}（第 ${qSnap.currentAttempt}/${qSnap.maxRetries} 次）`,
                force,
            );
        }
        return;
    }

    clearProgressNotification();
    stopTicker();
}

function scheduleNextTick() {
    stopTicker();
    if (!_active || !_opts.enabled) return;
    const qSnap = getQueueBridgeSnapshot();
    const queueHolding = Boolean(qSnap && (qSnap.status === 'cooldown' || qSnap.status === 'retrying'));
    if (!_gen.inProgress && !queueHolding) return;

    const intervalMs = Math.max(1000, Math.round((Number(_opts.refreshIntervalSec) || 1) * 1000));
    const now = Date.now();
    let baseMs = _gen.genStartMs || now;
    if (_gen.inProgress && _gen.hasAnyToken) {
        if (_gen.bodyChars === 0) {
            baseMs = _gen.thinkingStartMs || _gen.firstTokenMs || _gen.genStartMs || now;
        } else if (_gen.frozenThinkSec <= 0) {
            baseMs = _gen.firstTokenMs || _gen.genStartMs || now;
        }
    }
    const elapsed = Math.max(0, now - baseMs);
    const rem = intervalMs - (elapsed % intervalMs);
    const waitMs = Math.max(120, rem + 15);
    _tickTimer = globalThis.setTimeout(() => {
        _tickTimer = null;
        tickUpdate(false);
        scheduleNextTick();
    }, waitMs);
}

function startTicker() {
    scheduleNextTick();
}

function stopTicker() {
    if (_tickTimer !== null) {
        globalThis.clearTimeout(_tickTimer);
        _tickTimer = null;
    }
}

function clearReassertTimers() {
    for (const id of _reassertTimers) globalThis.clearTimeout(id);
    _reassertTimers = [];
}

function scheduleAntiWipeReassert() {
    const qSnap = getQueueBridgeSnapshot();
    const queueHolding = Boolean(qSnap && (qSnap.status === 'cooldown' || qSnap.status === 'retrying'));
    if (!_gen.inProgress && !queueHolding) return;

    clearReassertTimers();
    // Luker power-user.js writes static "Message generation is in progress..." on blur,
    // and forceWebViewVisibleRunnable fires at ~1000ms after onPause/onStop wiping ID 12002.
    // Re-assert right after both windows so our live morphing card always takes precedence.
    for (const delayMs of [80, 280, 1180]) {
        const id = globalThis.setTimeout(() => {
            if (_active && (_gen.inProgress || queueHolding)) {
                tickUpdate(true);
            }
        }, delayMs);
        _reassertTimers.push(id);
    }
}

function resetGenState() {
    _gen.inProgress = false;
    _gen.genType = 'normal';
    _gen.speakerName = '';
    _gen.genStartMs = 0;
    _gen.firstTokenMs = null;
    _gen.thinkingStartMs = null;
    _gen.bodyStartMs = null;
    _gen.frozenThinkSec = 0;
    _gen.reasoningChars = 0;
    _gen.bodyChars = 0;
    _gen.hasAnyToken = false;
    _gen.streamEventSeen = false;
    _gen.lastStreamText = '';
    _gen.stoppedByUser = false;
}

function beginTracking(type = 'normal') {
    if (!_active || !_opts.enabled || type === 'quiet') return;
    if (!_gen.inProgress) {
        resetGenState();
        _gen.inProgress = true;
        _gen.genType = String(type || 'normal');
        _gen.speakerName = resolveSpeakerName();
        _gen.genStartMs = Date.now();
    }
    startTicker();
    tickUpdate(true);
}

function onGenStart(type, _params, dryRun) {
    if (dryRun || type === 'quiet') return;
    beginTracking(type);
}

function onStreamToken(text) {
    if (!_active || !_opts.enabled) return;
    if (!_gen.inProgress) beginTracking('normal');

    const str = String(text || '');
    const spReasoning = String(getCtx()?.streamingProcessor?.reasoningHandler?.reasoning || '');
    const hasReasoningNow = countChars(spReasoning) > 0;
    const hasTextNow = Boolean(str && str !== '...');

    if (hasTextNow) {
        _gen.streamEventSeen = true;
        _gen.lastStreamText = str;
    }

    if ((hasTextNow || hasReasoningNow) && !_gen.hasAnyToken) {
        _gen.hasAnyToken = true;
        _gen.firstTokenMs = Date.now();
        if (_gen.thinkingStartMs === null) _gen.thinkingStartMs = _gen.firstTokenMs;
        tickUpdate(true);
        startTicker();
    }
}

function extractCleanPreview(rawMes) {
    const stripped = String(rawMes || '')
        .replace(/<(?:think|thought|thinking|antThinking)\b[^>]*>[\s\S]*?<\/(?:think|thought|thinking|antThinking)>/gi, '')
        .replace(/<(?:style|script)\b[^>]*>[\s\S]*?<\/(?:style|script)>/gi, '')
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<[^>]+>/g, '\n');

    const lines = stripped
        .split(/\r?\n+/)
        .map((line) => line.replace(/\s+/g, ' ').trim())
        .filter(Boolean);

    if (!lines.length) return '';

    const isMetaBanner = (line) => (
        /^\[(?:FastIO|System|Status|Log|Node|Debug|Note|OOC|Meta|Info)[^\]]*\](?:.*)$/i.test(line)
        || /^\[[^\]]{3,80}\]$/.test(line)
        || /^```/.test(line)
    );

    const narrativeLines = [];
    let skippingHeader = true;
    for (const line of lines) {
        if (skippingHeader && isMetaBanner(line)) continue;
        skippingHeader = false;
        narrativeLines.push(line);
    }

    const joined = (narrativeLines.length ? narrativeLines : lines).join(' ').replace(/\s+/g, ' ').trim();
    return joined.slice(0, 72);
}

function onReasoningDone() {
    if (!_gen.inProgress) return;
    if (_gen.bodyStartMs === null && _gen.thinkingStartMs !== null) {
        _gen.frozenThinkSec = Math.max(1, Math.round((Date.now() - _gen.thinkingStartMs) / 1000));
    }
    tickUpdate(true);
}

function onGenStopped() {
    _gen.stoppedByUser = true;
    _gen.inProgress = false;
    const qSnap = getQueueBridgeSnapshot();
    if (!qSnap || (qSnap.status !== 'cooldown' && qSnap.status !== 'retrying')) {
        clearProgressNotification();
        stopTicker();
    }
}

function onGenEnded() {
    const wasInProgress = _gen.inProgress;
    const wasStopped = _gen.stoppedByUser;
    const totalSec = _gen.genStartMs ? Math.max(1, Math.round((Date.now() - _gen.genStartMs) / 1000)) : 0;
    const thinkSec = _gen.frozenThinkSec
        || (_gen.thinkingStartMs ? Math.max(1, Math.round((Date.now() - _gen.thinkingStartMs) / 1000)) : 0);
    const speaker = _gen.speakerName || resolveSpeakerName();

    _gen.inProgress = false;

    const qSnap = getQueueBridgeSnapshot();
    if (qSnap && ['running', 'cooldown', 'retrying'].includes(qSnap.status)) {
        globalThis.setTimeout(() => tickUpdate(true), 120);
        return;
    }

    clearProgressNotification();
    stopTicker();

    if (!wasInProgress || wasStopped || !_active || !_opts.enabled) return;

    const ctx = getCtx();
    const chat = ctx?.chat;
    const lastMsg = Array.isArray(chat) && chat.length > 0 ? chat[chat.length - 1] : null;
    const cleanMes = String(lastMsg?.mes || '').trim();
    const failedNoReply = !lastMsg || lastMsg.is_user || cleanMes === '' || cleanMes === '...';

    if (failedNoReply && _opts.alertOnError) {
        pushLukerAlertNotification(
            `${speaker} · 生成异常`,
            `时间（${formatCompactSec(totalSec)}），生成异常中断（可能遭遇 502、空回或仅出思维链）`,
        );
    } else if (!failedNoReply && _opts.alertOnComplete) {
        const preview = extractCleanPreview(cleanMes);
        const thinkNote = thinkSec > 0 ? `（思考 ${thinkSec}s）` : '';
        pushLukerAlertNotification(
            `${speaker}`,
            `时间（${formatCompactSec(totalSec)}），回复已完成${thinkNote}${preview ? ` · ${preview}` : ''}`,
        );
    }
}

function onChatChanged() {
    resetGenState();
    const qSnap = getQueueBridgeSnapshot();
    if (!qSnap || !['cooldown', 'retrying'].includes(qSnap.status)) {
        clearProgressNotification();
        stopTicker();
    }
}

function onQueueStateChanged(payload) {
    if (!payload || typeof payload !== 'object') {
        tickUpdate(true);
        return;
    }
    if (['cooldown', 'retrying', 'running'].includes(payload.status)) {
        startTicker();
        tickUpdate(true);
        return;
    }
    if (!_gen.inProgress) {
        clearProgressNotification();
        stopTicker();
    }
    if (_opts.enabled && _opts.alertOnError && payload.alertTitle && payload.alertBody) {
        pushLukerAlertNotification(payload.alertTitle, payload.alertBody);
    }
}

export function runLukerNotifierTest() {
    if (_testTimer !== null) {
        globalThis.clearInterval(_testTimer);
        _testTimer = null;
    }
    if (hasWebNotifications() && !hasLukerAndroidProgressBridge() && Notification.permission === 'default') {
        Notification.requestPermission().catch(() => {});
    }

    let step = 1;
    const prevBgOnly = _opts.backgroundOnly;
    const prevEnabled = _opts.enabled;
    _opts.enabled = true;
    _opts.backgroundOnly = false;

    const speaker = resolveSpeakerName();
    const thinkPhrase = resolveThinkingPhrase();
    const pushStep = () => {
        if (step <= 3) {
            pushProgressNotification(
                `${speaker}`,
                `时间（${step}s），${thinkPhrase} · 思维链 ${step * 140}字（测试）`,
                true,
            );
            step += 1;
        } else {
            globalThis.clearInterval(_testTimer);
            _testTimer = null;
            pushLukerAlertNotification(
                `${speaker}`,
                '时间（3s），回复已完成（测试提醒 · 后台保活不会拦截）',
                true,
            );
            _opts.backgroundOnly = prevBgOnly;
            _opts.enabled = prevEnabled;
            globalThis.toastr?.success?.('测试通知已发送完毕', 'Mobilyze Lite');
        }
    };
    pushStep();
    _testTimer = globalThis.setInterval(pushStep, 1000);
    globalThis.toastr?.info?.('已发送 3 秒跳秒 + 完成测试通知，请下拉手机通知栏查看', 'Mobilyze Lite');
}

function bindListeners() {
    if (_boundEvents.length > 0 || _domCleanups.length > 0) return;
    const ctx = getCtx();
    const eventSource = ctx?.eventSource;
    const eventTypes = ctx?.event_types || ctx?.eventTypes;

    if (eventSource && eventTypes) {
        const pairs = [
            [eventTypes.GENERATION_AFTER_COMMANDS, onGenStart],
            [eventTypes.GENERATION_STARTED,        onGenStart],
            [eventTypes.STREAM_TOKEN_RECEIVED,     onStreamToken],
            [eventTypes.STREAM_REASONING_DONE,     onReasoningDone],
            [eventTypes.GENERATION_STOPPED,        onGenStopped],
            [eventTypes.GENERATION_ENDED,          onGenEnded],
            [eventTypes.CHAT_CHANGED,              onChatChanged],
            [QUEUE_STATE_EVENT,                    onQueueStateChanged],
        ];
        for (const [evName, fn] of pairs) {
            if (!evName) continue;
            eventSource.on(evName, fn);
            _boundEvents.push({ eventSource, evName, fn });
        }
    }

    const onBlur = () => {
        _isTrulyBg = true;
        scheduleAntiWipeReassert();
        if (_gen.inProgress) tickUpdate(true);
    };
    const onFocus = () => {
        _isTrulyBg = false;
        if (_opts.backgroundOnly) clearProgressNotification();
        else scheduleAntiWipeReassert();
    };
    const onPageHide = () => {
        _isTrulyBg = true;
        scheduleAntiWipeReassert();
    };
    const onVis = () => {
        if (document.hidden) _isTrulyBg = true;
        // Note: do NOT clear _isTrulyBg solely on visibilitychange->visible because
        // Luker's forceWebViewVisibleRunnable fakes visible while app is still blurred!
        scheduleAntiWipeReassert();
    };

    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVis);
    _domCleanups.push(() => {
        window.removeEventListener('blur', onBlur);
        window.removeEventListener('focus', onFocus);
        window.removeEventListener('pagehide', onPageHide);
        document.removeEventListener('visibilitychange', onVis);
    });
}

function unbindListeners() {
    for (const { eventSource, evName, fn } of _boundEvents) {
        try {
            eventSource.removeListener?.(evName, fn);
            eventSource.off?.(evName, fn);
        } catch {}
    }
    _boundEvents = [];
    for (const fn of _domCleanups) {
        try { fn(); } catch {}
    }
    _domCleanups = [];
}

function registerCompatBridge() {
    if (!globalThis.__LukerLiveNotifierBridge || globalThis.__LukerLiveNotifierBridge.__mlmOwned) {
        globalThis.__LukerLiveNotifierBridge = {
            __mlmOwned: true,
            version: 2,
            isActive: () => Boolean(_active && _opts.enabled),
            notifyAlert: (title, body) => pushLukerAlertNotification(title, body, true),
            refresh: () => tickUpdate(true),
        };
    }
}

export function activateLukerNotifier(options = {}) {
    _opts = {
        ..._opts,
        ...options,
    };
    if (!_active) {
        _active = true;
        _isTrulyBg = document.hidden || (typeof document.hasFocus === 'function' && !document.hasFocus());
        bindListeners();
        registerCompatBridge();
        log(MODULE, 'Fused Luker Live Notifier activated', { androidBridge: hasLukerAndroidProgressBridge() });
    } else if (_gen.inProgress) {
        startTicker();
        tickUpdate(true);
    }
}

export function deactivateLukerNotifier() {
    if (!_active) return;
    _active = false;
    stopTicker();
    clearReassertTimers();
    if (_testTimer !== null) {
        globalThis.clearInterval(_testTimer);
        _testTimer = null;
    }
    clearProgressNotification();
    unbindListeners();
    resetGenState();
    if (globalThis.__LukerLiveNotifierBridge?.__mlmOwned) {
        delete globalThis.__LukerLiveNotifierBridge;
    }
    log(MODULE, 'Fused Luker Live Notifier deactivated');
}
