/**
 * @file mobilyze-lite-moonlit/story-driver.js
 * @description MLM Module 14: Story Driver Engine — Fixed Multi-Floor Serial Reply Queue
 *              + Calibrated Quality Validator & 502/503 Auto-Retry + Lightweight Zero-API
 *              Story Objective Context Injection (ctx.setExtensionPrompt).
 *
 * Key fixes over retired standalone luker-reply-queue:
 *   1. Uses lowercase `ctx.generate('regenerate')` (Luker 2.8.0 st-context.js contract).
 *   2. Routes sendTextareaMessage() / generate() transport errors (HTTP 502/503/429/socket
 *      hang up) straight into the auto-retry loop without duplicating persisted user floors.
 *   3. Event-driven generation lifecycle (GENERATION_STARTED/ENDED/STOPPED + MESSAGE_SENT)
 *      eliminating the 150ms draft-overwrite race and missing `body.dataset.generating` bug.
 *   4. Zero extra buttons injected into #rightSendForm: long-pressing the paper plane
 *      `#send_but` (or `#mes_continue` when smart mode swaps it) opens the frosted Bottom
 *      Sheet drawer, with a subtle badge on `#send_but` and backup tile in MLM's `☰` menu.
 *   5. Direct integration with MLM's `luker-notifier.js` progress notifications & audio suite.
 *   6. Zero closed-state DOM bloat: inner sheet nodes are destroyed on close and rebuilt on open.
 */

'use strict';

import { log, warn } from './logger.js';
import {
    splitBatchFloors,
    hasMultiFloorSeparator,
    classifyTransportError,
    validateAssistantReply,
    buildObjectiveInjectionPrompt,
} from './story-driver-validator.js';

const MODULE            = 'story-driver';
const TOASTR_TITLE      = '剧情推进队列';
const QUEUE_STATE_EVENT = 'luker_reply_queue:state_changed';
const EXT_PROMPT_KEY    = 'mlm_story_driver_objective';
const BACKDROP_ID       = 'mlm-sd-backdrop';
const STATUS_BAR_ID     = 'mlm-sd-status-bar';
const SEND_BADGE_ID     = 'mlm-sd-send-badge';

export const STORY_DRIVER_DEFAULTS = Object.freeze({
    cooldownSeconds:      10,
    autoRetryCount:       3,
    retryDelaySeconds:    12,
    minBodyChars:         80,
    checkFinishReason:    true,
    checkPairedTags:      true,
    checkTailPunctuation: true,
    checkErrorPatterns:   true,
    requiredEndMarker:    '',
    customErrorKeywords:  '',
    customPairedTags:     '',
    batchSeparator:       '---',
    longPressMs:          460,
    queuesByChat:         {},
    objectivesByChat:     {},
    legacyMigrated:       false,
});

const DEFAULT_OBJECTIVE_STATE = Object.freeze({
    enabled: false,
    title:   '',
    notes:   '',
    depth:   2,
    role:    'system', // 'system' | 'user' | 'assistant'
    stages:  [],       // [{ id, text, done }]
});

let _active               = false;
let _drawerOpen           = false;
let _activeTab            = 'queue'; // 'queue' | 'objective' | 'rules'
let _getSettingsRef       = null;
let _saveSettingsRef      = null;
let _boundHostEvents      = [];
let _domCleanups          = [];
let _countdownInterval    = null;
let _longPressTimer       = null;
let _longPressConsumedEnd = 0;
let _pointerStart         = null;
let _pressingEl           = null;
let _hostGenInFlight      = false;
let _genEndWaiters        = [];

const _runner = {
    status:                 'idle', // 'idle' | 'running' | 'cooldown' | 'retrying' | 'paused' | 'halted'
    runToken:               0,
    completedInRun:         0,
    totalInRun:             0,
    currentAttempt:         1,
    cooldownRemainingSec:   0,
    cooldownSkipResolver:   null,
    pauseAfterCurrent:      false,
    lastErrorReason:        '',
    lastStreamFinishReason: '',
    abortedByUserFlag:      false,
    queueSendingUserFloor:  false,
    inFlightFloor:          null, // { text: string, userMessageIndex: number, chatKey: string }
};

function getCtx() {
    return globalThis.SillyTavern?.getContext?.() ?? null;
}

function makeStageId() {
    return `st_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function getDriverStore() {
    const parent = typeof _getSettingsRef === 'function'
        ? _getSettingsRef()
        : (getCtx()?.extensionSettings?.mobilyze_moonlit || null);

    if (!parent || typeof parent !== 'object') {
        return structuredClone(STORY_DRIVER_DEFAULTS);
    }

    if (!parent.storyDriver || typeof parent.storyDriver !== 'object') {
        parent.storyDriver = structuredClone(STORY_DRIVER_DEFAULTS);
    }
    const store = parent.storyDriver;
    for (const [k, v] of Object.entries(STORY_DRIVER_DEFAULTS)) {
        if (store[k] === undefined) {
            store[k] = typeof v === 'object' && v !== null ? structuredClone(v) : v;
        }
    }
    if (!store.queuesByChat || typeof store.queuesByChat !== 'object') store.queuesByChat = {};
    if (!store.objectivesByChat || typeof store.objectivesByChat !== 'object') store.objectivesByChat = {};
    return store;
}

function persistStore() {
    if (typeof _saveSettingsRef === 'function') {
        _saveSettingsRef();
    } else {
        getCtx()?.saveSettingsDebounced?.();
    }
}

function migrateLegacyReplyQueueOnce() {
    const store = getDriverStore();
    if (store.legacyMigrated) return;
    store.legacyMigrated = true;

    const legacy = getCtx()?.extensionSettings?.luker_reply_queue;
    if (!legacy || typeof legacy !== 'object') return;

    let migratedCount = 0;
    if (legacy.queuesByChat && typeof legacy.queuesByChat === 'object') {
        for (const [chatKey, items] of Object.entries(legacy.queuesByChat)) {
            if (!Array.isArray(items)) continue;
            const nonEmpty = items.map(x => String(x ?? '').trim()).filter(Boolean);
            if (nonEmpty.length > 0 && (!Array.isArray(store.queuesByChat[chatKey]) || store.queuesByChat[chatKey].length === 0)) {
                store.queuesByChat[chatKey] = nonEmpty;
                migratedCount += nonEmpty.length;
            }
        }
    }
    if (Number.isFinite(Number(legacy.cooldownSeconds))) store.cooldownSeconds = Number(legacy.cooldownSeconds);
    if (Number.isFinite(Number(legacy.minBodyChars)) && Number(legacy.minBodyChars) > 0) store.minBodyChars = Number(legacy.minBodyChars);
    if (typeof legacy.requiredEndMarker === 'string') store.requiredEndMarker = legacy.requiredEndMarker;
    if (typeof legacy.customErrorKeywords === 'string') store.customErrorKeywords = legacy.customErrorKeywords;
    if (typeof legacy.customPairedTags === 'string') store.customPairedTags = legacy.customPairedTags;
    if (typeof legacy.batchSeparator === 'string' && legacy.batchSeparator.trim()) store.batchSeparator = legacy.batchSeparator.trim();

    if (migratedCount > 0) {
        log(MODULE, 'Migrated pending floors from legacy luker_reply_queue', { migratedCount });
    }
    persistStore();
}

function currentChatKey() {
    const id = getCtx()?.getCurrentChatId?.();
    return id ? String(id) : '__global__';
}

function getCurrentQueue() {
    const store = getDriverStore();
    const key = currentChatKey();
    if (!Array.isArray(store.queuesByChat[key])) {
        store.queuesByChat[key] = [];
    }
    return store.queuesByChat[key];
}

function setCurrentQueue(items) {
    const store = getDriverStore();
    const key = currentChatKey();
    const cleaned = Array.isArray(items) ? items.map(s => String(s ?? '')) : [];
    if (cleaned.length === 0) {
        delete store.queuesByChat[key];
    } else {
        store.queuesByChat[key] = cleaned;
    }
    persistStore();
}

function getCurrentObjective() {
    const store = getDriverStore();
    const key = currentChatKey();
    const raw = store.objectivesByChat[key];
    if (!raw || typeof raw !== 'object') {
        return {
            enabled: false,
            title:   '',
            notes:   '',
            depth:   DEFAULT_OBJECTIVE_STATE.depth,
            role:    DEFAULT_OBJECTIVE_STATE.role,
            stages:  [],
        };
    }
    return {
        enabled: Boolean(raw.enabled),
        title:   String(raw.title || ''),
        notes:   String(raw.notes || ''),
        depth:   Math.max(0, Math.min(20, Math.round(Number(raw.depth ?? DEFAULT_OBJECTIVE_STATE.depth)))),
        role:    ['system', 'user', 'assistant'].includes(raw.role) ? raw.role : 'system',
        stages:  Array.isArray(raw.stages)
            ? raw.stages.map(s => ({
                id:   String(s?.id || makeStageId()),
                text: String(s?.text || ''),
                done: Boolean(s?.done),
            }))
            : [],
    };
}

function saveCurrentObjective(nextObj) {
    const store = getDriverStore();
    const key = currentChatKey();
    const hasContent = Boolean(
        nextObj.enabled
        || String(nextObj.title || '').trim()
        || String(nextObj.notes || '').trim()
        || (Array.isArray(nextObj.stages) && nextObj.stages.some(s => String(s?.text || '').trim())),
    );
    if (!hasContent) {
        delete store.objectivesByChat[key];
    } else {
        store.objectivesByChat[key] = {
            enabled: Boolean(nextObj.enabled),
            title:   String(nextObj.title || ''),
            notes:   String(nextObj.notes || ''),
            depth:   Math.max(0, Math.min(20, Math.round(Number(nextObj.depth ?? 2)))),
            role:    ['system', 'user', 'assistant'].includes(nextObj.role) ? nextObj.role : 'system',
            stages:  Array.isArray(nextObj.stages) ? nextObj.stages : [],
        };
    }
    persistStore();
    syncObjectiveExtensionPrompt();
    renderSendBadge();
}

export function syncObjectiveExtensionPrompt() {
    const ctx = getCtx();
    if (!ctx || typeof ctx.setExtensionPrompt !== 'function') return '';

    const posInChat = ctx.constants?.promptTypes?.IN_CHAT ?? 1;
    const roleMap = {
        system:    ctx.constants?.promptRoles?.SYSTEM ?? 0,
        user:      ctx.constants?.promptRoles?.USER ?? 1,
        assistant: ctx.constants?.promptRoles?.ASSISTANT ?? 2,
    };

    if (!_active) {
        try {
            ctx.setExtensionPrompt(EXT_PROMPT_KEY, '', posInChat, 2, false, roleMap.system);
        } catch {}
        return '';
    }

    const obj = getCurrentObjective();
    const promptText = buildObjectiveInjectionPrompt(obj);
    try {
        ctx.setExtensionPrompt(
            EXT_PROMPT_KEY,
            promptText,
            posInChat,
            obj.depth,
            false,
            roleMap[obj.role] ?? roleMap.system,
        );
    } catch (err) {
        warn(MODULE, 'setExtensionPrompt failed', { error: err?.message });
    }
    return promptText;
}

export function hasLegacyReplyQueueConflict() {
    if (typeof document === 'undefined') return false;
    return Boolean(document.getElementById('lrq-ext-settings-root') || document.getElementById('lrq-open-btn'));
}

function isHostGenerating() {
    if (_hostGenInFlight) return true;
    const ctx = getCtx();
    if (typeof document !== 'undefined') {
        if (document.body?.dataset?.mlmGenerating === 'true') return true;
        const stopEl = document.getElementById('mes_stop');
        if (stopEl && globalThis.getComputedStyle?.(stopEl)?.display !== 'none') return true;
    }
    const sp = ctx?.streamingProcessor;
    if (sp && !sp.isFinished && !sp.isStopped) {
        return true;
    }
    return false;
}

function notifyGenEndWaiters() {
    const waiters = _genEndWaiters;
    _genEndWaiters = [];
    for (const fn of waiters) {
        try { fn(); } catch {}
    }
}

function waitForHostSettle(myToken, maxWaitMs = 1500) {
    if (!isHostGenerating()) return Promise.resolve();
    return new Promise((resolve) => {
        let done = false;
        const finish = () => {
            if (done) return;
            done = true;
            globalThis.clearTimeout(timer);
            resolve();
        };
        const timer = globalThis.setTimeout(finish, maxWaitMs);
        _genEndWaiters.push(() => {
            if (_runner.runToken !== myToken || !isHostGenerating()) {
                finish();
            }
        });
    });
}

export function getStoryDriverSnapshot() {
    const q = getCurrentQueue();
    const validPending = q.filter(s => s.trim().length > 0).length;
    const obj = getCurrentObjective();
    const pendingStages = obj.stages.filter(s => !s.done && s.text.trim().length > 0);
    return {
        status:               _runner.status,
        pendingCount:         validPending,
        completedInRun:       _runner.completedInRun,
        totalInRun:           _runner.totalInRun,
        currentAttempt:       _runner.currentAttempt,
        maxRetries:           Number(getDriverStore().autoRetryCount) || 0,
        cooldownRemainingSec: _runner.cooldownRemainingSec,
        pauseAfterCurrent:    _runner.pauseAfterCurrent,
        lastErrorReason:      _runner.lastErrorReason,
        hasInFlightFloor:     Boolean(_runner.inFlightFloor && _runner.inFlightFloor.chatKey === currentChatKey()),
        objectiveEnabled:     Boolean(obj.enabled && buildObjectiveInjectionPrompt(obj).length > 0),
        objectiveCurrentStage: pendingStages[0]?.text || obj.title || '',
    };
}

function emitQueueState(alertTitle = '', alertBody = '') {
    renderSendBadge();
    renderStatusBar();
    updateDrawerHeaderState();
    const ctx = getCtx();
    const payload = {
        ...getStoryDriverSnapshot(),
        alertTitle,
        alertBody,
    };
    try {
        ctx?.eventSource?.emit?.(QUEUE_STATE_EVENT, payload);
    } catch {}
}

function clearCountdown() {
    if (_countdownInterval !== null) {
        globalThis.clearInterval(_countdownInterval);
        _countdownInterval = null;
    }
    _runner.cooldownRemainingSec = 0;
    _runner.cooldownSkipResolver = null;
}

function waitCountdownSeconds(seconds, myToken, targetStatus) {
    clearCountdown();
    const total = Math.max(0, Math.round(Number(seconds) || 0));
    if (total <= 0) return Promise.resolve(true);

    _runner.status = targetStatus;
    _runner.cooldownRemainingSec = total;
    emitQueueState();

    return new Promise((resolve) => {
        let settled = false;
        const finish = (proceed) => {
            if (settled) return;
            settled = true;
            clearCountdown();
            resolve(proceed);
        };
        _runner.cooldownSkipResolver = () => finish(true);

        _countdownInterval = globalThis.setInterval(() => {
            if (_runner.runToken !== myToken) {
                finish(false);
                return;
            }
            _runner.cooldownRemainingSec = Math.max(0, _runner.cooldownRemainingSec - 1);
            emitQueueState();
            if (_runner.cooldownRemainingSec <= 0) {
                finish(true);
            }
        }, 1000);
    });
}

function skipCurrentCountdown() {
    if (typeof _runner.cooldownSkipResolver === 'function') {
        _runner.cooldownSkipResolver();
    }
}

async function waitUntilHostIdle(myToken, timeoutMs = 15000) {
    const start = Date.now();
    while (isHostGenerating() && (Date.now() - start) < timeoutMs) {
        if (_runner.runToken !== myToken) return false;
        await new Promise(r => globalThis.setTimeout(r, 180));
    }
    return !isHostGenerating() && _runner.runToken === myToken;
}

function runValidationForFloor(userMessageIndex) {
    const ctx = getCtx();
    const store = getDriverStore();
    const reasoningCfg = ctx?.powerUserSettings?.reasoning || {};
    return validateAssistantReply(
        {
            chat:               ctx?.chat || [],
            userMessageIndex,
            abortedByUser:      _runner.abortedByUserFlag,
            streamFinishReason: _runner.lastStreamFinishReason,
            reasoningPrefix:    reasoningCfg.prefix || '',
            reasoningSuffix:    reasoningCfg.suffix || '',
        },
        {
            minBodyChars:         Number(store.minBodyChars) || 80,
            checkFinishReason:    Boolean(store.checkFinishReason),
            checkPairedTags:      Boolean(store.checkPairedTags),
            checkTailPunctuation: Boolean(store.checkTailPunctuation),
            checkErrorPatterns:   Boolean(store.checkErrorPatterns),
            requiredEndMarker:    store.requiredEndMarker || '',
            customErrorKeywords:  store.customErrorKeywords || '',
            customPairedTags:     store.customPairedTags || '',
        },
    );
}

function findPersistedUserFloor(chat, beforeLen, floorText) {
    if (!Array.isArray(chat) || chat.length === 0) return -1;
    const minSearch = Math.max(0, beforeLen - 1);
    const maxSearch = Math.min(chat.length - 1, beforeLen + 3);
    for (let i = maxSearch; i >= minSearch; i--) {
        const m = chat[i];
        if (m?.is_user && (i >= beforeLen || String(m.mes || '').trim() === floorText.trim())) {
            return i;
        }
    }
    return -1;
}

async function sendOneUserFloorAndAwaitReply(floorText, myToken) {
    const ctx = getCtx();
    if (!ctx) throw new Error('无法获取 Luker 上下文');
    if (typeof ctx.sendTextareaMessage !== 'function') {
        throw new Error('宿主未暴露 sendTextareaMessage 接口');
    }

    const idleOk = await waitUntilHostIdle(myToken);
    if (!idleOk) return { cancelled: true, userMessageIndex: -1, transportError: null, didNotSend: false };

    const textarea = document.getElementById('send_textarea');
    if (!textarea) throw new Error('未找到聊天输入框 #send_textarea');

    const existingDraft = String(textarea.value || '');
    const beforeLen = Array.isArray(ctx.chat) ? ctx.chat.length : 0;

    _runner.abortedByUserFlag = false;
    _runner.lastStreamFinishReason = '';
    _runner.queueSendingUserFloor = true;

    let sawMessageSent = false;
    let draftRestored = false;
    const restoreDraftSafely = () => {
        if (draftRestored) return;
        draftRestored = true;
        _runner.queueSendingUserFloor = false;
        if (existingDraft && existingDraft !== floorText && String(textarea.value || '') === '') {
            textarea.value = existingDraft;
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
        }
    };

    const es = ctx.eventSource;
    const et = ctx.event_types || ctx.eventTypes;
    const onMessageSentOnce = () => {
        sawMessageSent = true;
        globalThis.setTimeout(restoreDraftSafely, 40);
    };
    if (es && et?.MESSAGE_SENT) {
        es.once(et.MESSAGE_SENT, onMessageSentOnce);
    }

    let transportError = null;
    try {
        textarea.value = floorText;
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
        await ctx.sendTextareaMessage();
        await waitForHostSettle(myToken, 1400);
    } catch (err) {
        transportError = err;
    } finally {
        if (es && et?.MESSAGE_SENT) {
            try {
                es.removeListener?.(et.MESSAGE_SENT, onMessageSentOnce);
                es.off?.(et.MESSAGE_SENT, onMessageSentOnce);
            } catch {}
        }
        if (sawMessageSent) {
            restoreDraftSafely();
        } else {
            _runner.queueSendingUserFloor = false;
        }
    }

    if (_runner.runToken !== myToken) {
        return { cancelled: true, userMessageIndex: -1, transportError: null, didNotSend: false };
    }

    const chat = ctx.chat || [];
    const persistedIdx = findPersistedUserFloor(chat, beforeLen, floorText);
    const didNotSend = !sawMessageSent && persistedIdx < 0 && !transportError;

    // Restore textarea if sendTextareaMessage returned early without touching chat
    if (didNotSend && String(textarea.value || '') === floorText) {
        textarea.value = existingDraft;
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
    }

    return {
        cancelled: false,
        userMessageIndex: persistedIdx,
        transportError,
        didNotSend,
    };
}

async function cleanupBadFloorAndRegenerate(userMessageIndex, myToken) {
    const ctx = getCtx();
    if (!ctx) throw new Error('无法获取 Luker 上下文');

    const generateFn = typeof ctx.generate === 'function'
        ? ctx.generate
        : (typeof ctx.Generate === 'function' ? ctx.Generate : null);
    if (!generateFn) {
        throw new Error('宿主未暴露 ctx.generate 接口');
    }

    const idleOk = await waitUntilHostIdle(myToken);
    if (!idleOk) return { cancelled: true, transportError: null };

    const chat = ctx.chat || [];
    let guardSteps = 0;
    while (chat.length - 1 > userMessageIndex && !chat[chat.length - 1]?.is_user && guardSteps < 8) {
        guardSteps += 1;
        if (typeof ctx.deleteMessages === 'function') {
            await ctx.deleteMessages(chat.length - 1);
        } else if (typeof ctx.deleteLastMessage === 'function') {
            await ctx.deleteLastMessage();
        } else {
            break;
        }
    }

    if (_runner.runToken !== myToken) return { cancelled: true, transportError: null };

    _runner.abortedByUserFlag = false;
    _runner.lastStreamFinishReason = '';

    let transportError = null;
    try {
        await generateFn('regenerate');
        await waitForHostSettle(myToken, 1400);
    } catch (err) {
        transportError = err;
    }

    return { cancelled: _runner.runToken !== myToken, transportError };
}

export async function startOrResumeQueue({ forceRetryHalted = false } = {}) {
    const ctx = getCtx();
    if (!ctx) return;

    if (_runner.status === 'running') {
        if (_runner.pauseAfterCurrent) {
            _runner.pauseAfterCurrent = false;
            globalThis.toastr?.info?.('已取消暂停预约，本层通过后将继续自动发下一层', TOASTR_TITLE);
            emitQueueState();
        }
        return;
    }

    if (_runner.status === 'cooldown' || _runner.status === 'retrying') {
        skipCurrentCountdown();
        return;
    }

    if (isHostGenerating()) {
        const q = getCurrentQueue().map(s => s.trim()).filter(Boolean);
        if (q.length === 0) {
            openStoryDriverDrawer('queue');
            return;
        }
        setCurrentQueue(q);
        attachToOngoingGenerationAndContinue();
        return;
    }

    const chatKey = currentChatKey();
    const cleanedQueue = getCurrentQueue().map(s => s.trim()).filter(Boolean);
    setCurrentQueue(cleanedQueue);

    const hasHaltedForThisChat = Boolean(_runner.inFlightFloor && _runner.inFlightFloor.chatKey === chatKey);
    if (!hasHaltedForThisChat && cleanedQueue.length === 0) {
        openStoryDriverDrawer('queue');
        globalThis.toastr?.info?.('待发队列为空，请先添加或导入多层回复', TOASTR_TITLE);
        return;
    }

    const myToken = ++_runner.runToken;
    _runner.pauseAfterCurrent = false;
    _runner.lastErrorReason = '';
    _runner.completedInRun = 0;
    _runner.totalInRun = cleanedQueue.length + (hasHaltedForThisChat ? 1 : 0);

    await runQueueLoop(myToken, { forceRetryHalted });
}

function attachToOngoingGenerationAndContinue() {
    const ctx = getCtx();
    const chat = ctx?.chat || [];
    let userIdx = -1;
    for (let i = chat.length - 1; i >= 0; i--) {
        if (chat[i]?.is_user) {
            userIdx = i;
            break;
        }
    }
    const myToken = ++_runner.runToken;
    _runner.status = 'running';
    _runner.pauseAfterCurrent = false;
    _runner.completedInRun = 0;
    _runner.totalInRun = getCurrentQueue().filter(s => s.trim()).length + 1;
    emitQueueState();
    globalThis.toastr?.success?.('已挂载当前生成，本层质检通过后将自动发送后续队列', TOASTR_TITLE);

    const es = ctx?.eventSource;
    const et = ctx?.event_types || ctx?.eventTypes;
    if (!es || !et?.GENERATION_ENDED) return;

    const onEndedOnce = async () => {
        if (_runner.runToken !== myToken) return;
        await new Promise(r => globalThis.setTimeout(r, 200));
        if (_runner.runToken !== myToken) return;
        const check = runValidationForFloor(userIdx);
        if (!check.ok) {
            _runner.status = 'halted';
            _runner.lastErrorReason = check.reason;
            _runner.inFlightFloor = userIdx >= 0
                ? { text: String(chat[userIdx]?.mes || ''), userMessageIndex: userIdx, chatKey: currentChatKey() }
                : null;
            emitQueueState('队列已拦截暂停', `当前层未通过质检：${check.reason}`);
            globalThis.toastr?.warning?.(`当前层未通过质检，已暂停队列：${check.reason}`, TOASTR_TITLE);
            return;
        }
        _runner.completedInRun += 1;
        if (_runner.pauseAfterCurrent) {
            _runner.pauseAfterCurrent = false;
            _runner.status = 'paused';
            emitQueueState();
            return;
        }
        const store = getDriverStore();
        const okWait = await waitCountdownSeconds(store.cooldownSeconds, myToken, 'cooldown');
        if (!okWait || _runner.runToken !== myToken) return;
        await runQueueLoop(myToken, { forceRetryHalted: false });
    };

    es.once(et.GENERATION_ENDED, onEndedOnce);
}

async function runQueueLoop(myToken, { forceRetryHalted = false } = {}) {
    const ctx = getCtx();
    if (!ctx) return;

    const startChatKey = currentChatKey();

    while (_runner.runToken === myToken) {
        if (currentChatKey() !== startChatKey) {
            pauseQueue({ silent: true });
            return;
        }

        const store = getDriverStore();
        const maxRetries = Math.max(0, Number(store.autoRetryCount) || 0);
        let userMessageIndex = -1;
        let initialTransportErr = null;
        let pendingFloorText = '';

        // Step A: Resume halted/in-flight floor OR pop next pending floor from queue
        if (_runner.inFlightFloor && _runner.inFlightFloor.chatKey === startChatKey) {
            const chat = ctx.chat || [];
            userMessageIndex = _runner.inFlightFloor.userMessageIndex;
            pendingFloorText = _runner.inFlightFloor.text;

            if (!forceRetryHalted && chat.length - 1 > userMessageIndex && !chat[chat.length - 1]?.is_user) {
                const manualCheck = runValidationForFloor(userMessageIndex);
                if (manualCheck.ok) {
                    _runner.inFlightFloor = null;
                    _runner.completedInRun += 1;
                    forceRetryHalted = false;
                    continue;
                }
            }

            forceRetryHalted = false;
            _runner.status = 'running';
            _runner.currentAttempt = 1;
            emitQueueState();

            const regenRes = await cleanupBadFloorAndRegenerate(userMessageIndex, myToken);
            if (regenRes.cancelled || _runner.runToken !== myToken) return;
            initialTransportErr = regenRes.transportError;
        } else {
            const queue = getCurrentQueue().map(s => s.trim()).filter(Boolean);
            setCurrentQueue(queue);
            if (queue.length === 0) {
                _runner.status = 'idle';
                _runner.inFlightFloor = null;
                _runner.lastErrorReason = '';
                emitQueueState(
                    '剧情推进队列已完成',
                    `全部 ${_runner.completedInRun} 层回复均已通过质检并生成完毕`,
                );
                globalThis.toastr?.success?.(`队列全部执行完毕（共完成 ${_runner.completedInRun} 层）`, TOASTR_TITLE);
                return;
            }

            const chat = ctx.chat || [];
            if (chat.length > 0 && chat[chat.length - 1]?.is_user) {
                // Existing unanswered trailing user message: answer it before pushing a new user floor
                userMessageIndex = chat.length - 1;
                pendingFloorText = String(chat[userMessageIndex].mes || '');
                _runner.inFlightFloor = {
                    text: pendingFloorText,
                    userMessageIndex,
                    chatKey: startChatKey,
                };
                _runner.totalInRun = queue.length + _runner.completedInRun + 1;
                _runner.status = 'running';
                _runner.currentAttempt = 1;
                emitQueueState();

                const regenRes = await cleanupBadFloorAndRegenerate(userMessageIndex, myToken);
                if (regenRes.cancelled || _runner.runToken !== myToken) return;
                initialTransportErr = regenRes.transportError;
            } else {
                const nextText = queue.shift();
                pendingFloorText = nextText;
                setCurrentQueue(queue);
                _runner.status = 'running';
                _runner.currentAttempt = 1;
                emitQueueState();
                if (_drawerOpen && _activeTab === 'queue') renderDrawerBody();

                const sendRes = await sendOneUserFloorAndAwaitReply(nextText, myToken);
                if (sendRes.cancelled || _runner.runToken !== myToken) return;

                if (sendRes.didNotSend) {
                    // Host rejected silently (busy / swipe editing) -> put back cleanly and retry after delay
                    const curQ = getCurrentQueue();
                    curQ.unshift(nextText);
                    setCurrentQueue(curQ);
                    if (_drawerOpen && _activeTab === 'queue') renderDrawerBody();

                    _runner.status = 'halted';
                    _runner.lastErrorReason = '宿主正忙或处于滑动编辑态，未能触发发送（该层已放回队首）';
                    emitQueueState('队列未能触发发送', _runner.lastErrorReason);
                    globalThis.toastr?.warning?.(_runner.lastErrorReason, TOASTR_TITLE);
                    return;
                }

                if (sendRes.userMessageIndex >= 0) {
                    userMessageIndex = sendRes.userMessageIndex;
                    _runner.inFlightFloor = {
                        text: nextText,
                        userMessageIndex,
                        chatKey: startChatKey,
                    };
                } else if (sendRes.transportError) {
                    // Failed BEFORE user floor entered chat[] -> put text back so retry resends cleanly
                    const curQ = getCurrentQueue();
                    curQ.unshift(nextText);
                    setCurrentQueue(curQ);
                    if (_drawerOpen && _activeTab === 'queue') renderDrawerBody();
                }
                initialTransportErr = sendRes.transportError;
            }
        }

        if (_runner.runToken !== myToken) return;
        await new Promise(r => globalThis.setTimeout(r, 180));
        if (_runner.runToken !== myToken) return;

        // Step B: Validate & Unified Retry Loop (handles BOTH bad replies AND 502/503 transport errors!)
        const evaluateAttempt = (transportErr) => {
            if (_runner.abortedByUserFlag) {
                return {
                    ok: false,
                    code: 'aborted_by_user',
                    reason: '已手动停止生成',
                    retryable: false,
                    hasBadAssistantFloor: false,
                    assistantMessageIndex: -1,
                    effectiveChars: 0,
                };
            }
            if (transportErr) {
                const cls = classifyTransportError(transportErr);
                return {
                    ok: false,
                    code: cls.aborted ? 'aborted_by_user' : 'transport_error',
                    reason: cls.label,
                    retryable: cls.retryable,
                    hasBadAssistantFloor: false,
                    assistantMessageIndex: -1,
                    effectiveChars: 0,
                };
            }
            return runValidationForFloor(userMessageIndex);
        };

        let validation = evaluateAttempt(initialTransportErr);

        while (!validation.ok && validation.retryable && _runner.currentAttempt <= maxRetries && _runner.runToken === myToken) {
            if (_runner.pauseAfterCurrent) break;
            _runner.lastErrorReason = validation.reason;
            const retryAttemptNum = _runner.currentAttempt;
            _runner.currentAttempt += 1;

            // Gentle progressive backoff on repeated retries
            const baseRetrySec = Math.max(2, Number(store.retryDelaySeconds) || 12);
            const waitSec = Math.min(120, Math.round(baseRetrySec * (retryAttemptNum === 1 ? 1 : 1.5)));

            globalThis.toastr?.warning?.(
                `${validation.reason}。将在 ${waitSec}s 后自动第 ${retryAttemptNum}/${maxRetries} 次重成`,
                TOASTR_TITLE,
            );

            const proceedRetry = await waitCountdownSeconds(waitSec, myToken, 'retrying');
            if (!proceedRetry || _runner.runToken !== myToken) return;

            _runner.status = 'running';
            emitQueueState();

            let retryTransportErr = null;
            if (userMessageIndex >= 0) {
                const regenRes = await cleanupBadFloorAndRegenerate(userMessageIndex, myToken);
                if (regenRes.cancelled || _runner.runToken !== myToken) return;
                retryTransportErr = regenRes.transportError;
            } else {
                // Earlier failure occurred before user message was written -> resend from head of queue
                const curQ = getCurrentQueue().map(s => s.trim()).filter(Boolean);
                const retryText = curQ.length > 0 ? curQ.shift() : pendingFloorText;
                setCurrentQueue(curQ);
                if (_drawerOpen && _activeTab === 'queue') renderDrawerBody();
                const sendRes = await sendOneUserFloorAndAwaitReply(retryText, myToken);
                if (sendRes.cancelled || _runner.runToken !== myToken) return;
                if (sendRes.userMessageIndex >= 0) {
                    userMessageIndex = sendRes.userMessageIndex;
                    _runner.inFlightFloor = {
                        text: retryText,
                        userMessageIndex,
                        chatKey: startChatKey,
                    };
                } else if (sendRes.transportError) {
                    const restoreQ = getCurrentQueue();
                    restoreQ.unshift(retryText);
                    setCurrentQueue(restoreQ);
                }
                retryTransportErr = sendRes.transportError;
            }

            if (_runner.runToken !== myToken) return;
            await new Promise(r => globalThis.setTimeout(r, 180));
            validation = evaluateAttempt(retryTransportErr);
        }

        if (_runner.runToken !== myToken) return;

        if (!validation.ok) {
            if (validation.code === 'aborted_by_user') {
                _runner.status = 'paused';
                _runner.lastErrorReason = '已手动停止当前生成，后续队列自动顺延保留';
                emitQueueState();
                globalThis.toastr?.info?.('已暂停自动队列，后续待发楼层已保留，你现在短按发送可正常插话', TOASTR_TITLE);
                return;
            }

            _runner.status = 'halted';
            _runner.lastErrorReason = validation.reason;
            emitQueueState(
                '剧情队列拦截停机',
                `原因：${validation.reason}（剩余待发 ${getCurrentQueue().filter(s => s.trim()).length} 层已保留）`,
            );
            globalThis.toastr?.error?.(
                `质检或重试未通过，已停机保护：${validation.reason}`,
                TOASTR_TITLE,
                { timeOut: 8000 },
            );
            return;
        }

        // Passed all quality gates
        _runner.inFlightFloor = null;
        _runner.lastErrorReason = '';
        _runner.completedInRun += 1;

        const remaining = getCurrentQueue().filter(s => s.trim().length > 0);
        if (_runner.pauseAfterCurrent) {
            _runner.pauseAfterCurrent = false;
            _runner.status = remaining.length > 0 ? 'paused' : 'idle';
            emitQueueState();
            globalThis.toastr?.info?.(
                remaining.length > 0
                    ? `本层已通过质检，队列已暂停（剩余 ${remaining.length} 层顺延保留）`
                    : '本层已通过质检，队列全部完成',
                TOASTR_TITLE,
            );
            return;
        }

        if (remaining.length === 0) {
            _runner.status = 'idle';
            emitQueueState(
                '剧情推进队列已完成',
                `全部 ${_runner.completedInRun} 层回复均已通过质检并生成完毕`,
            );
            globalThis.toastr?.success?.(`队列全部完成（共 ${_runner.completedInRun} 层）`, TOASTR_TITLE);
            return;
        }

        const okCooldown = await waitCountdownSeconds(store.cooldownSeconds, myToken, 'cooldown');
        if (!okCooldown || _runner.runToken !== myToken) return;
    }
}

export function pauseQueue({ silent = false } = {}) {
    if (_runner.status === 'running' && isHostGenerating()) {
        _runner.pauseAfterCurrent = !_runner.pauseAfterCurrent;
        emitQueueState();
        if (!silent) {
            globalThis.toastr?.info?.(
                _runner.pauseAfterCurrent
                    ? '已预约本层完成后暂停队列（当前生成不中断；再点一次可取消）'
                    : '已取消暂停预约，本层通过后将继续自动发下一层',
                TOASTR_TITLE,
            );
        }
        return;
    }

    _runner.runToken += 1;
    clearCountdown();
    _runner.pauseAfterCurrent = false;
    const hasRemaining = getCurrentQueue().some(s => s.trim().length > 0)
        || Boolean(_runner.inFlightFloor && _runner.inFlightFloor.chatKey === currentChatKey());
    _runner.status = hasRemaining ? 'paused' : 'idle';
    emitQueueState();
    if (!silent) {
        globalThis.toastr?.info?.('自动队列已暂停，短按纸飞机可正常插话，原队列自动顺延', TOASTR_TITLE);
    }
}

function skipHaltedFloorAndContinue() {
    _runner.inFlightFloor = null;
    _runner.lastErrorReason = '';
    void startOrResumeQueue({ forceRetryHalted: false });
}

function clearAllQueue() {
    _runner.runToken += 1;
    clearCountdown();
    _runner.pauseAfterCurrent = false;
    _runner.inFlightFloor = null;
    _runner.lastErrorReason = '';
    _runner.status = 'idle';
    setCurrentQueue([]);
    if (_drawerOpen && _activeTab === 'queue') renderDrawerBody();
    emitQueueState();
    globalThis.toastr?.info?.('当前对话的待发队列已清空', TOASTR_TITLE);
}

// ============================================================================
// Paper-Plane (#send_but) Long-Press Gesture -> Opens Story Driver Drawer
// ============================================================================

function clearLongPressTimer() {
    if (_longPressTimer !== null) {
        globalThis.clearTimeout(_longPressTimer);
        _longPressTimer = null;
    }
    _pointerStart = null;
    if (_pressingEl) {
        _pressingEl.classList.remove('mlm-sd-pressing');
        _pressingEl = null;
    }
}

function resolveLongPressTarget(targetEl) {
    if (!(targetEl instanceof Element)) return null;
    const sendBtn = targetEl.closest('#send_but');
    if (sendBtn) return sendBtn;
    // Fallback when MLM smart mode swaps #send_but for #mes_continue on empty input
    const contBtn = targetEl.closest('#mes_continue');
    if (contBtn && document.body?.dataset?.mlmRightMode === 'smart' && document.body?.dataset?.mlmInputState === 'empty') {
        return contBtn;
    }
    return null;
}

function bindPaperPlaneLongPress() {
    const onPointerDown = (ev) => {
        if (!_active) return;
        const btn = resolveLongPressTarget(ev.target);
        if (!btn) return;
        if (ev.button !== undefined && ev.button !== 0) return;

        clearLongPressTimer();
        _pointerStart = { x: ev.clientX ?? 0, y: ev.clientY ?? 0 };
        _pressingEl = btn;
        btn.classList.add('mlm-sd-pressing');

        const holdMs = Math.max(260, Math.min(1500, Number(getDriverStore().longPressMs) || 460));
        _longPressTimer = globalThis.setTimeout(() => {
            _longPressTimer = null;
            if (_pressingEl) {
                _pressingEl.classList.remove('mlm-sd-pressing');
                _pressingEl = null;
            }
            _longPressConsumedEnd = Date.now() + 1200;
            try { globalThis.navigator?.vibrate?.(32); } catch {}
            openStoryDriverDrawer('queue');
        }, holdMs);
    };

    const onPointerMove = (ev) => {
        if (_longPressTimer === null || !_pointerStart) return;
        const dx = Math.abs((ev.clientX ?? 0) - _pointerStart.x);
        const dy = Math.abs((ev.clientY ?? 0) - _pointerStart.y);
        if (dx > 16 || dy > 16) {
            clearLongPressTimer();
        }
    };

    const onPointerEnd = () => clearLongPressTimer();

    const onContextMenu = (ev) => {
        if (!_active) return;
        if (resolveLongPressTarget(ev.target)) {
            ev.preventDefault();
        }
    };

    const onClickCapture = (ev) => {
        if (!_active) return;
        if (!resolveLongPressTarget(ev.target)) return;
        if (_longPressConsumedEnd > Date.now()) {
            _longPressConsumedEnd = 0;
            ev.preventDefault();
            ev.stopPropagation();
            ev.stopImmediatePropagation();
        }
    };

    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('pointermove', onPointerMove, { passive: true, capture: true });
    document.addEventListener('pointerup', onPointerEnd, true);
    document.addEventListener('pointercancel', onPointerEnd, true);
    document.addEventListener('contextmenu', onContextMenu, true);
    document.addEventListener('click', onClickCapture, true);

    _domCleanups.push(() => {
        clearLongPressTimer();
        document.removeEventListener('pointerdown', onPointerDown, true);
        document.removeEventListener('pointermove', onPointerMove, { capture: true });
        document.removeEventListener('pointerup', onPointerEnd, true);
        document.removeEventListener('pointercancel', onPointerEnd, true);
        document.removeEventListener('contextmenu', onContextMenu, true);
        document.removeEventListener('click', onClickCapture, true);
    });
}

// ============================================================================
// Subtle Send-Button Badge & Slim Active Status Pill
// ============================================================================

function ensureSendBadge() {
    if (typeof document === 'undefined') return null;
    const sendBtn = document.getElementById('send_but');
    if (!sendBtn) return null;
    let badge = document.getElementById(SEND_BADGE_ID);
    if (!badge) {
        badge = document.createElement('span');
        badge.id = SEND_BADGE_ID;
        badge.className = 'is-hidden';
        sendBtn.appendChild(badge);
    } else if (badge.parentElement !== sendBtn) {
        sendBtn.appendChild(badge);
    }
    return badge;
}

function renderSendBadge() {
    if (!_active || typeof document === 'undefined') return;
    const badge = ensureSendBadge();
    if (!badge) return;

    const snap = getStoryDriverSnapshot();
    const totalWaiting = snap.pendingCount + (snap.hasInFlightFloor && snap.status === 'halted' ? 1 : 0);

    badge.className = '';
    if (['running', 'cooldown'].includes(snap.status)) {
        badge.classList.add('is-running');
        badge.textContent = String(Math.max(1, totalWaiting));
    } else if (snap.status === 'retrying') {
        badge.classList.add('is-warn');
        badge.textContent = '↻';
    } else if (snap.status === 'halted') {
        badge.classList.add('is-halted');
        badge.textContent = '×';
    } else if (totalWaiting > 0) {
        badge.textContent = String(totalWaiting);
    } else if (snap.objectiveEnabled) {
        badge.classList.add('is-obj-only');
        badge.textContent = '';
    } else {
        badge.classList.add('is-hidden');
        badge.textContent = '';
    }
}

function ensureStatusBar() {
    if (typeof document === 'undefined') return null;
    let bar = document.getElementById(STATUS_BAR_ID);
    const sendForm = document.getElementById('send_form');
    if (!sendForm || !sendForm.parentElement) return bar;
    if (!bar) {
        bar = document.createElement('div');
        bar.id = STATUS_BAR_ID;
        bar.className = 'is-hidden';
        sendForm.parentElement.insertBefore(bar, sendForm);
    } else if (bar.parentElement !== sendForm.parentElement) {
        sendForm.parentElement.insertBefore(bar, sendForm);
    }
    return bar;
}

function renderStatusBar() {
    if (!_active || typeof document === 'undefined') return;
    const bar = ensureStatusBar();
    if (!bar) return;

    const snap = getStoryDriverSnapshot();
    const showBar = snap.status !== 'idle' || snap.pendingCount > 0 || snap.hasInFlightFloor;
    if (!showBar) {
        bar.className = 'is-hidden';
        bar.innerHTML = '';
        return;
    }

    const effectiveState = snap.status === 'idle' && snap.pendingCount > 0 ? 'paused' : snap.status;
    bar.className = `state-${effectiveState}`;

    let text = '';
    const buttons = [];

    if (snap.status === 'running') {
        const idx = Math.min(snap.totalInRun || 1, snap.completedInRun + 1);
        const total = Math.max(idx, snap.totalInRun || idx);
        text = snap.pauseAfterCurrent
            ? `队列 (${idx}/${total}) 本层后将暂停 · 待发 ${snap.pendingCount} 层`
            : `剧情队列运行中 (${idx}/${total}) · 待发 ${snap.pendingCount} 层`;
        buttons.push({
            label: snap.pauseAfterCurrent ? '取消暂停' : '本层后暂停',
            cls: snap.pauseAfterCurrent ? 'is-accent' : 'is-warn',
            onClick: () => pauseQueue(),
        });
        buttons.push({ label: '面板', cls: '', onClick: () => openStoryDriverDrawer('queue') });
    } else if (snap.status === 'cooldown') {
        text = `质检通过 · ${snap.cooldownRemainingSec}s 后发下一层（余 ${snap.pendingCount} 层）`;
        buttons.push({ label: '立即发', cls: 'is-primary', onClick: () => skipCurrentCountdown() });
        buttons.push({ label: '暂停', cls: 'is-warn', onClick: () => pauseQueue() });
        buttons.push({ label: '面板', cls: '', onClick: () => openStoryDriverDrawer('queue') });
    } else if (snap.status === 'retrying') {
        const retryIdx = Math.max(1, snap.currentAttempt - 1);
        text = `${snap.lastErrorReason} · ${snap.cooldownRemainingSec}s 后第 ${retryIdx}/${snap.maxRetries} 次重成`;
        buttons.push({ label: '立即重试', cls: 'is-accent', onClick: () => skipCurrentCountdown() });
        buttons.push({
            label: '暂停',
            cls: 'is-warn',
            onClick: () => {
                _runner.runToken += 1;
                clearCountdown();
                _runner.status = 'halted';
                emitQueueState();
            },
        });
    } else if (snap.status === 'halted') {
        text = `已拦截停机：${snap.lastErrorReason || '本层未过检'}（余 ${snap.pendingCount} 层）`;
        buttons.push({
            label: '清楼重成',
            cls: 'is-primary',
            onClick: () => void startOrResumeQueue({ forceRetryHalted: true }),
        });
        if (snap.pendingCount > 0) {
            buttons.push({ label: '跳过发下层', cls: '', onClick: () => skipHaltedFloorAndContinue() });
        }
        buttons.push({ label: '面板', cls: '', onClick: () => openStoryDriverDrawer('queue') });
    } else {
        text = `队列待命 · 剩余 ${snap.pendingCount} 层（短按纸飞机可正常插话）`;
        buttons.push({ label: '启动队列', cls: 'is-primary', onClick: () => void startOrResumeQueue() });
        buttons.push({ label: '编辑', cls: '', onClick: () => openStoryDriverDrawer('queue') });
        buttons.push({ label: '清空', cls: 'is-danger', onClick: () => clearAllQueue() });
    }

    bar.innerHTML = '';
    const infoDiv = document.createElement('div');
    infoDiv.className = 'mlm-sd-bar-info';
    const dot = document.createElement('span');
    dot.className = 'mlm-sd-dot';
    const textSpan = document.createElement('span');
    textSpan.className = 'mlm-sd-bar-text';
    textSpan.textContent = text;
    infoDiv.append(dot, textSpan);

    const actDiv = document.createElement('div');
    actDiv.className = 'mlm-sd-bar-actions';
    for (const b of buttons) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = `mlm-sd-btn mlm-sd-mini-btn ${b.cls}`.trim();
        el.textContent = b.label;
        el.addEventListener('click', (ev) => {
            ev.stopPropagation();
            b.onClick();
        });
        actDiv.appendChild(el);
    }

    bar.append(infoDiv, actDiv);
}

// ============================================================================
// Frosted Dark-Glass Bottom Sheet Drawer (Zero Closed-State DOM Bloat)
// ============================================================================

function applyLukerSafeOverlayBox(el) {
    if (!el || !document.body) return;
    const bodyPos = globalThis.getComputedStyle(document.body).position;
    const htmlZero = document.documentElement.getBoundingClientRect().height < 50;
    if (bodyPos !== 'static' || htmlZero) {
        if (bodyPos === 'static') document.body.style.position = 'relative';
        el.style.position = 'absolute';
    } else {
        el.style.position = 'fixed';
    }
    el.style.top = '0';
    el.style.left = '0';
    el.style.right = '0';
    el.style.bottom = '0';
}

function getOrCreateBackdrop() {
    let backdrop = document.getElementById(BACKDROP_ID);
    if (!backdrop && document.body) {
        backdrop = document.createElement('div');
        backdrop.id = BACKDROP_ID;
        backdrop.addEventListener('click', (ev) => {
            if (ev.target === backdrop) closeStoryDriverDrawer();
        });
        document.body.appendChild(backdrop);
    }
    return backdrop;
}

function updateDrawerHeaderState() {
    if (!_drawerOpen || typeof document === 'undefined') return;
    const pill = document.getElementById('mlm-sd-state-pill');
    if (!pill) return;
    const snap = getStoryDriverSnapshot();
    pill.className = 'mlm-sd-state-pill';
    if (snap.status === 'running' || snap.status === 'cooldown') {
        pill.classList.add('is-running');
        pill.textContent = snap.status === 'cooldown'
            ? `冷却 ${snap.cooldownRemainingSec}s`
            : `运行中 (${Math.min(snap.totalInRun || 1, snap.completedInRun + 1)}/${Math.max(1, snap.totalInRun)})`;
    } else if (snap.status === 'retrying') {
        pill.classList.add('is-warn');
        pill.textContent = `重试中 ${snap.cooldownRemainingSec}s`;
    } else if (snap.status === 'halted') {
        pill.classList.add('is-halted');
        pill.textContent = '已拦截';
    } else if (snap.pendingCount > 0) {
        pill.classList.add('is-warn');
        pill.textContent = `待发 ${snap.pendingCount} 层`;
    } else if (snap.objectiveEnabled) {
        pill.classList.add('is-running');
        pill.textContent = '目标注入中';
    } else {
        pill.textContent = '待机';
    }
}

function renderDrawerShell() {
    const backdrop = getOrCreateBackdrop();
    if (!backdrop) return;
    applyLukerSafeOverlayBox(backdrop);

    backdrop.innerHTML = `
        <div id="mlm-sd-sheet" role="dialog" aria-label="剧情推进与回复队列">
            <div class="mlm-sd-grabber-wrap"><div class="mlm-sd-grabber"></div></div>
            <div class="mlm-sd-header">
                <div class="mlm-sd-title-group">
                    <span class="mlm-sd-title">剧情推进 · 回复队列</span>
                    <span id="mlm-sd-state-pill" class="mlm-sd-state-pill">待机</span>
                </div>
                <button type="button" id="mlm-sd-close-btn" class="mlm-sd-close-btn" aria-label="关闭">✕</button>
            </div>
            <div class="mlm-sd-tabs">
                <button type="button" class="mlm-sd-tab ${_activeTab === 'queue' ? 'is-active' : ''}" data-sd-tab="queue">固定队列</button>
                <button type="button" class="mlm-sd-tab ${_activeTab === 'objective' ? 'is-active' : ''}" data-sd-tab="objective">剧情目标</button>
                <button type="button" class="mlm-sd-tab ${_activeTab === 'rules' ? 'is-active' : ''}" data-sd-tab="rules">质检重试</button>
            </div>
            <div id="mlm-sd-body" class="mlm-sd-body"></div>
            <div id="mlm-sd-footer" class="mlm-sd-footer"></div>
        </div>
    `;

    backdrop.querySelector('#mlm-sd-close-btn')?.addEventListener('click', closeStoryDriverDrawer);
    backdrop.querySelectorAll('.mlm-sd-tab').forEach((btn) => {
        btn.addEventListener('click', () => {
            _activeTab = btn.getAttribute('data-sd-tab') || 'queue';
            backdrop.querySelectorAll('.mlm-sd-tab').forEach((b) => {
                b.classList.toggle('is-active', b.getAttribute('data-sd-tab') === _activeTab);
            });
            renderDrawerBody();
            renderDrawerFooter();
        });
    });

    updateDrawerHeaderState();
    renderDrawerBody();
    renderDrawerFooter();
}

function renderQueueTab(bodyEl) {
    const store = getDriverStore();
    const ta = document.getElementById('send_textarea');
    const rawDraft = String(ta?.value || '').trim();

    if (rawDraft) {
        const isMulti = hasMultiFloorSeparator(rawDraft, store.batchSeparator);
        const floors = isMulti ? splitBatchFloors(rawDraft, store.batchSeparator) : [rawDraft];
        const banner = document.createElement('div');
        banner.className = 'mlm-sd-draft-banner';

        const title = document.createElement('div');
        title.className = 'mlm-sd-draft-title';
        title.textContent = isMulti
            ? `检测到输入框含 ${floors.length} 层草稿（已按 ${store.batchSeparator} 识别）`
            : `检测到输入框当前草稿（${rawDraft.length} 字）`;

        const actRow = document.createElement('div');
        actRow.className = 'mlm-sd-draft-actions';

        const importBtn = document.createElement('button');
        importBtn.type = 'button';
        importBtn.className = 'mlm-sd-btn is-accent';
        importBtn.textContent = isMulti ? `一键导入 ${floors.length} 层到队列` : '导入为队列一层';
        importBtn.addEventListener('click', () => {
            const q = getCurrentQueue();
            if (q.length === 1 && !q[0].trim()) q.pop();
            q.push(...floors);
            setCurrentQueue(q);
            if (ta) {
                ta.value = '';
                ta.dispatchEvent(new Event('input', { bubbles: true }));
            }
            emitQueueState();
            renderDrawerBody();
            globalThis.toastr?.success?.(`已导入 ${floors.length} 层到队列`, TOASTR_TITLE);
        });

        const importRunBtn = document.createElement('button');
        importRunBtn.type = 'button';
        importRunBtn.className = 'mlm-sd-btn is-primary';
        importRunBtn.textContent = '导入并立即开跑';
        importRunBtn.addEventListener('click', () => {
            const q = getCurrentQueue();
            if (q.length === 1 && !q[0].trim()) q.pop();
            q.push(...floors);
            setCurrentQueue(q);
            if (ta) {
                ta.value = '';
                ta.dispatchEvent(new Event('input', { bubbles: true }));
            }
            closeStoryDriverDrawer();
            void startOrResumeQueue();
        });

        actRow.append(importBtn, importRunBtn);
        banner.append(title, actRow);
        bodyEl.appendChild(banner);
    }

    const q = getCurrentQueue();
    const listWrap = document.createElement('div');
    listWrap.className = 'mlm-sd-list';

    if (q.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'mlm-sd-empty';
        empty.innerHTML = `
            <div>当前对话还没有待发楼层</div>
            <div class="mlm-sd-empty-sub">点击下方「+ 添加一层」，或展开批量粘贴框用单独一行的 <code>${escapeHtmlText(store.batchSeparator)}</code> 一次拆出多层。短按纸飞机仍为普通发送，长按随时回到这里。</div>
        `;
        listWrap.appendChild(empty);
    } else {
        q.forEach((itemText, idx) => {
            const card = document.createElement('div');
            card.className = 'mlm-sd-card';

            const head = document.createElement('div');
            head.className = 'mlm-sd-card-head';
            const label = document.createElement('span');
            label.className = 'mlm-sd-card-label';
            label.textContent = `待发第 ${idx + 1} 层`;

            const ctrls = document.createElement('div');
            ctrls.className = 'mlm-sd-card-ctrls';

            const upBtn = document.createElement('button');
            upBtn.type = 'button';
            upBtn.className = 'mlm-sd-icon-btn';
            upBtn.textContent = '↑';
            upBtn.disabled = idx === 0;
            upBtn.addEventListener('click', () => {
                const arr = getCurrentQueue();
                if (idx > 0) {
                    [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
                    setCurrentQueue(arr);
                    renderDrawerBody();
                }
            });

            const downBtn = document.createElement('button');
            downBtn.type = 'button';
            downBtn.className = 'mlm-sd-icon-btn';
            downBtn.textContent = '↓';
            downBtn.disabled = idx === q.length - 1;
            downBtn.addEventListener('click', () => {
                const arr = getCurrentQueue();
                if (idx < arr.length - 1) {
                    [arr[idx + 1], arr[idx]] = [arr[idx], arr[idx + 1]];
                    setCurrentQueue(arr);
                    renderDrawerBody();
                }
            });

            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'mlm-sd-icon-btn is-danger';
            delBtn.textContent = '删';
            delBtn.addEventListener('click', () => {
                const arr = getCurrentQueue();
                arr.splice(idx, 1);
                setCurrentQueue(arr);
                emitQueueState();
                renderDrawerBody();
            });

            ctrls.append(upBtn, downBtn, delBtn);
            head.append(label, ctrls);

            const itemTa = document.createElement('textarea');
            itemTa.className = 'mlm-sd-textarea';
            itemTa.placeholder = `输入第 ${idx + 1} 层玩家行动或对话…`;
            itemTa.value = itemText;
            itemTa.addEventListener('input', () => {
                const arr = getCurrentQueue();
                arr[idx] = itemTa.value;
                setCurrentQueue(arr);
                renderSendBadge();
            });

            card.append(head, itemTa);
            listWrap.appendChild(card);
        });
    }
    bodyEl.appendChild(listWrap);

    const addRow = document.createElement('div');
    addRow.className = 'mlm-sd-row';
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'mlm-sd-btn is-accent';
    addBtn.style.flex = '1';
    addBtn.textContent = '+ 添加一层待发回复';
    addBtn.addEventListener('click', () => {
        const arr = getCurrentQueue();
        arr.push('');
        setCurrentQueue(arr);
        emitQueueState();
        renderDrawerBody();
        const textareas = bodyEl.querySelectorAll('.mlm-sd-card .mlm-sd-textarea');
        const lastTa = textareas[textareas.length - 1];
        if (lastTa) globalThis.setTimeout(() => lastTa.focus(), 30);
    });
    addRow.appendChild(addBtn);
    bodyEl.appendChild(addRow);

    // Collapsible Batch Paste Box
    const batchDetails = document.createElement('details');
    batchDetails.className = 'mlm-sd-batch-details';
    if (q.length === 0) batchDetails.open = true;
    batchDetails.innerHTML = `
        <summary>
            <span>批量粘贴拆分（用单独一行 ${escapeHtmlText(store.batchSeparator)} 分隔）</span>
            <span style="font-size:11px;opacity:0.65;">展开 / 收起</span>
        </summary>
        <div class="mlm-sd-batch-inner">
            <textarea id="mlm-sd-batch-ta" class="mlm-sd-textarea" style="min-height:92px;" placeholder="第一层玩家回复或剧情指令&#10;${escapeHtmlText(store.batchSeparator)}&#10;第二层玩家回复或剧情指令&#10;${escapeHtmlText(store.batchSeparator)}&#10;第三层玩家回复或剧情指令"></textarea>
            <div class="mlm-sd-row">
                <button type="button" id="mlm-sd-batch-append" class="mlm-sd-btn is-accent" style="flex:1;">拆分为多层追加到队尾</button>
            </div>
        </div>
    `;
    batchDetails.querySelector('#mlm-sd-batch-append')?.addEventListener('click', () => {
        const bta = batchDetails.querySelector('#mlm-sd-batch-ta');
        const floors = splitBatchFloors(bta?.value || '', getDriverStore().batchSeparator);
        if (floors.length === 0) {
            globalThis.toastr?.warning?.('请先在批量框里粘贴内容', TOASTR_TITLE);
            return;
        }
        const arr = getCurrentQueue();
        if (arr.length === 1 && !arr[0].trim()) arr.pop();
        arr.push(...floors);
        setCurrentQueue(arr);
        if (bta) bta.value = '';
        emitQueueState();
        renderDrawerBody();
        globalThis.toastr?.success?.(`已拆出 ${floors.length} 层加入队列`, TOASTR_TITLE);
    });
    bodyEl.appendChild(batchDetails);
}

function renderObjectiveTab(bodyEl) {
    const obj = getCurrentObjective();

    const toggleLabel = document.createElement('label');
    toggleLabel.className = 'mlm-sd-toggle-row';
    toggleLabel.innerHTML = `
        <span>启用本聊天剧情目标隐形注入（零额外 API 消耗）</span>
        <input type="checkbox" id="mlm-sd-obj-enabled" ${obj.enabled ? 'checked' : ''}>
    `;
    toggleLabel.querySelector('input')?.addEventListener('change', (ev) => {
        const cur = getCurrentObjective();
        cur.enabled = Boolean(ev.target.checked);
        saveCurrentObjective(cur);
        updateDrawerHeaderState();
        renderObjectivePreview(bodyEl);
    });
    bodyEl.appendChild(toggleLabel);

    const titleField = document.createElement('div');
    titleField.className = 'mlm-sd-field';
    titleField.innerHTML = `
        <span class="mlm-sd-field-label">当前章节 / 总剧情目标</span>
        <input type="text" id="mlm-sd-obj-title" class="mlm-sd-input" placeholder="例如：在今晚王宫晚宴中不动声色地查明密信下落" value="${escapeAttr(obj.title)}">
    `;
    titleField.querySelector('input')?.addEventListener('input', (ev) => {
        const cur = getCurrentObjective();
        cur.title = String(ev.target.value || '');
        saveCurrentObjective(cur);
        renderObjectivePreview(bodyEl);
    });
    bodyEl.appendChild(titleField);

    // Stage Milestones
    const stageHeader = document.createElement('div');
    stageHeader.className = 'mlm-sd-row';
    stageHeader.style.justifyContent = 'space-between';
    const stageTitle = document.createElement('span');
    stageTitle.className = 'mlm-sd-field-label';
    stageTitle.textContent = `阶段节点（按顺序推进，当前未勾的首项为主推进幕）`;

    const advanceBtn = document.createElement('button');
    advanceBtn.type = 'button';
    advanceBtn.className = 'mlm-sd-btn mlm-sd-mini-btn is-primary';
    advanceBtn.textContent = '完成当前幕 → 下一幕';
    advanceBtn.addEventListener('click', () => {
        const cur = getCurrentObjective();
        const firstPending = cur.stages.find(s => !s.done && s.text.trim());
        if (!firstPending) {
            globalThis.toastr?.info?.('没有待推进的阶段节点', TOASTR_TITLE);
            return;
        }
        firstPending.done = true;
        saveCurrentObjective(cur);
        renderDrawerBody();
    });
    stageHeader.append(stageTitle, advanceBtn);
    bodyEl.appendChild(stageHeader);

    const stageList = document.createElement('div');
    stageList.className = 'mlm-sd-list';
    let foundFirstPending = false;
    if (obj.stages.length === 0) {
        const hint = document.createElement('div');
        hint.className = 'mlm-sd-note';
        hint.style.padding = '8px 10px';
        hint.style.background = 'var(--mlm-sd-surface)';
        hint.style.borderRadius = '10px';
        hint.textContent = '可留空仅用上方总目标，也可添加分幕节点（如 1.潜入宴会 → 2.试探管家 → 3.拿到密信），推进完手动勾选即可切换下一幕。';
        stageList.appendChild(hint);
    } else {
        obj.stages.forEach((st, idx) => {
            const isCurrent = !st.done && st.text.trim() && !foundFirstPending;
            if (isCurrent) foundFirstPending = true;

            const row = document.createElement('div');
            row.className = `mlm-sd-stage-item ${st.done ? 'is-done' : ''} ${isCurrent ? 'is-current' : ''}`.trim();

            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = Boolean(st.done);
            cb.addEventListener('change', () => {
                const cur = getCurrentObjective();
                if (cur.stages[idx]) cur.stages[idx].done = cb.checked;
                saveCurrentObjective(cur);
                renderDrawerBody();
            });

            const inp = document.createElement('input');
            inp.type = 'text';
            inp.className = 'mlm-sd-stage-input';
            inp.placeholder = `第 ${idx + 1} 幕目标…`;
            inp.value = st.text;
            inp.addEventListener('input', () => {
                const cur = getCurrentObjective();
                if (cur.stages[idx]) cur.stages[idx].text = inp.value;
                saveCurrentObjective(cur);
                renderObjectivePreview(bodyEl);
            });

            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'mlm-sd-icon-btn is-danger';
            del.textContent = '删';
            del.addEventListener('click', () => {
                const cur = getCurrentObjective();
                cur.stages.splice(idx, 1);
                saveCurrentObjective(cur);
                renderDrawerBody();
            });

            row.append(cb, inp, del);
            stageList.appendChild(row);
        });
    }
    bodyEl.appendChild(stageList);

    const addStageRow = document.createElement('div');
    addStageRow.className = 'mlm-sd-row';
    const addStageBtn = document.createElement('button');
    addStageBtn.type = 'button';
    addStageBtn.className = 'mlm-sd-btn is-accent';
    addStageBtn.style.flex = '1';
    addStageBtn.textContent = '+ 添加阶段节点';
    addStageBtn.addEventListener('click', () => {
        const cur = getCurrentObjective();
        cur.stages.push({ id: makeStageId(), text: '', done: false });
        saveCurrentObjective(cur);
        renderDrawerBody();
        const inputs = bodyEl.querySelectorAll('.mlm-sd-stage-input');
        const lastInp = inputs[inputs.length - 1];
        if (lastInp) globalThis.setTimeout(() => lastInp.focus(), 30);
    });
    addStageRow.appendChild(addStageBtn);
    bodyEl.appendChild(addStageRow);

    // Notes + Depth/Role
    const notesField = document.createElement('div');
    notesField.className = 'mlm-sd-field';
    notesField.innerHTML = `
        <span class="mlm-sd-field-label">节奏 / 氛围补充说明（选填）</span>
        <textarea id="mlm-sd-obj-notes" class="mlm-sd-textarea" style="min-height:54px;" placeholder="例如：保持慢热拉扯节奏，不要一楼直接摊牌">${escapeHtmlText(obj.notes)}</textarea>
    `;
    notesField.querySelector('textarea')?.addEventListener('input', (ev) => {
        const cur = getCurrentObjective();
        cur.notes = String(ev.target.value || '');
        saveCurrentObjective(cur);
        renderObjectivePreview(bodyEl);
    });
    bodyEl.appendChild(notesField);

    const cfgRow = document.createElement('div');
    cfgRow.className = 'mlm-sd-two-col';
    cfgRow.innerHTML = `
        <div class="mlm-sd-field">
            <span class="mlm-sd-field-label">注入深度（Depth，建议 2~4）</span>
            <input type="number" id="mlm-sd-obj-depth" class="mlm-sd-input" min="0" max="20" value="${Number(obj.depth)}">
        </div>
        <div class="mlm-sd-field">
            <span class="mlm-sd-field-label">注入角色（Role）</span>
            <select id="mlm-sd-obj-role" class="mlm-sd-select">
                <option value="system" ${obj.role === 'system' ? 'selected' : ''}>System（默认）</option>
                <option value="user" ${obj.role === 'user' ? 'selected' : ''}>User</option>
                <option value="assistant" ${obj.role === 'assistant' ? 'selected' : ''}>Assistant</option>
            </select>
        </div>
    `;
    cfgRow.querySelector('#mlm-sd-obj-depth')?.addEventListener('change', (ev) => {
        const cur = getCurrentObjective();
        cur.depth = Math.max(0, Math.min(20, Math.round(Number(ev.target.value) || 0)));
        saveCurrentObjective(cur);
    });
    cfgRow.querySelector('#mlm-sd-obj-role')?.addEventListener('change', (ev) => {
        const cur = getCurrentObjective();
        cur.role = String(ev.target.value || 'system');
        saveCurrentObjective(cur);
    });
    bodyEl.appendChild(cfgRow);

    const previewDetails = document.createElement('details');
    previewDetails.className = 'mlm-sd-batch-details';
    previewDetails.innerHTML = `
        <summary>
            <span>查看当前实时注入上下文的原文</span>
            <span id="mlm-sd-obj-preview-len" style="font-size:11px;opacity:0.65;">0 字</span>
        </summary>
        <div class="mlm-sd-batch-inner">
            <pre id="mlm-sd-obj-preview-pre" class="mlm-sd-preview-pre"></pre>
        </div>
    `;
    bodyEl.appendChild(previewDetails);
    renderObjectivePreview(bodyEl);
}

function renderObjectivePreview(rootEl) {
    const pre = rootEl.querySelector('#mlm-sd-obj-preview-pre');
    const lenEl = rootEl.querySelector('#mlm-sd-obj-preview-len');
    if (!pre) return;
    const text = buildObjectiveInjectionPrompt(getCurrentObjective());
    pre.textContent = text || '（未启用或未填写目标，当前注入为空，零 Token 占用）';
    if (lenEl) lenEl.textContent = `${text.length} 字`;
}

function renderRulesTab(bodyEl) {
    const s = getDriverStore();
    bodyEl.innerHTML = `
        <div class="mlm-sd-two-col">
            <div class="mlm-sd-field">
                <span class="mlm-sd-field-label">层间冷却秒数</span>
                <input data-sd-num="cooldownSeconds" type="number" min="0" max="300" class="mlm-sd-input" value="${Number(s.cooldownSeconds)}">
            </div>
            <div class="mlm-sd-field">
                <span class="mlm-sd-field-label">503 / 坏楼自动重试次数</span>
                <input data-sd-num="autoRetryCount" type="number" min="0" max="10" class="mlm-sd-input" value="${Number(s.autoRetryCount)}">
            </div>
        </div>
        <div class="mlm-sd-two-col">
            <div class="mlm-sd-field">
                <span class="mlm-sd-field-label">重试前等待秒数</span>
                <input data-sd-num="retryDelaySeconds" type="number" min="2" max="180" class="mlm-sd-input" value="${Number(s.retryDelaySeconds)}">
            </div>
            <div class="mlm-sd-field">
                <span class="mlm-sd-field-label">长按纸飞机触发 (ms)</span>
                <input data-sd-num="longPressMs" type="number" min="260" max="1500" class="mlm-sd-input" value="${Number(s.longPressMs)}">
            </div>
        </div>
        <div class="mlm-sd-field">
            <span class="mlm-sd-field-label">剥离思维链后最低有效正文字数</span>
            <input id="mlm-sd-min-chars" data-sd-num="minBodyChars" type="number" min="1" max="20000" class="mlm-sd-input" value="${Number(s.minBodyChars)}">
            <div class="mlm-sd-chips">
                ${[30, 80, 300, 800].map(n => `<button type="button" class="mlm-sd-chip ${Number(s.minBodyChars) === n ? 'is-active' : ''}" data-sd-min="${n}">${n} 字</button>`).join('')}
            </div>
        </div>
        <label class="mlm-sd-toggle-row">
            <span>拦截 finish_reason 长度截断与报错状态</span>
            <input data-sd-bool="checkFinishReason" type="checkbox" ${s.checkFinishReason ? 'checked' : ''}>
        </label>
        <label class="mlm-sd-toggle-row">
            <span>拦截未闭合思维链、代码块与 &lt;content&gt; 等结构标签</span>
            <input data-sd-bool="checkPairedTags" type="checkbox" ${s.checkPairedTags ? 'checked' : ''}>
        </label>
        <label class="mlm-sd-toggle-row">
            <span>检查正文末尾完句标点与闭合引号</span>
            <input data-sd-bool="checkTailPunctuation" type="checkbox" ${s.checkTailPunctuation ? 'checked' : ''}>
        </label>
        <label class="mlm-sd-toggle-row">
            <span>拦截伪装成正文的 502 / 503 / Cloudflare 报错页</span>
            <input data-sd-bool="checkErrorPatterns" type="checkbox" ${s.checkErrorPatterns ? 'checked' : ''}>
        </label>
        <details class="mlm-sd-batch-details">
            <summary>
                <span>高级自定义规则（收尾标记 / 标签 / 黑名单词 / 分隔符）</span>
                <span style="font-size:11px;opacity:0.65;">展开</span>
            </summary>
            <div class="mlm-sd-batch-inner">
                <div class="mlm-sd-field">
                    <span class="mlm-sd-field-label">必含收尾标记（如 &lt;/content&gt;，留空不限）</span>
                    <input data-sd-str="requiredEndMarker" type="text" class="mlm-sd-input" placeholder="留空表示不限制" value="${escapeAttr(s.requiredEndMarker)}">
                </div>
                <div class="mlm-sd-field">
                    <span class="mlm-sd-field-label">额外检查成对闭合的标签名（逗号分隔）</span>
                    <input data-sd-str="customPairedTags" type="text" class="mlm-sd-input" placeholder="例如：story, main_body" value="${escapeAttr(s.customPairedTags)}">
                </div>
                <div class="mlm-sd-field">
                    <span class="mlm-sd-field-label">自定义报错黑名单词（逗号分隔）</span>
                    <input data-sd-str="customErrorKeywords" type="text" class="mlm-sd-input" placeholder="例如：额度不足, 负载过高" value="${escapeAttr(s.customErrorKeywords)}">
                </div>
                <div class="mlm-sd-field">
                    <span class="mlm-sd-field-label">批量拆分分隔符（默认 ---）</span>
                    <input data-sd-str="batchSeparator" type="text" class="mlm-sd-input" value="${escapeAttr(s.batchSeparator)}">
                </div>
            </div>
        </details>
    `;

    bodyEl.querySelectorAll('input[data-sd-num]').forEach((el) => {
        el.addEventListener('change', () => {
            const key = el.getAttribute('data-sd-num');
            s[key] = Math.max(0, Number(el.value) || 0);
            persistStore();
        });
    });
    bodyEl.querySelectorAll('input[data-sd-bool]').forEach((el) => {
        el.addEventListener('change', () => {
            const key = el.getAttribute('data-sd-bool');
            s[key] = Boolean(el.checked);
            persistStore();
        });
    });
    bodyEl.querySelectorAll('input[data-sd-str]').forEach((el) => {
        el.addEventListener('change', () => {
            const key = el.getAttribute('data-sd-str');
            const val = String(el.value || '').trim();
            s[key] = key === 'batchSeparator' ? (val || '---') : val;
            persistStore();
        });
    });
    bodyEl.querySelectorAll('.mlm-sd-chip[data-sd-min]').forEach((chip) => {
        chip.addEventListener('click', () => {
            const n = Number(chip.getAttribute('data-sd-min')) || 80;
            s.minBodyChars = n;
            persistStore();
            renderDrawerBody();
        });
    });
}

function renderDrawerBody() {
    if (!_drawerOpen) return;
    const bodyEl = document.getElementById('mlm-sd-body');
    if (!bodyEl) return;
    bodyEl.innerHTML = '';
    if (_activeTab === 'objective') renderObjectiveTab(bodyEl);
    else if (_activeTab === 'rules') renderRulesTab(bodyEl);
    else renderQueueTab(bodyEl);
}

function renderDrawerFooter() {
    if (!_drawerOpen) return;
    const footer = document.getElementById('mlm-sd-footer');
    if (!footer) return;
    footer.innerHTML = '';

    if (_activeTab === 'queue') {
        const startBtn = document.createElement('button');
        startBtn.type = 'button';
        startBtn.className = 'mlm-sd-btn is-start-cta';
        startBtn.textContent = _runner.status === 'running' ? '运行中（关闭抽屉）' : '启动 / 继续队列';
        startBtn.addEventListener('click', () => {
            closeStoryDriverDrawer();
            if (_runner.status !== 'running') {
                void startOrResumeQueue();
            }
        });

        const pauseBtn = document.createElement('button');
        pauseBtn.type = 'button';
        pauseBtn.className = 'mlm-sd-btn';
        pauseBtn.textContent = '暂停';
        pauseBtn.addEventListener('click', () => pauseQueue());

        const clearBtn = document.createElement('button');
        clearBtn.type = 'button';
        clearBtn.className = 'mlm-sd-btn is-danger';
        clearBtn.textContent = '清空';
        clearBtn.addEventListener('click', () => clearAllQueue());

        footer.append(startBtn, pauseBtn, clearBtn);
    } else {
        const backBtn = document.createElement('button');
        backBtn.type = 'button';
        backBtn.className = 'mlm-sd-btn is-accent';
        backBtn.textContent = '返回固定队列';
        backBtn.addEventListener('click', () => {
            _activeTab = 'queue';
            renderDrawerShell();
        });
        const doneBtn = document.createElement('button');
        doneBtn.type = 'button';
        doneBtn.className = 'mlm-sd-btn';
        doneBtn.textContent = '完成并关闭';
        doneBtn.addEventListener('click', closeStoryDriverDrawer);
        footer.append(backBtn, doneBtn);
    }
}

export function openStoryDriverDrawer(tab = null) {
    if (!_active) return;
    if (tab && ['queue', 'objective', 'rules'].includes(tab)) {
        _activeTab = tab;
    }
    _drawerOpen = true;
    renderDrawerShell();
    document.getElementById(BACKDROP_ID)?.classList.add('open');
}

export function closeStoryDriverDrawer() {
    _drawerOpen = false;
    const backdrop = document.getElementById(BACKDROP_ID);
    if (backdrop) {
        backdrop.classList.remove('open');
        // Release all inner sheet DOM nodes on close to keep total DOM lean
        backdrop.innerHTML = '';
    }
}

function escapeAttr(val) {
    return String(val ?? '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function escapeHtmlText(val) {
    return String(val ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

// ============================================================================
// Host Events, Slash Commands & Notifier Bridge Lifecycle
// ============================================================================

function bindHostEvents() {
    if (_boundHostEvents.length > 0) return;
    const ctx = getCtx();
    const es = ctx?.eventSource;
    const et = ctx?.event_types || ctx?.eventTypes;
    if (!es || !et) return;

    const add = (evName, fn) => {
        if (!evName) return;
        es.on(evName, fn);
        _boundHostEvents.push({ es, evName, fn });
    };

    const onGenStart = (type, _params, dryRun) => {
        if (dryRun || type === 'quiet') return;
        _hostGenInFlight = true;
    };

    const onStreamToken = () => {
        const fr = ctx.streamingProcessor?.finishReason;
        if (fr) _runner.lastStreamFinishReason = String(fr);
    };

    const onGenStopped = () => {
        _hostGenInFlight = false;
        _runner.abortedByUserFlag = true;
        notifyGenEndWaiters();
    };

    const onGenEnded = () => {
        _hostGenInFlight = false;
        notifyGenEndWaiters();
    };

    const onMessageSent = () => {
        if (!_runner.queueSendingUserFloor && _runner.status !== 'running') {
            if (_runner.inFlightFloor) {
                _runner.inFlightFloor = null;
                _runner.lastErrorReason = '';
            }
            if (_runner.status === 'halted') {
                _runner.status = getCurrentQueue().some(s => s.trim()) ? 'paused' : 'idle';
            }
            emitQueueState();
        }
    };

    const onChatChanged = () => {
        _hostGenInFlight = false;
        notifyGenEndWaiters();
        if (['running', 'cooldown', 'retrying'].includes(_runner.status)) {
            _runner.runToken += 1;
            clearCountdown();
            _runner.pauseAfterCurrent = false;
            _runner.status = 'paused';
        } else {
            const hasItems = getCurrentQueue().some(s => s.trim().length > 0);
            _runner.status = hasItems ? 'paused' : 'idle';
        }
        syncObjectiveExtensionPrompt();
        if (_drawerOpen) renderDrawerBody();
        emitQueueState();
    };

    add(et.GENERATION_AFTER_COMMANDS, onGenStart);
    add(et.GENERATION_STARTED,        onGenStart);
    add(et.STREAM_TOKEN_RECEIVED,     onStreamToken);
    add(et.GENERATION_STOPPED,        onGenStopped);
    add(et.GENERATION_ENDED,          onGenEnded);
    add(et.MESSAGE_SENT,              onMessageSent);
    add(et.CHAT_CHANGED,              onChatChanged);
}

function unbindHostEvents() {
    for (const { es, evName, fn } of _boundHostEvents) {
        try {
            es.removeListener?.(evName, fn);
            es.off?.(evName, fn);
        } catch {}
    }
    _boundHostEvents = [];
}

function registerSlashCommandIfSupported() {
    const ctx = getCtx();
    const Parser = ctx?.SlashCommandParser;
    const Cmd = ctx?.SlashCommand;
    if (!Parser?.addCommandObject || !Cmd?.fromProps) return;
    if (Parser.commands?.['luker-queue']) return;

    try {
        Parser.addCommandObject(Cmd.fromProps({
            name: 'luker-queue',
            aliases: ['lq'],
            callback: (_named, unnamed) => {
                if (!_active) return '';
                const act = String(unnamed || '').trim().toLowerCase();
                if (act === 'start' || act === 'run') void startOrResumeQueue();
                else if (act === 'pause' || act === 'stop') pauseQueue();
                else if (act === 'objective' || act === 'obj') openStoryDriverDrawer('objective');
                else openStoryDriverDrawer('queue');
                return '';
            },
            helpString: '打开或控制 MLM 剧情推进与多层回复队列（/lq open | start | pause | obj）',
        }));
    } catch {}
}

function registerCompatBridge() {
    if (!globalThis.__LukerReplyQueueBridge || globalThis.__LukerReplyQueueBridge.__mlmOwned) {
        const api = {
            __mlmOwned:  true,
            version:     2,
            isActive:    () => _active && ['running', 'cooldown', 'retrying'].includes(_runner.status),
            getSnapshot: () => getStoryDriverSnapshot(),
            openDrawer:  (tab) => openStoryDriverDrawer(tab),
            start:       () => startOrResumeQueue(),
            pause:       () => pauseQueue(),
        };
        globalThis.__LukerReplyQueueBridge = api;
        try {
            getCtx()?.registerExtensionApi?.('mlm-story-driver', api);
        } catch {}
    }
}

export function activateStoryDriver({ getSettings, saveSettings } = {}) {
    if (typeof getSettings === 'function') _getSettingsRef = getSettings;
    if (typeof saveSettings === 'function') _saveSettingsRef = saveSettings;

    if (_active) {
        ensureSendBadge();
        ensureStatusBar();
        syncObjectiveExtensionPrompt();
        renderSendBadge();
        renderStatusBar();
        return;
    }

    _active = true;
    document.body?.classList?.add('mlm-story-driver-on');
    migrateLegacyReplyQueueOnce();
    registerCompatBridge();
    bindHostEvents();
    bindPaperPlaneLongPress();
    registerSlashCommandIfSupported();

    const onEsc = (ev) => {
        if (ev.key === 'Escape' && _drawerOpen) {
            closeStoryDriverDrawer();
        }
    };
    document.addEventListener('keydown', onEsc, true);
    _domCleanups.push(() => document.removeEventListener('keydown', onEsc, true));

    if (getCurrentQueue().some(s => s.trim().length > 0)) {
        _runner.status = 'paused';
    }
    syncObjectiveExtensionPrompt();
    ensureSendBadge();
    ensureStatusBar();
    emitQueueState();
    log(MODULE, 'MLM Story Driver (Reply Queue + Objective Injection) activated');
}

export function deactivateStoryDriver() {
    if (!_active) return;
    _active = false;
    _runner.runToken += 1;
    _hostGenInFlight = false;
    notifyGenEndWaiters();
    clearCountdown();
    clearLongPressTimer();
    closeStoryDriverDrawer();
    unbindHostEvents();

    for (const fn of _domCleanups) {
        try { fn(); } catch {}
    }
    _domCleanups = [];

    // Clear injected Objective prompt so zero text leaks after disable
    syncObjectiveExtensionPrompt();

    document.body?.classList?.remove('mlm-story-driver-on');
    document.getElementById(SEND_BADGE_ID)?.remove();
    document.getElementById(STATUS_BAR_ID)?.remove();
    document.getElementById(BACKDROP_ID)?.remove();

    if (globalThis.__LukerReplyQueueBridge?.__mlmOwned) {
        delete globalThis.__LukerReplyQueueBridge;
    }
    log(MODULE, 'MLM Story Driver deactivated');
}

export function isStoryDriverActive() {
    return _active;
}
