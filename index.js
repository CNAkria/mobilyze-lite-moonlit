/**
 * @file mobilyze-lite-moonlit/index.js
 * @description Self-healing orchestrator for isolated Mobilyze Lite + Avatar Fade extension.
 *              Ensures body classes, CSS variables, and #chat observers survive cold-start
 *              hydration, host theme class resets, and delayed chat rendering in Luker.
 */

'use strict';

import { initSettings, getSettings, clampNumber, normalizeHexColor, DEFAULTS, removeSettingsPanel, ensureSettingsPanel, syncSettingsDrawerUI } from './settings.js';
import { log, setVerbose }                                                                                                                    from './logger.js';
import { activateAvatarZoom, deactivateAvatarZoom }                                                                                           from './avatar-zoom.js';
import { activateAvatarEnhancer, deactivateAvatarEnhancer }                                                                                   from './avatar-enhancer.js';
import { activateMesMeta, deactivateMesMeta }                                                                                                 from './mes-meta.js';

const MODULE                     = 'core';
const CLASS_ACTIVE               = 'mlm-active';
const CLASS_WRAP                 = 'mlm-wrap-active';
const CLASS_FORCE_LEFT           = 'mlm-force-left';
const CLASS_RIPPLE               = 'mlm-ripple-avatar';
const CLASS_RIPPLE_FEATHER       = 'mlm-ripple-feather';
const CLASS_RIPPLE_NO_USER       = 'mlm-ripple-hide-user';
const CLASS_THEME_TYPOGRAPHY     = 'mlm-theme-typography';
const CLASS_THEME_STATS          = 'mlm-theme-stats';
const CLASS_THEME_LASTMES        = 'mlm-theme-lastmes';
const CLASS_THEME_TIMESTAMP      = 'mlm-theme-timestamp';
const CLASS_THEME_HAZARD         = 'mlm-theme-hazard';
const CLASS_THEME_HIDE_SCROLLBAR = 'mlm-theme-hide-scrollbar';
const ALL_BODY_CLASSES           = [
    CLASS_ACTIVE,
    CLASS_WRAP,
    CLASS_FORCE_LEFT,
    CLASS_RIPPLE,
    CLASS_RIPPLE_FEATHER,
    CLASS_RIPPLE_NO_USER,
    CLASS_THEME_TYPOGRAPHY,
    CLASS_THEME_STATS,
    CLASS_THEME_LASTMES,
    CLASS_THEME_TIMESTAMP,
    CLASS_THEME_HAZARD,
    CLASS_THEME_HIDE_SCROLLBAR,
];
const WIDTH_BREAKPOINT           = 1000;
const SOLID_MASK                 = 'linear-gradient(#000, #000)';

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

function hexToRgba(hex, alpha, fallback = '#ffffff') {
    const clean = normalizeHexColor(hex, fallback);
    const r = parseInt(clean.slice(1, 3), 16);
    const g = parseInt(clean.slice(3, 5), 16);
    const b = parseInt(clean.slice(5, 7), 16);
    const a = Number(clampNumber(alpha, 0, 1, 1).toFixed(3));
    return `rgba(${r}, ${g}, ${b}, ${a})`;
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

    // [10] Message background & typography
    const mesBgHex = normalizeHexColor(settings.themeMesBgColor, DEFAULTS.themeMesBgColor);
    const mesBgOpacity = clampNumber(settings.themeMesBgOpacity, 0, 60, DEFAULTS.themeMesBgOpacity) / 100;
    const lineHeight = clampNumber(settings.themeLineHeight, 1.2, 2.2, DEFAULTS.themeLineHeight);
    const paraSpacing = clampNumber(settings.themeParaSpacing, 0, 2.5, DEFAULTS.themeParaSpacing);
    rootStyle.setProperty('--mlm-mes-bg-color', hexToRgba(mesBgHex, mesBgOpacity, DEFAULTS.themeMesBgColor));
    rootStyle.setProperty('--mlm-line-height', String(lineHeight));
    rootStyle.setProperty('--mlm-para-spacing', `${paraSpacing}em`);

    // [16] 4-color neon stats
    const statOpacity = clampNumber(settings.themeStatsOpacity, 30, 100, DEFAULTS.themeStatsOpacity) / 100;
    const statGlowAlpha = clampNumber(settings.themeStatsGlowStrength, 0, 100, DEFAULTS.themeStatsGlowStrength) / 100;
    const statGlowBlur = clampNumber(settings.themeStatsGlowBlur, 0, 15, DEFAULTS.themeStatsGlowBlur);
    const statSpecs = [
        ['id',    settings.themeStatsIdColor,    DEFAULTS.themeStatsIdColor],
        ['token', settings.themeStatsTokenColor, DEFAULTS.themeStatsTokenColor],
        ['timer', settings.themeStatsTimerColor, DEFAULTS.themeStatsTimerColor],
        ['other', settings.themeStatsOtherColor, DEFAULTS.themeStatsOtherColor],
    ];
    rootStyle.setProperty('--mlm-stat-opacity', String(statOpacity));
    rootStyle.setProperty('--mlm-stat-glow-blur', `${statGlowBlur}px`);
    for (const [slot, val, fb] of statSpecs) {
        const hex = normalizeHexColor(val, fb);
        rootStyle.setProperty(`--mlm-stat-${slot}-color`, hex);
        rootStyle.setProperty(`--mlm-stat-${slot}-shadow`, hexToRgba(hex, statGlowAlpha, fb));
    }

    // [18] Last message beam border
    const lmHex = normalizeHexColor(settings.themeLastMesColor, DEFAULTS.themeLastMesColor);
    const lmBeamAlpha = clampNumber(settings.themeLastMesBeamStrength, 0, 100, DEFAULTS.themeLastMesBeamStrength) / 100;
    const lmGlowScale = clampNumber(settings.themeLastMesGlowStrength, 0, 250, DEFAULTS.themeLastMesGlowStrength) / 100;
    const lmSpeed = clampNumber(settings.themeLastMesSpeed, 0, 8, DEFAULTS.themeLastMesSpeed);
    const lmWidth = clampNumber(settings.themeLastMesBorderWidth, 1, 4, DEFAULTS.themeLastMesBorderWidth);
    const lmRadius = clampNumber(settings.themeLastMesRadius, 0, 24, DEFAULTS.themeLastMesRadius);
    rootStyle.setProperty('--mlm-lastmes-radius', `${lmRadius}px`);
    rootStyle.setProperty('--mlm-lastmes-border-width', `${lmWidth}px`);
    rootStyle.setProperty('--mlm-lastmes-opacity', String(lmBeamAlpha));
    rootStyle.setProperty('--mlm-lastmes-speed', lmSpeed > 0 ? `${lmSpeed}s` : '3s');
    rootStyle.setProperty('--mlm-lastmes-play', lmSpeed > 0 ? 'running' : 'paused');
    rootStyle.setProperty('--mlm-lastmes-beam-edge', hexToRgba(lmHex, 0, DEFAULTS.themeLastMesColor));
    rootStyle.setProperty('--mlm-lastmes-beam-peak', hexToRgba(lmHex, lmBeamAlpha, DEFAULTS.themeLastMesColor));
    rootStyle.setProperty('--mlm-lastmes-glow-outer', hexToRgba(lmHex, Math.min(1, 0.18 * lmGlowScale), DEFAULTS.themeLastMesColor));
    rootStyle.setProperty('--mlm-lastmes-glow-inner', hexToRgba(lmHex, Math.min(1, 0.08 * lmGlowScale), DEFAULTS.themeLastMesColor));

    // [22] Aurora glitch timestamp
    const tsTextHex = normalizeHexColor(settings.themeTsTextColor, DEFAULTS.themeTsTextColor);
    const tsColorA = normalizeHexColor(settings.themeTsGlitchColorA, DEFAULTS.themeTsGlitchColorA);
    const tsColorB = normalizeHexColor(settings.themeTsGlitchColorB, DEFAULTS.themeTsGlitchColorB);
    const tsAlpha = clampNumber(settings.themeTsGlitchStrength, 0, 100, DEFAULTS.themeTsGlitchStrength) / 100;
    const tsOffset = clampNumber(settings.themeTsGlitchOffset, 0, 5, DEFAULTS.themeTsGlitchOffset);
    const tsSize = clampNumber(settings.themeTsFontSize, 10, 18, DEFAULTS.themeTsFontSize);
    rootStyle.setProperty('--mlm-ts-size', `${tsSize}px`);
    rootStyle.setProperty('--mlm-ts-color', tsTextHex);
    rootStyle.setProperty('--mlm-ts-offset-x', `${tsOffset}px`);
    rootStyle.setProperty('--mlm-ts-offset-y', `${+(tsOffset * 0.5).toFixed(2)}px`);
    rootStyle.setProperty('--mlm-ts-glitch-a', hexToRgba(tsColorA, tsAlpha, DEFAULTS.themeTsGlitchColorA));
    rootStyle.setProperty('--mlm-ts-glitch-b', hexToRgba(tsColorB, tsAlpha, DEFAULTS.themeTsGlitchColorB));
    rootStyle.setProperty('--mlm-ts-glow-b', hexToRgba(tsColorB, Math.min(1, tsAlpha * (0.35 / 0.75)), DEFAULTS.themeTsGlitchColorB));

    // [23] Scrolling hazard caution bar
    const hzC1 = normalizeHexColor(settings.themeHazardColor1, DEFAULTS.themeHazardColor1);
    const hzC2 = normalizeHexColor(settings.themeHazardColor2, DEFAULTS.themeHazardColor2);
    const hzHeight = clampNumber(settings.themeHazardHeight, 2, 14, DEFAULTS.themeHazardHeight);
    const hzStripe = clampNumber(settings.themeHazardStripeWidth, 6, 28, DEFAULTS.themeHazardStripeWidth);
    const hzGlowAlpha = clampNumber(settings.themeHazardGlowStrength, 0, 100, DEFAULTS.themeHazardGlowStrength) / 100;
    const hzSpeed = clampNumber(settings.themeHazardSpeed, 0, 5, DEFAULTS.themeHazardSpeed);
    const hzTile = +(hzStripe * 2 * Math.SQRT2).toFixed(1);
    rootStyle.setProperty('--mlm-hazard-c1', hzC1);
    rootStyle.setProperty('--mlm-hazard-c2', hzC2);
    rootStyle.setProperty('--mlm-hazard-w', `${hzStripe}px`);
    rootStyle.setProperty('--mlm-hazard-w2', `${hzStripe * 2}px`);
    rootStyle.setProperty('--mlm-hazard-tile', `${hzTile}px`);
    rootStyle.setProperty('--mlm-hazard-height', `${hzHeight}px`);
    rootStyle.setProperty('--mlm-hazard-shadow', hexToRgba(hzC1, hzGlowAlpha, DEFAULTS.themeHazardColor1));
    rootStyle.setProperty('--mlm-hazard-speed', hzSpeed > 0 ? `${hzSpeed}s` : '1.5s');
    rootStyle.setProperty('--mlm-hazard-play', hzSpeed > 0 ? 'running' : 'paused');
}

function computeBodyClassState(settings) {
    const active = !_disabledByHook && !!settings.enabled;
    const layoutOn = active && !(settings.disableOnWideScreens && isWideViewport());
    const rippleOn = active && !!settings.rippleAvatarEnabled;
    return [
        [CLASS_ACTIVE,               layoutOn],
        [CLASS_WRAP,                 layoutOn && !!settings.enableTextWrap],
        [CLASS_FORCE_LEFT,           layoutOn && !!settings.forceUserAvatarLeft],
        [CLASS_RIPPLE,               rippleOn],
        [CLASS_RIPPLE_FEATHER,       rippleOn && !!settings.rippleFeatherEnabled],
        [CLASS_RIPPLE_NO_USER,       rippleOn && !!settings.rippleHideUserAvatar],
        [CLASS_THEME_TYPOGRAPHY,     active && !!settings.themeTypographyEnabled],
        [CLASS_THEME_STATS,          active && !!settings.themeStatsEnabled],
        [CLASS_THEME_LASTMES,        active && !!settings.themeLastMesEnabled],
        [CLASS_THEME_TIMESTAMP,      active && !!settings.themeTimestampEnabled],
        [CLASS_THEME_HAZARD,         active && !!settings.themeHazardEnabled],
        [CLASS_THEME_HIDE_SCROLLBAR, active && !!settings.themeHideScrollbar],
    ];
}

function syncBodyClasses(settings) {
    if (!document.body) return;
    _isSyncingBody = true;
    try {
        for (const [cls, on] of computeBodyClassState(settings)) {
            document.body.classList.toggle(cls, on);
        }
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

        const missingExpected = computeBodyClassState(settings).some(
            ([cls, expected]) => expected && !document.body.classList.contains(cls)
        );
        if (missingExpected) {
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
            document.body.classList.remove(...ALL_BODY_CLASSES);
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
