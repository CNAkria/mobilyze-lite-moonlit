/**
 * @file mobilyze-lite-moonlit/swipe-picker-fix.js
 * @description Fixes mobile / Android Luker WebView swipe-counter interaction so tapping or
 *              holding `.swipes-counter.swipe-picker-enabled` reliably opens SillyTavern's
 *              built-in Swipe Selection popup without conflicting with desktop click handlers,
 *              horizontal swipe gestures, or double-click-to-edit extensions.
 *
 * Root cause in SillyTavern core (`utils.js#addLongPressEvent` + `swipe-picker.js#initSwipePicker`):
 *   1. On mobile (`isMobile()`), ST omits `click` and binds `addLongPressEvent` with a 500ms
 *      timer cancelled by ANY `touchmove` (0px deadzone — high-DPI Android micro-jitter cancels it).
 *   2. `.swipes-counter` has `user-select: auto` and `event.preventDefault()` is called too late
 *      inside `setTimeout`, so Android WebView fires `touchcancel` / text selection before 500ms.
 *   3. `.swipes-counter` is only ~38x15px tall right at the right edge of `.mes`.
 */

'use strict';

import { log } from './logger.js';

const MODULE             = 'swipe-picker-fix';
const COUNTER_SELECTOR   = '.swipes-counter.swipe-picker-enabled:not([hidden])';
const MOVE_TOLERANCE_PX  = 16;
const LONG_PRESS_MS      = 420;
const TRIGGER_COOLDOWN   = 420;

let _active          = false;
let _lastTriggerAt   = 0;
let _touchState      = null;
let _longPressTimer  = null;

function clearLongPressTimer() {
    if (_longPressTimer !== null) {
        clearTimeout(_longPressTimer);
        _longPressTimer = null;
    }
}

function hasNativeSwipeCounterClick() {
    try {
        const docEvents = globalThis.jQuery?._data?.(document, 'events');
        const clickList = docEvents?.click;
        if (!Array.isArray(clickList)) return false;
        return clickList.some(h => String(h?.selector || '').includes('swipes-counter'));
    } catch {
        return false;
    }
}

function isSwipePickerPopupOpen() {
    return Boolean(document.querySelector('.popup .swipe_picker_div, dialog.popup .swipe_picker_div'));
}

export function triggerNativeSwipePicker(counterEl) {
    if (!(counterEl instanceof HTMLElement)) return false;
    if (!counterEl.isConnected || counterEl.hasAttribute('hidden')) return false;
    if (!counterEl.classList.contains('swipe-picker-enabled')) return false;

    const now = Date.now();
    if (now - _lastTriggerAt < TRIGGER_COOLDOWN) return false;
    if (isSwipePickerPopupOpen()) return false;

    const mesEl = counterEl.closest('.mes');
    if (!mesEl) return false;

    _lastTriggerAt = now;

    // 1. Primary path: trigger SillyTavern / Luker's built-in spacebar handler on `.swipes-counter.swipe-picker-enabled`
    //    which synchronously calls `e.preventDefault(); e.stopPropagation();` and opens `openSwipePicker(mesId)`.
    try {
        const jq = globalThis.jQuery;
        if (typeof jq === 'function' && typeof jq.Event === 'function') {
            const jqEv = jq.Event('keydown', { key: ' ', code: 'Space', keyCode: 32, which: 32 });
            jq(counterEl).trigger(jqEv);
            if (jqEv.isDefaultPrevented()) {
                log(MODULE, 'Opened native Swipe Selection via jQuery keydown bridge');
                return true;
            }
        }
    } catch {
        // fall through to native KeyboardEvent / button fallback
    }

    try {
        const kbEv = new KeyboardEvent('keydown', {
            key: ' ',
            code: 'Space',
            keyCode: 32,
            which: 32,
            bubbles: true,
            cancelable: true,
        });
        const notCanceled = counterEl.dispatchEvent(kbEv);
        if (!notCanceled) {
            log(MODULE, 'Opened native Swipe Selection via DOM KeyboardEvent bridge');
            return true;
        }
    } catch {
        // fall through to button fallback
    }

    // 2. Fallback: invoke the message's built-in `.mes_swipe_picker` action button if present
    const pickerBtn = mesEl.querySelector('.mes_swipe_picker');
    if (pickerBtn instanceof HTMLElement) {
        pickerBtn.click();
        log(MODULE, 'Opened native Swipe Selection via .mes_swipe_picker fallback');
        return true;
    }

    return false;
}

function findCounterTarget(target) {
    if (!(target instanceof Element)) return null;
    const el = target.closest(COUNTER_SELECTOR);
    if (!(el instanceof HTMLElement)) return null;
    if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') return null;
    return el;
}

function onTouchStart(event) {
    if (!_active || event.touches.length !== 1) {
        clearLongPressTimer();
        _touchState = null;
        return;
    }
    const el = findCounterTarget(event.target);
    if (!el) return;

    const t = event.touches[0];
    clearLongPressTimer();
    _touchState = {
        el,
        x: t.clientX,
        y: t.clientY,
        moved: false,
        fired: false,
    };

    // Jitter-tolerant long press: if user holds finger steady (<= 16px drift) for 420ms, open immediately
    _longPressTimer = setTimeout(() => {
        _longPressTimer = null;
        if (!_touchState || _touchState.moved || _touchState.fired) return;
        _touchState.fired = true;
        triggerNativeSwipePicker(_touchState.el);
    }, LONG_PRESS_MS);
}

function onTouchMove(event) {
    if (!_touchState || event.touches.length !== 1) return;
    const t = event.touches[0];
    const dist = Math.hypot(t.clientX - _touchState.x, t.clientY - _touchState.y);
    if (dist > MOVE_TOLERANCE_PX) {
        _touchState.moved = true;
        clearLongPressTimer();
    }
}

function onTouchEnd() {
    clearLongPressTimer();
    const st = _touchState;
    _touchState = null;
    if (!st || st.moved || st.fired) return;
    // Quick single tap on mobile opens Swipe Selection immediately
    triggerNativeSwipePicker(st.el);
}

function onTouchCancel() {
    clearLongPressTimer();
    _touchState = null;
}

function onClickCapture(event) {
    if (!_active) return;
    const el = findCounterTarget(event.target);
    if (!el) return;

    // Swallow trailing synthetic click after a touch tap/long-press trigger so nothing double-fires
    if (Date.now() - _lastTriggerAt < TRIGGER_COOLDOWN + 60) {
        event.preventDefault();
        event.stopPropagation();
        return;
    }

    // On desktop, SillyTavern already attaches a native click handler on `.swipes-counter.swipe-picker-enabled`;
    // let it handle mouse clicks directly to avoid double-opening.
    if (hasNativeSwipeCounterClick()) return;

    event.preventDefault();
    event.stopPropagation();
    triggerNativeSwipePicker(el);
}

function onDblClickCapture(event) {
    if (!_active) return;
    const el = findCounterTarget(event.target);
    if (!el) return;
    // Prevent third-party double-click-to-edit extensions from entering edit mode when tapping swipe counter
    event.stopPropagation();
}

export function activateSwipePickerFix() {
    if (_active || typeof document === 'undefined') return;
    _active = true;
    document.addEventListener('touchstart', onTouchStart, { passive: true, capture: true });
    document.addEventListener('touchmove', onTouchMove, { passive: true, capture: true });
    document.addEventListener('touchend', onTouchEnd, { passive: true, capture: true });
    document.addEventListener('touchcancel', onTouchCancel, { passive: true, capture: true });
    document.addEventListener('click', onClickCapture, true);
    document.addEventListener('dblclick', onDblClickCapture, true);
    log(MODULE, 'Mobile swipe counter tap & jitter-tolerant long-press fix activated');
}

export function deactivateSwipePickerFix() {
    if (!_active || typeof document === 'undefined') return;
    _active = false;
    clearLongPressTimer();
    _touchState = null;
    document.removeEventListener('touchstart', onTouchStart, true);
    document.removeEventListener('touchmove', onTouchMove, true);
    document.removeEventListener('touchend', onTouchEnd, true);
    document.removeEventListener('touchcancel', onTouchCancel, true);
    document.removeEventListener('click', onClickCapture, true);
    document.removeEventListener('dblclick', onDblClickCapture, true);
    log(MODULE, 'Mobile swipe counter tap fix deactivated');
}
