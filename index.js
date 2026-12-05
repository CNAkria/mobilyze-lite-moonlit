/**
 * @file mobilyze-lite-moonlit/index.js
 * @description Self-healing orchestrator for Mobilyze Lite · Avatar Fade (v1.1.0).
 *              Syncs CSS custom properties for every visual module (including divider opacity,
 *              2nd-row action icon colors/glow/opacity, and fused built-in Typing Indicator).
 */

'use strict';

import { initSettings, getSettings, clampNumber, DEFAULTS, removeSettingsPanel, ensureSettingsPanel, syncSettingsDrawerUI } from './settings.js';
import { log, setVerbose }                                                                                                 from './logger.js';
import { activateAvatarZoom, deactivateAvatarZoom }                                                                        from './avatar-zoom.js';
import { activateAvatarEnhancer, deactivateAvatarEnhancer }                                                                from './avatar-enhancer.js';
import { activateMesMeta, deactivateMesMeta }                                                                              from './mes-meta.js';
import { activateTypingIndicator, deactivateTypingIndicator }                                                              from './typing-indicator.js';
import { activateInputBar, deactivateInputBar }                                                                            from './input-bar.js';
import { activateFloorNavigator, deactivateFloorNavigator }                                                                from './floor-navigator.js';
import { activateSmoothCaret, deactivateSmoothCaret }                                                                      from './smooth-caret.js';
import { activateLukerNotifier, deactivateLukerNotifier }                                                                  from './luker-notifier.js';
import { activateMediaBackground, deactivateMediaBackground }                                                              from './media-background.js';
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
const CLASS_FONT_PH        = 'mlm-font-placeholder-on';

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
];

const WIDTH_BREAKPOINT = 1000;
const SOLID_MASK       = 'linear-gradient(#000, #000)';

let _initialized         = false;
let _disabledByHook      = false;
let _isSyncingBody       = false;
let _resizeBound         = false;
let _loadBound           = false;
let _bodyClassObserver   = null;
let _hostLifecycleEvents = [];
let _startupTimers       = [];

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
    const rootStyle = document.documentElement.style;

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

    // Module 1: Header Card, Divider Opacity & Hazard Bar
    const bgAlpha = +(clampNumber(settings.cardBgAlpha, 0, 95, DEFAULTS.cardBgAlpha) / 100).toFixed(2);
    const divAlpha = +(clampNumber(settings.cardDividerAlpha, 0, 100, DEFAULTS.cardDividerAlpha) / 100).toFixed(2);
    const divHoverAlpha = +Math.min(1, divAlpha * 1.65).toFixed(2);
    const outAlpha = +(clampNumber(settings.cardOuterLineAlpha, 0, 100, DEFAULTS.cardOuterLineAlpha) / 100).toFixed(2);
    const outHoverAlpha = +Math.min(1, outAlpha * 1.8).toFixed(2);
    const divHex = settings.cardDividerColor || DEFAULTS.cardDividerColor;

    rootStyle.setProperty('--mlm-card-bg', hexToRgba(settings.cardBgColor || DEFAULTS.cardBgColor, bgAlpha));
    rootStyle.setProperty('--mlm-card-divider-line', hexToRgba(divHex, divAlpha));
    rootStyle.setProperty('--mlm-card-divider-hover-line', hexToRgba(divHex, divHoverAlpha));
    rootStyle.setProperty('--mlm-card-outer-line', hexToRgba(divHex, outAlpha));
    rootStyle.setProperty('--mlm-card-outer-hover-line', hexToRgba(divHex, outHoverAlpha));
    rootStyle.setProperty('--mlm-card-left-color', settings.cardLeftColor || DEFAULTS.cardLeftColor);
    rootStyle.setProperty('--mlm-card-right-color', settings.cardRightColor || DEFAULTS.cardRightColor);
    rootStyle.setProperty('--mlm-card-blur', `${clampNumber(settings.cardBlur, 0, 20, DEFAULTS.cardBlur)}px`);
    rootStyle.setProperty('--mlm-card-border-w', `${clampNumber(settings.cardBorderWidth, 1, 6, DEFAULTS.cardBorderWidth)}px`);
    rootStyle.setProperty('--mlm-card-radius', `${clampNumber(settings.cardRadius, 0, 16, DEFAULTS.cardRadius)}px`);
    rootStyle.setProperty('--mlm-card-glow-size', `${clampNumber(settings.cardGlowSize, 0, 28, DEFAULTS.cardGlowSize)}px`);
    rootStyle.setProperty('--mlm-hazard-color-1', settings.hazardColor1 || DEFAULTS.hazardColor1);
    rootStyle.setProperty('--mlm-hazard-color-2', settings.hazardColor2 || DEFAULTS.hazardColor2);
    rootStyle.setProperty('--mlm-hazard-height', `${clampNumber(settings.hazardHeight, 2, 14, DEFAULTS.hazardHeight)}px`);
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

    // Module 2: Name & Timestamp
    const nameSz = clampNumber(settings.nameFontSize, 0, 30, 0);
    if (nameSz > 0) rootStyle.setProperty('--mlm-name-size', `${nameSz}px`);
    else rootStyle.removeProperty('--mlm-name-size');
    rootStyle.setProperty('--mlm-name-color', settings.nameColor || DEFAULTS.nameColor);
    rootStyle.setProperty('--mlm-name-glow-color', settings.nameGlowColor || DEFAULTS.nameGlowColor);
    rootStyle.setProperty('--mlm-name-glow-size', `${clampNumber(settings.nameGlowSize, 0, 24, DEFAULTS.nameGlowSize)}px`);

    rootStyle.setProperty('--mlm-ts-size', `${clampNumber(settings.tsFontSize, 10, 28, DEFAULTS.tsFontSize)}px`);
    rootStyle.setProperty('--mlm-ts-color', settings.tsColor || DEFAULTS.tsColor);
    rootStyle.setProperty('--mlm-ts-glow-left', hexToRgba(settings.tsGlowLeftColor || DEFAULTS.tsGlowLeftColor, 0.78));
    rootStyle.setProperty('--mlm-ts-glow-right', hexToRgba(settings.tsGlowRightColor || DEFAULTS.tsGlowRightColor, 0.78));
    rootStyle.setProperty('--mlm-ts-offset', `${clampNumber(settings.tsGlitchOffset, 0, 6, DEFAULTS.tsGlitchOffset)}px`);
    rootStyle.setProperty('--mlm-ts-glow-size', `${clampNumber(settings.tsGlowSize, 0, 12, DEFAULTS.tsGlowSize)}px`);

    // Module 3: 2nd-Row Action Icons & Stats
    const actOp = +(clampNumber(settings.actionsOpacity, 20, 100, DEFAULTS.actionsOpacity) / 100).toFixed(2);
    rootStyle.setProperty('--mlm-actions-opacity', String(actOp));
    rootStyle.setProperty('--mlm-actions-size', `${clampNumber(settings.actionsSize, 10, 24, DEFAULTS.actionsSize)}px`);
    rootStyle.setProperty('--mlm-actions-color', settings.actionsColor || DEFAULTS.actionsColor);
    rootStyle.setProperty('--mlm-actions-idle-glow-color', settings.actionsIdleGlowColor || DEFAULTS.actionsIdleGlowColor);
    rootStyle.setProperty('--mlm-actions-idle-glow-size', `${clampNumber(settings.actionsIdleGlowSize, 0, 14, DEFAULTS.actionsIdleGlowSize)}px`);
    rootStyle.setProperty('--mlm-actions-hover-color', settings.actionsHoverColor || DEFAULTS.actionsHoverColor);
    rootStyle.setProperty('--mlm-actions-glow-color', settings.actionsGlowColor || DEFAULTS.actionsGlowColor);
    rootStyle.setProperty('--mlm-actions-glow-size', `${clampNumber(settings.actionsGlowSize, 0, 20, DEFAULTS.actionsGlowSize)}px`);

    rootStyle.setProperty('--mlm-meta-size-3col', `${clampNumber(settings.metaSize3Col, 10, 26, DEFAULTS.metaSize3Col)}px`);
    rootStyle.setProperty('--mlm-meta-size-4col', `${clampNumber(settings.metaSize4Col, 9, 22, DEFAULTS.metaSize4Col)}px`);
    rootStyle.setProperty('--mlm-meta-glow-size', `${clampNumber(settings.metaGlowSize, 0, 20, DEFAULTS.metaGlowSize)}px`);
    rootStyle.setProperty('--mlm-meta-id-color', settings.metaIdColor || DEFAULTS.metaIdColor);
    rootStyle.setProperty('--mlm-meta-id-glow', settings.metaIdGlowColor || DEFAULTS.metaIdGlowColor);
    rootStyle.setProperty('--mlm-meta-timer-color', settings.metaTimerColor || DEFAULTS.metaTimerColor);
    rootStyle.setProperty('--mlm-meta-timer-glow', settings.metaTimerGlowColor || DEFAULTS.metaTimerGlowColor);
    rootStyle.setProperty('--mlm-meta-upload-color', settings.metaUploadColor || DEFAULTS.metaUploadColor);
    rootStyle.setProperty('--mlm-meta-upload-glow', settings.metaUploadGlowColor || DEFAULTS.metaUploadGlowColor);
    rootStyle.setProperty('--mlm-meta-token-color', settings.metaTokenColor || DEFAULTS.metaTokenColor);
    rootStyle.setProperty('--mlm-meta-token-glow', settings.metaTokenGlowColor || DEFAULTS.metaTokenGlowColor);

    // Module 4: 4th-Cell Model Badge & Separate Row Position Offset
    const rowOffset = clampNumber(settings.modelRowOffset, -100, 100, DEFAULTS.modelRowOffset);
    const growLeft = +((rowOffset + 100) / 200).toFixed(4);
    const growRight = +(1 - growLeft).toFixed(4);
    rootStyle.setProperty('--mlm-model-row-grow-left', String(growLeft));
    rootStyle.setProperty('--mlm-model-row-grow-right', String(growRight));
    rootStyle.setProperty('--mlm-model-icon-size', `${clampNumber(settings.modelIconSize, 10, 28, DEFAULTS.modelIconSize)}px`);
    rootStyle.setProperty('--mlm-model-font-size', `${clampNumber(settings.modelFontSize, 8, 20, DEFAULTS.modelFontSize)}px`);
    rootStyle.setProperty('--mlm-model-text-color', settings.modelTextColor || DEFAULTS.modelTextColor);
    rootStyle.setProperty('--mlm-model-glow-color', settings.modelGlowColor || DEFAULTS.modelGlowColor);
    rootStyle.setProperty('--mlm-model-glow-size', `${clampNumber(settings.modelGlowSize, 0, 18, DEFAULTS.modelGlowSize)}px`);

    // Module 5: Morphing Diamond & Built-in Typing Indicator
    rootStyle.setProperty('--mlm-diamond-size', `${clampNumber(settings.diamondSize, 7, 22, DEFAULTS.diamondSize)}px`);
    rootStyle.setProperty('--mlm-typing-font-size', `${clampNumber(settings.typingFontSize, 11, 24, DEFAULTS.typingFontSize)}px`);
    rootStyle.setProperty('--mlm-diamond-color', settings.diamondColor || DEFAULTS.diamondColor);
    rootStyle.setProperty('--mlm-diamond-glow-color', settings.diamondGlowColor || DEFAULTS.diamondGlowColor);
    rootStyle.setProperty('--mlm-diamond-glow-size', `${clampNumber(settings.diamondGlowSize, 0, 22, DEFAULTS.diamondGlowSize)}px`);
    rootStyle.setProperty('--mlm-scan-color-1', settings.scanColor1 || DEFAULTS.scanColor1);
    rootStyle.setProperty('--mlm-scan-color-2', settings.scanColor2 || DEFAULTS.scanColor2);

    // Module 8: Message Body Spacing, Line-Height, Global Blur & Optional Global Override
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
    rootStyle.setProperty('--mlm-last-beam-color', lastColor1);
    rootStyle.setProperty('--mlm-last-beam-color-2', lastColor2);
    rootStyle.setProperty('--mlm-last-beam-width', `${clampNumber(settings.lastMesBeamWidth, 0.5, 5, DEFAULTS.lastMesBeamWidth)}px`);
    rootStyle.setProperty('--mlm-last-beam-speed', `${clampNumber(settings.lastMesBeamSpeed, 0.8, 12, DEFAULTS.lastMesBeamSpeed)}s`);
    rootStyle.setProperty('--mlm-last-beam-radius', `${clampNumber(settings.lastMesBeamRadius, 0, 24, DEFAULTS.lastMesBeamRadius)}px`);
    rootStyle.setProperty('--mlm-last-beam-glow', `${lastGlowSz}px`);
    if (lastGlowSz > 0 && lastGlowAlpha > 0) {
        const useDualGlow = (lastMode === 'dual_sweep' || lastMode === 'conic_chase' || lastMode === 'dual_breathe' || lastMode === 'static_neon');
        const g1 = lastMode === 'janitor_oklch' ? hexToRgba('#a855f7', lastGlowAlpha) : hexToRgba(lastColor1, lastGlowAlpha);
        const g2 = lastMode === 'janitor_oklch'
            ? hexToRgba('#22d3ee', +(lastGlowAlpha * 0.68).toFixed(2))
            : hexToRgba(useDualGlow ? lastColor2 : lastColor1, +(lastGlowAlpha * 0.68).toFixed(2));
        rootStyle.setProperty('--mlm-last-beam-shadow', `0 0 ${lastGlowSz}px ${g1}, inset 0 0 ${Math.max(8, +(lastGlowSz * 0.9).toFixed(1))}px ${g2}`);
    } else {
        rootStyle.setProperty('--mlm-last-beam-shadow', 'none');
    }

    rootStyle.setProperty('--mlm-body-line-height', String(clampNumber(settings.bodyLineHeight, 1.2, 2.2, DEFAULTS.bodyLineHeight)));
    rootStyle.setProperty('--mlm-body-para-gap', `${clampNumber(settings.bodyParaGap, 0.2, 2.5, DEFAULTS.bodyParaGap)}em`);
    rootStyle.setProperty('--mlm-body-size', `${clampNumber(settings.bodyFontSize, 12, 24, DEFAULTS.bodyFontSize)}px`);
    rootStyle.setProperty('--mlm-body-color', settings.bodyColor || DEFAULTS.bodyColor);
    rootStyle.setProperty('--mlm-body-glow-color', settings.bodyGlowColor || DEFAULTS.bodyGlowColor);
    rootStyle.setProperty('--mlm-body-glow-size', `${clampNumber(settings.bodyGlowSize, 0, 14, DEFAULTS.bodyGlowSize)}px`);

    // Module 9: Bottom Input Bar Outer FX & Placeholder
    const inputBgAlpha = +(clampNumber(settings.inputBgAlpha, 0, 96, DEFAULTS.inputBgAlpha) / 100).toFixed(2);
    const inputGlowAlpha = +(clampNumber(settings.inputGlowAlpha, 0, 100, DEFAULTS.inputGlowAlpha) / 100).toFixed(2);
    const phAlpha = +(clampNumber(settings.inputPlaceholderAlpha, 15, 100, DEFAULTS.inputPlaceholderAlpha) / 100).toFixed(2);
    rootStyle.setProperty('--mlm-input-bg', inputBgAlpha <= 0 ? 'transparent' : hexToRgba(settings.inputBgColor || DEFAULTS.inputBgColor, inputBgAlpha));
    rootStyle.setProperty('--mlm-input-color-1', settings.inputColor1 || DEFAULTS.inputColor1);
    rootStyle.setProperty('--mlm-input-color-2', settings.inputColor2 || DEFAULTS.inputColor2);
    rootStyle.setProperty('--mlm-input-speed', `${clampNumber(settings.inputAnimSpeed, 0.8, 12, DEFAULTS.inputAnimSpeed)}s`);
    rootStyle.setProperty('--mlm-input-border-w', `${clampNumber(settings.inputBorderWidth, 1, 5, DEFAULTS.inputBorderWidth)}px`);
    rootStyle.setProperty('--mlm-input-radius', `${clampNumber(settings.inputBorderRadius, 0, 24, DEFAULTS.inputBorderRadius)}px`);
    rootStyle.setProperty('--mlm-input-glow-blur', `${clampNumber(settings.inputGlowBlur, 0, 24, DEFAULTS.inputGlowBlur)}px`);
    rootStyle.setProperty('--mlm-input-glow-alpha', String(inputGlowAlpha));
    rootStyle.setProperty('--mlm-placeholder-color', settings.inputPlaceholderColor || DEFAULTS.inputPlaceholderColor);
    rootStyle.setProperty('--mlm-placeholder-alpha', String(phAlpha));

    // Smooth Gliding Typing Caret (Obsidian Prism-inspired)
    const caretColor = settings.smoothCaretColor || DEFAULTS.smoothCaretColor;
    const caretGlow  = clampNumber(settings.smoothCaretGlow, 0, 18, DEFAULTS.smoothCaretGlow);
    const caretW     = clampNumber(settings.smoothCaretWidth, 1.5, 5, DEFAULTS.smoothCaretWidth);
    const caretMs    = clampNumber(settings.smoothCaretSpeed, 20, 160, DEFAULTS.smoothCaretSpeed);
    rootStyle.setProperty('--mlm-caret-color', caretColor);
    rootStyle.setProperty('--mlm-caret-glow', `${caretGlow}px`);
    rootStyle.setProperty('--mlm-caret-width', `${caretW}px`);
    rootStyle.setProperty('--mlm-caret-speed', `${caretMs}ms`);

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

    if (active && (rippleOn || settings.relocateMesMeta || settings.headerCardEnabled || settings.hideAllActionsRow || (Array.isArray(settings.hiddenActionKeys) && settings.hiddenActionKeys.length > 0))) {
        activateMesMeta({
            relocateEnabled:         !!settings.relocateMesMeta,
            headerCardEnabled:       !!settings.headerCardEnabled,
            liveMetaMotionEnabled:   !!settings.liveMetaMotionEnabled,
            forceUserAvatarLeft:     !!settings.forceUserAvatarLeft,
            hideAllActionsRow:       !!settings.hideAllActionsRow,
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

    if (active && settings.smoothCaretEnabled !== false) {
        activateSmoothCaret();
    } else {
        deactivateSmoothCaret();
    }

    if (active && settings.notifierEnabled !== false) {
        activateLukerNotifier({
            enabled:            true,
            firstTokenOnly:     !!settings.notifierFirstTokenOnly,
            refreshIntervalSec: clampNumber(settings.notifierRefreshSec, 1, 10, DEFAULTS.notifierRefreshSec),
            backgroundOnly:     !!settings.notifierBgOnly,
            alertOnComplete:    settings.notifierAlertComplete !== false,
            alertOnError:       settings.notifierAlertError !== false,
            alertInForeground:  !!settings.notifierAlertForeground,
            showFloatingBadge:  !!settings.notifierFloatingBadge,
            thinkingText:       settings.typingCustomText || '正在思考...',
        });
    } else {
        deactivateLukerNotifier();
    }

    if (active) {
        activateMediaBackground();
    } else {
        deactivateMediaBackground();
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

    if (!isModelIconStoreHydrated() || !isFontStoreHydrated()) {
        Promise.allSettled([
            !isFontStoreHydrated() ? initFontManager() : Promise.resolve(),
            !isModelIconStoreHydrated() ? initModelBadges() : Promise.resolve(),
        ]).then(() => {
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
    if (_hostLifecycleEvents.length > 0) return;
    const ctx = globalThis.SillyTavern?.getContext?.();
    const eventSource = ctx?.eventSource;
    const eventTypes = ctx?.event_types || ctx?.eventTypes;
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

    ensureBodyClassGuard();
    bindHostLifecycleEvents();
    syncAll();
    scheduleStartupSettleSyncs();

    await Promise.allSettled([
        initFontManager(),
        initModelBadges(),
    ]);

    if (!_disabledByHook) {
        syncSettingsDrawerUI();
        syncAll();
    }
    log(MODULE, 'Extension v1.4.0 modular visual engine initialized');
}

export function onEnable() {
    _disabledByHook = false;
    if (!_initialized) {
        jQuery(() => bootstrap());
        return;
    }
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
            document.body.classList.remove(...ALL_MANAGED_CLASSES);
            delete document.body.dataset.mlmInputFx;
            delete document.body.dataset.mlmLastFx;
        } finally {
            _isSyncingBody = false;
        }
    }
    deactivateAvatarEnhancer();
    deactivateMesMeta();
    deactivateTypingIndicator();
    deactivateInputBar();
    deactivateAvatarZoom();
    deactivateFloorNavigator();
    deactivateSmoothCaret();
    deactivateLukerNotifier();
    deactivateMediaBackground();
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
