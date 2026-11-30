/**
 * @file mobilyze-lite-moonlit/index.js
 * @description Self-healing orchestrator for isolated Mobilyze Lite + Avatar Fade extension.
 *              Ensures body classes, CSS variables, and #chat observers survive cold-start
 *              hydration, host theme class resets, and delayed chat rendering in Luker.
 */

'use strict';

import { initSettings, getSettings, clampNumber, DEFAULTS, removeSettingsPanel, ensureSettingsPanel, syncSettingsDrawerUI } from './settings.js';
import { log, setVerbose }                                                                                                 from './logger.js';
import { activateAvatarZoom, deactivateAvatarZoom }                                                                        from './avatar-zoom.js';
import { activateAvatarEnhancer, deactivateAvatarEnhancer }                                                                from './avatar-enhancer.js';
import { activateMesMeta, deactivateMesMeta }                                                                              from './mes-meta.js';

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
let _disabledByHook = false;
let _isSyncingBody = false;
let _resizeBound = false;
let _loadBound = false;
let _bodyClassObserver = null;
let _hostLifecycleEvents = [];
let _startupTimers = [];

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

function syncBodyClasses(settings) {
    if (!document.body) return;
    _isSyncingBody = true;
    try {
        const layoutOn = !_disabledByHook && !!settings.enabled
            && !(settings.disableOnWideScreens && isWideViewport());
        const rippleOn = !_disabledByHook && !!settings.enabled && !!settings.rippleAvatarEnabled;
        const featherOn = rippleOn && !!settings.rippleFeatherEnabled;
        const hideUserOn = rippleOn && !!settings.rippleHideUserAvatar;

        document.body.classList.toggle(CLASS_ACTIVE, layoutOn);
        document.body.classList.toggle(CLASS_WRAP, layoutOn && !!settings.enableTextWrap);
        document.body.classList.toggle(CLASS_FORCE_LEFT, layoutOn && !!settings.forceUserAvatarLeft);
        document.body.classList.toggle(CLASS_RIPPLE, rippleOn);
        document.body.classList.toggle(CLASS_RIPPLE_FEATHER, featherOn);
        document.body.classList.toggle(CLASS_RIPPLE_NO_USER, hideUserOn);
    } finally {
        _isSyncingBody = false;
    }
}

function syncModules(settings) {
    const active = !_disabledByHook && !!settings.enabled;
    const rippleOn = active && !!settings.rippleAvatarEnabled;
    const originalOn = rippleOn && !!settings.rippleUseOriginalAvatar;

    if (originalOn) {
        activateAvatarEnhancer();
    } else {
        deactivateAvatarEnhancer();
    }

    if (active && (rippleOn || settings.relocateMesMeta)) {
        activateMesMeta(!!settings.relocateMesMeta);
    } else {
        deactivateMesMeta();
    }

    const desktop = isWideViewport();
    const zoomOn = active && (desktop ? !!settings.avatarZoomDesktop : !!settings.avatarZoomMobile);
    if (zoomOn) {
        activateAvatarZoom(!desktop);
    } else {
        deactivateAvatarZoom();
    }
}

function syncAll() {
    if (_disabledByHook) return;
    const settings = getSettings();
    setVerbose(!!settings.debugLogging);
    syncCssVariables(settings);
    syncBodyClasses(settings);
    syncModules(settings);
}

function fullResyncFromHost() {
    if (_disabledByHook) return;
    ensureSettingsPanel();
    syncSettingsDrawerUI();
    syncAll();
}

function ensureBodyClassGuard() {
    if (_bodyClassObserver || !document.body) return;
    _bodyClassObserver = new MutationObserver(() => {
        if (_isSyncingBody || _disabledByHook) return;
        const settings = getSettings();
        if (!settings.enabled) return;

        const expectLayout = !(settings.disableOnWideScreens && isWideViewport());
        const expectRipple = !!settings.rippleAvatarEnabled;
        const hasLayout = document.body.classList.contains(CLASS_ACTIVE);
        const hasRipple = document.body.classList.contains(CLASS_RIPPLE);

        if ((expectLayout && !hasLayout) || (expectRipple && !hasRipple)) {
            syncBodyClasses(settings);
        }
    });
    _bodyClassObserver.observe(document.body, {
        attributes: true,
        attributeFilter: ['class'],
    });
}

function bindHostLifecycleEvents() {
    if (_hostLifecycleEvents.length > 0) return;
    const ctx = globalThis.SillyTavern?.getContext?.();
    const eventSource = ctx?.eventSource;
    const eventTypes = ctx?.event_types;
    if (!eventSource || !eventTypes) return;

    const events = [
        eventTypes.APP_READY,
        eventTypes.SETTINGS_LOADED_AFTER,
        eventTypes.CHAT_CHANGED,
    ].filter(Boolean);

    for (const eventName of events) {
        const handler = () => fullResyncFromHost();
        eventSource.on(eventName, handler);
        _hostLifecycleEvents.push({ eventSource, eventName, handler });
    }
}

function unbindHostLifecycleEvents() {
    for (const { eventSource, eventName, handler } of _hostLifecycleEvents) {
        try {
            eventSource.removeListener?.(eventName, handler);
            eventSource.off?.(eventName, handler);
        } catch (err) {
            // ignore teardown error
        }
    }
    _hostLifecycleEvents = [];
}

function clearStartupTimers() {
    for (const id of _startupTimers) {
        clearTimeout(id);
    }
    _startupTimers = [];
}

function scheduleStartupSettleSyncs() {
    clearStartupTimers();
    for (const delay of [150, 500, 1200]) {
        _startupTimers.push(setTimeout(() => {
            if (!_disabledByHook) {
                fullResyncFromHost();
            }
        }, delay));
    }
}

function onResize() {
    if (_disabledByHook) return;
    syncAll();
}

function onWindowLoad() {
    if (_disabledByHook) return;
    fullResyncFromHost();
}

async function bootstrap() {
    _disabledByHook = false;
    if (_initialized) {
        fullResyncFromHost();
        return;
    }
    _initialized = true;

    await initSettings(
        () => syncAll(),
        (debugEnabled) => setVerbose(debugEnabled),
        () => syncAll()
    );

    if (!_resizeBound) {
        _resizeBound = true;
        window.addEventListener('resize', onResize);
    }
    if (!_loadBound) {
        _loadBound = true;
        window.addEventListener('load', onWindowLoad);
    }

    ensureBodyClassGuard();
    bindHostLifecycleEvents();
    syncAll();
    scheduleStartupSettleSyncs();
    log(MODULE, 'Extension initialized');
}

export function onEnable() {
    _disabledByHook = false;
    if (!_initialized) {
        jQuery(() => bootstrap());
        return;
    }
    ensureBodyClassGuard();
    bindHostLifecycleEvents();
    fullResyncFromHost();
}

export function onDisable() {
    _disabledByHook = true;
    clearStartupTimers();
    if (_bodyClassObserver) {
        _bodyClassObserver.disconnect();
        _bodyClassObserver = null;
    }
    unbindHostLifecycleEvents();

    if (document.body) {
        _isSyncingBody = true;
        try {
            document.body.classList.remove(
                CLASS_ACTIVE,
                CLASS_WRAP,
                CLASS_FORCE_LEFT,
                CLASS_RIPPLE,
                CLASS_RIPPLE_FEATHER,
                CLASS_RIPPLE_NO_USER
            );
        } finally {
            _isSyncingBody = false;
        }
    }
    deactivateAvatarEnhancer();
    deactivateMesMeta();
    deactivateAvatarZoom();
}

export function onClean() {
    onDisable();
    if (_resizeBound) {
        window.removeEventListener('resize', onResize);
        _resizeBound = false;
    }
    if (_loadBound) {
        window.removeEventListener('load', onWindowLoad);
        _loadBound = false;
    }
    removeSettingsPanel();
    _initialized = false;
}

jQuery(() => {
    bootstrap();
});
