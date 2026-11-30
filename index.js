/**
 * @file mobilyze-lite-moonlit/index.js
 * @description Orchestrator for isolated Mobilyze Lite + Moonlit Ripple Avatar extension.
 */

'use strict';

import { initSettings, getSettings, clampNumber, DEFAULTS, removeSettingsPanel } from './settings.js';
import { log, setVerbose }                                                         from './logger.js';
import { activateAvatarZoom, deactivateAvatarZoom }                                from './avatar-zoom.js';
import { activateAvatarEnhancer, deactivateAvatarEnhancer }                        from './avatar-enhancer.js';

const MODULE               = 'core';
const CLASS_ACTIVE         = 'mlm-active';
const CLASS_WRAP           = 'mlm-wrap-active';
const CLASS_RIPPLE         = 'mlm-ripple-avatar';
const CLASS_RIPPLE_FEATHER = 'mlm-ripple-feather';
const CLASS_RIPPLE_NO_USER = 'mlm-ripple-hide-user';
const WIDTH_BREAKPOINT     = 1000;

let _initialized = false;
let _isLayoutActive = false;
let _resizeBound = false;

function isWideViewport() {
    return window.innerWidth >= WIDTH_BREAKPOINT;
}

function syncCssVariables(settings) {
    const rootStyle = document.documentElement.style;
    const width = clampNumber(settings.rippleAvatarWidth, 80, 300, DEFAULTS.rippleAvatarWidth);
    const mobileWidth = clampNumber(settings.rippleAvatarMobileWidth, 60, 200, DEFAULTS.rippleAvatarMobileWidth);
    const ratio = clampNumber(settings.rippleAvatarRatio, 1.0, 2.0, DEFAULTS.rippleAvatarRatio);

    rootStyle.setProperty('--mlm-ripple-width', `${width}px`);
    rootStyle.setProperty('--mlm-ripple-mobile-width', `${mobileWidth}px`);
    rootStyle.setProperty('--mlm-ripple-ratio', String(ratio));
}

function syncLayoutState(settings) {
    const shouldBeActive = !!settings.enabled
        && !(settings.disableOnWideScreens && isWideViewport());

    if (shouldBeActive && !_isLayoutActive) {
        _isLayoutActive = true;
        document.body.classList.add(CLASS_ACTIVE);
        log(MODULE, 'Layout activated');
    } else if (!shouldBeActive && _isLayoutActive) {
        _isLayoutActive = false;
        document.body.classList.remove(CLASS_ACTIVE);
        document.body.classList.remove(CLASS_WRAP);
        log(MODULE, 'Layout deactivated');
    }

    const shouldWrap = _isLayoutActive && !!settings.enableTextWrap;
    document.body.classList.toggle(CLASS_WRAP, shouldWrap);
}

function syncRippleAvatarState(settings) {
    const rippleOn = !!settings.enabled && !!settings.rippleAvatarEnabled;
    const featherOn = rippleOn && !!settings.rippleFeatherEnabled;
    const hideUserOn = rippleOn && !!settings.rippleHideUserAvatar;
    const originalOn = rippleOn && !!settings.rippleUseOriginalAvatar;

    syncCssVariables(settings);

    document.body.classList.toggle(CLASS_RIPPLE, rippleOn);
    document.body.classList.toggle(CLASS_RIPPLE_FEATHER, featherOn);
    document.body.classList.toggle(CLASS_RIPPLE_NO_USER, hideUserOn);

    if (originalOn) {
        activateAvatarEnhancer();
    } else {
        deactivateAvatarEnhancer();
    }
}

function syncAvatarZoomState(settings) {
    const desktop = isWideViewport();
    const wantEnabled = !!settings.enabled
        && (desktop ? !!settings.avatarZoomDesktop : !!settings.avatarZoomMobile);

    if (wantEnabled) {
        activateAvatarZoom(!desktop);
    } else {
        deactivateAvatarZoom();
    }
}

function syncAll() {
    const settings = getSettings();
    syncLayoutState(settings);
    syncRippleAvatarState(settings);
    syncAvatarZoomState(settings);
}

function onResize() {
    const settings = getSettings();
    syncLayoutState(settings);
    syncAvatarZoomState(settings);
}

async function bootstrap() {
    if (_initialized) return;
    _initialized = true;

    await initSettings(
        () => syncAll(),
        (debugEnabled) => setVerbose(debugEnabled),
        () => syncAll()
    );

    const settings = getSettings();
    setVerbose(settings.debugLogging);

    if (!_resizeBound) {
        _resizeBound = true;
        window.addEventListener('resize', onResize);
    }

    syncAll();
    log(MODULE, 'Extension initialized');
}

export function onEnable() {
    if (!_initialized) {
        jQuery(() => bootstrap());
        return;
    }
    syncAll();
}

export function onDisable() {
    _isLayoutActive = false;
    document.body.classList.remove(
        CLASS_ACTIVE,
        CLASS_WRAP,
        CLASS_RIPPLE,
        CLASS_RIPPLE_FEATHER,
        CLASS_RIPPLE_NO_USER
    );
    deactivateAvatarEnhancer();
    deactivateAvatarZoom();
}

export function onClean() {
    onDisable();
    if (_resizeBound) {
        window.removeEventListener('resize', onResize);
        _resizeBound = false;
    }
    removeSettingsPanel();
    _initialized = false;
}

jQuery(() => {
    bootstrap();
});
