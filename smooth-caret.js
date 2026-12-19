/**
 * @file mobilyze-lite-moonlit/smooth-caret.js
 * @description Obsidian Prism-inspired GPU-composited smooth gliding typing caret engine (v1.5.5)
 *              for #send_textarea and .edit_textarea on mobile Luker & desktop SillyTavern.
 *              Uses a pure content-box zero-<span> single-TextNode mirror + Range.getClientRects()
 *              + subpixel net-width & soft-wrap line-count self-calibration + strict vScale guard
 *              + soft-wrap boundary affinity + IME settle pass & #send_form ResizeObserver.
 */

'use strict';

import { log } from './logger.js';

const MODULE         = 'smooth-caret';
const CARET_ID       = 'mlm-smooth-caret';
const MIRROR_ID      = 'mlm-caret-mirror';
const TA_ATTR        = 'data-mlm-smooth-caret';
const MULTILINE_ATTR = 'data-mlm-multiline';

const MIRROR_TEXT_PROP_PAIRS = [
    ['font-family', 'fontFamily'],
    ['font-size', 'fontSize'],
    ['font-weight', 'fontWeight'],
    ['font-style', 'fontStyle'],
    ['font-variant', 'fontVariant'],
    ['font-variant-ligatures', 'fontVariantLigatures'],
    ['font-kerning', 'fontKerning'],
    ['font-feature-settings', 'fontFeatureSettings'],
    ['font-variation-settings', 'fontVariationSettings'],
    ['font-optical-sizing', 'fontOpticalSizing'],
    ['letter-spacing', 'letterSpacing'],
    ['word-spacing', 'wordSpacing'],
    ['line-height', 'lineHeight'],
    ['text-transform', 'textTransform'],
    ['text-indent', 'textIndent'],
    ['text-align', 'textAlign'],
    ['tab-size', 'tabSize'],
    ['word-break', 'wordBreak'],
    ['overflow-wrap', 'overflowWrap'],
    ['line-break', 'lineBreak'],
    ['hyphens', 'hyphens'],
    ['text-autospace', 'textAutospace'],
    ['text-spacing-trim', 'textSpacingTrim'],
    ['-webkit-text-size-adjust', 'webkitTextSizeAdjust'],
    ['direction', 'direction'],
    ['unicode-bidi', 'unicodeBidi'],
];

const WRAP_SHRINK_DELTAS = [-0.5, -1.0, -1.75, -2.5, -3.5];
const WRAP_EXPAND_DELTAS = [0.5, 1.0, 1.75, 2.5, 3.5];

let _active               = false;
let _rafId                = 0;
let _followUpRafId        = 0;
let _typingTimer          = null;
let _imeSettleTimer       = null;
let _pendingTyping        = false;
let _pendingJump          = false;
let _preferWrapDownstream = false;
let _lastPointerClientX   = NaN;
let _lastPointerClientY   = NaN;
let _lastPointerAt        = 0;
let _activeTa             = null;
let _activeTaScrollFn     = null;
let _activeTaRO           = null;
let _caretEl              = null;
let _mirrorEl             = null;
let _mirrorTextNode       = null;
let _lastX                = NaN;
let _lastY                = NaN;
let _lastH                = NaN;
let _lastScrollH          = -1;
let _lastScrollTop        = -1;
let _isVisible            = false;
let _listeners            = [];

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
        // Keep structural reset only; typography/wrap properties are synchronized via setProperty(..., 'important')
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
        const formHost = ta.closest?.('#send_form') || ta.parentElement;
        if (formHost && formHost !== ta) {
            try { _activeTaRO.observe(formHost); } catch {}
        }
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
 * Pure soft-wrap width calibrator for eliminating subpixel (<=0.5px) wrap-line divergence
 * between real <textarea> and offscreen mirror <div>. Exported for Node regression tests.
 */
export function calibrateMirrorContentWidth({
    fullVal = '',
    baseContentW,
    taContentH,
    mirrorH,
    lineBoxH,
    scrollHeight,
    clientHeight,
    measureAtWidth,
}) {
    const startW = Math.max(1, Number(baseContentW) || 1);
    const startH = Number(mirrorH) || lineBoxH;
    const result = { contentW: startW, mirrorH: startH, calibrated: false, probes: 0 };

    if (!fullVal || !fullVal.trim() || typeof measureAtWidth !== 'function' || !(lineBoxH > 0)) {
        return result;
    }

    // Invariant: taContentH = scrollHeight - padTop - padBottom is ALWAYS >= true rendered text height
    // (including under Luker's field-sizing: content where scrollHeight === clientHeight for lines 1..18).
    let deltas = null;
    if (startH - taContentH >= lineBoxH * 0.55) {
        // Mirror wrapped at least 1 extra line beyond textarea's scrollHeight net height -> expand mirror width
        deltas = WRAP_EXPAND_DELTAS;
    } else if (taContentH - startH >= lineBoxH * 0.55 && taContentH > lineBoxH * 1.68) {
        // Textarea has at least 2 real lines (excluding 1-line min-height slack) and wrapped more lines than mirror -> shrink mirror width
        deltas = WRAP_SHRINK_DELTAS;
    }
    if (!deltas) return result;

    const initDiff = Math.abs(taContentH - startH);
    let bestW = startW;
    let bestH = startH;
    let bestDiff = initDiff;
    let lastAppliedW = startW;

    for (const delta of deltas) {
        const candW = Math.max(1, +(startW + delta).toFixed(2));
        lastAppliedW = candW;
        const candH = measureAtWidth(candW);
        result.probes++;
        if (!Number.isFinite(candH) || candH <= 0) continue;
        const candDiff = Math.abs(taContentH - candH);
        if (candDiff < bestDiff - 0.25) {
            bestW = candW;
            bestH = candH;
            bestDiff = candDiff;
            result.calibrated = true;
            if (bestDiff < lineBoxH * 0.35) break;
        }
    }

    if (lastAppliedW !== bestW) {
        measureAtWidth(bestW);
    }
    result.contentW = bestW;
    result.mirrorH = bestH;
    return result;
}

/**
 * Pure multiline status predicate preventing align-content: safe center lag during single->double line wrap.
 */
export function computeIsMultiLine({ fullVal, mirrorH, lineBoxH, scrollHeight, padTop, padBottom }) {
    const taContentH = scrollHeight - padTop - padBottom;
    return Boolean(
        String(fullVal || '').includes('\n')
        || mirrorH > lineBoxH * 1.45
        || taContentH > lineBoxH * 1.55
    );
}

/**
 * Pure geometry solver over a single continuous TextNode mirror + Range.getClientRects()
 * with strict line-count-matched vScale guard and soft-wrap boundary affinity. Exported for Node regression tests.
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
    preferNextLine = false,
    isTyping = false,
    pointerContentPos = null,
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
            const isSoftWrapBoundary = Boolean(nextRect && (nextRect.top - prevRect.top) > lineBoxH * 0.45);
            const prevIsWhitespace = /\s/.test(fullVal[safeSel - 1]);

            if (isSoftWrapBoundary) {
                const nextLeftRel = nextRect.left - mirrorRect.left;
                const nextTopRel = nextRect.top - mirrorRect.top;
                const nextH = nextRect.height > 1 ? nextRect.height : lineBoxH;

                if (prevIsWhitespace) {
                    // Always place caret at the start of the wrapped next line after trailing whitespace
                    // (fixes floating caret in trailing slack when a long English word wraps onto line 2)
                    rawX = nextLeftRel;
                    rawLineTop = nextTopRel;
                    rawLineH = nextH;
                } else {
                    let chooseNextLine = Boolean(preferNextLine);
                    if (!isTyping && pointerContentPos && Number.isFinite(pointerContentPos.y)) {
                        const prevMidY = prevTopRel + ((prevRect.height > 1 ? prevRect.height : lineBoxH) * 0.5);
                        const nextMidY = nextTopRel + (nextH * 0.5);
                        chooseNextLine = Math.abs(pointerContentPos.y - nextMidY) < Math.abs(pointerContentPos.y - prevMidY);
                    } else if (isTyping && prevRightRel >= contentW - 1.5) {
                        // Just-typed character filled the line edge completely -> advance smoothly onto next line
                        chooseNextLine = true;
                    }

                    if (chooseNextLine) {
                        rawX = nextLeftRel;
                        rawLineTop = nextTopRel;
                        rawLineH = nextH;
                    } else {
                        rawX = prevRightRel;
                        rawLineTop = prevTopRel;
                        rawLineH = prevRect.height > 1 ? prevRect.height : lineBoxH;
                    }
                }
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

    // Strictly guarded vertical self-calibration: only apply tiny subpixel ratio [0.96, 1.04]
    // when rounded line counts agree and textarea content height is not shorter than mirrorH - 2.
    let vScale = 1;
    if (isMultiLine && mirrorH > lineBoxH * 1.35 && (isSendTextarea || scrollHeight > clientHeight + 2)) {
        const taContentH = scrollHeight - padTop - padBottom;
        const ratio = taContentH / mirrorH;
        const taLines = Math.round(taContentH / lineBoxH);
        const mirrorLines = Math.round(mirrorH / lineBoxH);
        if (
            taLines === mirrorLines
            && Number.isFinite(ratio)
            && ratio >= 0.96
            && ratio <= 1.04
            && taContentH >= mirrorH - 2
        ) {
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
        _preferWrapDownstream = false;
        _lastPointerAt = 0;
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

    // Subpixel net content width (replaces integer ae.clientWidth which can drift by ±0.5px at dpr=3.25)
    const hideScrollbar = Boolean(document.body?.classList?.contains('mlm-hide-scrollbar'));
    const scrollbarW = (cs.overflowY === 'hidden' || ae.scrollHeight <= ae.clientHeight + 1 || hideScrollbar)
        ? 0
        : Math.max(0, Math.round(ae.offsetWidth - ae.clientWidth - borderLeft - borderRight));
    const baseContentW = Math.max(1, taRect.width - borderLeft - borderRight - padLeft - padRight - scrollbarW);

    const ms = _mirrorEl.style;
    for (const [kebab, camel] of MIRROR_TEXT_PROP_PAIRS) {
        const val = cs.getPropertyValue?.(kebab) || cs[camel];
        if (val !== undefined && val !== '') {
            ms.setProperty(kebab, String(val), 'important');
        }
    }
    const targetLang = ae.lang || document.documentElement?.lang || '';
    if (_mirrorEl.lang !== targetLang) {
        _mirrorEl.lang = targetLang;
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
    ms.setProperty('width', `${baseContentW}px`, 'important');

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

    let mirrorRect = _mirrorEl.getBoundingClientRect();
    let mirrorH = _mirrorEl.offsetHeight || mirrorRect.height || lineBoxH;
    const taContentH = ae.scrollHeight - padTop - padBottom;

    const measureMirrorAtWidth = (w) => {
        ms.setProperty('width', `${w}px`, 'important');
        const r = _mirrorEl.getBoundingClientRect();
        return _mirrorEl.offsetHeight || r.height || lineBoxH;
    };

    // Self-calibrate contentW if textarea and mirror diverge by >= 1 soft-wrapped visual line
    let cal = calibrateMirrorContentWidth({
        fullVal,
        baseContentW,
        taContentH,
        mirrorH,
        lineBoxH,
        scrollHeight: ae.scrollHeight,
        clientHeight: ae.clientHeight,
        measureAtWidth: measureMirrorAtWidth,
    });
    let contentW = cal.contentW;
    if (cal.probes > 0) {
        mirrorRect = _mirrorEl.getBoundingClientRect();
        mirrorH = _mirrorEl.offsetHeight || mirrorRect.height || cal.mirrorH || lineBoxH;
    }

    // Toggle data-mlm-multiline="1" cleanly without single->double line state lag
    const isMultiLine = computeIsMultiLine({
        fullVal,
        mirrorH,
        lineBoxH,
        scrollHeight: ae.scrollHeight,
        padTop,
        padBottom,
    });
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

        // Re-verify width & soft-wrap calibration after align-content/layout transition (0 probes if already matched)
        const scrollbarW2 = (cs.overflowY === 'hidden' || ae.scrollHeight <= ae.clientHeight + 1 || hideScrollbar)
            ? 0
            : Math.max(0, Math.round(ae.offsetWidth - ae.clientWidth - borderLeft - borderRight));
        const baseContentW2 = Math.max(1, taRect.width - borderLeft - borderRight - padLeft - padRight - scrollbarW2);
        if (Math.abs(baseContentW2 - contentW) >= 0.25) {
            ms.setProperty('width', `${baseContentW2}px`, 'important');
            mirrorRect = _mirrorEl.getBoundingClientRect();
            mirrorH = _mirrorEl.offsetHeight || mirrorRect.height || lineBoxH;
            contentW = baseContentW2;
        }
        const cal2 = calibrateMirrorContentWidth({
            fullVal,
            baseContentW: baseContentW2,
            taContentH: ae.scrollHeight - padTop - padBottom,
            mirrorH,
            lineBoxH,
            scrollHeight: ae.scrollHeight,
            clientHeight: ae.clientHeight,
            measureAtWidth: measureMirrorAtWidth,
        });
        contentW = cal2.contentW;
        if (cal2.probes > 0) {
            mirrorRect = _mirrorEl.getBoundingClientRect();
            mirrorH = _mirrorEl.offsetHeight || mirrorRect.height || cal2.mirrorH || lineBoxH;
        }
    }

    const recentPointer = !isTyping && _lastPointerAt > 0 && (Date.now() - _lastPointerAt) < 260
        && Number.isFinite(_lastPointerClientX) && Number.isFinite(_lastPointerClientY);
    const pointerContentPos = recentPointer
        ? {
            x: _lastPointerClientX - taRect.left - borderLeft - padLeft + ae.scrollLeft,
            y: _lastPointerClientY - taRect.top - borderTop - padTop + ae.scrollTop,
        }
        : null;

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
        preferNextLine: _preferWrapDownstream,
        isTyping,
        pointerContentPos,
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
        _preferWrapDownstream = false;
        _lastPointerAt = 0;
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
    const onComposition = (ev) => {
        onTyping(ev);
        const target = ev.target;
        if (!isSupportedTextarea(target)) return;
        if (ev.type === 'compositionupdate' || ev.type === 'compositionend') {
            if (_imeSettleTimer) clearTimeout(_imeSettleTimer);
            _imeSettleTimer = setTimeout(() => {
                _imeSettleTimer = null;
                if (_active && document.activeElement === target) {
                    scheduleSync(false, true);
                }
            }, 32);
        }
    };
    const onKeyMove = (ev) => {
        if (!isSupportedTextarea(ev.target) && !isSupportedTextarea(document.activeElement)) return;
        _lastPointerAt = 0;
        if (ev.type === 'keydown') {
            if (ev.key === 'Home' || ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') {
                _preferWrapDownstream = true;
            } else if (ev.key === 'End' || ev.key === 'ArrowRight') {
                _preferWrapDownstream = false;
            } else if (ev.key === 'ArrowUp') {
                const ta = isSupportedTextarea(ev.target) ? ev.target : document.activeElement;
                const taLeft = ta ? ta.getBoundingClientRect().left : 0;
                _preferWrapDownstream = Number.isFinite(_lastX) && (_lastX - taLeft) < 28;
            }
        }
        scheduleSync(false, false);
    };
    const onPointerMove = (ev) => {
        if (!isSupportedTextarea(ev.target) && !isSupportedTextarea(document.activeElement)) return;
        if (Number.isFinite(ev.clientX) && Number.isFinite(ev.clientY)) {
            _lastPointerClientX = ev.clientX;
            _lastPointerClientY = ev.clientY;
            _lastPointerAt = Date.now();
        }
        scheduleSync(false, false);
    };
    const onSelectionChange = () => {
        if (isSupportedTextarea(document.activeElement)) {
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
                _preferWrapDownstream = false;
                _lastPointerAt = 0;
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
    bindListener(document, 'compositionstart', onComposition, false);
    bindListener(document, 'compositionupdate', onComposition, false);
    bindListener(document, 'compositionend', onComposition, false);
    bindListener(document, 'keydown', onKeyMove, true);
    bindListener(document, 'keyup', onKeyMove, true);
    bindListener(document, 'pointerdown', onPointerMove, true);
    bindListener(document, 'click', onPointerMove, true);
    bindListener(document, 'pointerup', onPointerMove, true);
    bindListener(document, 'selectionchange', onSelectionChange, false);
    bindListener(document, 'scroll', onScrollOrResize, { capture: true, passive: true });
    bindListener(window, 'resize', onScrollOrResize, { passive: true });
    if (window.visualViewport) {
        bindListener(window.visualViewport, 'resize', onScrollOrResize, { passive: true });
        bindListener(window.visualViewport, 'scroll', onScrollOrResize, { passive: true });
    }

    if (isSupportedTextarea(document.activeElement)) {
        scheduleSync(false, true);
    }
    log(MODULE, 'Obsidian Prism smooth caret engine v1.5.5 activated');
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
    if (_imeSettleTimer) {
        clearTimeout(_imeSettleTimer);
        _imeSettleTimer = null;
    }
    clearListeners();
    detachActiveTextareaObservers();
    hideCaret();
    _activeTa = null;
    _lastScrollH = -1;
    _lastScrollTop = -1;
    _preferWrapDownstream = false;
    _lastPointerAt = 0;
    _caretEl?.remove();
    _mirrorEl?.remove();
    _caretEl = null;
    _mirrorEl = null;
    _mirrorTextNode = null;
    document.querySelectorAll(`[${TA_ATTR}]`).forEach(el => el.removeAttribute(TA_ATTR));
    document.querySelectorAll(`[${MULTILINE_ATTR}]`).forEach(el => el.removeAttribute(MULTILINE_ATTR));
    log(MODULE, 'Smooth caret engine deactivated');
}
