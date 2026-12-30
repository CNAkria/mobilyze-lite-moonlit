/**
 * @file tests/verify_v170_suite.mjs
 * @description Comprehensive behavioral regression suite for mobilyze-lite-moonlit v1.7.0:
 *   1. Manifest / CSS / vendored SnapDOM / zero-exclamation-mark copy audit
 *   2. Schema v24 migration (default-hide scissors preserving existing keys, screenshotHideActionsRow=false, align='top')
 *   3. Floor Navigator precision lock, null-mesid fix, Luker delta shift re-resolution & serial history expansion
 *   4. Decoupled Auto-Latest-On-Enter scroll guard (strictly zero streaming/generation scroll hijacks)
 *   5. WYSIWYG Quick Full-Message Screenshot (button injection, dynamic scale guard, hideActionsRow toggle, WYSIWYG details/regex)
 *   6. Groove vinyl ring topbar trigger, Floor Navigator entry, & Upgraded Chat History Manager native hook
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

/* ─── Minimal DOM / EventSource Mock ─────────────────────────────────────────── */

class FakeClassList {
    constructor(el) {
        this.el = el;
    }
    _arr() {
        return String(this.el.className || '').split(/\s+/).filter(Boolean);
    }
    add(...items) {
        const s = new Set(this._arr());
        items.forEach(c => c && s.add(c));
        this.el.className = Array.from(s).join(' ');
    }
    remove(...items) {
        const s = new Set(this._arr());
        items.forEach(c => s.delete(c));
        this.el.className = Array.from(s).join(' ');
    }
    toggle(c, force) {
        const has = this.contains(c);
        const next = force === undefined ? !has : Boolean(force);
        if (next) this.add(c);
        else this.remove(c);
        return next;
    }
    contains(c) {
        return this._arr().includes(c);
    }
}

class FakeStyle {
    constructor() {
        this._props = new Map();
    }
    setProperty(k, v) {
        this._props.set(k, String(v));
        this[k] = String(v);
    }
    getPropertyValue(k) {
        return this._props.get(k) || '';
    }
    removeProperty(k) {
        this._props.delete(k);
        delete this[k];
    }
}

function matchSingleSelector(el, sel) {
    const s = sel.trim();
    if (!s || !el || el.nodeType !== 1) return false;
    if (s === '*') return true;

    // Handle :not(...)
    let rest = s;
    const notMatches = [...rest.matchAll(/:not\(([^)]+)\)/g)];
    for (const nm of notMatches) {
        if (matchSingleSelector(el, nm[1])) return false;
        rest = rest.replace(nm[0], '');
    }

    // Handle attribute selectors [attr] or [attr="val"]
    const attrMatches = [...rest.matchAll(/\[([^=\]]+)(?:="([^"]*)")?\]/g)];
    for (const am of attrMatches) {
        const key = am[1].trim();
        const val = am[2];
        const has = el.hasAttribute(key);
        if (!has) return false;
        if (val !== undefined && String(el.getAttribute(key)) !== val) return false;
        rest = rest.replace(am[0], '');
    }

    // Parse tag, #id, .class
    const idMatch = rest.match(/#([\w-]+)/);
    if (idMatch) {
        if (el.id !== idMatch[1]) return false;
        rest = rest.replace(idMatch[0], '');
    }
    const clsMatches = [...rest.matchAll(/\.([\w-]+)/g)];
    for (const cm of clsMatches) {
        if (!el.classList.contains(cm[1])) return false;
        rest = rest.replace(cm[0], '');
    }
    const tag = rest.trim();
    if (tag && el.tagName.toLowerCase() !== tag.toLowerCase()) return false;
    return true;
}

function matchesSelectorList(el, selector) {
    return selector.split(',').some((part) => {
        const tokens = part.trim().replace(/^:scope\s*>\s*/, '').split(/\s+>\s+|\s+/).filter(Boolean);
        if (!tokens.length) return false;
        if (!matchSingleSelector(el, tokens[tokens.length - 1])) return false;
        if (tokens.length === 1) return true;
        // Walk ancestors
        let cur = el.parentElement;
        for (let i = tokens.length - 2; i >= 0; i--) {
            let matched = false;
            while (cur) {
                if (matchSingleSelector(cur, tokens[i])) {
                    matched = true;
                    cur = cur.parentElement;
                    break;
                }
                cur = cur.parentElement;
            }
            if (!matched) return false;
        }
        return true;
    });
}

class FakeElement {
    constructor(tag = 'div', opts = {}) {
        this.nodeType = 1;
        this.tagName = String(tag).toUpperCase();
        this.id = opts.id || '';
        this.className = opts.className || '';
        this.attributes = new Map();
        if (opts.attrs) {
            for (const [k, v] of Object.entries(opts.attrs)) this.attributes.set(k, String(v));
        }
        this.children = [];
        this.parentElement = null;
        this.style = new FakeStyle();
        this.classList = new FakeClassList(this);
        this.dataset = {};
        this._text = opts.text || '';
        this._html = '';
        this._listeners = new Map();
        this._rect = opts.rect || { top: 0, left: 0, width: 394, height: 100, bottom: 100, right: 394 };
        this._computed = opts.computed || {
            display: 'block',
            visibility: 'visible',
            position: 'static',
            flexDirection: 'row',
            backgroundColor: 'rgba(12, 16, 28, 0.9)',
            backgroundImage: 'none',
        };
        this.scrollTop = 0;
        this.scrollHeight = 2000;
        this.clientHeight = 760;
        this.clientWidth = 394;
        this.offsetWidth = 24;
        this.disabled = false;
        this.checked = false;
        this.value = '';
        this.title = '';
    }
    get parentNode() { return this.parentElement; }
    get childNodes() { return this.children; }
    get isConnected() { return Boolean(this.parentElement || this === globalThis.document?.body || this === globalThis.document?.documentElement); }
    get textContent() {
        if (this.children.length === 0) return this._text;
        return this._text + this.children.map(c => c.textContent).join('');
    }
    set textContent(v) {
        this._text = String(v ?? '');
        this.children = [];
    }
    get innerHTML() {
        if (this._html) return this._html;
        return this._text + this.children.map(c => `<${c.tagName.toLowerCase()} id="${c.id}" class="${c.className}">${c.innerHTML}</${c.tagName.toLowerCase()}>`).join('');
    }
    set innerHTML(v) {
        this._html = String(v ?? '');
        this._text = '';
        this.children = [];
        // Parse key ids/classes lightly for test assertions on rendered overlays
        const idMatches = [...this._html.matchAll(/<(\w+)[^>]*id="([^"]+)"[^>]*>/g)];
        for (const m of idMatches) {
            const sub = new FakeElement(m[1], { id: m[2] });
            const clsM = m[0].match(/class="([^"]+)"/);
            if (clsM) sub.className = clsM[1];
            this.appendChild(sub);
        }
    }
    get firstChild() { return this.children[0] || null; }
    get lastChild() { return this.children[this.children.length - 1] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get nextSibling() {
        if (!this.parentElement) return null;
        const idx = this.parentElement.children.indexOf(this);
        return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
    }
    setAttribute(k, v) {
        if (k === 'id') this.id = String(v);
        if (k === 'class') this.className = String(v);
        this.attributes.set(k, String(v));
    }
    getAttribute(k) {
        if (k === 'id') return this.id || null;
        if (k === 'class') return this.className || null;
        return this.attributes.has(k) ? this.attributes.get(k) : null;
    }
    hasAttribute(k) {
        if (k === 'id') return Boolean(this.id);
        return this.attributes.has(k);
    }
    removeAttribute(k) { this.attributes.delete(k); }
    appendChild(child) {
        if (child.parentElement) child.remove();
        child.parentElement = this;
        this.children.push(child);
        return child;
    }
    append(...nodes) {
        for (const n of nodes) {
            if (n instanceof FakeElement) this.appendChild(n);
            else if (typeof n === 'string') this._text += n;
        }
    }
    insertBefore(child, ref) {
        if (!ref) return this.appendChild(child);
        if (child.parentElement) child.remove();
        const idx = this.children.indexOf(ref);
        if (idx === -1) return this.appendChild(child);
        child.parentElement = this;
        this.children.splice(idx, 0, child);
        return child;
    }
    remove() {
        if (!this.parentElement) return;
        const idx = this.parentElement.children.indexOf(this);
        if (idx !== -1) this.parentElement.children.splice(idx, 1);
        this.parentElement = null;
    }
    cloneNode(deep = false) {
        const clone = new FakeElement(this.tagName, {
            id: this.id,
            className: this.className,
            text: this._text,
            rect: { ...this._rect },
            computed: { ...this._computed },
        });
        for (const [k, v] of this.attributes.entries()) clone.attributes.set(k, v);
        for (const [k, v] of this.style._props.entries()) clone.style.setProperty(k, v);
        if (deep) {
            for (const c of this.children) clone.appendChild(c.cloneNode(true));
        }
        return clone;
    }
    matches(sel) { return matchesSelectorList(this, sel); }
    closest(sel) {
        let cur = this;
        while (cur) {
            if (cur.matches(sel)) return cur;
            cur = cur.parentElement;
        }
        return null;
    }
    querySelectorAll(sel) {
        const out = [];
        const scopeOnly = sel.trim().startsWith(':scope >');
        const walk = (node, depth) => {
            for (const ch of node.children) {
                if (scopeOnly && depth > 0) continue;
                if (matchesSelectorList(ch, sel)) out.push(ch);
                if (!scopeOnly) walk(ch, depth + 1);
            }
        };
        walk(this, 0);
        return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    getBoundingClientRect() {
        return typeof this._rectFn === 'function' ? this._rectFn() : { ...this._rect };
    }
    addEventListener(ev, fn) {
        if (!this._listeners.has(ev)) this._listeners.set(ev, new Set());
        this._listeners.get(ev).add(fn);
    }
    removeEventListener(ev, fn) {
        this._listeners.get(ev)?.delete(fn);
    }
    dispatchEvent(ev) {
        const set = this._listeners.get(ev.type);
        if (set) for (const fn of Array.from(set)) fn(ev);
    }
    click() {
        const ev = {
            type: 'click',
            target: this,
            preventDefault() { this.defaultPrevented = true; },
            stopPropagation() { this.stopped = true; },
            stopImmediatePropagation() { this.stoppedImmediate = true; },
        };
        globalThis.document?.dispatchEvent?.(ev);
        if (!ev.stoppedImmediate) this.dispatchEvent(ev);
    }
    focus() {}
    select() {}
    scrollIntoView() {}
}

class FakeEventSource {
    constructor() {
        this.map = new Map();
    }
    on(name, fn) {
        if (!this.map.has(name)) this.map.set(name, new Set());
        this.map.get(name).add(fn);
    }
    once(name, fn) {
        const wrapper = (...args) => {
            this.off(name, wrapper);
            fn(...args);
        };
        this.on(name, wrapper);
    }
    off(name, fn) {
        this.map.get(name)?.delete(fn);
    }
    removeListener(name, fn) {
        this.off(name, fn);
    }
    emit(name, ...args) {
        const set = this.map.get(name);
        if (set) for (const fn of Array.from(set)) fn(...args);
    }
    boundEventNames() {
        return Array.from(this.map.entries()).filter(([, s]) => s.size > 0).map(([k]) => k);
    }
}

/* ─── Bootstrap Global Environment ───────────────────────────────────────────── */

const rootEl = new FakeElement('html', { rect: { top: 0, left: 0, width: 394, height: 853, bottom: 853, right: 394 } });
const headEl = new FakeElement('head');
const bodyEl = new FakeElement('body', { className: 'mlm-active' });
const chatEl = new FakeElement('div', { id: 'chat', rect: { top: 40, left: 0, width: 394, height: 760, bottom: 800, right: 394 } });
const topBarEl = new FakeElement('div', { id: 'top-bar', rect: { top: 0, left: 0, width: 394, height: 40, bottom: 40, right: 394 } });
const holderEl = new FakeElement('div', { id: 'top-settings-holder', rect: { top: 0, left: 0, width: 394, height: 40, bottom: 40, right: 394 } });
holderEl.clientWidth = 394;
holderEl.clientHeight = 40;
topBarEl.appendChild(holderEl);
bodyEl.appendChild(topBarEl);
bodyEl.appendChild(chatEl);
rootEl.appendChild(headEl);
rootEl.appendChild(bodyEl);

const docListeners = new Map();
const fakeDocument = {
    documentElement: rootEl,
    head: headEl,
    body: bodyEl,
    hidden: false,
    createElement: (tag) => new FakeElement(tag),
    getElementById: (id) => {
        if (id === 'chat') return chatEl;
        if (id === 'top-bar') return topBarEl;
        if (id === 'top-settings-holder') return holderEl;
        return bodyEl.querySelector(`#${id}`) || headEl.querySelector(`#${id}`);
    },
    querySelector: (sel) => bodyEl.querySelector(sel) || headEl.querySelector(sel),
    querySelectorAll: (sel) => bodyEl.querySelectorAll(sel),
    addEventListener: (ev, fn) => {
        if (!docListeners.has(ev)) docListeners.set(ev, new Set());
        docListeners.get(ev).add(fn);
    },
    removeEventListener: (ev, fn) => {
        docListeners.get(ev)?.delete(fn);
    },
    dispatchEvent: (ev) => {
        const set = docListeners.get(ev.type);
        if (set) for (const fn of Array.from(set)) fn(ev);
    },
};

const eventSource = new FakeEventSource();
const eventTypes = {
    APP_READY: 'app_ready',
    CHAT_CHANGED: 'chat_id_changed',
    MESSAGE_SENT: 'message_sent',
    MESSAGE_RECEIVED: 'message_received',
    GENERATION_STARTED: 'generation_started',
    GENERATION_ENDED: 'generation_ended',
    STREAM_TOKEN_RECEIVED: 'stream_token_received',
    CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
    USER_MESSAGE_RENDERED: 'user_message_rendered',
    MESSAGE_UPDATED: 'message_updated',
    MORE_MESSAGES_LOADED: 'more_messages_loaded',
};

const hostContext = {
    extensionSettings: {},
    powerUserSettings: { auto_scroll_chat_to_bottom: false, chat_truncation: 10 },
    chat: [],
    characterId: 0,
    characters: [{ name: '蕾娜', avatar: 'rena.png' }],
    groupId: null,
    groups: [],
    eventSource,
    event_types: eventTypes,
    getCurrentChatId: () => 'Rena - 2026-12-30@05h30m00s',
    getRequestHeaders: () => ({ 'Content-Type': 'application/json' }),
    saveSettingsDebounced: () => {},
};

globalThis.Element = FakeElement;
globalThis.HTMLElement = FakeElement;
globalThis.HTMLImageElement = class {};
globalThis.HTMLVideoElement = class {};
globalThis.document = fakeDocument;
globalThis.window = {
    innerWidth: 394,
    innerHeight: 853,
    devicePixelRatio: 3.25,
    addEventListener: () => {},
    removeEventListener: () => {},
};
globalThis.getComputedStyle = (el) => el?._computed || {
    display: 'block',
    visibility: 'visible',
    position: 'static',
    flexDirection: 'row',
    backgroundColor: 'rgba(12, 16, 28, 0.9)',
    backgroundImage: 'none',
    getPropertyValue: () => '',
};
globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 8);
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
globalThis.localStorage = {
    _m: new Map(),
    getItem(k) { return this._m.get(k) ?? null; },
    setItem(k, v) { this._m.set(k, String(v)); },
    removeItem(k) { this._m.delete(k); },
};
globalThis.SillyTavern = { getContext: () => hostContext };

async function runTests() {
    /* ── Gate 1: Manifest, CSS Imports, Vendored SnapDOM & Copy Hygiene ── */
    console.log('[1/6] Verify manifest v1.7.0, style.css imports, offline SnapDOM, and zero exclamation marks...');
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'manifest.json'), 'utf8'));
    assert.equal(manifest.version, '1.8.1');
    assert.equal(manifest.display_name, '✨ CN的视觉中心');

    const styleCss = fs.readFileSync(path.join(ROOT_DIR, 'style.css'), 'utf8');
    assert.ok(styleCss.includes("@import './chat-manager.css';"), 'style.css must import chat-manager.css');
    assert.ok(styleCss.includes("@import './mes-screenshot.css';"), 'style.css must import mes-screenshot.css');
    assert.ok(styleCss.includes("@import './story-driver.css';"), 'style.css must import story-driver.css');

    const snapdomPath = path.join(ROOT_DIR, 'vendor', 'snapdom.mjs');
    assert.ok(fs.existsSync(snapdomPath) && fs.statSync(snapdomPath).size > 100000, 'Vendored offline snapdom.mjs must exist');
    const snapdomSrc = fs.readFileSync(snapdomPath, 'utf8');
    assert.ok(/\bsnapdom\b/.test(snapdomSrc), 'Vendored snapdom.mjs must contain snapdom export');

    for (const file of ['chat-manager.js', 'chat-scroll-guard.js', 'mes-screenshot.js', 'floor-navigator.js', 'top-bar.js', 'story-driver.js', 'story-driver-validator.js']) {
        const src = fs.readFileSync(path.join(ROOT_DIR, file), 'utf8');
        assert.equal(src.includes('！'), false, `${file} must not contain Chinese exclamation mark`);
    }

    /* ── Gate 2: Schema v24 Migration & Default Settings ── */
    console.log('[2/6] Verify schema v24 defaults & lossless migration (default-hide cut, hideActionsRow=false, align=top)...');
    const { getSettings, DEFAULTS } = await import('../settings.js');
    assert.equal(DEFAULTS.schemaVersion, 25);
    assert.deepEqual(Array.from(DEFAULTS.hiddenActionKeys), ['cut']);
    assert.equal(DEFAULTS.screenshotEnabled, true);
    assert.equal(DEFAULTS.screenshotHideActionsRow, false);
    assert.equal(DEFAULTS.autoLatestOnEnterEnabled, true);
    assert.equal(DEFAULTS.autoLatestAlignMode, 'top');
    assert.equal(DEFAULTS.autoScrollOnUserSend, false);
    assert.equal(DEFAULTS.topBarTapMode, 'topbar_then_floor');
    assert.equal(DEFAULTS.upgradeNativeChatManager, true);

    // Fresh install check
    hostContext.extensionSettings = {};
    const fresh = getSettings();
    assert.equal(fresh.schemaVersion, 25);
    assert.deepEqual(fresh.hiddenActionKeys, ['cut']);
    assert.equal(fresh.screenshotHideActionsRow, false);
    assert.equal(fresh.autoLatestAlignMode, 'top');

    // Upgrade from existing phone v23 state with hiddenActionKeys: ['bookmark']
    hostContext.extensionSettings = {
        mobilyze_moonlit: {
            schemaVersion: 23,
            enabled: true,
            hiddenActionKeys: ['bookmark'],
        },
    };
    const migrated = getSettings();
    assert.equal(migrated.schemaVersion, 25);
    assert.deepEqual(migrated.hiddenActionKeys, ['bookmark', 'cut'], 'Must preserve bookmark and append cut');
    assert.equal(migrated.screenshotHideActionsRow, false, 'Migrated screenshotHideActionsRow must default to false');
    assert.equal(migrated.autoLatestAlignMode, 'top', 'Migrated autoLatestAlignMode must default to top');
    assert.equal(migrated.topBarTapMode, 'topbar_then_floor');

    /* ── Gate 3: Floor Navigator Precision Lock, Null-Mesid Fix, Delta Shift & Serial Expansion ── */
    console.log('[3/6] Verify floor-navigator null-mesid fix, delta shift re-resolution, serial expansion & closed-loop lock...');
    const {
        resolveAuthoritativeFloorId,
        resolvePostLoadTargetId,
        expandHistoryMessages,
        scrollToFloorLocked,
        cancelActiveFloorLock,
    } = await import('../floor-navigator.js');

    // Null / empty mesid MUST NOT become 0 (Number(null) === 0 bug regression guard); falls back to authoritative chat idx
    assert.equal(resolveAuthoritativeFloorId({ mesid: null }, 17), 17);
    assert.equal(resolveAuthoritativeFloorId({ mesid: '' }, 23), 23);
    assert.equal(resolveAuthoritativeFloorId({ mesid: undefined }, 9), 9);
    assert.equal(resolveAuthoritativeFloorId({ mesid: 0 }, 0), 0);
    assert.equal(resolveAuthoritativeFloorId({ mesid: '42' }, 10), 42);

    // Luker 2.8.0 delta prepend index shift re-resolution
    const targetMsg = { name: '蕾娜', mes: '第55楼真实正文' };
    const chatBefore = Array.from({ length: 10 }, (_, i) => (i === 5 ? targetMsg : { name: '蕾娜', mes: `m${i}` }));
    const olderBatch = Array.from({ length: 50 }, (_, i) => ({ name: '蕾娜', mes: `old${i}` }));
    const chatAfterDelta = [...olderBatch, ...chatBefore];
    assert.equal(resolvePostLoadTargetId(5, targetMsg, chatAfterDelta), 55, 'Must track target object after chat.unshift delta');

    // Serial history expansion (#show_more_messages clicks + batch cap)
    chatEl.children = [];
    const showMoreBtn = new FakeElement('div', { id: 'show_more_messages' });
    let clickCount = 0;
    let firstLoadedId = 20;
    const rebuildLoadedFloors = () => {
        chatEl.children = [];
        if (firstLoadedId > 0) chatEl.appendChild(showMoreBtn);
        for (let i = firstLoadedId; i <= 29; i++) {
            chatEl.appendChild(new FakeElement('div', { className: 'mes', attrs: { mesid: String(i) } }));
        }
    };
    showMoreBtn.addEventListener('click', () => {
        clickCount += 1;
        firstLoadedId = Math.max(0, firstLoadedId - 10);
        rebuildLoadedFloors();
        eventSource.emit(eventTypes.MORE_MESSAGES_LOADED);
    });
    rebuildLoadedFloors();

    const expRes = await expandHistoryMessages({ targetId: 0, expandAll: true });
    assert.equal(expRes.targetId, 0, 'Must reach floor #0 after serial clicks');
    assert.ok(expRes.el && expRes.el.getAttribute('mesid') === '0', 'Floor #0 DOM node must be mounted');
    assert.equal(clickCount, 2, 'Should click exactly twice (20->10->0) without overshooting');

    // Closed-loop target lock stabilizer under async height expansion + immediate user touch yield
    chatEl.children = [];
    chatEl.scrollTop = 0;
    chatEl.scrollHeight = 5000;
    let dynamicOffset = 1200;
    const targetFloorEl = new FakeElement('div', { className: 'mes', attrs: { mesid: '15' } });
    targetFloorEl._rectFn = () => ({
        top: 40 + dynamicOffset - chatEl.scrollTop,
        left: 0,
        width: 394,
        height: 400,
        bottom: 40 + dynamicOffset - chatEl.scrollTop + 400,
        right: 394,
    });
    chatEl.appendChild(targetFloorEl);

    // Simulate async avatar/illustration height shift 30ms into lock
    const shiftTimer = setTimeout(() => { dynamicOffset = 1480; }, 30);
    scrollToFloorLocked(15, { align: 'top', topPadding: 8, maxDurationMs: 600, stableMs: 120, flash: false });
    await new Promise(r => setTimeout(r, 380));
    clearTimeout(shiftTimer);
    // Expected: target top lands at containerTop(40) + topPadding(8) = 48 => scrollTop = 1480 - 8 = 1472
    assert.ok(Math.abs(chatEl.scrollTop - 1472) <= 2, `Closed-loop lock must converge to 1472±2 after layout shift, got ${chatEl.scrollTop}`);

    // Verify immediate cancellation on user touchstart
    chatEl.scrollTop = 0;
    dynamicOffset = 2200;
    scrollToFloorLocked(15, { align: 'top', topPadding: 8, maxDurationMs: 600, stableMs: 120, flash: false });
    chatEl.dispatchEvent({ type: 'touchstart' });
    const frozenScrollTop = chatEl.scrollTop;
    dynamicOffset = 2600;
    await new Promise(r => setTimeout(r, 120));
    assert.equal(chatEl.scrollTop, frozenScrollTop, 'Active floor lock MUST yield immediately on user touchstart');
    cancelActiveFloorLock();

    /* ── Gate 4: Decoupled Auto-Latest-On-Enter Scroll Guard ── */
    console.log('[4/6] Verify chat-scroll-guard binds enter/ready only & NEVER hijacks AI generation/streaming...');
    const { activateChatScrollGuard, deactivateChatScrollGuard } = await import('../chat-scroll-guard.js');
    chatEl.children = [];
    const latestMes = new FakeElement('div', { className: 'mes last_mes', attrs: { mesid: '29' } });
    latestMes._rectFn = () => ({
        top: 40 + 1800 - chatEl.scrollTop,
        left: 0,
        width: 394,
        height: 450,
        bottom: 40 + 2250 - chatEl.scrollTop,
        right: 394,
    });
    chatEl.appendChild(latestMes);
    chatEl.scrollTop = 0;

    activateChatScrollGuard({ alignMode: 'top', scrollOnUserSend: false });
    const boundNames = eventSource.boundEventNames();
    assert.ok(boundNames.includes(eventTypes.CHAT_CHANGED), 'Must bind CHAT_CHANGED');
    assert.ok(boundNames.includes(eventTypes.APP_READY), 'Must bind APP_READY');
    assert.equal(boundNames.includes(eventTypes.MESSAGE_RECEIVED), false, 'MUST NEVER bind MESSAGE_RECEIVED');
    assert.equal(boundNames.includes(eventTypes.GENERATION_ENDED), false, 'MUST NEVER bind GENERATION_ENDED');
    assert.equal(boundNames.includes(eventTypes.GENERATION_STARTED), false, 'MUST NEVER bind GENERATION_STARTED');
    assert.equal(boundNames.includes(eventTypes.STREAM_TOKEN_RECEIVED), false, 'MUST NEVER bind STREAM_TOKEN_RECEIVED');
    assert.equal(hostContext.powerUserSettings.auto_scroll_chat_to_bottom, false, 'Must NEVER flip native auto_scroll_chat_to_bottom');

    // Emit CHAT_CHANGED and wait for landing at top of floor #29 (1800 - 8 = 1792)
    eventSource.emit(eventTypes.CHAT_CHANGED);
    await new Promise(r => setTimeout(r, 260));
    assert.ok(Math.abs(chatEl.scrollTop - 1792) <= 2, `Should auto-land on top of latest floor (1792±2), got ${chatEl.scrollTop}`);

    // Now simulate user scrolling up to read an earlier floor while AI finishes generating
    chatEl.dispatchEvent({ type: 'touchstart' });
    chatEl.scrollTop = 240;
    eventSource.emit(eventTypes.STREAM_TOKEN_RECEIVED);
    eventSource.emit(eventTypes.MESSAGE_RECEIVED);
    eventSource.emit(eventTypes.GENERATION_ENDED);
    await new Promise(r => setTimeout(r, 150));
    assert.equal(chatEl.scrollTop, 240, 'AI generation/streaming MUST NOT move user scroll position');
    deactivateChatScrollGuard();

    /* ── Gate 5: WYSIWYG Quick Full-Message Screenshot & Default-Hide Scissors ── */
    console.log('[5/6] Verify default-hide scissors CSS, camera injection, scale guard & WYSIWYG clone fidelity...');
    const { ACTION_ICON_DEFS, buildHiddenActionsCss } = await import('../mes-meta.js');
    assert.ok(ACTION_ICON_DEFS.some(d => d.key === 'cut'), 'ACTION_ICON_DEFS must include cut');
    assert.ok(ACTION_ICON_DEFS.some(d => d.key === 'screenshot'), 'ACTION_ICON_DEFS must include screenshot');
    const cutCss = buildHiddenActionsCss(['cut'], false);
    assert.ok(cutCss.includes('.mes_split_chat') && cutCss.includes('.fa-scissors'), 'Default hiddenActionKeys=[cut] must hide scissors');
    assert.equal(cutCss.includes('.mlm-mes-shot-btn'), false, 'Default hidden CSS must NOT hide screenshot camera button');

    const {
        computeSafeCaptureScale,
        computeTiledCapturePlan,
        encodeRgbaStripsToPng,
        buildScreenshotFilename,
        prepareMessageCloneForCapture,
        ensureScreenshotButtonOnMessage,
        activateMessageScreenshot,
        deactivateMessageScreenshot,
    } = await import('../mes-screenshot.js');

    // Dynamic scale guard & ultra-long tiled capture plan
    const scaleShort = computeSafeCaptureScale(394, 800, 2);
    const scaleGiant = computeSafeCaptureScale(394, 10000, 2);
    assert.equal(scaleShort, 2, 'Short bubble keeps 2x retina scale');
    assert.ok(scaleGiant * 10000 <= 12000, `Giant 10000px bubble must clamp scale (${scaleGiant}) so output <= 12000px`);

    const planMed = computeTiledCapturePlan(414, 4354, 2);
    assert.equal(planMed.tiled, false, 'Medium 4354px bubble uses fast single-pass');
    assert.equal(planMed.scale, 2);

    const planUltra = computeTiledCapturePlan(414, 26080, 2);
    assert.equal(planUltra.tiled, true, 'Ultra-long 26080px bubble must activate crisp tiled stitching');
    assert.equal(planUltra.scale, 1.25, 'Ultra-long >22000px bubble keeps crisp 1.25x width (~518px)');
    assert.ok(planUltra.sliceCount >= 5, `26080px bubble should split into >=5 safe <=6000px tiles, got ${planUltra.sliceCount}`);
    const totalCssCovered = planUltra.slices.reduce((sum, s) => sum + s.height, 0);
    assert.equal(totalCssCovered, 26080, 'Tiled slices must cover 100% of total height with zero loss');

    // Pure-JS streaming PNG stitcher sanity check (valid PNG signature, IHDR width/height, IDAT, IEND)
    if (typeof globalThis.CompressionStream === 'function') {
        const stripA = new Uint8Array(4 * 2 * 4).fill(255);
        const stripB = new Uint8Array(4 * 3 * 4).fill(128);
        const pngBlob = await encodeRgbaStripsToPng(4, 5, [
            { rgba: stripA, height: 2 },
            { rgba: stripB, height: 3 },
        ]);
        const bytes = new Uint8Array(await pngBlob.arrayBuffer());
        assert.deepEqual(Array.from(bytes.slice(0, 8)), [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'Must emit valid PNG signature');
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        assert.equal(dv.getUint32(16, false), 4, 'IHDR width must match 4');
        assert.equal(dv.getUint32(20, false), 5, 'IHDR total stitched height must match 5');
    }

    // Build sample message DOM with 2nd-row icons, regex-hidden span, closed <details>, and open <details open>
    const sampleMes = new FakeElement('div', { className: 'mes last_mes', attrs: { mesid: '7' } });
    const mesBlock = new FakeElement('div', { className: 'mes_block' });
    const chName = new FakeElement('div', { className: 'ch_name' });
    const nameText = new FakeElement('span', { className: 'name_text', text: '蕾娜/队长:01' });
    const mesButtons = new FakeElement('div', { className: 'mes_buttons' });
    const copyBtn = new FakeElement('div', { className: 'mes_button mes_copy' });
    const editBtn = new FakeElement('div', { className: 'mes_button mes_edit' });
    mesButtons.append(copyBtn, editBtn);
    chName.append(nameText, mesButtons);

    const mesText = new FakeElement('div', { className: 'mes_text' });
    const visibleP = new FakeElement('p', { text: '正文可见段落' });
    const regexHidden = new FakeElement('div', {
        className: 'regex-hidden-block',
        text: '被正则隐藏的系统块',
        computed: { display: 'none', visibility: 'visible' },
    });
    const closedDetails = new FakeElement('details');
    closedDetails.append(
        new FakeElement('summary', { text: '折叠的思维链标题' }),
        new FakeElement('div', { className: 'hidden-body', text: '折叠内不应拍出的内容' }),
    );
    const openDetails = new FakeElement('details', { attrs: { open: '' } });
    openDetails.append(
        new FakeElement('summary', { text: '已展开的状态卡' }),
        new FakeElement('div', { className: 'open-body', text: '已展开可见详情' }),
    );
    mesText.append(visibleP, regexHidden, closedDetails, openDetails);
    mesBlock.append(chName, mesText);
    sampleMes.appendChild(mesBlock);
    chatEl.children = [sampleMes];

    activateMessageScreenshot({ hideActionsRow: false, format: 'png', bgMode: 'theme_dark' });
    const injectedBtn = ensureScreenshotButtonOnMessage(sampleMes);
    assert.ok(injectedBtn && injectedBtn.classList.contains('mlm-mes-shot-btn'), 'Camera button must inject into .mes_buttons');
    assert.equal(sampleMes.querySelectorAll('.mlm-mes-shot-btn').length, 1, 'Injection must be idempotent');

    const fname = buildScreenshotFilename(sampleMes, 'png', new Date(2026, 11, 30, 6, 30, 5));
    assert.equal(fname, '蕾娜队长01-楼层7-20261230-063005.png');

    // Clone with hideActionsRow=false (user's default): MUST preserve .mes_buttons, strip regex-hidden & closed details body
    const cloneKeep = prepareMessageCloneForCapture(sampleMes.cloneNode(true), { hideActionsRow: false, liveMesEl: sampleMes });
    assert.ok(cloneKeep.querySelector('.mes_buttons'), 'Default hideActionsRow=false MUST keep 2nd-row action icons in screenshot');
    assert.equal(cloneKeep.querySelector('.regex-hidden-block'), null, 'Regex-hidden (display:none) blocks MUST NOT leak into screenshot');
    assert.equal(cloneKeep.querySelector('.hidden-body'), null, 'Closed <details> body MUST be stripped so it stays visually collapsed');
    assert.ok(cloneKeep.querySelector('.open-body'), 'Open <details open> body MUST be preserved');

    // Clone with hideActionsRow=true: MUST strip .mes_buttons
    const cloneHide = prepareMessageCloneForCapture(sampleMes.cloneNode(true), { hideActionsRow: true, liveMesEl: sampleMes });
    assert.equal(cloneHide.querySelector('.mes_buttons'), null, 'hideActionsRow=true MUST remove 2nd-row action icons');
    deactivateMessageScreenshot();

    /* ── Gate 6: Groove Vinyl Ring Topbar & Upgraded Chat History Manager Hook ── */
    console.log('[6/6] Verify Groove ring SVG icon, Floor Navigator button, and native Manage Chat Files takeover...');
    const { activateTopBar, deactivateTopBar } = await import('../top-bar.js');
    const { isChatManagerOpen, closeChatManager, deactivateChatManager } = await import('../chat-manager.js');

    // Mount a fake native #option_select_chat button to verify click interception
    const nativeOpt = new FakeElement('a', { id: 'option_select_chat', text: 'Manage chat files' });
    bodyEl.appendChild(nativeOpt);

    activateTopBar({
        buttonPos: 'end',
        mode: 'overlay',
        tapMode: 'topbar_then_floor',
        upgradeNativeChatManager: true,
    });

    const triggerEl = document.getElementById('mlm-topbar-trigger');
    assert.ok(triggerEl, 'Topbar trigger must be mounted');
    assert.ok(triggerEl.innerHTML.includes('mlm-topbar-ring-svg'), 'Trigger icon must be Groove Music concentric vinyl ring SVG');
    assert.equal(triggerEl.innerHTML.includes('fa-bars-staggered'), false, 'Old 3-bars icon must be replaced');

    const panelEl = document.getElementById('mlm-topbar-panel');
    assert.ok(panelEl, 'Topbar panel must be mounted');
    assert.ok(panelEl.querySelector('#mlm-topbar-chat-trigger'), 'Topbar Row 1 must mount Upgraded Chat Manager trigger bar');
    assert.ok(panelEl.querySelector('#mlm-tb-act-floor'), 'Topbar Row 1 must mount Floor Navigator action button');
    assert.ok(panelEl.querySelector('#mlm-tb-search-floor-btn'), 'Topbar Row 2 must mount full-floor search handoff button');

    // Clicking native #option_select_chat must open upgraded chat manager
    globalThis.fetch = async () => ({ ok: true, json: async () => [] });
    nativeOpt.click();
    assert.equal(isChatManagerOpen(), true, 'Clicking native #option_select_chat must open MLM Upgraded Chat Manager');
    closeChatManager();
    deactivateTopBar();
    deactivateChatManager();

    console.log('\n=== MOBILYZE-LITE-MOONLIT v1.7.0 SUITE: 6/6 GATES PASSED ===');
}

runTests().catch((err) => {
    console.error('[MLM v1.7.0 TEST FAILURE]', err);
    process.exit(1);
});
