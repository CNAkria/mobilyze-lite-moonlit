/**
 * @file mobilyze-lite-moonlit/luker-notifier.js
 * @description Fused Luker Android / Browser Live Thinking & Completion System Notifier +
 *              Built-in Vertin-Tips Audio Engine (v1.6.0).
 *              Fixes all 6 live notification & sound bugs:
 *              1. Isolates previous-round ctx.streamingProcessor via reference + trackEpochMs guard.
 *              2. Single monotonic elapsed timer anchored to genStartMs across all phases, plus
 *                 accurately frozen thinking duration (never inflated by body streaming time).
 *              3. Clean extractStreamMetrics() stripping closed & streaming-unclosed think/comment/
 *                 hidden/choices/route/status/ooc/mvu/code/HTML tags, Unicode codepoint counting,
 *                 monotonic bodyChars during streaming, and final body count in completion alert.
 *              4. Strict quiet/dryRun generation isolation (onStreamToken never auto-starts tracking).
 *              5. Tail message & swipe snapshot + CHARACTER_MESSAGE_RENDERED/MESSAGE_UPDATED commit
 *                 tracking so regenerate/swipe/continue 502 errors are never misjudged as success.
 *              6. Safe LukerAndroid Proxy/wrapper suppressing native power-user.js static English
 *                 progress overwrites while forwarding all native bridge methods & restoring cleanly.
 *              7. Zero-HEAD static built-in audio suite (22 deduplicated files), IndexedDB custom
 *                 uploads, one-time Vertin-Tips settings/IDB migration, and zero-false-positive
 *                 playback strictly scoped to real main chat generation lifecycle.
 */

'use strict';

import { log, warn } from './logger.js';

const MODULE            = 'luker-notifier';
const TOASTR_TITLE      = 'CN的模块化视觉中心';
const QUEUE_STATE_EVENT = 'luker_reply_queue:state_changed';
const BADGE_ID          = 'mlm-notifier-badge';

const AUDIO_IDB_NAME    = 'mlm-notifier-audios';
const AUDIO_IDB_STORE   = 'audios';
const VERTIN_IDB_NAME   = 'vertin-tips';
const VERTIN_IDB_STORE  = 'audios';
const MAX_AUDIO_BYTES   = 10 * 1024 * 1024;

const MLM_DIRECT_PASS   = Symbol('mlm_luker_android_direct_pass');
const MLM_BRIDGE_OWNED  = Symbol('mlm_luker_android_proxy');
const MLM_BRIDGE_RAW    = Symbol('mlm_luker_android_raw');

const ANDROID_INTERCEPTED_METHODS = new Set([
    'notifyMessageProgress',
    'clearMessageProgressNotification',
    'notifyMessageFinished',
]);

export const BUILTIN_SUCCESS_SOUNDS = Object.freeze([
    'voice.mp3',
    'okay.mp3',
    '叮咚鸡！.mp3',
    '星际曼波.mp3',
    '哈基米.mp3',
    '花Q.mp3',
    'Ciallo.mp3',
    '咕咕嘎嘎.wav',
    '奖励.mp3',
    '曼波.mp3',
    '曼波欧耶.mp3',
    '曼波傻笑.mp3',
    '新的订单查收.mp3',
    'man！.mp3',
    'what can i say.mp3',
    '曼巴out.mp3',
]);

export const BUILTIN_ERROR_SOUNDS = Object.freeze([
    'error_normal.mp3',
    'error.mp3',
    'faq.mp3',
    '星际曼波.mp3',
    '哈基米.mp3',
    'another.mp3',
    'Ciallo.mp3',
    '我劝你别用.mp3',
    '曼波傻笑.mp3',
    '曼波欧耶.mp3',
    '曼波.mp3',
    '奖励.mp3',
    '咕咕嘎嘎.wav',
    '钢管（音量注意）.mp3',
    'man！.mp3',
    'what can i say.mp3',
    '曼巴out.mp3',
]);

const THINK_TAG_GROUP        = 'think|thought|thinking|antThinking|cot|thinking_process';
const INLINE_THINK_OPEN_RE   = new RegExp(`<(${THINK_TAG_GROUP})\\b[^>]*>`, 'i');
const INLINE_THINK_CLOSED_RE = new RegExp(`<(${THINK_TAG_GROUP})\\b[^>]*>([\\s\\S]*?)<\\/\\1\\s*>`, 'gi');
const INLINE_THINK_TAIL_RE   = new RegExp(`<(${THINK_TAG_GROUP})\\b[^>]*>([\\s\\S]*)$`, 'i');

const HTML_COMMENT_RE        = /<!--[\s\S]*?(?:-->|$)/g;
const NON_BODY_BLOCK_RE      = /<(style|script|hidden|choices|route|status|ooc)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi;
const MVU_PAIRED_BLOCK_RE    = /\[(mvu[a-z0-9_-]*)\b[^\]]*\][\s\S]*?\[\/\1\]/gi;
const MVU_SINGLE_BLOCK_RE    = /\[mvu[\s\S]*?(?:\]|$)/gi;
const FENCED_CODE_BLOCK_RE   = /```[\s\S]*?(?:```|$)/g;
const HTML_CLOSED_TAG_RE     = /<[^>]+>/g;
const HTML_TAIL_OPEN_TAG_RE  = /<[^>]*$/;

let _active               = false;
let _tickTimer            = null;
let _testTimer            = null;
let _reassertTimers       = [];
let _webProgressNote      = null;
let _lastPushSig          = '';
let _lastPushAt           = 0;
let _isTrulyBg            = false;
let _pageUnloading        = false;
let _quietGenActive       = false;
let _boundEvents          = [];
let _domCleanups          = [];

// Android bridge Proxy/wrapper state
let _bridgeWrappedMode    = null; // 'proxy' | 'methods' | null
let _rawLukerAndroid      = null;
let _bridgeProxy          = null;
let _origBridgeDesc       = null;
let _patchedBridgeMethods = {};

// IndexedDB & audio playback state
let _audioDbPromise       = null;
let _audioStoreHydrated   = false;
let _customAudios         = { success: [], error: [] };
let _audioObjectUrls      = { success: null, error: null };
let _prewarmedAudio       = { success: null, error: null }; // { key, src, audio }
let _activeAudioEl        = null;
let _vertinMigratePromise = null;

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
    soundEnabled:       true,
    soundVolume:        10,
    successSound:       '曼波欧耶.mp3',
    errorSound:         '曼巴out.mp3',
    soundOnUserStop:    false,
};

const _gen = {
    inProgress:          false,
    genType:             'normal',
    speakerName:         '',
    trackEpochMs:        0,
    prevSpRef:           null,
    genStartMs:          0,
    lastShownSec:        0,
    firstTokenMs:        null,
    thinkingStartMs:     null,
    reasoningDoneMs:     null,
    bodyStartMs:         null,
    frozenThinkSec:      0,
    reasoningChars:      0,
    bodyChars:           0,
    hasAnyToken:         false,
    streamEventSeen:     false,
    lastStreamText:      '',
    stoppedByUser:       false,
    replyCommitted:      false,
    snapChatLen:         0,
    snapLastMsgRef:      null,
    snapLastMes:         '',
    snapLastSwipeId:     null,
    snapLastSwipesLen:   0,
    snapLastActiveSwipe: '',
};

function getCtx() {
    return globalThis.SillyTavern?.getContext?.() ?? null;
}

function getRawAndroidBridge() {
    if (_rawLukerAndroid) return _rawLukerAndroid;
    const cur = globalThis.LukerAndroid;
    if (cur && typeof cur === 'object') {
        return cur[MLM_BRIDGE_RAW] || cur;
    }
    return null;
}

function callNativeAndroid(methodName, ...args) {
    const cur = globalThis.LukerAndroid;
    if (cur && typeof cur === 'object' && typeof cur[methodName] === 'function') {
        if (_bridgeWrappedMode === 'proxy' && cur === _bridgeProxy) {
            return cur[methodName](...args, MLM_DIRECT_PASS);
        }
        if (_bridgeWrappedMode === 'methods' && _patchedBridgeMethods[methodName]) {
            return cur[methodName](...args, MLM_DIRECT_PASS);
        }
        return cur[methodName](...args);
    }
    const raw = getRawAndroidBridge();
    if (raw && typeof raw[methodName] === 'function') {
        return raw[methodName](...args);
    }
    return undefined;
}

export function hasLukerAndroidProgressBridge() {
    const b = getRawAndroidBridge();
    return typeof b === 'object'
        && b !== null
        && typeof b.notifyMessageProgress === 'function'
        && typeof b.clearMessageProgressNotification === 'function';
}

export function hasLukerAndroidAlertBridge() {
    const b = getRawAndroidBridge();
    return typeof b === 'object'
        && b !== null
        && typeof b.notifyMessageFinished === 'function';
}

export function hasLegacyNotifierConflict() {
    return Boolean(typeof document !== 'undefined' && document.getElementById('lln-settings-root'));
}

export function hasVertinTipsConflict() {
    return Boolean(typeof document !== 'undefined' && document.getElementById('vertin-tips-settings'));
}

function installAndroidBridgeGuard() {
    if (!_active || !_opts.enabled) return;
    if (_bridgeWrappedMode !== null) return;
    const cur = globalThis.LukerAndroid;
    if (!cur || typeof cur !== 'object') return;
    if (cur[MLM_BRIDGE_OWNED]) return;

    const hasAnyTarget = Array.from(ANDROID_INTERCEPTED_METHODS).some(m => typeof cur[m] === 'function');
    if (!hasAnyTarget) return;

    const raw = cur;
    const proxy = new Proxy(raw, {
        get(target, prop) {
            if (prop === MLM_BRIDGE_OWNED) return true;
            if (prop === MLM_BRIDGE_RAW) return target;
            const val = target[prop];
            if (ANDROID_INTERCEPTED_METHODS.has(prop) && typeof val === 'function') {
                return (...args) => {
                    if (args.length > 0 && args[args.length - 1] === MLM_DIRECT_PASS) {
                        return val.apply(target, args.slice(0, -1));
                    }
                    if (_active && _opts.enabled) {
                        log(MODULE, `Suppressed external LukerAndroid.${String(prop)}`);
                        return undefined;
                    }
                    return val.apply(target, args);
                };
            }
            if (typeof val === 'function') {
                return (...args) => val.apply(target, args);
            }
            return val;
        },
    });

    try {
        const prevDesc = Object.getOwnPropertyDescriptor(globalThis, 'LukerAndroid') || null;
        Object.defineProperty(globalThis, 'LukerAndroid', {
            value: proxy,
            configurable: true,
            writable: true,
            enumerable: true,
        });
        if (globalThis.LukerAndroid === proxy) {
            _bridgeWrappedMode = 'proxy';
            _rawLukerAndroid = raw;
            _bridgeProxy = proxy;
            _origBridgeDesc = prevDesc;
            log(MODULE, 'Installed LukerAndroid Proxy guard');
            return;
        }
    } catch (err) {
        warn(MODULE, 'Object.defineProperty(LukerAndroid) failed, falling back to method wrapper', {
            error: err?.message,
        });
    }

    // Fallback: patch individual writable notification methods directly on the bridge object
    const patched = {};
    let patchedCount = 0;
    for (const methodName of ANDROID_INTERCEPTED_METHODS) {
        const origFn = raw[methodName];
        if (typeof origFn !== 'function') continue;
        try {
            const wrapped = function mlmLukerBridgeWrapper(...args) {
                if (args.length > 0 && args[args.length - 1] === MLM_DIRECT_PASS) {
                    return origFn.apply(raw, args.slice(0, -1));
                }
                if (_active && _opts.enabled) {
                    log(MODULE, `Suppressed external LukerAndroid.${methodName}`);
                    return undefined;
                }
                return origFn.apply(raw, args);
            };
            raw[methodName] = wrapped;
            if (raw[methodName] === wrapped) {
                patched[methodName] = origFn;
                patchedCount++;
            }
        } catch {
            // Method is read-only on native Java bridge; scheduleAntiWipeReassert remains active as safety net
        }
    }
    if (patchedCount > 0) {
        _bridgeWrappedMode = 'methods';
        _rawLukerAndroid = raw;
        _patchedBridgeMethods = patched;
        log(MODULE, 'Installed LukerAndroid method guard', { patchedCount });
    }
}

function uninstallAndroidBridgeGuard() {
    if (_bridgeWrappedMode === 'proxy') {
        try {
            if (globalThis.LukerAndroid === _bridgeProxy) {
                if (_origBridgeDesc) {
                    Object.defineProperty(globalThis, 'LukerAndroid', _origBridgeDesc);
                } else {
                    Object.defineProperty(globalThis, 'LukerAndroid', {
                        value: _rawLukerAndroid,
                        configurable: true,
                        writable: true,
                        enumerable: true,
                    });
                }
            }
        } catch (err) {
            warn(MODULE, 'Failed to restore LukerAndroid Proxy', { error: err?.message });
        }
    } else if (_bridgeWrappedMode === 'methods' && _rawLukerAndroid) {
        for (const [methodName, origFn] of Object.entries(_patchedBridgeMethods)) {
            try {
                _rawLukerAndroid[methodName] = origFn;
            } catch {}
        }
    }
    _bridgeWrappedMode = null;
    _rawLukerAndroid = null;
    _bridgeProxy = null;
    _origBridgeDesc = null;
    _patchedBridgeMethods = {};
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

function resolveNotifierBaseUrl() {
    if (typeof globalThis.__MLM_EXT_BASE_URL__ === 'string' && globalThis.__MLM_EXT_BASE_URL__) {
        return globalThis.__MLM_EXT_BASE_URL__.replace(/\/+$/, '');
    }
    try {
        if (typeof import.meta?.url === 'string' && /^https?:/i.test(import.meta.url)) {
            return import.meta.url.replace(/\/[^/?#]+(?:\?[^#]*)?(?:#.*)?$/, '');
        }
    } catch {}
    if (typeof document !== 'undefined') {
        const link = document.querySelector(
            'link[href*="mobilyze-lite-moonlit/style.css"], link[href*="mobilyze_moonlit/style.css"]',
        );
        if (link?.href) {
            return link.href.replace(/\/style\.css(?:\?.*)?$/i, '');
        }
    }
    return '/scripts/extensions/third-party/mobilyze-lite-moonlit';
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

export function countUnicodeChars(str) {
    return Array.from(String(str || '').replace(/\s+/g, '')).length;
}

function stripThinkingOnly(rawText) {
    let stripped = String(rawText || '');
    if (stripped && INLINE_THINK_OPEN_RE.test(stripped)) {
        stripped = stripped.replace(INLINE_THINK_CLOSED_RE, '');
        const tailMatch = stripped.match(INLINE_THINK_TAIL_RE);
        if (tailMatch) {
            stripped = stripped.slice(0, tailMatch.index);
        }
    }
    return stripped;
}

export function extractStreamMetrics(rawText = '', nativeReasoning = '') {
    const srcText = String(rawText || '');
    const srcNative = String(nativeReasoning || '');

    let inlineReasoning = '';
    let strippedBody = srcText;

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

    // Strip closed and streaming-unclosed comments, non-body metadata tags, MVU blocks, and fenced code
    strippedBody = strippedBody
        .replace(HTML_COMMENT_RE, '')
        .replace(NON_BODY_BLOCK_RE, '')
        .replace(MVU_PAIRED_BLOCK_RE, '')
        .replace(MVU_SINGLE_BLOCK_RE, '')
        .replace(FENCED_CODE_BLOCK_RE, '')
        .replace(HTML_CLOSED_TAG_RE, '')
        .replace(HTML_TAIL_OPEN_TAG_RE, '');

    const reasoningChars = countUnicodeChars(srcNative) + countUnicodeChars(inlineReasoning);
    const bodyChars = countUnicodeChars(strippedBody);

    return {
        reasoningChars,
        bodyChars,
        cleanBody: strippedBody,
        inlineReasoning,
    };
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

function getFreshStreamProcessor() {
    const sp = getCtx()?.streamingProcessor || null;
    if (!sp || sp === _gen.prevSpRef) return null;
    return sp;
}

function inspectLiveStream() {
    const sp = getFreshStreamProcessor();
    const nativeReasoning = sp ? String(sp?.reasoningHandler?.reasoning || '') : '';
    let rawText = '';
    if (sp && typeof sp.result === 'string' && sp.result !== '...') {
        rawText = sp.result;
    } else if (_gen.lastStreamText && _gen.lastStreamText !== '...') {
        rawText = _gen.lastStreamText;
    }

    const metrics = extractStreamMetrics(rawText, nativeReasoning);
    const ttftReady = Boolean(sp && Number.isFinite(sp.timeToFirstToken) && sp.timeToFirstToken !== null);
    const hasAnyToken = metrics.reasoningChars > 0 || metrics.bodyChars > 0 || ttftReady || _gen.streamEventSeen;
    const handlerDurationMs = sp?.reasoningHandler?.getDuration?.();

    const rawSpStart = sp?.timeStarted instanceof Date
        ? sp.timeStarted.getTime()
        : (sp && sp.timeStarted !== null && sp.timeStarted !== undefined && Number.isFinite(Number(sp.timeStarted))
            ? Number(sp.timeStarted)
            : null);
    const validSpStartMs = (rawSpStart !== null && Number.isFinite(rawSpStart) && rawSpStart >= (_gen.trackEpochMs - 500))
        ? rawSpStart
        : null;

    return {
        reasoningChars: metrics.reasoningChars,
        bodyChars: metrics.bodyChars,
        hasAnyToken,
        handlerDurationMs: Number.isFinite(handlerDurationMs) && handlerDurationMs > 0 ? handlerDurationMs : null,
        spStartMs: validSpStartMs,
    };
}

function computeShownSec(now = Date.now()) {
    const rawSec = _gen.genStartMs ? Math.max(0, Math.floor((now - _gen.genStartMs) / 1000)) : 0;
    _gen.lastShownSec = Math.max(_gen.lastShownSec, rawSec);
    return _gen.lastShownSec;
}

function updateFloatingBadge(text) {
    if (typeof document === 'undefined') return;
    let el = document.getElementById(BADGE_ID);
    if (!_active || !_opts.enabled || !_opts.showFloatingBadge || !text) {
        if (el) el.remove();
        return;
    }
    if (!el && document.body) {
        el = document.createElement('div');
        el.id = BADGE_ID;
        el.style.cssText = 'position:fixed;top:46px;right:8px;z-index:26000;max-width:calc(100vw - 16px);padding:4px 10px;border-radius:999px;background:rgba(8,12,22,0.88);border:1px solid rgba(0,255,135,0.45);color:#e2fbe8;font-size:11.5px;pointer-events:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:0 4px 16px rgba(0,0,0,0.45);';
        const bodyPos = globalThis.getComputedStyle?.(document.body)?.position;
        if (bodyPos && (bodyPos !== 'static' || document.documentElement.getBoundingClientRect().height < 50)) {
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
        try { callNativeAndroid('clearMessageProgressNotification'); } catch {}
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
            callNativeAndroid('notifyMessageProgress', title, body);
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
            callNativeAndroid('notifyMessageFinished', title, body);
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

// ============================================================================
// Built-in Vertin-Tips Audio Suite + IndexedDB Custom Audios + Migration
// ============================================================================

function generateAudioId() {
    try {
        if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
    } catch {}
    return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function openAudioIdb(timeoutMs = 3500) {
    if (_audioDbPromise) return _audioDbPromise;
    _audioDbPromise = new Promise((resolve, reject) => {
        if (!globalThis.indexedDB) {
            _audioDbPromise = null;
            reject(new Error('IndexedDB unavailable'));
            return;
        }
        let settled = false;
        const timer = globalThis.setTimeout(() => {
            if (!settled) {
                settled = true;
                _audioDbPromise = null;
                reject(new Error('Notifier audio IndexedDB timeout'));
            }
        }, timeoutMs);

        try {
            const req = globalThis.indexedDB.open(AUDIO_IDB_NAME, 1);
            req.onupgradeneeded = (ev) => {
                const db = ev.target.result;
                if (!db.objectStoreNames.contains(AUDIO_IDB_STORE)) {
                    db.createObjectStore(AUDIO_IDB_STORE, { keyPath: 'id' });
                }
            };
            req.onsuccess = (ev) => {
                if (settled) return;
                settled = true;
                globalThis.clearTimeout(timer);
                resolve(ev.target.result);
            };
            req.onerror = () => {
                if (settled) return;
                settled = true;
                globalThis.clearTimeout(timer);
                _audioDbPromise = null;
                reject(req.error || new Error('IndexedDB open error'));
            };
        } catch (err) {
            if (!settled) {
                settled = true;
                globalThis.clearTimeout(timer);
                _audioDbPromise = null;
                reject(err);
            }
        }
    });
    return _audioDbPromise;
}

async function reloadCustomAudioCache() {
    const db = await openAudioIdb();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(AUDIO_IDB_STORE, 'readonly');
        const store = tx.objectStore(AUDIO_IDB_STORE);
        const req = store.getAll();
        req.onsuccess = () => {
            const items = (req.result || []).filter(x => x && x.type === 'idb' && x.id);
            _customAudios = {
                success: items.filter(x => x.kind === 'success'),
                error: items.filter(x => x.kind === 'error'),
            };
            _audioStoreHydrated = true;
            resolve(items);
        };
        req.onerror = () => reject(req.error);
    });
}

export async function initNotifierAudioStore() {
    if (!globalThis.indexedDB) {
        _audioStoreHydrated = true;
        return [];
    }
    try {
        return await reloadCustomAudioCache();
    } catch (err) {
        warn(MODULE, 'Failed to hydrate notifier audio IndexedDB', { error: err?.message });
        _audioStoreHydrated = true;
        return [];
    }
}

export function isNotifierAudioStoreHydrated() {
    return _audioStoreHydrated;
}

export function getCustomNotifierAudios(kind) {
    if (kind === 'success' || kind === 'error') {
        return [...(_customAudios[kind] || [])];
    }
    return {
        success: [...(_customAudios.success || [])],
        error: [...(_customAudios.error || [])],
    };
}

function findCustomAudioById(kind, id) {
    const primary = (_customAudios[kind] || []).find(x => x.id === id);
    if (primary) return primary;
    const altKind = kind === 'success' ? 'error' : 'success';
    return (_customAudios[altKind] || []).find(x => x.id === id) || null;
}

export async function addCustomNotifierAudio(kind, file) {
    if (kind !== 'success' && kind !== 'error') {
        throw new Error('无效的音效分类');
    }
    if (!file) {
        throw new Error('未选择音频文件');
    }
    const okType = Boolean(file.type?.startsWith('audio/'))
        || /\.(mp3|wav|ogg|m4a|flac|aac|webm)$/i.test(file.name || '');
    if (!okType) {
        throw new Error('仅支持音频文件（mp3 / wav / ogg / m4a 等）');
    }
    if (Number(file.size) > MAX_AUDIO_BYTES) {
        throw new Error('音频文件过大（上限 10MB）');
    }

    const db = await openAudioIdb();
    const rec = {
        id: generateAudioId(),
        kind,
        type: 'idb',
        name: file.name || 'custom-audio',
        mime: file.type || 'audio/mpeg',
        size: file.size || 0,
        createdAt: Date.now(),
        data: file,
    };

    await new Promise((resolve, reject) => {
        const tx = db.transaction(AUDIO_IDB_STORE, 'readwrite');
        const store = tx.objectStore(AUDIO_IDB_STORE);
        const req = store.put(rec);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
    });

    await reloadCustomAudioCache();
    return rec;
}

export async function deleteCustomNotifierAudio(id) {
    if (!id) return;
    const db = await openAudioIdb();
    await new Promise((resolve, reject) => {
        const tx = db.transaction(AUDIO_IDB_STORE, 'readwrite');
        const store = tx.objectStore(AUDIO_IDB_STORE);
        const req = store.delete(id);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
    });
    await reloadCustomAudioCache();
}

async function readLegacyVertinAudios() {
    if (!globalThis.indexedDB) return [];
    try {
        if (typeof globalThis.indexedDB.databases === 'function') {
            const dbs = await globalThis.indexedDB.databases();
            if (Array.isArray(dbs) && !dbs.some(d => d?.name === VERTIN_IDB_NAME)) {
                return [];
            }
        }
    } catch {}

    return new Promise((resolve) => {
        let settled = false;
        const finish = (items) => {
            if (settled) return;
            settled = true;
            resolve(items);
        };
        const timer = globalThis.setTimeout(() => finish([]), 2500);

        try {
            const req = globalThis.indexedDB.open(VERTIN_IDB_NAME);
            req.onupgradeneeded = (ev) => {
                // Do not create an empty legacy database if vertin-tips never created one
                if (ev.oldVersion === 0) {
                    try { ev.target.transaction.abort(); } catch {}
                }
            };
            req.onsuccess = (ev) => {
                const db = ev.target.result;
                if (!db.objectStoreNames.contains(VERTIN_IDB_STORE)) {
                    try { db.close(); } catch {}
                    globalThis.clearTimeout(timer);
                    finish([]);
                    return;
                }
                try {
                    const tx = db.transaction(VERTIN_IDB_STORE, 'readonly');
                    const store = tx.objectStore(VERTIN_IDB_STORE);
                    const getAllReq = store.getAll();
                    getAllReq.onsuccess = () => {
                        const list = Array.isArray(getAllReq.result) ? getAllReq.result : [];
                        try { db.close(); } catch {}
                        globalThis.clearTimeout(timer);
                        finish(list.filter(x => x && x.id && x.data && (x.kind === 'success' || x.kind === 'error')));
                    };
                    getAllReq.onerror = () => {
                        try { db.close(); } catch {}
                        globalThis.clearTimeout(timer);
                        finish([]);
                    };
                } catch {
                    try { db.close(); } catch {}
                    globalThis.clearTimeout(timer);
                    finish([]);
                }
            };
            req.onerror = () => {
                globalThis.clearTimeout(timer);
                finish([]);
            };
        } catch {
            globalThis.clearTimeout(timer);
            finish([]);
        }
    });
}

export async function migrateFromVertinTipsIfNeeded(settings, saveSettingsFn = null) {
    if (!settings || settings.notifierVertinMigrated) {
        return { migrated: false, customCount: 0 };
    }
    const ctx = getCtx();
    const vt = ctx?.extensionSettings?.['vertin-tips'];
    if (!vt || typeof vt !== 'object') {
        return { migrated: false, customCount: 0 };
    }
    if (_vertinMigratePromise) return _vertinMigratePromise;

    _vertinMigratePromise = (async () => {
        let customCount = 0;
        try {
            if (typeof vt.soundEnabled === 'boolean') {
                settings.notifierSoundEnabled = vt.soundEnabled;
            } else if (typeof vt.enabled === 'boolean') {
                settings.notifierSoundEnabled = vt.enabled;
            }

            if (vt.volume !== undefined && vt.volume !== null && Number.isFinite(Number(vt.volume))) {
                const rawVol = Number(vt.volume);
                const pct = rawVol <= 1 ? Math.round(rawVol * 100) : Math.round(rawVol);
                settings.notifierSoundVolume = Math.min(100, Math.max(0, pct));
            }

            if (typeof vt.successSound === 'string') {
                const sv = vt.successSound.trim();
                if (sv === '' || sv.startsWith('idb:') || BUILTIN_SUCCESS_SOUNDS.includes(sv)) {
                    settings.notifierSuccessSound = sv;
                }
            }
            if (typeof vt.errorSound === 'string') {
                const ev = vt.errorSound.trim();
                if (ev === '' || ev.startsWith('idb:') || BUILTIN_ERROR_SOUNDS.includes(ev)) {
                    settings.notifierErrorSound = ev;
                }
            }

            // Migrate any custom uploaded Blob entries from vertin-tips IndexedDB
            const legacyItems = await readLegacyVertinAudios();
            if (legacyItems.length > 0 && globalThis.indexedDB) {
                try {
                    const db = await openAudioIdb();
                    await new Promise((resolve, reject) => {
                        const tx = db.transaction(AUDIO_IDB_STORE, 'readwrite');
                        const store = tx.objectStore(AUDIO_IDB_STORE);
                        for (const item of legacyItems) {
                            store.put({
                                id: String(item.id),
                                kind: item.kind === 'error' ? 'error' : 'success',
                                type: 'idb',
                                name: item.name || 'migrated-audio',
                                mime: item.mime || item.data?.type || 'audio/mpeg',
                                size: item.size || item.data?.size || 0,
                                createdAt: item.createdAt || Date.now(),
                                data: item.data,
                            });
                            customCount++;
                        }
                        tx.oncomplete = () => resolve();
                        tx.onerror = () => reject(tx.error);
                    });
                    await reloadCustomAudioCache();
                } catch (err) {
                    warn(MODULE, 'Failed to migrate custom audios from vertin-tips IndexedDB', {
                        error: err?.message,
                    });
                }
            }

            settings.notifierVertinMigrated = true;
            if (typeof saveSettingsFn === 'function') {
                saveSettingsFn();
            } else {
                ctx?.saveSettingsDebounced?.();
            }
            log(MODULE, 'Migrated settings & custom audios from vertin-tips', {
                soundEnabled: settings.notifierSoundEnabled,
                soundVolume: settings.notifierSoundVolume,
                successSound: settings.notifierSuccessSound,
                errorSound: settings.notifierErrorSound,
                customCount,
            });
            return { migrated: true, customCount };
        } finally {
            _vertinMigratePromise = null;
        }
    })();

    return _vertinMigratePromise;
}

function revokeAudioObjectUrl(kind) {
    if (_audioObjectUrls[kind]) {
        try { URL.revokeObjectURL(_audioObjectUrls[kind]); } catch {}
        _audioObjectUrls[kind] = null;
    }
}

export function resolveNotifierSoundUrl(kind, value) {
    const val = String(value || '').trim();
    if (!val) return '';

    if (val.startsWith('idb:')) {
        const id = val.slice(4);
        const rec = findCustomAudioById(kind, id);
        if (!rec || !rec.data || typeof URL?.createObjectURL !== 'function') return '';
        revokeAudioObjectUrl(kind);
        const objUrl = URL.createObjectURL(rec.data);
        _audioObjectUrls[kind] = objUrl;
        return objUrl;
    }

    return `${resolveNotifierBaseUrl()}/audio/${encodeURIComponent(val)}`;
}

function prewarmBuiltinAudio(kind, value) {
    const val = String(value || '').trim();
    if (!val || val.startsWith('idb:')) {
        _prewarmedAudio[kind] = null;
        return null;
    }
    const AudioCtor = globalThis.Audio;
    if (typeof AudioCtor !== 'function') return null;

    const src = `${resolveNotifierBaseUrl()}/audio/${encodeURIComponent(val)}`;
    const existing = _prewarmedAudio[kind];
    if (existing && existing.key === val && existing.src === src && existing.audio) {
        return existing.audio;
    }
    try {
        const audio = new AudioCtor(src);
        audio.preload = 'auto';
        const rawPct = _opts.soundVolume;
        const clampedPct = Number.isFinite(Number(rawPct)) ? Math.min(100, Math.max(0, Number(rawPct))) : 10;
        audio.volume = +(clampedPct / 100).toFixed(3);
        try { audio.load?.(); } catch {}
        _prewarmedAudio[kind] = { key: val, src, audio };
        return audio;
    } catch {
        _prewarmedAudio[kind] = null;
        return null;
    }
}

function prewarmConfiguredAudios() {
    if (!_opts.soundEnabled) return;
    prewarmBuiltinAudio('success', _opts.successSound);
    prewarmBuiltinAudio('error', _opts.errorSound);
}

export async function playNotifierSound(kind, overrideValue = undefined, overrideVolumePct = undefined) {
    const val = overrideValue !== undefined
        ? String(overrideValue || '').trim()
        : String(kind === 'error' ? _opts.errorSound : _opts.successSound).trim();
    if (!val) return false;

    if (val.startsWith('idb:') && !_audioStoreHydrated) {
        await initNotifierAudioStore();
    }

    const src = resolveNotifierSoundUrl(kind, val);
    if (!src) return false;

    const AudioCtor = globalThis.Audio;
    if (typeof AudioCtor !== 'function') return false;

    const rawPct = overrideVolumePct !== undefined ? overrideVolumePct : _opts.soundVolume;
    const clampedPct = Number.isFinite(Number(rawPct)) ? Math.min(100, Math.max(0, Number(rawPct))) : 10;
    const volume = +(clampedPct / 100).toFixed(3);

    const stopCurrent = (nextAudio) => {
        if (_activeAudioEl && _activeAudioEl !== nextAudio) {
            try {
                _activeAudioEl.pause?.();
                _activeAudioEl.currentTime = 0;
            } catch {}
        }
    };

    // Fast path: reuse prewarmed built-in Audio instance for 0ms background playback
    if (!val.startsWith('idb:')) {
        const cached = _prewarmedAudio[kind];
        if (cached && cached.key === val && cached.src === src && cached.audio) {
            const warmAudio = cached.audio;
            try {
                stopCurrent(warmAudio);
                warmAudio.currentTime = 0;
                warmAudio.volume = volume;
                _activeAudioEl = warmAudio;
                const playRes = warmAudio.play?.();
                if (playRes && typeof playRes.catch === 'function') {
                    playRes.catch(() => {
                        // Fallback to fresh Audio instance if prewarmed element fails
                        try {
                            const fallback = new AudioCtor(src);
                            fallback.volume = volume;
                            _activeAudioEl = fallback;
                            fallback.play?.()?.catch?.((err) => {
                                warn(MODULE, `Audio playback blocked or failed (${kind})`, { error: err?.message, src });
                            });
                        } catch {}
                    });
                }
                return true;
            } catch {
                _prewarmedAudio[kind] = null;
            }
        }
    }

    try {
        const audio = new AudioCtor(src);
        stopCurrent(audio);
        audio.volume = volume;
        _activeAudioEl = audio;
        const playRes = audio.play?.();
        if (playRes && typeof playRes.catch === 'function') {
            playRes.catch((err) => {
                warn(MODULE, `Audio playback blocked or failed (${kind})`, { error: err?.message, src });
            });
        }
        return true;
    } catch (err) {
        warn(MODULE, `Failed to construct/play audio (${kind})`, { error: err?.message, src });
        return false;
    }
}

export function previewNotifierSound(kind, value, volumePct) {
    return playNotifierSound(kind, value, volumePct);
}

// ============================================================================
// Notification Ticker & Generation Lifecycle State Machine
// ============================================================================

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
    if (!_active) {
        clearProgressNotification();
        stopTicker();
        return;
    }
    if (!_opts.enabled) {
        clearProgressNotification();
        if (!_gen.inProgress) stopTicker();
        return;
    }

    const now = Date.now();
    const qSnap = getQueueBridgeSnapshot();

    if (_gen.inProgress) {
        const live = inspectLiveStream();
        if (live.spStartMs && live.spStartMs >= (_gen.trackEpochMs - 500) && (!_gen.genStartMs || live.spStartMs < _gen.genStartMs)) {
            _gen.genStartMs = live.spStartMs;
        }
        _gen.reasoningChars = Math.max(_gen.reasoningChars, live.reasoningChars);
        _gen.bodyChars = Math.max(_gen.bodyChars, live.bodyChars);

        if (live.hasAnyToken && !_gen.hasAnyToken) {
            _gen.hasAnyToken = true;
            _gen.firstTokenMs = now;
        }

        if (_gen.hasAnyToken && _gen.thinkingStartMs === null && (_gen.reasoningChars > 0 || _gen.bodyChars === 0)) {
            _gen.thinkingStartMs = _gen.firstTokenMs || now;
        }

        if (_gen.bodyChars > 0 && _gen.bodyStartMs === null) {
            _gen.bodyStartMs = now;
            if (_gen.frozenThinkSec === 0 && _gen.thinkingStartMs !== null && (_gen.reasoningChars > 0 || live.handlerDurationMs)) {
                const durMs = live.handlerDurationMs ?? Math.max(0, now - _gen.thinkingStartMs);
                _gen.frozenThinkSec = Math.max(1, Math.round(durMs / 1000));
            }
        }

        const { prefix, suffix } = buildQueueDecorators(qSnap);
        const speaker = _gen.speakerName || resolveSpeakerName();
        const shownSec = computeShownSec(now);
        const thinkPhrase = resolveThinkingPhrase();

        if (!_gen.hasAnyToken) {
            if (_opts.firstTokenOnly) return;
            pushProgressNotification(
                `${prefix}${speaker}`,
                `时间（${formatCompactSec(shownSec)}），${thinkPhrase} · 等待首字${suffix}`,
                force,
            );
            return;
        }

        if (_gen.bodyChars === 0) {
            const cotInfo = _gen.reasoningChars > 0 ? ` · 思维链 ${_gen.reasoningChars}字` : '';
            pushProgressNotification(
                `${prefix}${speaker}`,
                `时间（${formatCompactSec(shownSec)}），${thinkPhrase}${cotInfo}${suffix}`,
                force,
            );
            return;
        }

        if (_gen.frozenThinkSec > 0) {
            pushProgressNotification(
                `${prefix}${speaker}`,
                `时间（${formatCompactSec(shownSec)}），正在输出正文 · 已出 ${_gen.bodyChars}字（思考 ${_gen.frozenThinkSec}s）${suffix}`,
                force,
            );
        } else {
            pushProgressNotification(
                `${prefix}${speaker}`,
                `时间（${formatCompactSec(shownSec)}），正在回复 · 已出 ${_gen.bodyChars}字${suffix}`,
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
    const baseMs = _gen.genStartMs || now;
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
    if (!_opts.enabled) return;
    const qSnap = getQueueBridgeSnapshot();
    const queueHolding = Boolean(qSnap && (qSnap.status === 'cooldown' || qSnap.status === 'retrying'));
    if (!_gen.inProgress && !queueHolding) return;

    clearReassertTimers();
    // Luker power-user.js writes static "Message generation is in progress..." on blur,
    // and forceWebViewVisibleRunnable fires at ~1000ms after onPause/onStop wiping ID 12002.
    // Keep targeted re-assert alongside the Proxy guard as defense in depth.
    for (const delayMs of [80, 280, 1180]) {
        const id = globalThis.setTimeout(() => {
            if (_active && _opts.enabled && (_gen.inProgress || queueHolding)) {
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
    _gen.trackEpochMs = 0;
    _gen.prevSpRef = null;
    _gen.genStartMs = 0;
    _gen.lastShownSec = 0;
    _gen.firstTokenMs = null;
    _gen.thinkingStartMs = null;
    _gen.reasoningDoneMs = null;
    _gen.bodyStartMs = null;
    _gen.frozenThinkSec = 0;
    _gen.reasoningChars = 0;
    _gen.bodyChars = 0;
    _gen.hasAnyToken = false;
    _gen.streamEventSeen = false;
    _gen.lastStreamText = '';
    _gen.stoppedByUser = false;
    _gen.replyCommitted = false;
    _gen.snapChatLen = 0;
    _gen.snapLastMsgRef = null;
    _gen.snapLastMes = '';
    _gen.snapLastSwipeId = null;
    _gen.snapLastSwipesLen = 0;
    _gen.snapLastActiveSwipe = '';
}

function beginTracking(type = 'normal') {
    if (!_active || (!_opts.enabled && !_opts.soundEnabled) || type === 'quiet') return;
    _quietGenActive = false;
    if (!_gen.inProgress) {
        resetGenState();
        const ctx = getCtx();
        const now = Date.now();
        const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
        const tailMsg = chat.length > 0 ? chat[chat.length - 1] : null;
        const tailSwipeId = tailMsg?.swipe_id ?? null;
        const tailSwipesLen = Array.isArray(tailMsg?.swipes) ? tailMsg.swipes.length : 0;
        const tailActiveSwipe = (Array.isArray(tailMsg?.swipes) && tailSwipeId !== null && tailSwipeId >= 0)
            ? String(tailMsg.swipes[tailSwipeId] ?? '')
            : '';

        _gen.inProgress = true;
        _gen.genType = String(type || 'normal');
        _gen.speakerName = resolveSpeakerName();
        _gen.trackEpochMs = now;
        _gen.genStartMs = now;
        _gen.prevSpRef = ctx?.streamingProcessor || null;
        _gen.snapChatLen = chat.length;
        _gen.snapLastMsgRef = tailMsg;
        _gen.snapLastMes = String(tailMsg?.mes || '');
        _gen.snapLastSwipeId = tailSwipeId;
        _gen.snapLastSwipesLen = tailSwipesLen;
        _gen.snapLastActiveSwipe = tailActiveSwipe;
        _gen.replyCommitted = false;
    }
    if (_opts.enabled) {
        startTicker();
        tickUpdate(true);
    }
}

function onGenStart(type, _params, dryRun) {
    if (dryRun || type === 'quiet') {
        if (!_gen.inProgress) {
            _quietGenActive = true;
        }
        return;
    }
    beginTracking(type);
}

function onStreamToken(text) {
    if (!_active || (!_opts.enabled && !_opts.soundEnabled)) return;
    // Strict quiet/dryRun isolation: never auto-start tracking without an explicit non-quiet onGenStart
    if (!_gen.inProgress) return;

    const str = String(text || '');
    const sp = getFreshStreamProcessor();
    const spReasoning = sp ? String(sp?.reasoningHandler?.reasoning || '') : '';
    const hasTextNow = Boolean(str && str !== '...');

    if (hasTextNow) {
        _gen.streamEventSeen = true;
        _gen.lastStreamText = str;
    }

    const metrics = extractStreamMetrics(hasTextNow ? str : _gen.lastStreamText, spReasoning);
    const hasReasoningNow = metrics.reasoningChars > 0;
    const hasBodyNow = metrics.bodyChars > 0;

    if (hasReasoningNow) {
        _gen.reasoningChars = Math.max(_gen.reasoningChars, metrics.reasoningChars);
    }
    if (hasBodyNow) {
        _gen.bodyChars = Math.max(_gen.bodyChars, metrics.bodyChars);
    }

    const now = Date.now();
    if ((hasTextNow || hasReasoningNow || hasBodyNow) && !_gen.hasAnyToken) {
        _gen.hasAnyToken = true;
        _gen.firstTokenMs = now;
        if (_gen.thinkingStartMs === null && (hasReasoningNow || !hasBodyNow)) {
            _gen.thinkingStartMs = now;
        }
        if (hasBodyNow && _gen.bodyStartMs === null) {
            _gen.bodyStartMs = now;
        }
        if (_opts.enabled) {
            tickUpdate(true);
            startTicker();
        }
        return;
    }

    if (hasReasoningNow && _gen.thinkingStartMs === null) {
        _gen.thinkingStartMs = now;
    }
    if (hasBodyNow && _gen.bodyStartMs === null) {
        _gen.bodyStartMs = now;
        const handlerDur = sp?.reasoningHandler?.getDuration?.();
        const hasValidHandlerDur = Number.isFinite(handlerDur) && handlerDur > 0;
        if (_gen.frozenThinkSec === 0 && _gen.thinkingStartMs !== null && (_gen.reasoningChars > 0 || hasValidHandlerDur)) {
            const durMs = hasValidHandlerDur ? handlerDur : Math.max(0, now - _gen.thinkingStartMs);
            _gen.frozenThinkSec = Math.max(1, Math.round(durMs / 1000));
        }
        if (_opts.enabled) {
            tickUpdate(true);
        }
    }
}

function onReplyCommitted() {
    if (_gen.inProgress) {
        _gen.replyCommitted = true;
    }
}

export function extractCleanPreview(rawMes) {
    const stripped = stripThinkingOnly(String(rawMes || ''))
        .replace(HTML_COMMENT_RE, '')
        .replace(NON_BODY_BLOCK_RE, '')
        .replace(MVU_PAIRED_BLOCK_RE, '')
        .replace(MVU_SINGLE_BLOCK_RE, '')
        .replace(FENCED_CODE_BLOCK_RE, '')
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
    const now = Date.now();
    _gen.reasoningDoneMs = now;
    if (_gen.frozenThinkSec === 0 && _gen.thinkingStartMs !== null) {
        const sp = getFreshStreamProcessor();
        const handlerDur = sp?.reasoningHandler?.getDuration?.();
        const hasValidHandlerDur = Number.isFinite(handlerDur) && handlerDur > 0;
        if (_gen.reasoningChars > 0 || hasValidHandlerDur) {
            const durMs = hasValidHandlerDur ? handlerDur : Math.max(0, now - _gen.thinkingStartMs);
            _gen.frozenThinkSec = Math.max(1, Math.round(durMs / 1000));
        }
    }
    if (_opts.enabled) {
        tickUpdate(true);
    }
}

function onGenStopped() {
    if (_quietGenActive && !_gen.inProgress) {
        _quietGenActive = false;
        return;
    }
    const wasInProgress = _gen.inProgress;
    _gen.stoppedByUser = wasInProgress;
    _gen.inProgress = false;
    const qSnap = getQueueBridgeSnapshot();
    if (!qSnap || (qSnap.status !== 'cooldown' && qSnap.status !== 'retrying')) {
        clearProgressNotification();
        stopTicker();
    }
    if (wasInProgress && _active && !_pageUnloading && _opts.soundEnabled && _opts.soundOnUserStop) {
        void playNotifierSound('error');
    }
}

function onGenEnded() {
    if (_quietGenActive && !_gen.inProgress) {
        _quietGenActive = false;
        return;
    }

    const now = Date.now();
    const wasInProgress = _gen.inProgress;
    const wasStopped = _gen.stoppedByUser;
    const totalSec = _gen.genStartMs ? computeShownSec(now) : 0;

    // Never include body streaming duration in thinkSec once bodyStartMs is recorded
    let thinkSec = _gen.frozenThinkSec;
    if (thinkSec === 0 && _gen.bodyStartMs === null && _gen.thinkingStartMs !== null && _gen.reasoningChars > 0) {
        const endRef = _gen.reasoningDoneMs || now;
        thinkSec = Math.max(1, Math.floor(Math.max(0, endRef - _gen.thinkingStartMs) / 1000));
    }

    const speaker = _gen.speakerName || resolveSpeakerName();
    const streamedBodyChars = _gen.bodyChars;
    const snapChatLen = _gen.snapChatLen;
    const snapLastMsgRef = _gen.snapLastMsgRef;
    const snapLastMes = _gen.snapLastMes;
    const snapLastSwipeId = _gen.snapLastSwipeId;
    const snapLastSwipesLen = _gen.snapLastSwipesLen;
    const snapLastActiveSwipe = _gen.snapLastActiveSwipe;
    const replyCommitted = _gen.replyCommitted;

    _gen.inProgress = false;

    const qSnap = getQueueBridgeSnapshot();
    if (qSnap && ['running', 'cooldown', 'retrying'].includes(qSnap.status)) {
        globalThis.setTimeout(() => tickUpdate(true), 120);
        return;
    }

    clearProgressNotification();
    stopTicker();

    if (!wasInProgress || wasStopped || !_active || _pageUnloading) return;
    if (!_opts.enabled && !_opts.soundEnabled) return;

    const ctx = getCtx();
    const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
    const lastMsg = chat.length > 0 ? chat[chat.length - 1] : null;
    const rawLastMes = String(lastMsg?.mes || '');
    const cleanMes = rawLastMes.trim();
    const finalMetrics = extractStreamMetrics(rawLastMes, '');
    const outsideThinkTrimmed = stripThinkingOnly(rawLastMes).trim();
    const hasRenderableBody = cleanMes !== '' && cleanMes !== '...' && (finalMetrics.bodyChars > 0 || outsideThinkTrimmed !== '');

    const tailMutated = (() => {
        if (!lastMsg) return false;
        const curSwipeId = lastMsg.swipe_id ?? null;
        const curSwipesLen = Array.isArray(lastMsg.swipes) ? lastMsg.swipes.length : 0;
        const curActiveSwipe = (Array.isArray(lastMsg.swipes) && curSwipeId !== null && curSwipeId >= 0)
            ? String(lastMsg.swipes[curSwipeId] ?? '')
            : '';
        if (chat.length > snapChatLen) return true;
        if (lastMsg !== snapLastMsgRef) return true;
        if (rawLastMes !== snapLastMes) return true;
        if (curSwipeId !== snapLastSwipeId) return true;
        if (curSwipesLen > snapLastSwipesLen && curActiveSwipe !== snapLastActiveSwipe) return true;
        return false;
    })();

    const failedNoReply = !lastMsg
        || Boolean(lastMsg.is_user)
        || !hasRenderableBody
        || (!replyCommitted && !tailMutated);

    if (failedNoReply) {
        if (_opts.enabled && _opts.alertOnError) {
            pushLukerAlertNotification(
                `${speaker} · 生成异常`,
                `时间（${formatCompactSec(totalSec)}），生成异常中断（可能遭遇 502、空回或仅出思维链）`,
            );
        }
        if (_opts.soundEnabled) {
            void playNotifierSound('error');
        }
        return;
    }

    const finalBodyChars = finalMetrics.bodyChars > 0 ? finalMetrics.bodyChars : streamedBodyChars;
    if (_opts.enabled && _opts.alertOnComplete) {
        const preview = extractCleanPreview(rawLastMes);
        const thinkNote = thinkSec > 0 ? `（思考 ${thinkSec}s）` : '';
        pushLukerAlertNotification(
            `${speaker}`,
            `时间（${formatCompactSec(totalSec)}），回复已完成 · 共 ${finalBodyChars}字${thinkNote}${preview ? ` · ${preview}` : ''}`,
        );
    }
    if (_opts.soundEnabled) {
        void playNotifierSound('success');
    }
}

function onChatChanged() {
    resetGenState();
    _quietGenActive = false;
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
                '时间（3s），回复已完成 · 共 320字（测试提醒 · 后台保活不会拦截）',
                true,
            );
            _opts.backgroundOnly = prevBgOnly;
            _opts.enabled = prevEnabled;
            globalThis.toastr?.success?.('测试通知已发送完毕', TOASTR_TITLE);
        }
    };
    pushStep();
    _testTimer = globalThis.setInterval(pushStep, 1000);
    globalThis.toastr?.info?.('已发送 3 秒跳秒 + 完成测试通知，请下拉手机通知栏查看', TOASTR_TITLE);
}

function bindListeners() {
    if (_boundEvents.length > 0 || _domCleanups.length > 0) return;
    const ctx = getCtx();
    const eventSource = ctx?.eventSource;
    const eventTypes = ctx?.event_types || ctx?.eventTypes;

    if (eventSource && eventTypes) {
        const pairs = [
            [eventTypes.GENERATION_AFTER_COMMANDS,  onGenStart],
            [eventTypes.GENERATION_STARTED,         onGenStart],
            [eventTypes.STREAM_TOKEN_RECEIVED,      onStreamToken],
            [eventTypes.STREAM_REASONING_DONE,      onReasoningDone],
            [eventTypes.CHARACTER_MESSAGE_RENDERED, onReplyCommitted],
            [eventTypes.MESSAGE_UPDATED,            onReplyCommitted],
            [eventTypes.GENERATION_STOPPED,         onGenStopped],
            [eventTypes.GENERATION_ENDED,           onGenEnded],
            [eventTypes.CHAT_CHANGED,               onChatChanged],
            [QUEUE_STATE_EVENT,                     onQueueStateChanged],
        ];
        for (const [evName, fn] of pairs) {
            if (!evName) continue;
            eventSource.on(evName, fn);
            _boundEvents.push({ eventSource, evName, fn });
        }
    }

    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const onBlur = () => {
        _isTrulyBg = true;
        scheduleAntiWipeReassert();
        if (_gen.inProgress && _opts.enabled) tickUpdate(true);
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
    const onBeforeUnload = () => {
        _pageUnloading = true;
    };
    const onPageShow = () => {
        _pageUnloading = false;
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
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', onVis);
    _domCleanups.push(() => {
        window.removeEventListener('blur', onBlur);
        window.removeEventListener('focus', onFocus);
        window.removeEventListener('pagehide', onPageHide);
        window.removeEventListener('beforeunload', onBeforeUnload);
        window.removeEventListener('pageshow', onPageShow);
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
            version: 3,
            isActive: () => Boolean(_active && _opts.enabled),
            notifyAlert: (title, body) => pushLukerAlertNotification(title, body, true),
            refresh: () => tickUpdate(true),
        };
    }
}

export function getNotifierStateSnapshot() {
    return {
        active: _active,
        quietGenActive: _quietGenActive,
        bridgeWrappedMode: _bridgeWrappedMode,
        opts: { ..._opts },
        gen: { ..._gen },
    };
}

export function activateLukerNotifier(options = {}) {
    _opts = {
        ..._opts,
        ...options,
    };
    _pageUnloading = false;
    prewarmConfiguredAudios();
    if (!_active) {
        _active = true;
        _isTrulyBg = typeof document !== 'undefined'
            ? (Boolean(document.hidden) || (typeof document.hasFocus === 'function' && !document.hasFocus()))
            : false;
        bindListeners();
        registerCompatBridge();
        if (_opts.enabled) {
            installAndroidBridgeGuard();
        }
        log(MODULE, 'Fused Luker Live Notifier & Audio Engine activated', {
            androidBridge: hasLukerAndroidProgressBridge(),
            notifierEnabled: _opts.enabled,
            soundEnabled: _opts.soundEnabled,
            bridgeWrappedMode: _bridgeWrappedMode,
        });
    } else {
        if (_opts.enabled) {
            installAndroidBridgeGuard();
            if (_gen.inProgress) {
                startTicker();
                tickUpdate(true);
            }
        } else {
            clearProgressNotification();
            stopTicker();
            clearReassertTimers();
            uninstallAndroidBridgeGuard();
        }
    }
}

export function deactivateLukerNotifier() {
    if (!_active) return;
    _active = false;
    _quietGenActive = false;
    stopTicker();
    clearReassertTimers();
    if (_testTimer !== null) {
        globalThis.clearInterval(_testTimer);
        _testTimer = null;
    }
    clearProgressNotification();
    uninstallAndroidBridgeGuard();
    unbindListeners();
    resetGenState();
    revokeAudioObjectUrl('success');
    revokeAudioObjectUrl('error');
    _prewarmedAudio.success = null;
    _prewarmedAudio.error = null;
    _activeAudioEl = null;
    if (globalThis.__LukerLiveNotifierBridge?.__mlmOwned) {
        delete globalThis.__LukerLiveNotifierBridge;
    }
    log(MODULE, 'Fused Luker Live Notifier & Audio Engine deactivated');
}
