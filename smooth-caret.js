/**
 * @file mobilyze-lite-moonlit/smooth-caret.js
 * @description Obsidian Prism-inspired GPU-composited smooth gliding typing caret engine
 *              for #send_textarea and .edit_textarea on mobile Luker & desktop SillyTavern.
 *              Uses an offscreen typography mirror + requestAnimationFrame measure/mutate
 *              coalescing, IME composition handling, and native selection fallback.
 */

'use strict';

import { log } from './logger.js';

const MODULE    = 'smooth-caret';
const CARET_ID  = 'mlm-smooth-caret';
const MIRROR_ID = 'mlm-caret-mirror';
const TA_ATTR   = 'data-mlm-smooth-caret';

const MIRROR_PROPS = [
    'boxSizing',
    'fontFamily',
    'fontSize',
    'fontWeight',
    'fontStyle',
    'fontVariant',
    'fontKerning',
    'letterSpacing',
    'wordSpacing',
    'lineHeight',
    'textTransform',
    'textIndent',
    'textAlign',
    'alignContent',
    'paddingTop',
    'paddingRight',
    'paddingBottom',
    'paddingLeft',
    'borderTopWidth',
    'borderRightWidth',
    'borderBottomWidth',
    'borderLeftWidth',
    'tabSize',
    'wordBreak',
    'overflowWrap',
];

let _active      = false;
let _rafId       = 0;
let _typingTimer = null;
let _pendingTyping = false;
let _pendingJump   = false;
let _activeTa    = null;
let _caretEl     = null;
let _mirrorEl    = null;
let _lastX       = NaN;
let _lastY       = NaN;
let _lastH       = NaN;
let _isVisible   = false;
let _listeners   = [];

function snapDevicePx(val) {
    const dpr = Math.min(4, Math.max(1, Number(window.devicePixelRatio) || 1));
    return +(Math.round(val * dpr) / dpr).toFixed(2);
}

function isSupportedTextarea(el) {
    if (!el || el.tagName !== 'TEXTAREA') return false;
    if (el.disabled || el.readOnly) return false;
    return el.id === 'send_textarea' || el.classList.contains('edit_textarea');
}

function applyLukerSafeCaretPosition(el) {
    if (!el || !document.body) return { isAbsolute: false, refLeft: 0, refTop: 0 };
    const bodyPos = globalThis.getComputedStyle(document.body).position;
    const htmlZero = document.documentElement.getBoundingClientRect().height < 50;
    if (bodyPos !== 'static' || htmlZero) {
        if (bodyPos === 'static') document.body.style.position = 'relative';
        el.style.position = 'absolute';
        const bRect = document.body.getBoundingClientRect();
        return { isAbsolute: true, refLeft: bRect.left, refTop: bRect.top };
    }
    el.style.position = 'fixed';
    return { isAbsolute: false, refLeft: 0, refTop: 0 };
}

function ensureNodes() {
    if (!document.body) return false;
    if (!_caretEl || !_caretEl.isConnected) {
        document.getElementById(CARET_ID)?.remove();
        _caretEl = document.createElement('div');
        _caretEl.id = CARET_ID;
        _caretEl.className = 'mlm-smooth-caret';
        _caretEl.setAttribute('aria-hidden', 'true');
        document.body.appendChild(_caretEl);
    }
    if (!_mirrorEl || !_mirrorEl.isConnected) {
        document.getElementById(MIRROR_ID)?.remove();
        _mirrorEl = document.createElement('div');
        _mirrorEl.id = MIRROR_ID;
        _mirrorEl.setAttribute('aria-hidden', 'true');
        _mirrorEl.style.cssText = 'position:fixed;top:-9999px;left:-9999px;visibility:hidden;pointer-events:none;white-space:pre-wrap;overflow-wrap:break-word;overflow:hidden;margin:0;';
        document.body.appendChild(_mirrorEl);
    }
    return true;
}

function hideCaret() {
    if (_activeTa) {
        _activeTa.removeAttribute(TA_ATTR);
    }
    if (_caretEl) {
        _caretEl.removeAttribute('data-visible');
        _caretEl.removeAttribute('data-typing');
    }
    _isVisible = false;
    _lastX = NaN;
    _lastY = NaN;
    _lastH = NaN;
}

function measureAndRender(isTyping, instantJump) {
    if (!_active || !ensureNodes()) {
        hideCaret();
        return;
    }

    const ae = document.activeElement;
    if (!isSupportedTextarea(ae)) {
        hideCaret();
        _activeTa = null;
        return;
    }

    if (_activeTa && _activeTa !== ae) {
        _activeTa.removeAttribute(TA_ATTR);
        instantJump = true;
    }
    _activeTa = ae;

    const selStart = Number(ae.selectionStart);
    const selEnd = Number(ae.selectionEnd);
    if (!Number.isFinite(selStart) || !Number.isFinite(selEnd) || selStart !== selEnd) {
        // Range selection active -> restore native selection caret & handles
        hideCaret();
        return;
    }

    const cs = globalThis.getComputedStyle(ae);
    if (cs.display === 'none' || cs.visibility === 'hidden') {
        hideCaret();
        return;
    }

    const taRect = ae.getBoundingClientRect();
    if (taRect.width <= 4 || taRect.height <= 4) {
        hideCaret();
        return;
    }

    const borderLeft = parseFloat(cs.borderLeftWidth) || 0;
    const borderRight = parseFloat(cs.borderRightWidth) || 0;
    const borderTop = parseFloat(cs.borderTopWidth) || 0;
    const borderBottom = parseFloat(cs.borderBottomWidth) || 0;
    const padLeft = parseFloat(cs.paddingLeft) || 0;
    const padRight = parseFloat(cs.paddingRight) || 0;
    const padTop = parseFloat(cs.paddingTop) || 0;
    const padBottom = parseFloat(cs.paddingBottom) || 0;

    // Mirror phase (offscreen, zero visible layout thrash; exact clientWidth match prevents wrap drift)
    const ms = _mirrorEl.style;
    for (const prop of MIRROR_PROPS) {
        ms[prop] = cs[prop];
    }
    ms.boxSizing = 'border-box';
    ms.width = `${ae.clientWidth + borderLeft + borderRight}px`;
    ms.height = 'auto';
    ms.minHeight = `${taRect.height}px`;

    const fullVal = ae.value;
    const beforeText = fullVal.slice(0, selEnd);
    const afterText = fullVal.slice(selEnd);
    const onEmptyLine = (beforeText === '' || beforeText.endsWith('\n'))
        && (afterText === '' || afterText.startsWith('\n'));

    _mirrorEl.textContent = '';
    const startSpan = document.createElement('span');
    startSpan.textContent = '\u200b';
    const beforeNode = document.createTextNode(beforeText);
    const marker = document.createElement('span');
    marker.textContent = onEmptyLine ? '国' : '\u200b';
    const afterNode = document.createTextNode(afterText);
    const endSpan = document.createElement('span');
    endSpan.textContent = '\u200b';
    _mirrorEl.append(startSpan, beforeNode, marker, afterNode, endSpan);

    const fontSizePx = parseFloat(cs.fontSize) || 15;
    const rawLineH = parseFloat(cs.lineHeight);
    const lineBoxH = Number.isFinite(rawLineH) && rawLineH > 0 ? rawLineH : fontSizePx * 1.3;
    // Tight optical caret height (~1.08x fontSize) cleanly frames CJK & Latin glyphs without invading adjacent lines
    const caretH = Math.max(13, Math.min(24, snapDevicePx(fontSizePx * 1.08)));

    const mirrorRect = _mirrorEl.getBoundingClientRect();
    const startRect = startSpan.getBoundingClientRect();
    const endRect = endSpan.getBoundingClientRect();
    const mRect = marker.getBoundingClientRect();

    // True visual single-line check: immune to 2-line soft-wrap (which has no '\n'!)
    const isSingleVisualLine = fullVal.length === 0
        || (!fullVal.includes('\n') && Math.abs(endRect.top - startRect.top) < Math.max(8, lineBoxH * 0.45));

    let relX = (mRect.left - mirrorRect.left) - ae.scrollLeft;
    let relY;

    if (ae.id === 'send_textarea' && isSingleVisualLine && ae.scrollTop === 0) {
        // Empty or 1-line #send_textarea: align to content-box vertical center (matches align-content: safe center)
        const contentTop = borderTop + padTop;
        const contentH = Math.max(caretH, taRect.height - borderTop - borderBottom - padTop - padBottom);
        relY = contentTop + (contentH - caretH) / 2;
    } else {
        // Multi-line (soft-wrap, hard newline, or edit box): measure the ACTUAL adjacent character glyph box
        // via Range so CJK/emoji fallback font metrics match the exact rendered line instead of Latin \u200b.
        let glyphRect = null;
        let useGlyphRight = false;

        if (!onEmptyLine && beforeText.length > 0 && !beforeText.endsWith('\n')) {
            try {
                const len = beforeText.length;
                const code = beforeText.charCodeAt(len - 1);
                const charLen = (code >= 0xDC00 && code <= 0xDFFF && len >= 2) ? 2 : 1;
                const r = document.createRange();
                r.setStart(beforeNode, len - charLen);
                r.setEnd(beforeNode, len);
                const cr = r.getBoundingClientRect();
                if (cr.height > 2 && Math.abs(cr.top - mRect.top) < lineBoxH * 0.7) {
                    glyphRect = cr;
                    useGlyphRight = true;
                }
            } catch {}
        }

        if (!glyphRect && !onEmptyLine && afterText.length > 0 && !afterText.startsWith('\n')) {
            try {
                const code = afterText.charCodeAt(0);
                const charLen = (code >= 0xD800 && code <= 0xDBFF && afterText.length >= 2) ? 2 : 1;
                const r = document.createRange();
                r.setStart(afterNode, 0);
                r.setEnd(afterNode, charLen);
                const cr = r.getBoundingClientRect();
                if (cr.height > 2 && Math.abs(cr.top - mRect.top) < lineBoxH * 0.7) {
                    glyphRect = cr;
                    useGlyphRight = false;
                }
            } catch {}
        }

        if (glyphRect) {
            relX = ((useGlyphRight ? glyphRect.right : glyphRect.left) - mirrorRect.left) - ae.scrollLeft;
            const gTop = (glyphRect.top - mirrorRect.top) - ae.scrollTop;
            relY = gTop + (glyphRect.height - caretH) * 0.54;
        } else {
            const rawMarkerTop = (mRect.top - mirrorRect.top) - ae.scrollTop;
            const rawMarkerH = mRect.height > 0 ? mRect.height : lineBoxH;
            relY = rawMarkerTop + (rawMarkerH - caretH) * 0.54;
        }
    }

    // Hide if caret scrolled outside visible viewport of textarea
    if (relY + caretH < padTop - 4 || relY > taRect.height - padBottom + 6) {
        hideCaret();
        return;
    }

    const clampedRelX = Math.max(padLeft - 1, Math.min(relX, taRect.width - padRight - 2));
    const { refLeft, refTop } = applyLukerSafeCaretPosition(_caretEl);
    const absX = snapDevicePx(taRect.left - refLeft + clampedRelX);
    const absY = snapDevicePx(taRect.top - refTop + relY);

    const moved = !_isVisible || absX !== _lastX || absY !== _lastY;
    const shouldTeleport = !_isVisible || instantJump;

    if (shouldTeleport) {
        _caretEl.style.transition = 'none';
        _caretEl.style.transform = `translate3d(${absX}px, ${absY}px, 0)`;
        _caretEl.style.height = `${caretH}px`;
        requestAnimationFrame(() => {
            if (_caretEl && _caretEl.isConnected) {
                _caretEl.style.transition = '';
            }
        });
    } else {
        if (moved) {
            _caretEl.style.transform = `translate3d(${absX}px, ${absY}px, 0)`;
        }
        if (caretH !== _lastH) {
            _caretEl.style.height = `${caretH}px`;
        }
    }

    _lastX = absX;
    _lastY = absY;
    _lastH = caretH;
    _isVisible = true;

    _caretEl.setAttribute('data-visible', '1');
    ae.setAttribute(TA_ATTR, '1');

    if (isTyping || (moved && !shouldTeleport)) {
        _caretEl.setAttribute('data-typing', '1');
        if (_typingTimer) clearTimeout(_typingTimer);
        _typingTimer = setTimeout(() => {
            _typingTimer = null;
            if (_caretEl && _caretEl.isConnected) {
                _caretEl.removeAttribute('data-typing');
            }
        }, isTyping ? 420 : 220);
    }
}

function scheduleSync(isTyping = false, instantJump = false) {
    if (!_active) return;
    if (!_isVisible && (instantJump || isTyping)) {
        measureAndRender(isTyping, true);
        return;
    }
    _pendingTyping = _pendingTyping || isTyping;
    _pendingJump = _pendingJump || instantJump;
    if (_rafId) return;
    _rafId = requestAnimationFrame(() => {
        _rafId = 0;
        const t = _pendingTyping;
        const j = _pendingJump;
        _pendingTyping = false;
        _pendingJump = false;
        measureAndRender(t, j);
    });
}

function bindListener(target, type, fn, opts) {
    if (!target) return;
    target.addEventListener(type, fn, opts);
    _listeners.push({ target, type, fn, opts });
}

function clearListeners() {
    for (const { target, type, fn, opts } of _listeners) {
        try { target.removeEventListener(type, fn, opts); } catch {}
    }
    _listeners = [];
}

export function activateSmoothCaret() {
    if (_active) {
        scheduleSync(false, true);
        return;
    }
    _active = true;
    ensureNodes();

    const onTyping = (ev) => {
        if (isSupportedTextarea(ev.target)) scheduleSync(true, false);
    };
    const onMove = (ev) => {
        if (isSupportedTextarea(ev.target) || isSupportedTextarea(document.activeElement)) {
            scheduleSync(false, false);
        }
    };
    const onFocusIn = (ev) => {
        if (isSupportedTextarea(ev.target)) scheduleSync(false, true);
    };
    const onFocusOut = () => {
        setTimeout(() => {
            if (!isSupportedTextarea(document.activeElement)) {
                hideCaret();
                _activeTa = null;
            }
        }, 16);
    };
    const onScrollOrResize = () => {
        if (isSupportedTextarea(document.activeElement)) scheduleSync(false, true);
    };

    bindListener(document, 'focusin', onFocusIn, true);
    bindListener(document, 'focusout', onFocusOut, true);
    bindListener(document, 'input', onTyping, true);
    bindListener(document, 'compositionstart', onTyping, true);
    bindListener(document, 'compositionupdate', onTyping, true);
    bindListener(document, 'compositionend', onTyping, true);
    bindListener(document, 'keydown', onMove, true);
    bindListener(document, 'keyup', onMove, true);
    bindListener(document, 'click', onMove, true);
    bindListener(document, 'pointerup', onMove, true);
    bindListener(document, 'selectionchange', onMove, false);
    bindListener(document, 'scroll', onScrollOrResize, { capture: true, passive: true });
    bindListener(window, 'resize', onScrollOrResize, { passive: true });
    if (window.visualViewport) {
        bindListener(window.visualViewport, 'resize', onScrollOrResize, { passive: true });
        bindListener(window.visualViewport, 'scroll', onScrollOrResize, { passive: true });
    }

    if (isSupportedTextarea(document.activeElement)) {
        scheduleSync(false, true);
    }
    log(MODULE, 'Obsidian Prism smooth caret engine activated');
}

export function deactivateSmoothCaret() {
    if (!_active && !_caretEl && !_mirrorEl) return;
    _active = false;
    if (_rafId) {
        cancelAnimationFrame(_rafId);
        _rafId = 0;
    }
    if (_typingTimer) {
        clearTimeout(_typingTimer);
        _typingTimer = null;
    }
    clearListeners();
    hideCaret();
    _activeTa = null;
    _caretEl?.remove();
    _mirrorEl?.remove();
    _caretEl = null;
    _mirrorEl = null;
    document.querySelectorAll(`[${TA_ATTR}]`).forEach(el => el.removeAttribute(TA_ATTR));
    log(MODULE, 'Smooth caret engine deactivated');
}
