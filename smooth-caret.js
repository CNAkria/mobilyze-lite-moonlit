/**
 * @file mobilyze-lite-moonlit/smooth-caret.js
 * @description Obsidian Prism-inspired GPU-composited smooth gliding typing caret engine (v1.5.4)
 *              for #send_textarea and .edit_textarea on mobile Luker & desktop SillyTavern.
 *              Uses a pure content-box zero-<span> single-TextNode mirror + Range.getClientRects()
 *              + ae.scrollHeight vertical self-calibration + bubble-phase post-autosize timing.
 */

'use strict';

import { log } from './logger.js';

const MODULE         = 'smooth-caret';
const CARET_ID       = 'mlm-smooth-caret';
const MIRROR_ID      = 'mlm-caret-mirror';
const TA_ATTR        = 'data-mlm-smooth-caret';
const MULTILINE_ATTR = 'data-mlm-multiline';

const MIRROR_TEXT_PROPS = [
    'fontFamily',
    'fontSize',
    'fontWeight',
    'fontStyle',
    'fontVariant',
    'fontKerning',
    'fontFeatureSettings',
    'fontVariationSettings',
    'letterSpacing',
    'wordSpacing',
    'lineHeight',
    'textTransform',
    'textIndent',
    'textAlign',
    'tabSize',
    'wordBreak',
    'overflowWrap',
    'textAutospace',
    'textSpacingTrim',
    'webkitTextSizeAdjust',
];

let _active          = false;
let _rafId           = 0;
let _followUpRafId   = 0;
let _typingTimer     = null;
let _pendingTyping   = false;
let _pendingJump     = false;
let _activeTa        = null;
let _activeTaScrollFn = null;
let _activeTaRO      = null;
let _caretEl         = null;
let _mirrorEl        = null;
let _mirrorTextNode  = null;
let _lastX           = NaN;
let _lastY           = NaN;
let _lastH           = NaN;
let _lastScrollH     = -1;
let _lastScrollTop   = -1;
let _isVisible       = false;
let _listeners       = [];

function snapDevicePx(val) {
    const dpr = Math.min(4, Math.max(1, Number(globalThis.window?.devicePixelRatio) || 1));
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
        _mirrorEl.style.cssText = [
            'position:fixed',
            'top:-9999px',
            'left:-9999px',
            'visibility:hidden',
            'pointer-events:none',
            'box-sizing:content-box !important',
            'padding:0 !important',
            'border:0 !important',
            'margin:0 !important',
            'min-height:0 !important',
            'height:auto !important',
            'align-content:normal !important',
            'overflow:hidden !important',
            'white-space:pre-wrap !important',
            'overflow-wrap:break-word !important',
        ].join(';') + ';';
        _mirrorTextNode = document.createTextNode('');
        _mirrorEl.appendChild(_mirrorTextNode);
        document.body.appendChild(_mirrorEl);
    } else if (!_mirrorTextNode || _mirrorTextNode.parentNode !== _mirrorEl || _mirrorEl.childNodes.length !== 1) {
        _mirrorEl.textContent = '';
        _mirrorTextNode = document.createTextNode('');
        _mirrorEl.appendChild(_mirrorTextNode);
    }
    return true;
}

function detachActiveTextareaObservers() {
    if (_activeTa && _activeTaScrollFn) {
        try { _activeTa.removeEventListener('scroll', _activeTaScrollFn); } catch {}
    }
    _activeTaScrollFn = null;
    if (_activeTaRO) {
        try { _activeTaRO.disconnect(); } catch {}
        _activeTaRO = null;
    }
}

function attachActiveTextareaObservers(ta) {
    detachActiveTextareaObservers();
    if (!ta) return;
    _activeTaScrollFn = () => {
        if (_active && _activeTa === ta) {
            scheduleSync(false, true);
        }
    };
    ta.addEventListener('scroll', _activeTaScrollFn, { passive: true });
    if (typeof ResizeObserver !== 'undefined') {
        _activeTaRO = new ResizeObserver(() => {
            if (_active && _activeTa === ta) {
                scheduleSync(false, true);
            }
        });
        try { _activeTaRO.observe(ta); } catch {}
    }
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

function getPrevCharStart(str, idx) {
    if (idx <= 0) return 0;
    const code = str.charCodeAt(idx - 1);
    if (code >= 0xDC00 && code <= 0xDFFF && idx >= 2) {
        return idx - 2;
    }
    return idx - 1;
}

function getNextCharEnd(str, idx) {
    if (idx >= str.length) return str.length;
    const code = str.charCodeAt(idx);
    if (code >= 0xD800 && code <= 0xDBFF && idx + 2 <= str.length) {
        return idx + 2;
    }
    return idx + 1;
}

function measureCharRects(textNode, start, end, doc = document) {
    if (!textNode || start < 0 || end <= start || end > textNode.nodeValue.length) return [];
    try {
        const range = doc.createRange();
        range.setStart(textNode, start);
        range.setEnd(textNode, end);
        const list = range.getClientRects ? Array.from(range.getClientRects()) : [];
        const valid = list.filter((r) => r && (r.height > 0 || r.width > 0));
        if (valid.length) return valid;
        const br = range.getBoundingClientRect ? range.getBoundingClientRect() : null;
        if (br && (br.height > 0 || br.width > 0)) return [br];
    } catch {}
    return [];
}

/**
 * Pure geometry solver over a single continuous TextNode mirror + Range.getClientRects()
 * with ae.scrollHeight vertical scale self-calibration. Exported for Node regression tests.
 */
export function computeCaretGeometry({
    fullVal,
    mirrorText,
    selEnd,
    isMultiLine,
    isSendTextarea,
    contentW,
    lineBoxH,
    caretH,
    mirrorRect,
    mirrorH,
    taRect,
    scrollLeft,
    scrollTop,
    scrollHeight,
    clientHeight,
    borderLeft,
    borderRight = 0,
    borderTop,
    borderBottom,
    padLeft,
    padRight,
    padTop,
    padBottom,
    measureSpan,
}) {
    const safeSel = Math.max(0, Math.min(fullVal.length, selEnd));
    let rawX = 0;
    let rawLineTop = 0;
    let rawLineH = lineBoxH;

    const getFirstRect = (s, e) => {
        const rs = measureSpan(s, e);
        return rs.length ? rs[0] : null;
    };
    const getLastRect = (s, e) => {
        const rs = measureSpan(s, e);
        return rs.length ? rs[rs.length - 1] : null;
    };

    if (fullVal.length === 0) {
        const r0 = mirrorText.length > 0 ? getFirstRect(0, 1) : null;
        rawX = r0 ? (r0.left - mirrorRect.left) : 0;
        rawLineTop = r0 ? (r0.top - mirrorRect.top) : 0;
        rawLineH = (r0 && r0.height > 1) ? r0.height : lineBoxH;
    } else if (safeSel === 0) {
        if (mirrorText[0] !== '\n') {
            const r0 = getFirstRect(0, getNextCharEnd(mirrorText, 0));
            if (r0) {
                rawX = r0.left - mirrorRect.left;
                rawLineTop = r0.top - mirrorRect.top;
                rawLineH = r0.height > 1 ? r0.height : lineBoxH;
            }
        }
    } else if (fullVal[safeSel - 1] === '\n') {
        // Caret sits right after a hard newline
        if (safeSel < mirrorText.length && mirrorText[safeSel] !== '\n') {
            // Non-empty line OR trailing empty line (mirrorText[safeSel] === '\u200b')
            const rNext = getFirstRect(safeSel, getNextCharEnd(mirrorText, safeSel));
            if (rNext) {
                rawX = rNext.left - mirrorRect.left;
                rawLineTop = rNext.top - mirrorRect.top;
                rawLineH = rNext.height > 1 ? rNext.height : lineBoxH;
            } else {
                const linesBefore = fullVal.slice(0, safeSel).split('\n').length - 1;
                rawX = 0;
                rawLineTop = linesBefore * lineBoxH;
            }
        } else {
            // Caret sits on an empty line in the middle: ...\n|\n... (zero extra chars injected!)
            let backNl = 0;
            let p = safeSel - 1;
            while (p >= 0 && fullVal[p] === '\n') {
                backNl++;
                p--;
            }
            let fwdNl = 0;
            let q = safeSel;
            while (q < mirrorText.length && mirrorText[q] === '\n') {
                fwdNl++;
                q++;
            }

            const prevRect = p >= 0 ? getLastRect(getPrevCharStart(fullVal, p + 1), p + 1) : null;
            const nextRect = q < mirrorText.length ? getFirstRect(q, getNextCharEnd(mirrorText, q)) : null;

            rawX = 0;
            if (prevRect && nextRect) {
                const prevTop = prevRect.top - mirrorRect.top;
                const nextTop = nextRect.top - mirrorRect.top;
                const step = (nextTop - prevTop) / (backNl + fwdNl);
                rawLineTop = prevTop + backNl * (Number.isFinite(step) && step > 0 ? step : lineBoxH);
                rawLineH = prevRect.height > 1 ? prevRect.height : lineBoxH;
            } else if (prevRect) {
                rawLineTop = (prevRect.top - mirrorRect.top) + backNl * lineBoxH;
                rawLineH = prevRect.height > 1 ? prevRect.height : lineBoxH;
            } else if (nextRect) {
                rawLineTop = Math.max(0, (nextRect.top - mirrorRect.top) - fwdNl * lineBoxH);
                rawLineH = nextRect.height > 1 ? nextRect.height : lineBoxH;
            } else {
                rawLineTop = backNl * lineBoxH;
            }
        }
    } else {
        // Caret follows a regular (non-newline) character
        const prevStart = getPrevCharStart(fullVal, safeSel);
        const prevRect = getLastRect(prevStart, safeSel);
        const hasNextSamePara = safeSel < fullVal.length && fullVal[safeSel] !== '\n';
        const nextRect = hasNextSamePara ? getFirstRect(safeSel, getNextCharEnd(fullVal, safeSel)) : null;

        if (prevRect) {
            const prevRightRel = prevRect.right - mirrorRect.left;
            const prevTopRel = prevRect.top - mirrorRect.top;
            const wrappedAfterWhitespace =
                nextRect &&
                /\s/.test(fullVal[safeSel - 1]) &&
                (nextRect.top - prevRect.top) > lineBoxH * 0.45 &&
                (prevRect.width < 0.5 || prevRightRel >= contentW - 1);

            if (wrappedAfterWhitespace) {
                rawX = nextRect.left - mirrorRect.left;
                rawLineTop = nextRect.top - mirrorRect.top;
                rawLineH = nextRect.height > 1 ? nextRect.height : lineBoxH;
            } else {
                rawX = prevRightRel;
                rawLineTop = prevTopRel;
                rawLineH = prevRect.height > 1 ? prevRect.height : lineBoxH;
            }
        } else if (nextRect) {
            rawX = nextRect.left - mirrorRect.left;
            rawLineTop = nextRect.top - mirrorRect.top;
            rawLineH = nextRect.height > 1 ? nextRect.height : lineBoxH;
        }
    }

    // Self-calibrate vertical offset against real textarea scrollHeight both during
    // multi-line auto-grow (before scrollbar appears on #send_textarea) and during overflow scroll
    let vScale = 1;
    if (isMultiLine && mirrorH > lineBoxH * 1.35 && (isSendTextarea || scrollHeight > clientHeight + 2)) {
        const taContentH = scrollHeight - padTop - padBottom;
        const ratio = taContentH / mirrorH;
        if (Number.isFinite(ratio) && ratio >= 0.88 && ratio <= 1.14) {
            vScale = ratio;
            rawLineTop = rawLineTop * vScale;
            rawLineH = rawLineH * vScale;
        }
    }

    const relX = borderLeft + padLeft + rawX - scrollLeft;
    let relY;
    if (isSendTextarea && !isMultiLine && scrollTop === 0) {
        const contentTop = borderTop + padTop;
        const contentH = Math.max(caretH, taRect.height - borderTop - borderBottom - padTop - padBottom);
        relY = contentTop + (contentH - caretH) / 2;
    } else {
        relY = borderTop + padTop + rawLineTop + (rawLineH - caretH) * 0.5 - scrollTop;
    }

    const clampedRelX = Math.max(borderLeft + padLeft - 1, Math.min(relX, taRect.width - borderRight - padRight - 2));
    return {
        rawX,
        rawLineTop,
        rawLineH,
        vScale,
        relX,
        clampedRelX,
        relY,
    };
}

function measureAndRender(isTyping, instantJump) {
    if (!_active || !ensureNodes()) {
        hideCaret();
        return;
    }

    const ae = document.activeElement;
    if (!isSupportedTextarea(ae)) {
        hideCaret();
        detachActiveTextareaObservers();
        _activeTa = null;
        _lastScrollH = -1;
        _lastScrollTop = -1;
        return;
    }

    if (_activeTa !== ae) {
        if (_activeTa) _activeTa.removeAttribute(TA_ATTR);
        _activeTa = ae;
        attachActiveTextareaObservers(ae);
        _lastScrollH = ae.scrollHeight;
        _lastScrollTop = ae.scrollTop;
        instantJump = true;
    }

    const selStart = Number(ae.selectionStart);
    const selEnd = Number(ae.selectionEnd);
    if (!Number.isFinite(selStart) || !Number.isFinite(selEnd) || selStart !== selEnd) {
        hideCaret();
        return;
    }

    let cs = globalThis.getComputedStyle(ae);
    if (cs.display === 'none' || cs.visibility === 'hidden') {
        hideCaret();
        return;
    }

    let taRect = ae.getBoundingClientRect();
    if (taRect.width <= 4 || taRect.height <= 4) {
        hideCaret();
        return;
    }

    let borderLeft   = parseFloat(cs.borderLeftWidth) || 0;
    let borderRight  = parseFloat(cs.borderRightWidth) || 0;
    let borderTop    = parseFloat(cs.borderTopWidth) || 0;
    let borderBottom = parseFloat(cs.borderBottomWidth) || 0;
    let padLeft      = parseFloat(cs.paddingLeft) || 0;
    let padRight     = parseFloat(cs.paddingRight) || 0;
    let padTop       = parseFloat(cs.paddingTop) || 0;
    let padBottom    = parseFloat(cs.paddingBottom) || 0;

    // Pure content-box offscreen typography mirror: exact net text wrap width (immune to border/scrollbar)
    const contentW = Math.max(1, ae.clientWidth - padLeft - padRight);
    const ms = _mirrorEl.style;
    for (const prop of MIRROR_TEXT_PROPS) {
        if (cs[prop] !== undefined) ms[prop] = cs[prop];
    }
    ms.setProperty('box-sizing', 'content-box', 'important');
    ms.setProperty('padding', '0', 'important');
    ms.setProperty('border', '0', 'important');
    ms.setProperty('margin', '0', 'important');
    ms.setProperty('min-height', '0', 'important');
    ms.setProperty('height', 'auto', 'important');
    ms.setProperty('align-content', 'normal', 'important');
    ms.setProperty('overflow', 'hidden', 'important');
    ms.setProperty('white-space', 'pre-wrap', 'important');
    ms.width = `${contentW}px`;

    // Single continuous TextNode (ZERO intermediate <span> elements!)
    const fullVal = ae.value;
    const needsTailZwsp = fullVal.length === 0 || fullVal.endsWith('\n');
    const mirrorText = needsTailZwsp ? `${fullVal}\u200b` : fullVal;
    if (_mirrorTextNode.nodeValue !== mirrorText) {
        _mirrorTextNode.nodeValue = mirrorText;
    }

    const fontSizePx = parseFloat(cs.fontSize) || 15;
    const rawLineH = parseFloat(cs.lineHeight);
    const lineBoxH = Number.isFinite(rawLineH) && rawLineH > 0 ? rawLineH : fontSizePx * 1.42;
    const caretH = Math.max(13, Math.min(24, snapDevicePx(fontSizePx * 1.08)));

    const mirrorRect = _mirrorEl.getBoundingClientRect();
    const mirrorH = _mirrorEl.offsetHeight || mirrorRect.height || lineBoxH;

    // Toggle data-mlm-multiline="1" so #send_textarea switches cleanly between safe center (1 line) and normal (2+ lines)
    const isMultiLine = fullVal.includes('\n') || mirrorH > lineBoxH * 1.45;
    const prevMulti = ae.getAttribute(MULTILINE_ATTR) === '1';
    if (isMultiLine !== prevMulti) {
        if (isMultiLine) ae.setAttribute(MULTILINE_ATTR, '1');
        else ae.removeAttribute(MULTILINE_ATTR);
        cs = globalThis.getComputedStyle(ae);
        taRect = ae.getBoundingClientRect();
        borderLeft   = parseFloat(cs.borderLeftWidth) || 0;
        borderRight  = parseFloat(cs.borderRightWidth) || 0;
        borderTop    = parseFloat(cs.borderTopWidth) || 0;
        borderBottom = parseFloat(cs.borderBottomWidth) || 0;
        padLeft      = parseFloat(cs.paddingLeft) || 0;
        padRight     = parseFloat(cs.paddingRight) || 0;
        padTop       = parseFloat(cs.paddingTop) || 0;
        padBottom    = parseFloat(cs.paddingBottom) || 0;
    }

    const geom = computeCaretGeometry({
        fullVal,
        mirrorText,
        selEnd,
        isMultiLine,
        isSendTextarea: ae.id === 'send_textarea',
        contentW,
        lineBoxH,
        caretH,
        mirrorRect,
        mirrorH,
        taRect,
        scrollLeft: ae.scrollLeft,
        scrollTop: ae.scrollTop,
        scrollHeight: ae.scrollHeight,
        clientHeight: ae.clientHeight,
        borderLeft,
        borderRight,
        borderTop,
        borderBottom,
        padLeft,
        padRight,
        padTop,
        padBottom,
        measureSpan: (s, e) => measureCharRects(_mirrorTextNode, s, e, document),
    });

    // Hide if caret scrolled outside visible viewport of textarea
    if (geom.relY + caretH < padTop - 4 || geom.relY > taRect.height - padBottom + 6) {
        hideCaret();
        return;
    }

    const { refLeft, refTop } = applyLukerSafeCaretPosition(_caretEl);
    const absX = snapDevicePx(taRect.left - refLeft + geom.clampedRelX);
    const absY = snapDevicePx(taRect.top - refTop + geom.relY);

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

    // If textarea auto-grew or scrolled during typing (line 3-4+ transition), schedule one follow-up rAF settle pass
    const scrollChanged = ae.scrollHeight !== _lastScrollH || ae.scrollTop !== _lastScrollTop;
    _lastScrollH = ae.scrollHeight;
    _lastScrollTop = ae.scrollTop;
    if (isTyping && scrollChanged && !_followUpRafId) {
        _followUpRafId = requestAnimationFrame(() => {
            _followUpRafId = 0;
            if (_active && document.activeElement === ae) {
                measureAndRender(false, true);
            }
        });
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
        const target = ev.target;
        if (!isSupportedTextarea(target)) return;
        const prevH = _lastScrollH;
        const prevTop = _lastScrollTop;
        scheduleSync(true, false);
        if (target.scrollHeight !== prevH || target.scrollTop !== prevTop) {
            if (_followUpRafId) cancelAnimationFrame(_followUpRafId);
            _followUpRafId = requestAnimationFrame(() => {
                _followUpRafId = 0;
                if (_active && document.activeElement === target) {
                    measureAndRender(false, true);
                }
            });
        }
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
                detachActiveTextareaObservers();
                _activeTa = null;
                _lastScrollH = -1;
                _lastScrollTop = -1;
            }
        }, 16);
    };
    const onScrollOrResize = () => {
        if (isSupportedTextarea(document.activeElement)) scheduleSync(false, true);
    };

    bindListener(document, 'focusin', onFocusIn, true);
    bindListener(document, 'focusout', onFocusOut, true);
    // Bubble phase (false) so SillyTavern's own input autosize / scrollTop adjustments settle first
    bindListener(document, 'input', onTyping, false);
    bindListener(document, 'compositionstart', onTyping, false);
    bindListener(document, 'compositionupdate', onTyping, false);
    bindListener(document, 'compositionend', onTyping, false);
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
    log(MODULE, 'Obsidian Prism smooth caret engine v1.5.4 activated');
}

export function deactivateSmoothCaret() {
    if (!_active && !_caretEl && !_mirrorEl) return;
    _active = false;
    if (_rafId) {
        cancelAnimationFrame(_rafId);
        _rafId = 0;
    }
    if (_followUpRafId) {
        cancelAnimationFrame(_followUpRafId);
        _followUpRafId = 0;
    }
    if (_typingTimer) {
        clearTimeout(_typingTimer);
        _typingTimer = null;
    }
    clearListeners();
    detachActiveTextareaObservers();
    hideCaret();
    _activeTa = null;
    _lastScrollH = -1;
    _lastScrollTop = -1;
    _caretEl?.remove();
    _mirrorEl?.remove();
    _caretEl = null;
    _mirrorEl = null;
    _mirrorTextNode = null;
    document.querySelectorAll(`[${TA_ATTR}]`).forEach(el => el.removeAttribute(TA_ATTR));
    document.querySelectorAll(`[${MULTILINE_ATTR}]`).forEach(el => el.removeAttribute(MULTILINE_ATTR));
    log(MODULE, 'Smooth caret engine deactivated');
}
