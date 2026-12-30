/**
 * @file tests/verify_story_driver_v180.mjs
 * @description End-to-end verification suite for MLM v1.8.0 Module 14 (Story Driver):
 *              1. Calibrated validator against real Sigea/FastIO/<content>/<hidden> long-form replies
 *              2. Transport error classification (503 high demand / 502 socket hang up / 401 / Abort)
 *              3. Live state-machine test: 503 after user floor persisted -> auto-retry via lowercase
 *                 ctx.generate('regenerate') (zero duplicate user floors!) -> advances to floor 2
 *              4. Bad-floor cleanup via ctx.deleteMessages() + regenerate recovery
 *              5. Unrelated textarea draft preserved safely after MESSAGE_SENT (zero 150ms race)
 *              6. Long-press #send_but opens drawer & blocks trailing click; short-press passes through
 *              7. Zero-API Story Objective prompt injection via ctx.setExtensionPrompt() & clean clear
 */

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';

import {
    splitBatchFloors,
    hasMultiFloorSeparator,
    classifyTransportError,
    validateAssistantReply,
    buildObjectiveInjectionPrompt,
} from '../story-driver-validator.js';

let passed = 0;
function check(name, fn) {
    return Promise.resolve()
        .then(fn)
        .then(() => {
            passed += 1;
            console.log(`PASS [${passed}]: ${name}`);
        });
}

// ---------------------------------------------------------------------------
// Minimal DOM shim for testing story-driver.js runtime end-to-end in Node
// ---------------------------------------------------------------------------
class FakeClassList {
    constructor(el) {
        this._el = el;
        this._set = new Set();
    }
    add(...cls) { for (const c of cls) if (c) this._set.add(c); }
    remove(...cls) { for (const c of cls) this._set.delete(c); }
    toggle(c, force) {
        if (force === undefined) {
            if (this._set.has(c)) { this._set.delete(c); return false; }
            this._set.add(c); return true;
        }
        if (force) this._set.add(c); else this._set.delete(c);
        return Boolean(force);
    }
    contains(c) { return this._set.has(c); }
    get value() { return [...this._set].join(' '); }
    set value(v) { this._set = new Set(String(v || '').split(/\s+/).filter(Boolean)); }
}

class FakeElement {
    constructor(tagName = 'div', ownerDoc = null) {
        this.tagName = tagName.toUpperCase();
        this.nodeType = 1;
        this._ownerDoc = ownerDoc;
        this.id = '';
        this.classList = new FakeClassList(this);
        this.dataset = {};
        this.style = {};
        this.children = [];
        this.parentElement = null;
        this.attributes = new Map();
        this.listeners = new Map();
        this.value = '';
        this.textContent = '';
        this._innerHTML = '';
        this.checked = false;
        this.disabled = false;
        this.type = '';
    }
    get className() { return this.classList.value; }
    set className(v) { this.classList.value = v; }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
        this._innerHTML = String(v ?? '');
        this.children = [];
    }
    get firstChild() { return this.children[0] || null; }
    setAttribute(k, v) {
        this.attributes.set(k, String(v));
        if (k === 'id') this.id = String(v);
        if (k === 'class') this.className = String(v);
    }
    getAttribute(k) {
        if (k === 'id') return this.id || null;
        return this.attributes.has(k) ? this.attributes.get(k) : null;
    }
    appendChild(child) {
        if (child.parentElement) child.parentElement.removeChild(child);
        child.parentElement = this;
        this.children.push(child);
        return child;
    }
    append(...nodes) { for (const n of nodes) this.appendChild(n); }
    insertBefore(newNode, refNode) {
        if (newNode.parentElement) newNode.parentElement.removeChild(newNode);
        newNode.parentElement = this;
        const idx = refNode ? this.children.indexOf(refNode) : -1;
        if (idx >= 0) this.children.splice(idx, 0, newNode);
        else this.children.push(newNode);
        return newNode;
    }
    removeChild(child) {
        const idx = this.children.indexOf(child);
        if (idx >= 0) this.children.splice(idx, 1);
        child.parentElement = null;
        return child;
    }
    remove() {
        if (this.parentElement) this.parentElement.removeChild(this);
    }
    closest(sel) {
        let cur = this;
        while (cur) {
            if (cur._matchesSimple(sel)) return cur;
            cur = cur.parentElement;
        }
        return null;
    }
    _matchesSimple(sel) {
        return String(sel).split(',').some((part) => {
            const s = part.trim();
            if (s.startsWith('#')) return this.id === s.slice(1);
            if (s.startsWith('.')) return this.classList.contains(s.slice(1));
            return this.tagName.toLowerCase() === s.toLowerCase();
        });
    }
    querySelector(sel) {
        for (const c of this.children) {
            if (c._matchesSimple(sel)) return c;
            const found = c.querySelector(sel);
            if (found) return found;
        }
        return null;
    }
    querySelectorAll(sel) {
        const out = [];
        for (const c of this.children) {
            if (c._matchesSimple(sel)) out.push(c);
            out.push(...c.querySelectorAll(sel));
        }
        return out;
    }
    addEventListener(ev, fn, opts) {
        const key = `${ev}:${Boolean(typeof opts === 'object' ? opts?.capture : opts)}`;
        if (!this.listeners.has(key)) this.listeners.set(key, []);
        this.listeners.get(key).push(fn);
    }
    removeEventListener(ev, fn, opts) {
        const key = `${ev}:${Boolean(typeof opts === 'object' ? opts?.capture : opts)}`;
        const arr = this.listeners.get(key);
        if (!arr) return;
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
    }
    dispatchEvent(ev) {
        ev.target = ev.target || this;
        for (const capture of [true, false]) {
            const key = `${ev.type}:${capture}`;
            for (const fn of [...(this.listeners.get(key) || [])]) {
                fn(ev);
                if (ev._immediateStopped) return !ev.defaultPrevented;
            }
        }
        return !ev.defaultPrevented;
    }
    getBoundingClientRect() {
        return { top: 0, left: 0, width: 394, height: 853, right: 394, bottom: 853 };
    }
    focus() {}
}

class FakeDocument extends FakeElement {
    constructor() {
        super('#document', null);
        this.documentElement = new FakeElement('html', this);
        this.body = new FakeElement('body', this);
        this.documentElement.appendChild(this.body);
        this.appendChild(this.documentElement);
    }
    createElement(tag) {
        return new FakeElement(tag, this);
    }
    getElementById(id) {
        return this.querySelector(`#${id}`);
    }
}

function makeFakeEvent(type, extra = {}) {
    return {
        type,
        defaultPrevented: false,
        _stopped: false,
        _immediateStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this._stopped = true; },
        stopImmediatePropagation() { this._stopped = true; this._immediateStopped = true; },
        ...extra,
    };
}

// ===========================================================================
// PART 1: Pure Validator & Classifier & Objective Prompt Builder Checks
// ===========================================================================

await check('Batch floor splitting handles --- and whitespace cleanly', () => {
    const raw = '  第一层行动\n---\n第二层对话\r\n  ---  \n第三层收尾  ';
    assert.equal(hasMultiFloorSeparator(raw, '---'), true);
    assert.deepEqual(splitBatchFloors(raw, '---'), ['第一层行动', '第二层对话', '第三层收尾']);
    assert.equal(hasMultiFloorSeparator('单层消息', '---'), false);
});

await check('Validator PASSES real Sigea/FastIO long-form reply with asymmetric <hidden> tags', () => {
    const realStyleReply = [
        '[FastIO Node: 加密文件解密成功 | Checksum: SHA-256 PASSED | Status: DECRYPT_SUCCESS]',
        '<content>',
        '<hidden>',
        '壁炉里的苹果木炭悄然落下一层细软白灰，暖意融融的轻语在暗金窗帘内侧缓缓流淌。'.repeat(12),
        '<hidden>',
        '走廊尽头的钟声轻轻敲过十一下，茶杯里的塞拉菲甜薄荷叶沉向澄澈杯底，火星无声熄灭在雪白的软灰里。',
        '</content>',
    ].join('\n');

    const res = validateAssistantReply({
        chat: [
            { is_user: true, mes: '继续推进今晚的剧情。' },
            { is_user: false, mes: realStyleReply, extra: { finish_reason: 'stop' } },
        ],
        userMessageIndex: 0,
    });
    assert.equal(res.ok, true, `Expected valid Sigea reply to pass, got: ${res.code} / ${res.reason}`);
    assert.ok(res.effectiveChars > 300);
});

await check('Validator PASSES reply ending with </hidden>\\n</content>', () => {
    const reply = '<content>\n<hidden>\n' + '夜色渐深，雨点顺着落地窗缓缓滑落，客厅里只余炭火轻响。'.repeat(5) + '\n</hidden>\n</content>';
    const res = validateAssistantReply({
        chat: [
            { is_user: true, mes: '好' },
            { is_user: false, mes: reply, extra: { finish_reason: 'stop' } },
        ],
        userMessageIndex: 0,
    });
    assert.equal(res.ok, true, `Got ${res.code}: ${res.reason}`);
});

await check('Validator REJECTS 503 high-demand text, unclosed <content>, unclosed quote, finish_reason length, and reasoning-only', () => {
    // 503 disguised body
    let r = validateAssistantReply({
        chat: [
            { is_user: true, mes: 'hi' },
            { is_user: false, mes: 'This model is currently experiencing high demand. Please try again later.' },
        ],
        userMessageIndex: 0,
    }, { minBodyChars: 10 });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'error_text_detected');
    assert.equal(r.retryable, true);

    // Unclosed <content>
    r = validateAssistantReply({
        chat: [
            { is_user: true, mes: 'hi' },
            { is_user: false, mes: '<content>\n' + '长文测试内容。'.repeat(20) },
        ],
        userMessageIndex: 0,
    });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'unclosed_xml_tag');

    // finish_reason = length
    r = validateAssistantReply({
        chat: [
            { is_user: true, mes: 'hi' },
            { is_user: false, mes: '完整内容测试。'.repeat(25), extra: { finish_reason: 'length' } },
        ],
        userMessageIndex: 0,
    });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'finish_reason_length');

    // Unclosed tail quote
    r = validateAssistantReply({
        chat: [
            { is_user: true, mes: 'hi' },
            { is_user: false, mes: '前面段落完全正常。'.repeat(16) + '\n\n她抬头说：“其实刚才在走廊上我看见了' },
        ],
        userMessageIndex: 0,
    });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'unclosed_quote_tail');

    // Reasoning-only
    r = validateAssistantReply({
        chat: [
            { is_user: true, mes: 'hi' },
            { is_user: false, mes: '<think>思考了一大堆</think>', extra: { reasoning: '思考了一大堆' } },
        ],
        userMessageIndex: 0,
    });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'reasoning_only');
});

await check('Transport error classifier accurately separates 503/502 retryable vs 401 fatal vs AbortError', () => {
    const c503 = classifyTransportError(new Error('Got response status 503 from : {"error":{"message":"This model is currently experiencing high demand."}}'));
    assert.equal(c503.retryable, true);
    assert.equal(c503.aborted, false);

    const c502 = classifyTransportError(new Error('request failed, reason: socket hang up'));
    assert.equal(c502.retryable, true);

    const c401 = classifyTransportError(new Error('Got response status 401 unauthorized'));
    assert.equal(c401.retryable, false);
    assert.equal(c401.aborted, false);

    const cAbort = classifyTransportError(Object.assign(new Error('Generation was aborted.'), { name: 'AbortError' }));
    assert.equal(cAbort.aborted, true);
    assert.equal(cAbort.retryable, false);
});

await check('Zero-API Objective prompt builder formats stages cleanly and returns empty when disabled', () => {
    assert.equal(buildObjectiveInjectionPrompt({ enabled: false, title: '秘密任务', stages: [] }), '');
    const prompt = buildObjectiveInjectionPrompt({
        enabled: true,
        title: '晚宴查明密信',
        notes: '保持慢热悬疑节奏',
        stages: [
            { id: '1', text: '潜入宴会厅', done: true },
            { id: '2', text: '试探管家口风', done: false },
            { id: '3', text: '取得密信副本', done: false },
        ],
    });
    assert.ok(prompt.includes('当前总目标：晚宴查明密信'));
    assert.ok(prompt.includes('已完成阶段（1/3）：潜入宴会厅'));
    assert.ok(prompt.includes('当前正推进阶段：试探管家口风'));
    assert.ok(prompt.includes('后续待展开：取得密信副本'));
    assert.ok(prompt.includes('节奏与边界补充：保持慢热悬疑节奏'));
});

// ===========================================================================
// PART 2: Full Story Driver Runtime State-Machine & DOM Integration Tests
// ===========================================================================

const doc = new FakeDocument();
const formSheld = doc.createElement('div');
formSheld.id = 'form_sheld';
const sendForm = doc.createElement('form');
sendForm.id = 'send_form';
const ta = doc.createElement('textarea');
ta.id = 'send_textarea';
const rightForm = doc.createElement('div');
rightForm.id = 'rightSendForm';
const sendBtn = doc.createElement('div');
sendBtn.id = 'send_but';
const stopBtn = doc.createElement('div');
stopBtn.id = 'mes_stop';
stopBtn.style.display = 'none';
rightForm.append(stopBtn, sendBtn);
sendForm.append(ta, rightForm);
formSheld.append(sendForm);
doc.body.append(formSheld);

globalThis.Element = FakeElement;
globalThis.document = doc;
globalThis.window = globalThis;
globalThis.getComputedStyle = (el) => ({
    display: el.style?.display || 'flex',
    position: el.style?.position || 'static',
});
globalThis.Event = class FakeDomEvent {
    constructor(type, opts = {}) {
        this.type = type;
        this.bubbles = Boolean(opts.bubbles);
    }
};
globalThis.toastr = {
    info: () => {},
    success: () => {},
    warning: () => {},
    error: () => {},
};

const eventBus = new EventEmitter();
const eventTypes = {
    GENERATION_AFTER_COMMANDS: 'GENERATION_AFTER_COMMANDS',
    GENERATION_STARTED:        'GENERATION_STARTED',
    STREAM_TOKEN_RECEIVED:     'STREAM_TOKEN_RECEIVED',
    GENERATION_STOPPED:        'GENERATION_STOPPED',
    GENERATION_ENDED:          'GENERATION_ENDED',
    MESSAGE_SENT:              'MESSAGE_SENT',
    CHAT_CHANGED:              'CHAT_CHANGED',
};

const injectedPrompts = new Map();
let chatArr = [{ is_user: false, mes: '开场白。'.repeat(30), extra: { finish_reason: 'stop' } }];
let generateCalls = [];
let deleteCalls = [];
let sendCount = 0;

const mlmSettings = {
    enabled: true,
    storyDriverEnabled: true,
    storyDriver: {
        cooldownSeconds: 0,
        autoRetryCount: 2,
        retryDelaySeconds: 0,
        minBodyChars: 20,
        checkFinishReason: true,
        checkPairedTags: true,
        checkTailPunctuation: true,
        checkErrorPatterns: true,
        requiredEndMarker: '',
        customErrorKeywords: '',
        customPairedTags: '',
        batchSeparator: '---',
        longPressMs: 260,
        queuesByChat: {
            'chat_test_1': ['第一层推进指令', '第二层推进指令'],
        },
        objectivesByChat: {
            'chat_test_1': {
                enabled: true,
                title: '拿到密信',
                notes: '',
                depth: 3,
                role: 'system',
                stages: [{ id: 's1', text: '潜入书房', done: false }],
            },
        },
        legacyMigrated: true,
    },
};

const mockCtx = {
    chat: chatArr,
    eventSource: eventBus,
    event_types: eventTypes,
    extensionSettings: { mobilyze_moonlit: mlmSettings },
    powerUserSettings: { reasoning: { prefix: '<think>', suffix: '</think>' } },
    constants: { promptTypes: { IN_CHAT: 1 }, promptRoles: { SYSTEM: 0, USER: 1, ASSISTANT: 2 } },
    getCurrentChatId: () => 'chat_test_1',
    saveSettingsDebounced: () => {},
    setExtensionPrompt: (key, val, pos, depth, scan, role) => {
        injectedPrompts.set(key, { val, pos, depth, role });
    },
    sendTextareaMessage: async () => {
        sendCount += 1;
        const text = ta.value;
        // Persist user message just like Luker script.js does before calling OpenAI
        chatArr.push({ is_user: true, mes: text });
        ta.value = '';
        eventBus.emit(eventTypes.MESSAGE_SENT, chatArr.length - 1);
        eventBus.emit(eventTypes.GENERATION_STARTED, 'normal', {}, false);

        if (sendCount === 1) {
            // Simulate Luker HTTP 503 high-demand error throwing AFTER user message was persisted!
            eventBus.emit(eventTypes.GENERATION_ENDED);
            throw new Error('Got response status 503 from : {"error":{"message":"This model is currently experiencing high demand."}}');
        }
        // Floor 2 succeeds cleanly
        chatArr.push({
            is_user: false,
            mes: '<content>\n' + '第二层完整回复正文内容，段落节奏稳定且完全自然收尾。'.repeat(2) + '\n</content>',
            extra: { finish_reason: 'stop' },
        });
        eventBus.emit(eventTypes.GENERATION_ENDED);
    },
    // NOTE: ONLY lowercase `generate` exists (matching real Luker 2.8.0 st-context.js!)
    generate: async (type) => {
        generateCalls.push(type);
        eventBus.emit(eventTypes.GENERATION_STARTED, type, {}, false);
        if (generateCalls.length === 1) {
            // First retry produces a truncated bad floor (unclosed <content>) to test deleteMessages + 2nd retry!
            chatArr.push({
                is_user: false,
                mes: '<content>\n截断的半成品正文内容测试，这里被切断没有闭合标签',
                extra: { finish_reason: 'stop' },
            });
            eventBus.emit(eventTypes.GENERATION_ENDED);
            return;
        }
        // Second retry succeeds cleanly!
        chatArr.push({
            is_user: false,
            mes: '<content>\n' + '第一层重试成功后的完整回复正文内容，完全闭合。'.repeat(2) + '\n</content>',
            extra: { finish_reason: 'stop' },
        });
        eventBus.emit(eventTypes.GENERATION_ENDED);
    },
    deleteMessages: async (idx) => {
        deleteCalls.push(idx);
        chatArr.splice(idx, 1);
    },
};

globalThis.SillyTavern = { getContext: () => mockCtx };

const storyDriver = await import('../story-driver.js');

await check('Activation injects Objective prompt via setExtensionPrompt and keeps zero drawer DOM when closed', () => {
    storyDriver.activateStoryDriver({
        getSettings: () => mlmSettings,
        saveSettings: () => {},
    });
    const inj = injectedPrompts.get('mlm_story_driver_objective');
    assert.ok(inj && inj.val.includes('拿到密信') && inj.depth === 3);
    assert.equal(doc.getElementById('mlm-sd-backdrop'), null, 'Closed drawer should not allocate overlay DOM');
    assert.ok(doc.getElementById('mlm-sd-send-badge'), 'Send button badge mounted');
});

await check('End-to-end queue: 503 after user floor -> auto-retries via lowercase ctx.generate("regenerate") -> cleans truncated floor -> completes all 2 floors AND preserves unrelated draft', async () => {
    // Unrelated user draft sitting in textarea before queue runs
    ta.value = '这是我还没发完的草稿';

    // Patch retryDelaySeconds=0 with fast timer (clamp in code is min 2s, override setTimeout? Better: let's set retryDelaySeconds to 0? Wait: code uses Math.max(2, Number(store.retryDelaySeconds) || 12)!)
    // Speed up only setInterval/setTimeout >= 1000ms during this test for instant deterministic run
    const realSetInterval = globalThis.setInterval;
    const realSetTimeout = globalThis.setTimeout;
    globalThis.setInterval = (fn, ms) => realSetInterval(fn, ms >= 1000 ? 5 : ms);
    globalThis.setTimeout = (fn, ms) => realSetTimeout(fn, ms >= 100 ? Math.min(ms, 15) : ms);

    try {
        await storyDriver.startOrResumeQueue();
    } finally {
        globalThis.setInterval = realSetInterval;
        globalThis.setTimeout = realSetTimeout;
    }

    // Verify lowercase ctx.generate('regenerate') was called twice (1st after 503, 2nd after truncated bad floor)
    assert.deepEqual(generateCalls, ['regenerate', 'regenerate']);
    // Verify truncated bad assistant floor at index 2 was deleted before 2nd regenerate
    assert.deepEqual(deleteCalls, [2]);
    // Verify ZERO duplicate user floors were pushed! Expected chat: [greeting, user1, ai1_good, user2, ai2_good]
    assert.equal(chatArr.length, 5, `Expected 5 floors total, got ${chatArr.length}`);
    assert.equal(chatArr[1].is_user, true);
    assert.equal(chatArr[1].mes, '第一层推进指令');
    assert.equal(chatArr[2].is_user, false);
    assert.ok(chatArr[2].mes.includes('第一层重试成功'));
    assert.equal(chatArr[3].is_user, true);
    assert.equal(chatArr[3].mes, '第二层推进指令');
    assert.equal(chatArr[4].is_user, false);
    assert.ok(chatArr[4].mes.includes('第二层完整回复'));
    // Verify unrelated draft was preserved cleanly without overwriting queued text
    assert.equal(ta.value, '这是我还没发完的草稿');
    // Verify runner settled cleanly to idle with 2 completed floors
    const snap = storyDriver.getStoryDriverSnapshot();
    assert.equal(snap.status, 'idle');
    assert.equal(snap.completedInRun, 2);
    assert.equal(snap.pendingCount, 0);
});

await check('Long-press #send_but opens drawer and blocks synthetic click; short-press passes through untouched', async () => {
    // 1. Short-press -> click is NOT prevented
    const downShort = makeFakeEvent('pointerdown', { target: sendBtn, button: 0, clientX: 10, clientY: 10 });
    doc.dispatchEvent(downShort);
    await new Promise(r => setTimeout(r, 40));
    doc.dispatchEvent(makeFakeEvent('pointerup', { target: sendBtn }));
    const clickShort = makeFakeEvent('click', { target: sendBtn });
    doc.dispatchEvent(clickShort);
    assert.equal(clickShort.defaultPrevented, false, 'Short click must pass through untouched');

    // 2. Long-press (>= 260ms) -> opens drawer & consumes trailing click
    const downLong = makeFakeEvent('pointerdown', { target: sendBtn, button: 0, clientX: 10, clientY: 10 });
    doc.dispatchEvent(downLong);
    await new Promise(r => setTimeout(r, 310));
    doc.dispatchEvent(makeFakeEvent('pointerup', { target: sendBtn }));
    const backdrop = doc.getElementById('mlm-sd-backdrop');
    assert.ok(backdrop && backdrop.classList.contains('open'), 'Long-press must open Story Driver drawer');

    const clickTrailing = makeFakeEvent('click', { target: sendBtn });
    doc.dispatchEvent(clickTrailing);
    assert.equal(clickTrailing.defaultPrevented, true, 'Trailing click right after long-press must be suppressed');

    // Close drawer -> inner DOM released
    storyDriver.closeStoryDriverDrawer();
    assert.equal(backdrop.classList.contains('open'), false);
    assert.equal(backdrop.innerHTML, '');
});

await check('Deactivation clears Objective prompt injection and removes all DOM cleanly', () => {
    storyDriver.deactivateStoryDriver();
    const inj = injectedPrompts.get('mlm_story_driver_objective');
    assert.equal(inj?.val, '', 'Objective prompt must be cleared on deactivate');
    assert.equal(doc.getElementById('mlm-sd-send-badge'), null);
    assert.equal(doc.getElementById('mlm-sd-status-bar'), null);
    assert.equal(doc.getElementById('mlm-sd-backdrop'), null);
});

console.log(`\nALL ${passed} MLM v1.8.0 STORY DRIVER TESTS PASSED`);
