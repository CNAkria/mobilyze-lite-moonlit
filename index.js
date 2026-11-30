/**
 * @file mobilyze-lite-moonlit/index.js
 * @description Orchestrator for isolated Mobilyze Lite + native Avatar Fade (Moonlit Ripple) extension.
 */

'use strict';

import { initSettings, getSettings, saveSettings, clampNumber, DEFAULTS, removeSettingsPanel, syncSettingsDrawerUI } from './settings.js';
import { log, setVerbose }                                                                                            from './logger.js';
import { activateAvatarZoom, deactivateAvatarZoom }                                                                   from './avatar-zoom.js';
import { activateAvatarEnhancer, deactivateAvatarEnhancer }                                                           from './avatar-enhancer.js';
import { activateMesMeta, deactivateMesMeta }                                                                         from './mes-meta.js';
import { initNativeAvatarStyle, syncNativeAvatarStyleSelect, cleanupNativeAvatarStyle }                               from './native-avatar-style.js';

const MODULE               = 'core';
const CLASS_ACTIVE         = 'mlm-active';
const CLASS_WRAP           = 'mlm-wrap-active';
const CLASS_FORCE_LEFT     = 'mlm-force-left';
const CLASS_RIPPLE         = 'mlm-ripple-avatar';
const CLASS_RIPPLE_FEATHER = 'mlm-ripple-feather';
const CLASS_RIPPLE_NO_USER = 'mlm-ripple-hide-user';
const WIDTH_BREAKPOINT     = 1000;
const SOLID_MASK           = 'linear-gradient(#000, #000)';

let _initialized = false;
let _isLayoutActive = false;
let _resizeBound = false;

function isWideViewport() {
    return window.innerWidth >= WIDTH_BREAKPOINT;
}

function buildEdgeMask(enabled, direction, edgeAlpha, rangePct) {
    if (!enabled) return SOLID_MASK;
    return `linear-gradient(${direction}, rgba(0, 0, 0, ${edgeAlpha}) 0%, rgba(0, 0, 0, 1) ${rangePct}%)`;
}

function applyMaskSet(rootStyle, prefix, flags, edgeAlpha, rangePct) {
    rootStyle.setProperty(`--mlm-${prefix}-mask-top`,    buildEdgeMask(flags.top,    'to bottom', edgeAlpha, rangePct));
    rootStyle.setProperty(`--mlm-${prefix}-mask-bottom`, buildEdgeMask(flags.bottom, 'to top',    edgeAlpha, rangePct));
    rootStyle.setProperty(`--mlm-${prefix}-mask-left`,   buildEdgeMask(flags.left,   'to right',  edgeAlpha, rangePct));
    rootStyle.setProperty(`--mlm-${prefix}-mask-right`,  buildEdgeMask(flags.right,  'to left',   edgeAlpha, rangePct));
}

function syncCssVariables(settings) {
    const rootStyle = document.documentElement.style;
    const width = clampNumber(settings.rippleAvatarWidth, 80, 300, DEFAULTS.rippleAvatarWidth);
    const mobileWidth = clampNumber(settings.rippleAvatarMobileWidth, 60, 200, DEFAULTS.rippleAvatarMobileWidth);
    const ratio = clampNumber(settings.rippleAvatarRatio, 1.0, 2.0, DEFAULTS.rippleAvatarRatio);
    const corner = clampNumber(settings.rippleAvatarCorner, 0, 20, DEFAULTS.rippleAvatarCorner);
    const padX = clampNumber(settings.textPaddingX, 0, 32, DEFAULTS.textPaddingX);
    const strength = clampNumber(settings.rippleFeatherStrength, 0, 100, DEFAULTS.rippleFeatherStrength);
    const rangePct = clampNumber(settings.rippleFeatherRange, 5, 80, DEFAULTS.rippleFeatherRange);
    const edgeAlpha = +(1 - strength / 100).toFixed(3);

    rootStyle.setProperty('--mlm-ripple-width', `${width}px`);
    rootStyle.setProperty('--mlm-ripple-mobile-width', `${mobileWidth}px`);
    rootStyle.setProperty('--mlm-ripple-ratio', String(ratio));
    rootStyle.setProperty('--mlm-ripple-corner', `${corner}px`);
    rootStyle.setProperty('--mlm-text-padding-x', `${padX}px`);

    applyMaskSet(rootStyle, 'bot', {
        top:    !!settings.featherBotTop,
        bottom: !!settings.featherBotBottom,
        left:   !!settings.featherBotLeft,
        right:  !!settings.featherBotRight,
    }, edgeAlpha, rangePct);

    applyMaskSet(rootStyle, 'user', {
        top:    !!settings.featherUserTop,
        bottom: !!settings.featherUserBottom,
        left:   !!settings.featherUserLeft,
        right:  !!settings.featherUserRight,
    }, edgeAlpha, rangePct);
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
        document.body.classList.remove(CLASS_ACTIVE, CLASS_WRAP, CLASS_FORCE_LEFT);
        log(MODULE, 'Layout deactivated');
    }

    const shouldWrap = _isLayoutActive && !!settings.enableTextWrap;
    document.body.classList.toggle(CLASS_WRAP, shouldWrap);
    document.body.classList.toggle(CLASS_FORCE_LEFT, _isLayoutActive && !!settings.forceUserAvatarLeft);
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

    if (settings.enabled && (rippleOn || settings.relocateMesMeta)) {
        activateMesMeta(!!settings.relocateMesMeta);
    } else {
        deactivateMesMeta();
    }

    syncNativeAvatarStyleSelect();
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

    initNativeAvatarStyle({
        getState: () => {
            const cur = getSettings();
            return {
                enabled: !!cur.enabled,
                rippleAvatarEnabled: !!cur.rippleAvatarEnabled,
                prevNativeAvatarStyle: cur.prevNativeAvatarStyle ?? '1',
                savePrevNative: (val) => {
                    cur.prevNativeAvatarStyle = val;
                    saveSettings();
                },
            };
        },
        onModeChange: (isFadeSelected, nativeVal) => {
            const cur = getSettings();
            if (isFadeSelected) {
                cur.enabled = true;
                cur.rippleAvatarEnabled = true;
                cur.rippleFeatherEnabled = true;
                if (!Number.isFinite(Number(cur.rippleFeatherStrength)) || Number(cur.rippleFeatherStrength) < 10) {
                    cur.rippleFeatherStrength = DEFAULTS.rippleFeatherStrength;
                }
            } else {
                if (nativeVal !== null) {
                    cur.prevNativeAvatarStyle = nativeVal;
                }
                cur.rippleAvatarEnabled = false;
            }
            saveSettings();
            syncSettingsDrawerUI();
            syncAll();
        },
    });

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
        CLASS_FORCE_LEFT,
        CLASS_RIPPLE,
        CLASS_RIPPLE_FEATHER,
        CLASS_RIPPLE_NO_USER
    );
    deactivateAvatarEnhancer();
    deactivateMesMeta();
    deactivateAvatarZoom();
    cleanupNativeAvatarStyle();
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
