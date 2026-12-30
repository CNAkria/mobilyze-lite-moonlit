/**
 * @file mobilyze-lite-moonlit/index.js
 * @description Self-healing orchestrator for Mobilyze Lite · Avatar Fade (v1.1.0).
 *              Syncs CSS custom properties for every visual module (including divider opacity,
 *              2nd-row action icon colors/glow/opacity, and fused built-in Typing Indicator).
 */

'use strict';

import { initSettings, getSettings, saveSettings, clampNumber, DEFAULTS, removeSettingsPanel, ensureSettingsPanel, syncSettingsDrawerUI } from './settings.js';
import { log, setVerbose }                                                                                                               from './logger.js';
import { activateAvatarZoom, deactivateAvatarZoom }                                                                                      from './avatar-zoom.js';
import { activateAvatarEnhancer, deactivateAvatarEnhancer }                                                                              from './avatar-enhancer.js';
import { activateMesMeta, deactivateMesMeta }                                                                                            from './mes-meta.js';
import { activateTypingIndicator, deactivateTypingIndicator }                                                                            from './typing-indicator.js';
import { activateInputBar, deactivateInputBar }                                                                                          from './input-bar.js';
import { activateFloorNavigator, deactivateFloorNavigator }                                                                              from './floor-navigator.js';
import { activateSmoothCaret, deactivateSmoothCaret }                                                                                    from './smooth-caret.js';
import {
    activateLukerNotifier,
    deactivateLukerNotifier,
    initNotifierAudioStore,
    isNotifierAudioStoreHydrated,
    migrateFromVertinTipsIfNeeded,
}                                                                                                                                        from './luker-notifier.js';
import { activateMediaBackground, deactivateMediaBackground }                                                              from './media-background.js';
import { activateTopBar, deactivateTopBar, refreshTopBarOffset, ensureHostTopBarChildObserver }                            from './top-bar.js';
import { configureNativeChatManagerHook, deactivateChatManager }                                                           from './chat-manager.js';
import { activateChatScrollGuard, deactivateChatScrollGuard }                                                              from './chat-scroll-guard.js';
import { activateMessageScreenshot, deactivateMessageScreenshot }                                                          from './mes-screenshot.js';
import { activateStoryDriver, deactivateStoryDriver }                                                                      from './story-driver.js';
import { activateSwipePickerFix, deactivateSwipePickerFix }                                                                from './swipe-picker-fix.js';
import { closeFontGalleryModal }                                                                                           from './font-gallery.js';
import { initFontManager, resolveFontValueToCss, isFontStoreHydrated, setActiveFontVaultRepo }                             from './font-manager.js';
import { initModelBadges, isModelIconStoreHydrated }                                                                       from './model-badge.js';

const MODULE               = 'core';
const CLASS_ACTIVE         = 'mlm-active';
const CLASS_WRAP           = 'mlm-wrap-active';
const CLASS_FORCE_LEFT     = 'mlm-force-left';
const CLASS_TEXT_JUSTIFY   = 'mlm-text-justify';
const CLASS_HIDE_SCROLLBAR = 'mlm-hide-scrollbar';
const CLASS_MES_TINT       = 'mlm-mes-tint';
const CLASS_LAST_MES_BEAM  = 'mlm-last-mes-beam';
const CLASS_LAST_BEAM_GEN  = 'mlm-last-beam-gen-only';
const CLASS_RIPPLE         = 'mlm-ripple-avatar';
const CLASS_RIPPLE_FEATHER = 'mlm-ripple-feather';
const CLASS_RIPPLE_NO_USER = 'mlm-ripple-hide-user';
const CLASS_HEADER_CARD    = 'mlm-header-card';
const CLASS_HEADER_HOVER   = 'mlm-header-hover';
const CLASS_CARD_CUSTOM_W  = 'mlm-card-custom-w';
const CLASS_CARD_CUSTOM_H  = 'mlm-card-custom-h';
const CLASS_HAZARD_BAR     = 'mlm-hazard-bar';
const CLASS_HIDE_NATIVE_Q  = 'mlm-hide-native-model-q';
const CLASS_BUILTIN_TYPING = 'mlm-builtin-typing';
const CLASS_TYPING_DIAMOND = 'mlm-typing-diamond';
const CLASS_NAME_SIZE      = 'mlm-name-size-on';
const CLASS_ACTIONS_STYLE  = 'mlm-actions-style-on';
const CLASS_ACTIONS_AUTOFIT = 'mlm-actions-autofit';
const CLASS_BODY_SPACING   = 'mlm-body-spacing';
const CLASS_BODY_STYLE     = 'mlm-body-style-on';
const CLASS_GLOBAL_BLUR    = 'mlm-global-blur-on';
const CLASS_INPUT_BLUR     = 'mlm-input-blur-on';
const CLASS_INPUT_FOCUS    = 'mlm-input-focus-only';
const CLASS_PH_STYLE       = 'mlm-placeholder-style';
const CLASS_FUSE_WAND      = 'mlm-fuse-wand';
const CLASS_FLOOR_NAV      = 'mlm-floor-nav-on';
const CLASS_FONT_NAME      = 'mlm-font-name-on';
const CLASS_FONT_TIMESTAMP = 'mlm-font-timestamp-on';
const CLASS_FONT_META      = 'mlm-font-meta-on';
const CLASS_FONT_MODEL     = 'mlm-font-model-on';
const CLASS_FONT_TYPING    = 'mlm-font-typing-on';
const CLASS_FONT_BODY      = 'mlm-font-body-on';
const CLASS_FONT_PH         = 'mlm-font-placeholder-on';
const CLASS_TB_AUTOFIT        = 'mlm-topbar-autofit';
const CLASS_TB_CUSTOM_ICON    = 'mlm-topbar-custom-icon-size';
const CLASS_TB_CUSTOM_H       = 'mlm-topbar-custom-height';
const CLASS_AUTO_ALLOW_RE     = 'mlm-auto-allow-slow-regex';
const CLASS_SWIPE_TAP_FIX     = 'mlm-swipe-tap-fix';
const CLASS_PAGE_HIDDEN       = 'mlm-page-hidden';

const ALL_MANAGED_CLASSES = [
    CLASS_ACTIVE,
    CLASS_WRAP,
    CLASS_FORCE_LEFT,
    CLASS_TEXT_JUSTIFY,
    CLASS_HIDE_SCROLLBAR,
    CLASS_MES_TINT,
    CLASS_LAST_MES_BEAM,
    CLASS_LAST_BEAM_GEN,
    CLASS_RIPPLE,
    CLASS_RIPPLE_FEATHER,
    CLASS_RIPPLE_NO_USER,
    CLASS_HEADER_CARD,
    CLASS_HEADER_HOVER,
    CLASS_CARD_CUSTOM_W,
    CLASS_CARD_CUSTOM_H,
    CLASS_HAZARD_BAR,
    CLASS_HIDE_NATIVE_Q,
    CLASS_BUILTIN_TYPING,
    CLASS_TYPING_DIAMOND,
    CLASS_NAME_SIZE,
    CLASS_ACTIONS_STYLE,
    CLASS_ACTIONS_AUTOFIT,
    CLASS_BODY_SPACING,
    CLASS_BODY_STYLE,
    CLASS_GLOBAL_BLUR,
    CLASS_INPUT_BLUR,
    CLASS_INPUT_FOCUS,
    CLASS_PH_STYLE,
    CLASS_FUSE_WAND,
    CLASS_FLOOR_NAV,
    CLASS_FONT_NAME,
    CLASS_FONT_TIMESTAMP,
    CLASS_FONT_META,
    CLASS_FONT_MODEL,
    CLASS_FONT_TYPING,
    CLASS_FONT_BODY,
    CLASS_FONT_PH,
    CLASS_TB_AUTOFIT,
    CLASS_TB_CUSTOM_ICON,
    CLASS_TB_CUSTOM_H,
    CLASS_AUTO_ALLOW_RE,
    CLASS_SWIPE_TAP_FIX,
];

const WIDTH_BREAKPOINT = 1000;
const SOLID_MASK       = 'linear-gradient(#000, #000)';

let _initialized         = false;
let _disabledByHook      = false;
let _isSyncingBody       = false;
let _resizeBound         = false;
let _loadBound           = false;
let _visibilityBound     = false;
let _bodyClassObserver   = null;
let _slowRegexObserver   = null;
let _hostLifecycleEvents  = [];
let _bindingHostLifecycle = false;
let _startupTimers       = [];
let _resizeTimer         = null;
let _lastWasWide         = null;
const _lastCssVars       = new Map();

function createDiffRootStyle(rawStyle) {
    return {
        setProperty(prop, value) {
            const strVal = String(value);
            if (_lastCssVars.get(prop) === strVal) return;
            _lastCssVars.set(prop, strVal);
            rawStyle.setProperty(prop, strVal);
        },
        removeProperty(prop) {
            if (_lastCssVars.get(prop) === null) return;
            _lastCssVars.set(prop, null);
            rawStyle.removeProperty(prop);
        },
    };
}

function isWideViewport() {
    return window.innerWidth >= WIDTH_BREAKPOINT;
}

function hexToRgba(hex, alpha = 1) {
    const raw = String(hex || '#080b14').replace('#', '').trim();
    const full = raw.length === 3 ? raw.split('').map(c => c + c).join('') : raw.padEnd(6, '0').slice(0, 6);
    const num = parseInt(full, 16);
    if (!Number.isFinite(num)) return `rgba(8, 11, 20, ${alpha})`;
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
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
    const rootStyle = createDiffRootStyle(document.documentElement.style);

    // Portrait & Layout
    const width = clampNumber(settings.rippleAvatarWidth, 60, 360, DEFAULTS.rippleAvatarWidth);
    const mobileWidth = clampNumber(settings.rippleAvatarMobileWidth, 40, 240, DEFAULTS.rippleAvatarMobileWidth);
    const ratio = settings.rippleRatioMode === 'square'
        ? 1.0
        : clampNumber(settings.rippleAvatarRatio, 0.75, 2.2, DEFAULTS.rippleAvatarRatio);
    const corner = clampNumber(settings.rippleAvatarCorner, 0, 24, DEFAULTS.rippleAvatarCorner);
    const avaGap = clampNumber(settings.rippleAvatarGap, 0, 24, DEFAULTS.rippleAvatarGap);
    const hdrInset = clampNumber(settings.headerOuterInset, 0, 16, DEFAULTS.headerOuterInset);
    const cardWidthPct = clampNumber(settings.headerCardWidth, 40, 100, DEFAULTS.headerCardWidth);
    const cardHeightPx = clampNumber(settings.headerCardHeight, 0, 360, DEFAULTS.headerCardHeight);
    const padX = clampNumber(settings.textPaddingX, 0, 32, DEFAULTS.textPaddingX);
    const strength = clampNumber(settings.rippleFeatherStrength, 0, 100, DEFAULTS.rippleFeatherStrength);
    const rangePct = clampNumber(settings.rippleFeatherRange, 5, 80, DEFAULTS.rippleFeatherRange);
    const edgeAlpha = +(1 - strength / 100).toFixed(3);

    rootStyle.setProperty('--mlm-ripple-width', `${width}px`);
    rootStyle.setProperty('--mlm-ripple-mobile-width', `${mobileWidth}px`);
    rootStyle.setProperty('--mlm-ripple-ratio', String(ratio));
    rootStyle.setProperty('--mlm-ripple-corner', `${corner}px`);
    rootStyle.setProperty('--mlm-avatar-gap', `${avaGap}px`);
    rootStyle.setProperty('--mlm-header-inset', `${hdrInset}px`);
    rootStyle.setProperty('--mlm-card-width-ratio', (cardWidthPct / 100).toFixed(4));
    if (cardHeightPx > 0) rootStyle.setProperty('--mlm-card-custom-h', `${cardHeightPx}px`);
    else rootStyle.removeProperty('--mlm-card-custom-h');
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

    // Module 1: Header Card, Divider Opacity, Brightness & Hazard Bar
    const bgAlpha = +(clampNumber(settings.cardBgAlpha, 0, 95, DEFAULTS.cardBgAlpha) / 100).toFixed(2);
    const divAlpha = +(clampNumber(settings.cardDividerAlpha, 0, 100, DEFAULTS.cardDividerAlpha) / 100).toFixed(2);
    const divHoverAlpha = +Math.min(1, divAlpha * 1.65).toFixed(2);
    const outAlpha = +(clampNumber(settings.cardOuterLineAlpha, 0, 100, DEFAULTS.cardOuterLineAlpha) / 100).toFixed(2);
    const outHoverAlpha = +Math.min(1, outAlpha * 1.8).toFixed(2);
    const divHex = settings.cardDividerColor || DEFAULTS.cardDividerColor;
    const cardLeftHex = settings.cardLeftColor || DEFAULTS.cardLeftColor;
    const cardRightHex = settings.cardRightColor || DEFAULTS.cardRightColor;
    const cardBorderOp = +(clampNumber(settings.cardBorderOpacity, 0, 100, DEFAULTS.cardBorderOpacity) / 100).toFixed(2);
    const cardGlowSz = clampNumber(settings.cardGlowSize, 0, 28, DEFAULTS.cardGlowSize);
    const cardGlowAlpha = +(clampNumber(settings.cardGlowAlpha, 0, 100, DEFAULTS.cardGlowAlpha) / 100).toFixed(2);
    const cardBright = clampNumber(settings.cardBrightness, 50, 180, DEFAULTS.cardBrightness);

    rootStyle.setProperty('--mlm-card-bg', hexToRgba(settings.cardBgColor || DEFAULTS.cardBgColor, bgAlpha));
    rootStyle.setProperty('--mlm-card-divider-line', hexToRgba(divHex, divAlpha));
    rootStyle.setProperty('--mlm-card-divider-hover-line', hexToRgba(divHex, divHoverAlpha));
    rootStyle.setProperty('--mlm-card-outer-line', hexToRgba(divHex, outAlpha));
    rootStyle.setProperty('--mlm-card-outer-hover-line', hexToRgba(divHex, outHoverAlpha));
    rootStyle.setProperty('--mlm-card-left-color', cardLeftHex);
    rootStyle.setProperty('--mlm-card-right-color', cardRightHex);
    rootStyle.setProperty('--mlm-card-left-border', hexToRgba(cardLeftHex, cardBorderOp));
    rootStyle.setProperty('--mlm-card-right-border', hexToRgba(cardRightHex, cardBorderOp));
    rootStyle.setProperty('--mlm-card-blur', `${clampNumber(settings.cardBlur, 0, 20, DEFAULTS.cardBlur)}px`);
    rootStyle.setProperty('--mlm-card-border-w', `${clampNumber(settings.cardBorderWidth, 1, 6, DEFAULTS.cardBorderWidth)}px`);
    rootStyle.setProperty('--mlm-card-radius', `${clampNumber(settings.cardRadius, 0, 16, DEFAULTS.cardRadius)}px`);
    rootStyle.setProperty('--mlm-card-glow-size', `${cardGlowSz}px`);
    rootStyle.setProperty('--mlm-card-filter', cardBright === 100 ? 'none' : `brightness(${(cardBright / 100).toFixed(2)})`);
    if (cardGlowSz > 0 && cardGlowAlpha > 0) {
        const inL = hexToRgba(cardLeftHex, +(cardGlowAlpha * 0.34).toFixed(2));
        const inR = hexToRgba(cardRightHex, +(cardGlowAlpha * 0.36).toFixed(2));
        const outL = hexToRgba(cardLeftHex, +(cardGlowAlpha * 0.54).toFixed(2));
        const outR = hexToRgba(cardRightHex, +(cardGlowAlpha * 0.54).toFixed(2));
        rootStyle.setProperty(
            '--mlm-card-shadow',
            `inset 2px 0 ${(cardGlowSz * 0.8).toFixed(1)}px ${inL}, inset -2px 0 ${(cardGlowSz * 0.8).toFixed(1)}px ${inR}, 0 0 ${(cardGlowSz * 0.85).toFixed(1)}px ${outL}, 0 0 ${(cardGlowSz * 1.1).toFixed(1)}px ${outR}`,
        );
        const hInL = hexToRgba(cardLeftHex, +Math.min(1, cardGlowAlpha * 0.52).toFixed(2));
        const hInR = hexToRgba(cardRightHex, +Math.min(1, cardGlowAlpha * 0.55).toFixed(2));
        const hOutL = hexToRgba(cardLeftHex, +Math.min(1, cardGlowAlpha * 0.78).toFixed(2));
        const hOutR = hexToRgba(cardRightHex, +Math.min(1, cardGlowAlpha * 0.78).toFixed(2));
        rootStyle.setProperty(
            '--mlm-card-hover-shadow',
            `inset 3px 0 ${(cardGlowSz * 1.2).toFixed(1)}px ${hInL}, inset -3px 0 ${(cardGlowSz * 1.2).toFixed(1)}px ${hInR}, 0 0 ${(cardGlowSz * 1.35).toFixed(1)}px ${hOutL}, 0 0 ${(cardGlowSz * 1.65).toFixed(1)}px ${hOutR}`,
        );
    } else {
        rootStyle.setProperty('--mlm-card-shadow', 'none');
        rootStyle.setProperty('--mlm-card-hover-shadow', 'none');
    }

    const hazOp = +(clampNumber(settings.hazardOpacity, 10, 100, DEFAULTS.hazardOpacity) / 100).toFixed(2);
    const hazBright = clampNumber(settings.hazardBrightness, 50, 180, DEFAULTS.hazardBrightness);
    rootStyle.setProperty('--mlm-hazard-color-1', settings.hazardColor1 || DEFAULTS.hazardColor1);
    rootStyle.setProperty('--mlm-hazard-color-2', settings.hazardColor2 || DEFAULTS.hazardColor2);
    rootStyle.setProperty('--mlm-hazard-height', `${clampNumber(settings.hazardHeight, 2, 14, DEFAULTS.hazardHeight)}px`);
    rootStyle.setProperty('--mlm-hazard-opacity', String(hazOp));
    rootStyle.setProperty('--mlm-hazard-filter', hazBright === 100 ? 'none' : `brightness(${(hazBright / 100).toFixed(2)})`);
    const hazGlowSz = clampNumber(settings.hazardGlowSize, 0, 32, DEFAULTS.hazardGlowSize);
    const hazGlowAlpha = +(clampNumber(settings.hazardGlowAlpha, 0, 100, DEFAULTS.hazardGlowAlpha) / 100).toFixed(2);
    const hazSpeed = clampNumber(settings.hazardSpeed, 0, 8, DEFAULTS.hazardSpeed);
    const hazGlowHex = settings.hazardGlowColor || DEFAULTS.hazardGlowColor;
    rootStyle.setProperty('--mlm-hazard-glow-size', `${hazGlowSz}px`);
    if (settings.hazardGlowEnabled !== false && hazGlowSz > 0 && hazGlowAlpha > 0) {
        const core = hexToRgba(hazGlowHex, hazGlowAlpha);
        const aura = hexToRgba(hazGlowHex, +(hazGlowAlpha * 0.48).toFixed(2));
        rootStyle.setProperty('--mlm-hazard-shadow', `0 0 ${hazGlowSz}px ${core}, 0 0 ${(hazGlowSz * 1.75).toFixed(1)}px ${aura}`);
    } else {
        rootStyle.setProperty('--mlm-hazard-shadow', 'none');
    }
    rootStyle.setProperty('--mlm-hazard-anim', hazSpeed <= 0 ? 'none' : `mlm-hazard-scroll ${hazSpeed}s infinite linear`);

    // Module 2: Name (True Multi-Layer Stacked Glow + Opacity + Brightness) & Timestamp
    const nameSz = clampNumber(settings.nameFontSize, 0, 30, 0);
    if (nameSz > 0) rootStyle.setProperty('--mlm-name-size', `${nameSz}px`);
    else rootStyle.removeProperty('--mlm-name-size');
    const nameColor = settings.nameColor || DEFAULTS.nameColor;
    const nameGlowHex = settings.nameGlowColor || DEFAULTS.nameGlowColor;
    const nameGlowSz = clampNumber(settings.nameGlowSize, 0, 24, DEFAULTS.nameGlowSize);
    const nameGlowAlpha = +(clampNumber(settings.nameGlowAlpha, 0, 100, DEFAULTS.nameGlowAlpha) / 100).toFixed(2);
    const nameOp = +(clampNumber(settings.nameOpacity, 20, 100, DEFAULTS.nameOpacity) / 100).toFixed(2);
    const nameBright = clampNumber(settings.nameBrightness, 50, 180, DEFAULTS.nameBrightness);

    rootStyle.setProperty('--mlm-name-color', nameColor);
    rootStyle.setProperty('--mlm-name-opacity', String(nameOp));
    rootStyle.setProperty('--mlm-name-glow-color', nameGlowHex);
    rootStyle.setProperty('--mlm-name-glow-size', `${nameGlowSz}px`);
    if (nameGlowSz > 0 && nameGlowAlpha > 0) {
        const coreR = Math.max(1, +(nameGlowSz * 0.28).toFixed(1));
        const outerR = +(nameGlowSz * 1.85).toFixed(1);
        const coreRgba = hexToRgba(nameGlowHex, +Math.min(1, nameGlowAlpha * 1.15).toFixed(2));
        const midRgba = hexToRgba(nameGlowHex, nameGlowAlpha);
        const outerRgba = hexToRgba(nameGlowHex, +(nameGlowAlpha * 0.68).toFixed(2));
        rootStyle.setProperty(
            '--mlm-name-text-shadow',
            `0 0 ${coreR}px ${coreRgba}, 0 0 ${nameGlowSz}px ${midRgba}, 0 0 ${outerR}px ${outerRgba}`,
        );
    } else {
        rootStyle.setProperty('--mlm-name-text-shadow', 'none');
    }
    const nameFilterParts = [];
    if (nameBright !== 100) nameFilterParts.push(`brightness(${(nameBright / 100).toFixed(2)})`);
    if (nameGlowSz > 0 && nameGlowAlpha > 0) {
        const emojiR = Math.max(1, +(nameGlowSz * 0.55).toFixed(1));
        nameFilterParts.push(`drop-shadow(0 0 ${emojiR}px ${hexToRgba(nameGlowHex, +(nameGlowAlpha * 0.72).toFixed(2))})`);
    }
    rootStyle.setProperty('--mlm-name-filter', nameFilterParts.length ? nameFilterParts.join(' ') : 'none');

    const tsOp = +(clampNumber(settings.tsOpacity, 20, 100, DEFAULTS.tsOpacity) / 100).toFixed(2);
    const tsBright = clampNumber(settings.tsBrightness, 50, 180, DEFAULTS.tsBrightness);
    const tsGlowAlpha = +(clampNumber(settings.tsGlowAlpha, 0, 100, DEFAULTS.tsGlowAlpha) / 100).toFixed(2);
    const tsOffset = clampNumber(settings.tsGlitchOffset, 0, 6, DEFAULTS.tsGlitchOffset);
    const tsGlowSz = clampNumber(settings.tsGlowSize, 0, 12, DEFAULTS.tsGlowSize);
    const tsLeftHex = settings.tsGlowLeftColor || DEFAULTS.tsGlowLeftColor;
    const tsRightHex = settings.tsGlowRightColor || DEFAULTS.tsGlowRightColor;
    rootStyle.setProperty('--mlm-ts-size', `${clampNumber(settings.tsFontSize, 10, 28, DEFAULTS.tsFontSize)}px`);
    rootStyle.setProperty('--mlm-ts-color', settings.tsColor || DEFAULTS.tsColor);
    rootStyle.setProperty('--mlm-ts-opacity', String(tsOp));
    rootStyle.setProperty('--mlm-ts-glow-left', hexToRgba(tsLeftHex, tsGlowAlpha));
    rootStyle.setProperty('--mlm-ts-glow-right', hexToRgba(tsRightHex, tsGlowAlpha));
    rootStyle.setProperty('--mlm-ts-offset', `${tsOffset}px`);
    rootStyle.setProperty('--mlm-ts-glow-size', `${tsGlowSz}px`);
    const tsFilterParts = [];
    if (tsBright !== 100) tsFilterParts.push(`brightness(${(tsBright / 100).toFixed(2)})`);
    if (tsGlowAlpha > 0 && (tsOffset > 0 || tsGlowSz > 0)) {
        tsFilterParts.push(`drop-shadow(${-tsOffset}px -1px ${tsGlowSz}px ${hexToRgba(tsLeftHex, tsGlowAlpha)})`);
        tsFilterParts.push(`drop-shadow(${tsOffset}px 1px ${tsGlowSz}px ${hexToRgba(tsRightHex, tsGlowAlpha)})`);
        if (tsGlowSz > 0) {
            tsFilterParts.push(`drop-shadow(0 0 ${(tsGlowSz * 3).toFixed(1)}px ${hexToRgba(tsRightHex, +(tsGlowAlpha * 0.48).toFixed(2))})`);
        }
    }
    rootStyle.setProperty('--mlm-ts-filter', tsFilterParts.length ? tsFilterParts.join(' ') : 'none');

    // Module 3: 2nd-Row Action Icons & Stats
    const actOp = +(clampNumber(settings.actionsOpacity, 20, 100, DEFAULTS.actionsOpacity) / 100).toFixed(2);
    const actBright = +(clampNumber(settings.actionsBrightness, 50, 180, DEFAULTS.actionsBrightness) / 100).toFixed(2);
    rootStyle.setProperty('--mlm-actions-opacity', String(actOp));
    rootStyle.setProperty('--mlm-actions-brightness', String(actBright));
    rootStyle.setProperty('--mlm-actions-size', `${clampNumber(settings.actionsSize, 10, 24, DEFAULTS.actionsSize)}px`);
    rootStyle.setProperty('--mlm-actions-color', settings.actionsColor || DEFAULTS.actionsColor);
    rootStyle.setProperty('--mlm-actions-idle-glow-color', settings.actionsIdleGlowColor || DEFAULTS.actionsIdleGlowColor);
    rootStyle.setProperty('--mlm-actions-idle-glow-size', `${clampNumber(settings.actionsIdleGlowSize, 0, 14, DEFAULTS.actionsIdleGlowSize)}px`);
    rootStyle.setProperty('--mlm-actions-hover-color', settings.actionsHoverColor || DEFAULTS.actionsHoverColor);
    rootStyle.setProperty('--mlm-actions-glow-color', settings.actionsGlowColor || DEFAULTS.actionsGlowColor);
    rootStyle.setProperty('--mlm-actions-glow-size', `${clampNumber(settings.actionsGlowSize, 0, 20, DEFAULTS.actionsGlowSize)}px`);

    const metaOp = +(clampNumber(settings.metaOpacity, 20, 100, DEFAULTS.metaOpacity) / 100).toFixed(2);
    const metaBright = +(clampNumber(settings.metaBrightness, 50, 180, DEFAULTS.metaBrightness) / 100).toFixed(2);
    const metaGlowAlpha = +(clampNumber(settings.metaGlowAlpha, 0, 100, DEFAULTS.metaGlowAlpha) / 100).toFixed(2);
    rootStyle.setProperty('--mlm-meta-opacity', String(metaOp));
    rootStyle.setProperty('--mlm-meta-brightness', String(metaBright));
    rootStyle.setProperty('--mlm-meta-size-3col', `${clampNumber(settings.metaSize3Col, 10, 26, DEFAULTS.metaSize3Col)}px`);
    rootStyle.setProperty('--mlm-meta-size-4col', `${clampNumber(settings.metaSize4Col, 9, 22, DEFAULTS.metaSize4Col)}px`);
    rootStyle.setProperty('--mlm-meta-glow-size', `${clampNumber(settings.metaGlowSize, 0, 20, DEFAULTS.metaGlowSize)}px`);
    rootStyle.setProperty('--mlm-meta-id-color', settings.metaIdColor || DEFAULTS.metaIdColor);
    rootStyle.setProperty('--mlm-meta-id-glow', hexToRgba(settings.metaIdGlowColor || DEFAULTS.metaIdGlowColor, metaGlowAlpha));
    rootStyle.setProperty('--mlm-meta-timer-color', settings.metaTimerColor || DEFAULTS.metaTimerColor);
    rootStyle.setProperty('--mlm-meta-timer-glow', hexToRgba(settings.metaTimerGlowColor || DEFAULTS.metaTimerGlowColor, metaGlowAlpha));
    rootStyle.setProperty('--mlm-meta-upload-color', settings.metaUploadColor || DEFAULTS.metaUploadColor);
    rootStyle.setProperty('--mlm-meta-upload-glow', hexToRgba(settings.metaUploadGlowColor || DEFAULTS.metaUploadGlowColor, metaGlowAlpha));
    rootStyle.setProperty('--mlm-meta-token-color', settings.metaTokenColor || DEFAULTS.metaTokenColor);
    rootStyle.setProperty('--mlm-meta-token-glow', hexToRgba(settings.metaTokenGlowColor || DEFAULTS.metaTokenGlowColor, metaGlowAlpha));

    // Module 4: 4th-Cell Model Badge & Separate Row Position Offset
    const rowOffset = clampNumber(settings.modelRowOffset, -100, 100, DEFAULTS.modelRowOffset);
    const growLeft = +((rowOffset + 100) / 200).toFixed(4);
    const growRight = +(1 - growLeft).toFixed(4);
    const modelOp = +(clampNumber(settings.modelOpacity, 20, 100, DEFAULTS.modelOpacity) / 100).toFixed(2);
    const modelBright = +(clampNumber(settings.modelBrightness, 50, 180, DEFAULTS.modelBrightness) / 100).toFixed(2);
    const modelGlowAlpha = +(clampNumber(settings.modelGlowAlpha, 0, 100, DEFAULTS.modelGlowAlpha) / 100).toFixed(2);
    rootStyle.setProperty('--mlm-model-row-grow-left', String(growLeft));
    rootStyle.setProperty('--mlm-model-row-grow-right', String(growRight));
    rootStyle.setProperty('--mlm-model-icon-size', `${clampNumber(settings.modelIconSize, 10, 28, DEFAULTS.modelIconSize)}px`);
    rootStyle.setProperty('--mlm-model-font-size', `${clampNumber(settings.modelFontSize, 8, 20, DEFAULTS.modelFontSize)}px`);
    rootStyle.setProperty('--mlm-model-text-color', settings.modelTextColor || DEFAULTS.modelTextColor);
    rootStyle.setProperty('--mlm-model-opacity', String(modelOp));
    rootStyle.setProperty('--mlm-model-brightness', String(modelBright));
    rootStyle.setProperty('--mlm-model-glow-color', hexToRgba(settings.modelGlowColor || DEFAULTS.modelGlowColor, modelGlowAlpha));
    rootStyle.setProperty('--mlm-model-glow-size', `${clampNumber(settings.modelGlowSize, 0, 18, DEFAULTS.modelGlowSize)}px`);

    // Module 5: Morphing Diamond & Built-in Typing Indicator
    const typingOp = +(clampNumber(settings.typingOpacity, 20, 100, DEFAULTS.typingOpacity) / 100).toFixed(2);
    const typingBright = clampNumber(settings.typingBrightness, 50, 180, DEFAULTS.typingBrightness);
    rootStyle.setProperty('--mlm-diamond-size', `${clampNumber(settings.diamondSize, 7, 22, DEFAULTS.diamondSize)}px`);
    rootStyle.setProperty('--mlm-typing-font-size', `${clampNumber(settings.typingFontSize, 11, 24, DEFAULTS.typingFontSize)}px`);
    rootStyle.setProperty('--mlm-typing-opacity', String(typingOp));
    rootStyle.setProperty('--mlm-typing-filter', typingBright === 100 ? 'none' : `brightness(${(typingBright / 100).toFixed(2)})`);
    rootStyle.setProperty('--mlm-diamond-color', settings.diamondColor || DEFAULTS.diamondColor);
    rootStyle.setProperty('--mlm-diamond-glow-color', settings.diamondGlowColor || DEFAULTS.diamondGlowColor);
    rootStyle.setProperty('--mlm-diamond-glow-size', `${clampNumber(settings.diamondGlowSize, 0, 22, DEFAULTS.diamondGlowSize)}px`);
    rootStyle.setProperty('--mlm-scan-color-1', settings.scanColor1 || DEFAULTS.scanColor1);
    rootStyle.setProperty('--mlm-scan-color-2', settings.scanColor2 || DEFAULTS.scanColor2);

    // Module 8: Message Body Spacing, Line-Height, Global Blur, Last-Mes Beam & Body Style
    const mesTintAlpha = +(clampNumber(settings.mesBgAlpha, 0, 50, DEFAULTS.mesBgAlpha) / 100).toFixed(2);
    const globalBlur = clampNumber(settings.globalBlurStrength, 0, 40, DEFAULTS.globalBlurStrength);
    const inputBlur = clampNumber(settings.inputBackdropBlur, 0, 40, DEFAULTS.inputBackdropBlur);
    rootStyle.setProperty('--mlm-mes-tint-bg', `rgba(0, 0, 0, ${mesTintAlpha})`);
    rootStyle.setProperty('--mlm-global-blur', `${globalBlur}px`);
    rootStyle.setProperty('--mlm-global-blur-num', String(globalBlur));
    rootStyle.setProperty('--mlm-input-backdrop-blur', `${inputBlur}px`);

    const lastColor1 = settings.lastMesBeamColor || DEFAULTS.lastMesBeamColor;
    const lastColor2 = settings.lastMesBeamColor2 || DEFAULTS.lastMesBeamColor2;
    const lastMode = settings.lastMesBeamMode || 'beam_sweep';
    const lastGlowSz = clampNumber(settings.lastMesBeamGlow, 0, 32, DEFAULTS.lastMesBeamGlow);
    const lastGlowAlpha = +(clampNumber(settings.lastMesBeamGlowAlpha, 0, 100, DEFAULTS.lastMesBeamGlowAlpha) / 100).toFixed(2);
    const lastOp = +(clampNumber(settings.lastMesBeamOpacity, 10, 100, DEFAULTS.lastMesBeamOpacity) / 100).toFixed(2);
    const lastBright = +(clampNumber(settings.lastMesBeamBrightness, 50, 200, DEFAULTS.lastMesBeamBrightness) / 100).toFixed(2);
    const lastBasePct = clampNumber(settings.lastMesBeamBaseAlpha, 0, 100, DEFAULTS.lastMesBeamBaseAlpha);
    rootStyle.setProperty('--mlm-last-beam-color', lastColor1);
    rootStyle.setProperty('--mlm-last-beam-color-2', lastColor2);
    rootStyle.setProperty('--mlm-last-beam-width', `${clampNumber(settings.lastMesBeamWidth, 0.5, 5, DEFAULTS.lastMesBeamWidth)}px`);
    rootStyle.setProperty('--mlm-last-beam-speed', `${clampNumber(settings.lastMesBeamSpeed, 0.8, 12, DEFAULTS.lastMesBeamSpeed)}s`);
    rootStyle.setProperty('--mlm-last-beam-radius', `${clampNumber(settings.lastMesBeamRadius, 0, 24, DEFAULTS.lastMesBeamRadius)}px`);
    rootStyle.setProperty('--mlm-last-beam-glow', `${lastGlowSz}px`);
    rootStyle.setProperty('--mlm-last-beam-opacity', String(lastOp));
    rootStyle.setProperty('--mlm-last-beam-brightness', String(lastBright));
    rootStyle.setProperty('--mlm-last-beam-base-pct', `${lastBasePct}%`);
    if (lastGlowSz > 0 && lastGlowAlpha > 0) {
        const useDualGlow = (lastMode === 'dual_sweep' || lastMode === 'conic_chase' || lastMode === 'dual_breathe' || lastMode === 'static_neon');
        const effAlpha = +Math.min(1, lastGlowAlpha * Math.max(0.65, lastBright)).toFixed(2);
        const cA = lastMode === 'janitor_oklch' ? '#a855f7' : lastColor1;
        const cB = lastMode === 'janitor_oklch' ? '#22d3ee' : (useDualGlow ? lastColor2 : lastColor1);
        const gOuter = hexToRgba(cA, effAlpha);
        const gInsetCore = hexToRgba(cA, +Math.min(1, effAlpha * 0.85).toFixed(2));
        const gInsetWide = hexToRgba(cB, +(effAlpha * 0.62).toFixed(2));
        const tightR = Math.max(4, +(lastGlowSz * 0.42).toFixed(1));
        const wideR = Math.max(10, +(lastGlowSz * 1.15).toFixed(1));
        rootStyle.setProperty(
            '--mlm-last-beam-shadow',
            `0 0 ${lastGlowSz}px ${gOuter}, inset 0 0 ${tightR}px ${gInsetCore}, inset 0 0 ${wideR}px ${gInsetWide}`,
        );
    } else {
        rootStyle.setProperty('--mlm-last-beam-shadow', 'none');
    }

    const bodyOp = +(clampNumber(settings.bodyOpacity, 20, 100, DEFAULTS.bodyOpacity) / 100).toFixed(2);
    const bodyBright = clampNumber(settings.bodyBrightness, 50, 180, DEFAULTS.bodyBrightness);
    const bodyGlowSz = clampNumber(settings.bodyGlowSize, 0, 14, DEFAULTS.bodyGlowSize);
    const bodyGlowAlpha = +(clampNumber(settings.bodyGlowAlpha, 0, 100, DEFAULTS.bodyGlowAlpha) / 100).toFixed(2);
    const bodyGlowHex = settings.bodyGlowColor || DEFAULTS.bodyGlowColor;
    rootStyle.setProperty('--mlm-body-line-height', String(clampNumber(settings.bodyLineHeight, 1.2, 2.2, DEFAULTS.bodyLineHeight)));
    rootStyle.setProperty('--mlm-body-para-gap', `${clampNumber(settings.bodyParaGap, 0.2, 2.5, DEFAULTS.bodyParaGap)}em`);
    rootStyle.setProperty('--mlm-body-size', `${clampNumber(settings.bodyFontSize, 12, 24, DEFAULTS.bodyFontSize)}px`);
    rootStyle.setProperty('--mlm-body-color', settings.bodyColor || DEFAULTS.bodyColor);
    rootStyle.setProperty('--mlm-body-opacity', String(bodyOp));
    rootStyle.setProperty('--mlm-body-glow-color', bodyGlowHex);
    rootStyle.setProperty('--mlm-body-glow-size', `${bodyGlowSz}px`);
    const bodyFilterParts = [];
    if (bodyBright !== 100) bodyFilterParts.push(`brightness(${(bodyBright / 100).toFixed(2)})`);
    if (bodyGlowSz > 0 && bodyGlowAlpha > 0) {
        bodyFilterParts.push(`drop-shadow(0 0 ${bodyGlowSz}px ${hexToRgba(bodyGlowHex, bodyGlowAlpha)})`);
    }
    rootStyle.setProperty('--mlm-body-filter', bodyFilterParts.length ? bodyFilterParts.join(' ') : 'none');

    // Module 9: Bottom Input Bar Outer FX & Placeholder
    const inputBgAlpha = +(clampNumber(settings.inputBgAlpha, 0, 96, DEFAULTS.inputBgAlpha) / 100).toFixed(2);
    const inputGlowAlpha = +(clampNumber(settings.inputGlowAlpha, 0, 100, DEFAULTS.inputGlowAlpha) / 100).toFixed(2);
    const inputBorderOp = +(clampNumber(settings.inputBorderOpacity, 10, 100, DEFAULTS.inputBorderOpacity) / 100).toFixed(2);
    const inputBorderBright = clampNumber(settings.inputBorderBrightness, 50, 200, DEFAULTS.inputBorderBrightness);
    const phAlpha = +(clampNumber(settings.inputPlaceholderAlpha, 15, 100, DEFAULTS.inputPlaceholderAlpha) / 100).toFixed(2);
    rootStyle.setProperty('--mlm-input-bg', inputBgAlpha <= 0 ? 'transparent' : hexToRgba(settings.inputBgColor || DEFAULTS.inputBgColor, inputBgAlpha));
    rootStyle.setProperty('--mlm-input-color-1', settings.inputColor1 || DEFAULTS.inputColor1);
    rootStyle.setProperty('--mlm-input-color-2', settings.inputColor2 || DEFAULTS.inputColor2);
    rootStyle.setProperty('--mlm-input-speed', `${clampNumber(settings.inputAnimSpeed, 0.8, 12, DEFAULTS.inputAnimSpeed)}s`);
    rootStyle.setProperty('--mlm-input-border-w', `${clampNumber(settings.inputBorderWidth, 1, 5, DEFAULTS.inputBorderWidth)}px`);
    rootStyle.setProperty('--mlm-input-radius', `${clampNumber(settings.inputBorderRadius, 0, 24, DEFAULTS.inputBorderRadius)}px`);
    rootStyle.setProperty('--mlm-input-glow-blur', `${clampNumber(settings.inputGlowBlur, 0, 24, DEFAULTS.inputGlowBlur)}px`);
    rootStyle.setProperty('--mlm-input-glow-alpha', String(inputGlowAlpha));
    rootStyle.setProperty('--mlm-input-border-opacity', String(inputBorderOp));
    rootStyle.setProperty('--mlm-input-border-filter', inputBorderBright === 100 ? 'none' : `brightness(${(inputBorderBright / 100).toFixed(2)})`);
    rootStyle.setProperty('--mlm-placeholder-color', settings.inputPlaceholderColor || DEFAULTS.inputPlaceholderColor);
    rootStyle.setProperty('--mlm-placeholder-alpha', String(phAlpha));

    // Smooth Gliding Typing Caret (Obsidian Prism-inspired)
    const caretColor = settings.smoothCaretColor || DEFAULTS.smoothCaretColor;
    const caretGlow  = clampNumber(settings.smoothCaretGlow, 0, 18, DEFAULTS.smoothCaretGlow);
    const caretW     = clampNumber(settings.smoothCaretWidth, 1.5, 5, DEFAULTS.smoothCaretWidth);
    const caretMs    = clampNumber(settings.smoothCaretSpeed, 20, 160, DEFAULTS.smoothCaretSpeed);
    const caretOp    = +(clampNumber(settings.smoothCaretOpacity, 20, 100, DEFAULTS.smoothCaretOpacity) / 100).toFixed(2);
    const caretBright = +(clampNumber(settings.smoothCaretBrightness, 50, 200, DEFAULTS.smoothCaretBrightness) / 100).toFixed(2);
    rootStyle.setProperty('--mlm-caret-color', caretColor);
    rootStyle.setProperty('--mlm-caret-glow', `${caretGlow}px`);
    rootStyle.setProperty('--mlm-caret-width', `${caretW}px`);
    rootStyle.setProperty('--mlm-caret-speed', `${caretMs}ms`);
    rootStyle.setProperty('--mlm-caret-opacity', String(caretOp));
    rootStyle.setProperty('--mlm-caret-brightness', String(caretBright));

    // Optional host #top-bar icon size & bar height overrides (0 = follow native)
    const tbIconSz = clampNumber(settings.topBarIconSize, 0, 40, 0);
    const tbHeight = clampNumber(settings.topBarHeight, 0, 64, 0);
    if (tbIconSz >= 12) rootStyle.setProperty('--mlm-host-topbar-icon-size', `${tbIconSz}px`);
    else rootStyle.removeProperty('--mlm-host-topbar-icon-size');
    if (tbHeight >= 24) rootStyle.setProperty('--mlm-host-topbar-height', `${tbHeight}px`);
    else rootStyle.removeProperty('--mlm-host-topbar-height');

    // Per-Module Typography & Cloud Font Vault Repo
    const repoSlug = settings.fontVaultRepo || '';
    setActiveFontVaultRepo(repoSlug);
    const fontPairs = [
        ['--mlm-font-name',        settings.fontName],
        ['--mlm-font-timestamp',   settings.fontTimestamp],
        ['--mlm-font-meta',        settings.fontMeta],
        ['--mlm-font-model',       settings.fontModel],
        ['--mlm-font-typing',      settings.fontTyping],
        ['--mlm-font-body',        settings.fontBody],
        ['--mlm-font-placeholder', settings.fontPlaceholder],
    ];
    for (const [cssVar, rawVal] of fontPairs) {
        const resolved = resolveFontValueToCss(rawVal, repoSlug);
        if (resolved) rootStyle.setProperty(cssVar, resolved);
        else rootStyle.removeProperty(cssVar);
    }
}

function computeExpectedBodyClasses(settings) {
    const repoSlug   = settings.fontVaultRepo || '';
    const layoutOn   = !_disabledByHook && !!settings.enabled && !(settings.disableOnWideScreens && isWideViewport());
    const rippleOn   = !_disabledByHook && !!settings.enabled && !!settings.rippleAvatarEnabled;
    const featherOn  = rippleOn && !!settings.rippleFeatherEnabled;
    const hideUserOn = rippleOn && !!settings.rippleHideUserAvatar;

    return {
        [CLASS_ACTIVE]:         layoutOn,
        [CLASS_WRAP]:           layoutOn && !!settings.enableTextWrap,
        [CLASS_FORCE_LEFT]:     layoutOn && !!settings.forceUserAvatarLeft,
        [CLASS_TEXT_JUSTIFY]:   layoutOn && !!settings.textJustifyEnabled,
        [CLASS_HIDE_SCROLLBAR]: layoutOn && !!settings.hideScrollbarEnabled,
        [CLASS_MES_TINT]:       layoutOn && !!settings.mesBgTintEnabled,
        [CLASS_LAST_MES_BEAM]:  layoutOn && !!settings.lastMesBeamEnabled,
        [CLASS_LAST_BEAM_GEN]:  layoutOn && !!settings.lastMesBeamEnabled && !!settings.lastMesOnlyGenerating,
        [CLASS_RIPPLE]:         rippleOn,
        [CLASS_RIPPLE_FEATHER]: featherOn,
        [CLASS_RIPPLE_NO_USER]: hideUserOn,
        [CLASS_HEADER_CARD]:    layoutOn && !!settings.headerCardEnabled,
        [CLASS_HEADER_HOVER]:   layoutOn && !!settings.headerCardEnabled && !!settings.headerHoverEnabled,
        [CLASS_CARD_CUSTOM_W]:  layoutOn && !!settings.headerCardEnabled && clampNumber(settings.headerCardWidth, 40, 100, 100) < 100,
        [CLASS_CARD_CUSTOM_H]:  layoutOn && !!settings.headerCardEnabled && clampNumber(settings.headerCardHeight, 0, 360, 0) > 0,
        [CLASS_HAZARD_BAR]:     layoutOn && !!settings.hazardBarEnabled,
        [CLASS_HIDE_NATIVE_Q]:  layoutOn && !!settings.hideNativeQuestionIcon,
        [CLASS_BUILTIN_TYPING]: layoutOn && !!settings.builtinTypingEnabled,
        [CLASS_TYPING_DIAMOND]: layoutOn && !!settings.enhanceTypingIndicator,
        [CLASS_NAME_SIZE]:      layoutOn && clampNumber(settings.nameFontSize, 0, 30, 0) > 0,
        [CLASS_ACTIONS_STYLE]:  layoutOn && !!settings.actionsStyleEnabled,
        [CLASS_ACTIONS_AUTOFIT]: layoutOn && settings.actionsAutoFit !== false,
        [CLASS_BODY_SPACING]:   layoutOn && !!settings.bodySpacingEnabled,
        [CLASS_BODY_STYLE]:     layoutOn && !!settings.bodyStyleEnabled,
        [CLASS_GLOBAL_BLUR]:    layoutOn && !!settings.globalBlurEnabled,
        [CLASS_INPUT_BLUR]:     layoutOn && !!settings.inputBlurEnabled,
        [CLASS_INPUT_FOCUS]:    layoutOn && !!settings.inputFocusOnly,
        [CLASS_PH_STYLE]:       layoutOn && !!settings.inputPlaceholderStyleEnabled,
        [CLASS_FUSE_WAND]:      layoutOn && !!settings.leftFuseWandEnabled,
        [CLASS_FLOOR_NAV]:      layoutOn && settings.floorNavEnabled !== false,
        [CLASS_FONT_NAME]:      layoutOn && !!resolveFontValueToCss(settings.fontName, repoSlug),
        [CLASS_FONT_TIMESTAMP]: layoutOn && !!resolveFontValueToCss(settings.fontTimestamp, repoSlug),
        [CLASS_FONT_META]:      layoutOn && !!resolveFontValueToCss(settings.fontMeta, repoSlug),
        [CLASS_FONT_MODEL]:     layoutOn && !!resolveFontValueToCss(settings.fontModel, repoSlug),
        [CLASS_FONT_TYPING]:    layoutOn && !!resolveFontValueToCss(settings.fontTyping, repoSlug),
        [CLASS_FONT_BODY]:      layoutOn && !!resolveFontValueToCss(settings.fontBody, repoSlug),
        [CLASS_FONT_PH]:        layoutOn && !!resolveFontValueToCss(settings.fontPlaceholder, repoSlug),
        [CLASS_TB_AUTOFIT]:     !_disabledByHook && !!settings.enabled && settings.topBarAutoFitEnabled !== false,
        [CLASS_TB_CUSTOM_ICON]: !_disabledByHook && !!settings.enabled && clampNumber(settings.topBarIconSize, 0, 40, 0) >= 12,
        [CLASS_TB_CUSTOM_H]:    !_disabledByHook && !!settings.enabled && clampNumber(settings.topBarHeight, 0, 64, 0) >= 24,
        [CLASS_AUTO_ALLOW_RE]:  !_disabledByHook && !!settings.enabled && !!settings.autoAllowSlowRegex,
        [CLASS_SWIPE_TAP_FIX]:  !_disabledByHook && !!settings.enabled && settings.swipeCounterTapFixEnabled !== false,
    };
}

function syncBodyClasses(settings) {
    if (!document.body) return;
    _isSyncingBody = true;
    try {
        const expected = computeExpectedBodyClasses(settings);
        for (const [cls, on] of Object.entries(expected)) {
            document.body.classList.toggle(cls, on);
        }
        const active = !_disabledByHook && !!settings.enabled;
        if (active) {
            document.body.dataset.mlmInputFx = settings.inputBorderMode || 'classic_dual_rgb';
            document.body.dataset.mlmLastFx = settings.lastMesBeamMode || 'beam_sweep';
        } else {
            delete document.body.dataset.mlmInputFx;
            delete document.body.dataset.mlmLastFx;
        }
    } finally {
        _isSyncingBody = false;
    }
}

function syncModules(settings) {
    const active     = !_disabledByHook && !!settings.enabled;
    const rippleOn   = active && !!settings.rippleAvatarEnabled;
    const originalOn = rippleOn && !!settings.rippleUseOriginalAvatar;

    if (originalOn) {
        activateAvatarEnhancer();
    } else {
        deactivateAvatarEnhancer();
    }

    if (active && settings.screenshotEnabled !== false) {
        activateMessageScreenshot({
            hideActionsRow: !!settings.screenshotHideActionsRow,
            format:         settings.screenshotFormat || 'png',
            bgMode:         settings.screenshotBgMode || 'theme_dark',
        });
    } else {
        deactivateMessageScreenshot();
    }

    if (active && (rippleOn || settings.relocateMesMeta || settings.headerCardEnabled || settings.hideAllActionsRow || settings.actionsAutoFit !== false || (Array.isArray(settings.hiddenActionKeys) && settings.hiddenActionKeys.length > 0))) {
        activateMesMeta({
            relocateEnabled:         !!settings.relocateMesMeta,
            headerCardEnabled:       !!settings.headerCardEnabled,
            liveMetaMotionEnabled:   !!settings.liveMetaMotionEnabled,
            forceUserAvatarLeft:     !!settings.forceUserAvatarLeft,
            hideAllActionsRow:       !!settings.hideAllActionsRow,
            actionsAutoFit:          settings.actionsAutoFit !== false,
            actionsSize:             clampNumber(settings.actionsSize, 10, 24, DEFAULTS.actionsSize),
            actionsStyleEnabled:     !!settings.actionsStyleEnabled,
            hiddenActionKeys:        settings.hiddenActionKeys,
            modelBadgeEnabled:       !!settings.modelBadgeEnabled,
            modelCustomName:         settings.modelCustomName,
            modelIconId:             settings.modelIconId,
            modelBadgeDisplay:       settings.modelBadgeDisplay,
            modelGridMode:           settings.modelGridMode,
            modelPreferNativeExtra:  !!settings.modelPreferNativeExtra,
            userShowPromptTokens:    settings.userShowPromptTokens !== false,
            userPromptTokenFormat:   settings.userPromptTokenFormat || 'arrow_full',
            rippleAvatarEnabled:      rippleOn,
            rippleMatchCardHeight:    settings.rippleMatchCardHeight !== false,
            rippleRatioMode:          settings.rippleRatioMode || 'fixed',
            rippleAvatarWidth:        clampNumber(settings.rippleAvatarWidth, 60, 360, DEFAULTS.rippleAvatarWidth),
            rippleAvatarHeight:       clampNumber(settings.rippleAvatarHeight, 0, 480, DEFAULTS.rippleAvatarHeight),
            rippleAvatarMobileWidth:  clampNumber(settings.rippleAvatarMobileWidth, 40, 240, DEFAULTS.rippleAvatarMobileWidth),
            rippleAvatarMobileHeight: clampNumber(settings.rippleAvatarMobileHeight, 0, 360, DEFAULTS.rippleAvatarMobileHeight),
            rippleAvatarRatio:        clampNumber(settings.rippleAvatarRatio, 0.75, 2.2, DEFAULTS.rippleAvatarRatio),
            headerCardWidth:          clampNumber(settings.headerCardWidth, 40, 100, DEFAULTS.headerCardWidth),
            headerCardHeight:         clampNumber(settings.headerCardHeight, 0, 360, DEFAULTS.headerCardHeight),
        });
    } else {
        deactivateMesMeta();
    }

    if (active && settings.builtinTypingEnabled) {
        activateTypingIndicator({
            builtinEnabled:  !!settings.builtinTypingEnabled,
            placement:       settings.typingPlacement || 'replace_input',
            customText:      settings.typingCustomText,
            hideOnStream:    !!settings.typingHideOnStream,
            showElapsed:     !!settings.typingShowElapsed,
            modelCustomName: settings.modelCustomName,
        });
    } else {
        deactivateTypingIndicator();
    }

    if (active) {
        activateInputBar({
            placeholderEnabled: !!settings.inputPlaceholderEnabled,
            placeholderText:    settings.inputPlaceholderText,
            noConnText:         settings.inputNoConnText,
            modelCustomName:    settings.modelCustomName,
            fuseWandEnabled:    !!settings.leftFuseWandEnabled,
            hideLowFreqOptions: !!settings.hideLowFreqOptions,
            hiddenOptionIds:    settings.hiddenOptionIds,
            rightToolbarMode:   settings.rightToolbarMode || 'smart',
        });
    } else {
        deactivateInputBar();
    }

    const desktop = isWideViewport();
    const zoomOn = active && (desktop ? !!settings.avatarZoomDesktop : !!settings.avatarZoomMobile);
    if (zoomOn) {
        activateAvatarZoom(!desktop, !!settings.avatarZoomCloseOutside);
    } else {
        deactivateAvatarZoom();
    }

    if (active && settings.floorNavEnabled !== false) {
        activateFloorNavigator();
    } else {
        deactivateFloorNavigator();
    }

    if (active && settings.autoLatestOnEnterEnabled !== false) {
        activateChatScrollGuard({
            alignMode:        settings.autoLatestAlignMode || 'top',
            scrollOnUserSend: !!settings.autoScrollOnUserSend,
        });
    } else {
        deactivateChatScrollGuard();
    }

    if (active && settings.smoothCaretEnabled !== false) {
        activateSmoothCaret();
    } else {
        deactivateSmoothCaret();
    }

    if (active && (settings.notifierEnabled !== false || settings.notifierSoundEnabled !== false)) {
        activateLukerNotifier({
            enabled:            settings.notifierEnabled !== false,
            firstTokenOnly:     !!settings.notifierFirstTokenOnly,
            refreshIntervalSec: clampNumber(settings.notifierRefreshSec, 1, 10, DEFAULTS.notifierRefreshSec),
            backgroundOnly:     !!settings.notifierBgOnly,
            alertOnComplete:    settings.notifierAlertComplete !== false,
            alertOnError:       settings.notifierAlertError !== false,
            alertInForeground:  !!settings.notifierAlertForeground,
            showFloatingBadge:  !!settings.notifierFloatingBadge,
            thinkingText:       settings.typingCustomText || '正在思考...',
            soundEnabled:       settings.notifierSoundEnabled !== false,
            soundVolume:        clampNumber(settings.notifierSoundVolume, 0, 100, DEFAULTS.notifierSoundVolume),
            successSound:       settings.notifierSuccessSound ?? DEFAULTS.notifierSuccessSound,
            errorSound:         settings.notifierErrorSound ?? DEFAULTS.notifierErrorSound,
            soundOnUserStop:    !!settings.notifierSoundOnUserStop,
        });
    } else {
        deactivateLukerNotifier();
    }

    if (active) {
        activateMediaBackground();
    } else {
        deactivateMediaBackground();
    }

    if (active && settings.topBarEnabled !== false) {
        activateTopBar({
            buttonPos:                settings.topBarButtonPos || 'end',
            mode:                     settings.topBarMode || 'overlay',
            tapMode:                  settings.topBarTapMode || 'topbar_then_floor',
            showSearch:               settings.topBarShowSearch !== false,
            rememberOpen:             !!settings.topBarRememberOpen,
            autoCloseOutside:         settings.topBarAutoCloseOutside !== false,
            hideLegacy:               settings.topBarHideLegacy !== false,
            upgradeNativeChatManager: settings.upgradeNativeChatManager !== false,
        });
    } else {
        deactivateTopBar();
        configureNativeChatManagerHook(active && settings.upgradeNativeChatManager !== false);
        refreshTopBarOffset();
    }

    ensureHostTopBarChildObserver(active && settings.topBarAutoFitEnabled !== false);
    if (active && settings.swipeCounterTapFixEnabled !== false) {
        activateSwipePickerFix();
    } else {
        deactivateSwipePickerFix();
    }
    if (active && settings.storyDriverEnabled !== false) {
        activateStoryDriver({ getSettings, saveSettings });
    } else {
        deactivateStoryDriver();
    }
    syncSlowRegexAutoAllow(active && !!settings.autoAllowSlowRegex);
}

function tryAcceptSlowRegexPopup(root = document) {
    const warns = root.querySelectorAll ? root.querySelectorAll('.regex-redos-warn') : [];
    if (!warns.length) return;
    const custom1Val = String(globalThis.SillyTavern?.getContext?.()?.POPUP_RESULT?.CUSTOM1 ?? 1001);
    for (const warnEl of warns) {
        const popup = warnEl.closest('dialog.popup, .popup');
        if (!popup || popup.dataset.mlmSlowRegexHandled === '1') continue;
        const buttons = Array.from(popup.querySelectorAll('.popup-button-custom'));
        const allowBtn = buttons.find(b => b.dataset?.result === custom1Val)
            || buttons.find(b => /^(allow anyway|始终允许|仍然允许)$/i.test(String(b.dataset?.i18n || b.textContent || '').trim()));
        if (allowBtn instanceof HTMLElement) {
            popup.dataset.mlmSlowRegexHandled = '1';
            allowBtn.click();
            log(MODULE, 'Auto-accepted Luker slow-regex popup ("Allow anyway")');
        }
    }
}

function syncSlowRegexAutoAllow(enabled) {
    if (!enabled) {
        if (_slowRegexObserver) {
            _slowRegexObserver.disconnect();
            _slowRegexObserver = null;
        }
        return;
    }
    tryAcceptSlowRegexPopup(document);
    if (_slowRegexObserver || !document.body) return;
    _slowRegexObserver = new MutationObserver((mutations) => {
        for (const m of mutations) {
            for (const node of m.addedNodes) {
                if (node.nodeType !== 1) continue;
                if (node.matches?.('dialog.popup, .popup, .regex-redos-warn') || node.querySelector?.('.regex-redos-warn')) {
                    tryAcceptSlowRegexPopup(node.parentElement || document);
                }
            }
        }
    });
    _slowRegexObserver.observe(document.body, { childList: true });
    const shadowPopup = document.getElementById('shadow_popup');
    if (shadowPopup) {
        _slowRegexObserver.observe(shadowPopup, { childList: true, subtree: true });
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
    bindHostLifecycleEvents();
    ensureBodyClassGuard();
    ensureSettingsPanel();
    syncSettingsDrawerUI();
    syncAll();

    const currentSettings = getSettings();
    const needsVertinMigration = !currentSettings.notifierVertinMigrated
        && Boolean(globalThis.SillyTavern?.getContext?.()?.extensionSettings?.['vertin-tips']);

    if (!isModelIconStoreHydrated() || !isFontStoreHydrated() || !isNotifierAudioStoreHydrated() || needsVertinMigration) {
        Promise.allSettled([
            !isFontStoreHydrated() ? initFontManager() : Promise.resolve(),
            !isModelIconStoreHydrated() ? initModelBadges() : Promise.resolve(),
            !isNotifierAudioStoreHydrated() ? initNotifierAudioStore() : Promise.resolve(),
        ]).then(async () => {
            if (needsVertinMigration) {
                await migrateFromVertinTipsIfNeeded(getSettings(), saveSettings);
            }
            if (!_disabledByHook) {
                syncSettingsDrawerUI();
                syncAll();
            }
        });
    }
}

function ensureBodyClassGuard() {
    if (_bodyClassObserver || !document.body) return;
    _bodyClassObserver = new MutationObserver(() => {
        if (_isSyncingBody || _disabledByHook) return;
        const settings = getSettings();
        if (!settings.enabled) return;

        const expected = computeExpectedBodyClasses(settings);
        for (const [cls, shouldHave] of Object.entries(expected)) {
            if (document.body.classList.contains(cls) !== shouldHave) {
                syncBodyClasses(settings);
                return;
            }
        }
    });
    _bodyClassObserver.observe(document.body, {
        attributes: true,
        attributeFilter: ['class'],
    });
}

function bindHostLifecycleEvents() {
    if (_hostLifecycleEvents.length > 0 || _bindingHostLifecycle) return;
    const ctx = globalThis.SillyTavern?.getContext?.();
    const eventSource = ctx?.eventSource;
    const eventTypes = ctx?.event_types || ctx?.eventTypes;
    if (!eventSource || !eventTypes) return;

    const events = [
        eventTypes.APP_READY,
        eventTypes.SETTINGS_LOADED_AFTER,
        eventTypes.CHAT_CHANGED,
    ].filter(Boolean);

    // Guard against SillyTavern/Luker sticky APP_READY synchronous replay on onEnable()
    _bindingHostLifecycle = true;
    try {
        for (const eventName of events) {
            const handler = () => {
                if (_bindingHostLifecycle) return;
                fullResyncFromHost();
            };
            _hostLifecycleEvents.push({ eventSource, eventName, handler });
            eventSource.on(eventName, handler);
        }
    } finally {
        _bindingHostLifecycle = false;
    }
}

function unbindHostLifecycleEvents() {
    for (const { eventSource, eventName, handler } of _hostLifecycleEvents) {
        try {
            eventSource.removeListener?.(eventName, handler);
            eventSource.off?.(eventName, handler);
        } catch (err) {
            // ignore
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
    if (_resizeTimer) clearTimeout(_resizeTimer);
    _resizeTimer = setTimeout(() => {
        _resizeTimer = null;
        if (_disabledByHook) return;
        refreshTopBarOffset();
        const wideNow = isWideViewport();
        if (_lastWasWide !== wideNow) {
            _lastWasWide = wideNow;
            syncAll();
        }
    }, 120);
}

function onWindowLoad() {
    if (_disabledByHook) return;
    fullResyncFromHost();
}

function syncPageHiddenState() {
    if (!document.body) return;
    document.body.classList.toggle(CLASS_PAGE_HIDDEN, !_disabledByHook && Boolean(document.hidden));
}

function onVisibilityChange() {
    syncPageHiddenState();
}

function bindVisibilityListener() {
    if (!_visibilityBound) {
        _visibilityBound = true;
        document.addEventListener('visibilitychange', onVisibilityChange);
    }
    syncPageHiddenState();
}

function unbindVisibilityListener() {
    if (_visibilityBound) {
        document.removeEventListener('visibilitychange', onVisibilityChange);
        _visibilityBound = false;
    }
    if (document.body) {
        document.body.classList.remove(CLASS_PAGE_HIDDEN);
    }
}

async function bootstrap() {
    _disabledByHook = false;
    if (_initialized) {
        bindVisibilityListener();
        fullResyncFromHost();
        return;
    }
    _initialized = true;

    initSettings(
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
    bindVisibilityListener();

    _lastWasWide = isWideViewport();
    ensureBodyClassGuard();
    bindHostLifecycleEvents();
    syncAll();
    scheduleStartupSettleSyncs();

    await Promise.allSettled([
        initFontManager(),
        initModelBadges(),
        initNotifierAudioStore(),
    ]);
    await migrateFromVertinTipsIfNeeded(getSettings(), saveSettings);

    if (!_disabledByHook) {
        syncSettingsDrawerUI();
        syncAll();
    }
    log(MODULE, 'Extension v1.8.1 modular visual engine initialized');
}

export function onEnable() {
    _disabledByHook = false;
    if (!_initialized) {
        jQuery(() => bootstrap());
        return;
    }
    bindVisibilityListener();
    fullResyncFromHost();
}

export function onDisable() {
    _disabledByHook = true;
    clearStartupTimers();
    unbindVisibilityListener();
    if (_resizeTimer) {
        clearTimeout(_resizeTimer);
        _resizeTimer = null;
    }
    _lastCssVars.clear();
    _lastWasWide = null;
    if (_bodyClassObserver) {
        _bodyClassObserver.disconnect();
        _bodyClassObserver = null;
    }
    unbindHostLifecycleEvents();

    if (document.body) {
        _isSyncingBody = true;
        try {
            document.body.classList.remove(...ALL_MANAGED_CLASSES, CLASS_PAGE_HIDDEN);
            delete document.body.dataset.mlmInputFx;
            delete document.body.dataset.mlmLastFx;
        } finally {
            _isSyncingBody = false;
        }
    }
    deactivateAvatarEnhancer();
    deactivateMessageScreenshot();
    deactivateMesMeta();
    deactivateTypingIndicator();
    deactivateInputBar();
    deactivateAvatarZoom();
    deactivateFloorNavigator();
    deactivateChatScrollGuard();
    deactivateSmoothCaret();
    deactivateLukerNotifier();
    deactivateMediaBackground();
    deactivateTopBar();
    deactivateChatManager();
    deactivateStoryDriver();
    ensureHostTopBarChildObserver(false);
    deactivateSwipePickerFix();
    syncSlowRegexAutoAllow(false);
    closeFontGalleryModal();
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
