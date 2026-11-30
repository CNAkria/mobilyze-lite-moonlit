/**
 * @file mobilyze-lite-moonlit/native-avatar-style.js
 * @description Integrates an "Avatar Fade / 头像渐隐" option directly into SillyTavern/Luker's
 *              native #avatar_style select dropdown without corrupting power_user.avatar_style.
 */

'use strict';

import { log } from './logger.js';

const MODULE        = 'native-avatar-style';
const OPTION_VALUE  = 'mlm_fade';
const SELECT_ID     = 'avatar_style';

let _selectEl = null;
let _observer = null;
let _boundChangeHandler = null;
let _onModeChange = null;
let _getState = null;

function resolveOptionLabel() {
    const lang = (document.documentElement?.lang || navigator.language || '').toLowerCase();
    const ctx = globalThis.SillyTavern?.getContext?.();
    const translated = ctx?.t?.('Avatar Fade');
    if (translated && translated !== 'Avatar Fade') return translated;
    return lang.startsWith('zh') || document.querySelector('#user-settings-block')?.textContent?.includes('头像样式')
        ? '头像渐隐'
        : 'Avatar Fade';
}

function ensureOption(select) {
    let opt = select.querySelector(`option[value="${OPTION_VALUE}"]`);
    if (!opt) {
        opt = document.createElement('option');
        opt.value = OPTION_VALUE;
        opt.dataset.mlmInjected = '1';
        select.appendChild(opt);
    }
    opt.textContent = resolveOptionLabel();
    opt.setAttribute('data-i18n', 'mlm.native.avatar_fade');
    return opt;
}

function isNativeNumericValue(val) {
    return val !== '' && val !== OPTION_VALUE && Number.isFinite(Number(val));
}

function handleSelectChangeCapture(ev) {
    const select = ev.currentTarget;
    if (!select) return;

    if (select.value === OPTION_VALUE) {
        // Prevent SillyTavern's native handler from writing Number('mlm_fade') => NaN into power_user.avatar_style
        ev.stopImmediatePropagation();
        ev.stopPropagation();
        log(MODULE, 'Selected native avatar style: Avatar Fade');
        _onModeChange?.(true, null);
    } else {
        const nativeVal = isNativeNumericValue(select.value) ? select.value : null;
        log(MODULE, 'Selected native avatar style', { value: select.value });
        _onModeChange?.(false, nativeVal);
    }
}

function attachToSelect(select) {
    if (_selectEl === select) {
        ensureOption(select);
        syncNativeAvatarStyleSelect();
        return;
    }

    detachFromSelect();
    _selectEl = select;
    ensureOption(select);

    _boundChangeHandler = handleSelectChangeCapture;
    select.addEventListener('change', _boundChangeHandler, true);
    syncNativeAvatarStyleSelect();
    log(MODULE, 'Attached to #avatar_style');
}

function detachFromSelect() {
    if (!_selectEl) return;
    if (_boundChangeHandler) {
        _selectEl.removeEventListener('change', _boundChangeHandler, true);
        _boundChangeHandler = null;
    }
    const injected = _selectEl.querySelector(`option[value="${OPTION_VALUE}"]`);
    if (injected && injected.dataset.mlmInjected === '1') {
        const wasSelected = _selectEl.value === OPTION_VALUE;
        injected.remove();
        if (wasSelected) {
            const state = _getState?.();
            const restoreVal = state?.prevNativeAvatarStyle ?? '1';
            if (_selectEl.querySelector(`option[value="${restoreVal}"]`)) {
                _selectEl.value = restoreVal;
            }
        }
    }
    _selectEl = null;
}

export function syncNativeAvatarStyleSelect() {
    const select = document.getElementById(SELECT_ID) || _selectEl;
    if (!select) return;
    ensureOption(select);

    const state = _getState?.();
    if (!state) return;

    if (state.enabled && state.rippleAvatarEnabled) {
        if (select.value !== OPTION_VALUE) {
            if (isNativeNumericValue(select.value)) {
                state.savePrevNative?.(select.value);
            }
            select.value = OPTION_VALUE;
        }
    } else if (select.value === OPTION_VALUE) {
        const restoreVal = state.prevNativeAvatarStyle ?? '1';
        if (select.querySelector(`option[value="${restoreVal}"]`)) {
            select.value = restoreVal;
        }
    }
}

export function initNativeAvatarStyle({ getState, onModeChange }) {
    _getState = getState;
    _onModeChange = onModeChange;

    const existing = document.getElementById(SELECT_ID);
    if (existing) {
        attachToSelect(existing);
        return;
    }

    if (_observer) {
        _observer.disconnect();
        _observer = null;
    }

    _observer = new MutationObserver(() => {
        const target = document.getElementById(SELECT_ID);
        if (target) {
            attachToSelect(target);
        }
    });

    if (document.body) {
        _observer.observe(document.body, { childList: true, subtree: true });
    }
}

export function cleanupNativeAvatarStyle() {
    if (_observer) {
        _observer.disconnect();
        _observer = null;
    }
    detachFromSelect();
    _getState = null;
    _onModeChange = null;
}
