/**
 * @file mobilyze-lite-moonlit/settings.js
 * @description Isolated configuration state (schema v8) and modular settings drawer under
 *              extensionSettings.mobilyze_moonlit. Includes Card Divider Opacity sliders,
 *              full 2nd-row Action Icons color/opacity/size/glow controls, and fused built-in
 *              Typing Indicator with custom whole-line/macro templates & quick presets.
 */

'use strict';

import { log } from './logger.js';
import { DEFAULT_FONT_VAULT_REPO, CURATED_CJK_WEBFONTS } from './font-vault-catalog.js';
import {
    BUILTIN_FONTS,
    getVaultFonts,
    getVaultFontById,
    normalizeFontVaultRepo,
    getCustomFonts,
    importLocalFontFiles,
    removeCustomFont,
    getVaultCacheStats,
    clearUnusedVaultFontCache,
} from './font-manager.js';
import { configureFontGallery, openFontGalleryModal } from './font-gallery.js';
import { openFloorNavigator } from './floor-navigator.js';
import {
    BUILTIN_SUCCESS_SOUNDS,
    BUILTIN_ERROR_SOUNDS,
    runLukerNotifierTest,
    hasLukerAndroidProgressBridge,
    hasLukerAndroidAlertBridge,
    hasLegacyNotifierConflict,
    hasVertinTipsConflict,
    getCustomNotifierAudios,
    addCustomNotifierAudio,
    deleteCustomNotifierAudio,
    previewNotifierSound,
} from './luker-notifier.js';
import {
    mountMediaBackgroundSettings,
    syncMediaBackgroundControls,
    exportMediaBackgroundConfigSnapshot,
    importMediaBackgroundConfigSnapshot,
} from './media-background.js';
import {
    BUILTIN_MODEL_ICONS,
    DEFAULT_MODEL_PRESETS,
    ICON_SOURCES,
    getIconSourceMeta,
    getCustomModelIcons,
    importCustomModelIconFiles,
    removeCustomModelIcon,
    resolveModelIconSpec,
    getBundledLobeIcons,
    searchLobeIconsPaged,
    ensureLobeIconCached,
    searchRemoteIconSource,
    ensureExternalIconCached,
    importWebsiteFavicon,
    clearRemoteIconCatalogCache,
    normalizeHex6,
    getExtensionBaseUrl,
} from './model-badge.js';
import { setTypingPreviewForced, isTypingPreviewForced } from './typing-indicator.js';
import { ACTION_ICON_DEFS, discoverExtraActionButtons } from './mes-meta.js';
import { DEFAULT_HIDDEN_OPTION_IDS, discoverLeftMenuItems } from './input-bar.js';
import { hasLegacyTopBarInstalled, isTopBarOpen, setTopBarOpen } from './top-bar.js';
import { openChatManager } from './chat-manager.js';
import {
    STORY_DRIVER_DEFAULTS,
    openStoryDriverDrawer,
    hasLegacyReplyQueueConflict,
} from './story-driver.js';

const MODULE               = 'settings';
const EXT_NAME             = 'mobilyze_moonlit';
const PROFILES_STORAGE_KEY = 'mlm_config_profiles_v1';

export const DEFAULT_TYPING_PRESETS = Object.freeze([
    { id: 'tp-default', text: '{{char}} 正在输入...' },
    { id: 'tp-thunder', text: '{{char}} 正在雷霆思考...' },
    { id: 'tp-pure',    text: '正在雷霆思考...' },
    { id: 'tp-model',   text: '{{model}} · 正在推演世界线...' },
]);

export const DEFAULTS = Object.freeze({
    schemaVersion:             25,
    enabled:                   true,
    debugLogging:              false,
    enableTextWrap:            true,
    disableOnWideScreens:      false,
    textJustifyEnabled:        true,
    hideScrollbarEnabled:      true,
    mesBgTintEnabled:          true,
    mesBgAlpha:                10,
    globalBlurEnabled:         false,
    globalBlurStrength:        10,
    lastMesBeamEnabled:        true,
    lastMesBeamMode:           'beam_sweep',
    lastMesOnlyGenerating:     false,
    lastMesBeamColor:          '#ffffff',
    lastMesBeamColor2:         '#be5aff',
    lastMesBeamWidth:          1.5,
    lastMesBeamSpeed:          3,
    lastMesBeamRadius:         10,
    lastMesBeamGlow:           14,
    lastMesBeamGlowAlpha:      58,
    lastMesBeamOpacity:        100,
    lastMesBeamBrightness:     115,
    lastMesBeamBaseAlpha:      65,
    avatarZoomDesktop:         true,
    avatarZoomMobile:          true,
    avatarZoomCloseOutside:    false,

    // Portrait, Panel-Height Auto-Fill & 8-way Feathering
    rippleAvatarEnabled:       true,
    rippleUseOriginalAvatar:   true,
    rippleMatchCardHeight:     true,
    rippleRatioMode:           'fixed', // 'fixed' | 'natural_fill' | 'square'
    rippleFeatherEnabled:      true,
    rippleFeatherStrength:     100,
    rippleFeatherRange:        35,
    featherBotTop:             false,
    featherBotBottom:          true,
    featherBotLeft:            false,
    featherBotRight:           true,
    featherUserTop:            false,
    featherUserBottom:         true,
    featherUserLeft:           true,
    featherUserRight:          false,
    rippleHideUserAvatar:      false,
    forceUserAvatarLeft:       false,
    textPaddingX:              12,
    rippleAvatarCorner:        0,
    rippleAvatarGap:           0,
    headerOuterInset:          0,
    rippleAvatarWidth:         180,
    rippleAvatarHeight:        0,
    rippleAvatarMobileWidth:   100,
    rippleAvatarMobileHeight:  0,
    rippleAvatarRatio:         1.5,

    // Module 1: Header Card, Width/Height, Divider Opacity & Hazard Bar
    relocateMesMeta:           true,
    headerCardEnabled:         true,
    headerHoverEnabled:        true,
    headerCardWidth:           100,
    headerCardHeight:          0,
    cardLeftColor:             '#00ff7d',
    cardRightColor:            '#be5aff',
    cardBgColor:               '#080b14',
    cardDividerColor:          '#b9cdff',
    cardDividerAlpha:          20,
    cardOuterLineAlpha:        22,
    cardBgAlpha:               46,
    cardBorderWidth:           2,
    cardBorderOpacity:         100,
    cardRadius:                3,
    cardBlur:                  5,
    cardGlowSize:              10,
    cardGlowAlpha:             65,
    cardBrightness:            100,
    hazardBarEnabled:          true,
    hazardGlowEnabled:         true,
    hazardColor1:              '#ffd700',
    hazardColor2:              '#000000',
    hazardGlowColor:           '#ffd700',
    hazardHeight:              6,
    hazardOpacity:             100,
    hazardBrightness:          100,
    hazardGlowSize:            10,
    hazardGlowAlpha:           65,
    hazardSpeed:               1.5,

    // Module 2: Character / User Name & Timestamp
    fontName:                  '',
    nameFontSize:              0,
    nameColor:                 '#ffffff',
    nameOpacity:               100,
    nameBrightness:            100,
    nameGlowColor:             '#c3e1ff',
    nameGlowSize:              7,
    nameGlowAlpha:             85,

    fontTimestamp:             '',
    tsFontSize:                20,
    tsColor:                   '#ffffff',
    tsOpacity:                 100,
    tsBrightness:              100,
    tsGlowLeftColor:           '#00ffff',
    tsGlowRightColor:          '#ff00ff',
    tsGlowSize:                1.5,
    tsGlowAlpha:               78,
    tsGlitchOffset:            2,

    // Module 3: 2nd-Row Action Icons, WYSIWYG Message Screenshot & Bottom Stats
    hideAllActionsRow:         false,
    actionsAutoFit:            true,
    hiddenActionKeys:          Object.freeze(['cut']),
    screenshotEnabled:         true,
    screenshotHideActionsRow:  false,      // Default OFF: preserve live 2nd-row icons as seen on screen
    screenshotFormat:          'png',      // 'png' | 'jpeg'
    screenshotBgMode:          'theme_dark', // 'theme_dark' | 'wallpaper' | 'transparent'
    actionsStyleEnabled:       false,
    actionsColor:              '#cbd5e1',
    actionsOpacity:            82,
    actionsBrightness:         100,
    actionsSize:               13.5,
    actionsIdleGlowColor:      '#ffffff',
    actionsIdleGlowSize:       0,
    actionsHoverColor:         '#ffffff',
    actionsGlowColor:          '#a5f3fc',
    actionsGlowSize:           6,

    fontMeta:                  '',
    floorNavEnabled:           true,
    autoLatestOnEnterEnabled:  true,
    autoLatestAlignMode:       'top', // 'top' (latest floor head below top bar) | 'bottom'
    autoScrollOnUserSend:      false,
    userShowPromptTokens:      true,
    userPromptTokenFormat:     'arrow_full',
    metaSize3Col:              20,
    metaSize4Col:              13.5,
    metaOpacity:               100,
    metaBrightness:            100,
    metaGlowSize:              5,
    metaGlowAlpha:             92,
    metaIdColor:               '#00e5ff',
    metaIdGlowColor:           '#00e5ff',
    metaTimerColor:            '#ff003c',
    metaTimerGlowColor:        '#ff003c',
    metaUploadColor:           '#ffaa00',
    metaUploadGlowColor:       '#ffaa00',
    metaTokenColor:            '#62ff00',
    metaTokenGlowColor:        '#9d00ff',

    // Module 4: 4th-Cell Custom Model Badge
    modelBadgeEnabled:         true,
    hideNativeQuestionIcon:    true,
    modelCustomName:           'Gemini 4 Carbon',
    modelIconId:               'builtin:gemini-4color',
    modelBadgeDisplay:         'icon_and_name',
    modelGridMode:             'smart',
    modelRowOffset:            0,
    modelPreferNativeExtra:    false,
    modelPresets:              DEFAULT_MODEL_PRESETS,
    customModelIcons:          Object.freeze([]),
    fontModel:                 '',
    modelIconSize:             15,
    modelFontSize:             11,
    modelTextColor:            '#f1f5f9',
    modelOpacity:              100,
    modelBrightness:           100,
    modelGlowColor:            '#b978ff',
    modelGlowSize:             4,
    modelGlowAlpha:            68,

    // Module 5: Fused Built-in Typing Indicator & Scheme B Diamond
    builtinTypingEnabled:      true,
    typingPlacement:           'replace_input',
    liveMetaMotionEnabled:     true,
    enhanceTypingIndicator:    true,
    typingHideOnStream:        false,
    typingShowElapsed:         false,
    typingCustomText:          '{{char}} 正在输入...',
    typingPresets:             DEFAULT_TYPING_PRESETS,
    fontTyping:                '',
    diamondSize:               12,
    typingFontSize:            15,
    typingOpacity:             100,
    typingBrightness:          100,
    diamondColor:              '#e2e8f0',
    diamondGlowColor:          '#00ff91',
    diamondGlowSize:           10,
    scanColor1:                '#00ff87',
    scanColor2:                '#be5aff',

    // Module 8: Message Body Spacing, Line-Height, Git Cloud Font Vault & Optional Global Override
    bodySpacingEnabled:        true,
    bodyLineHeight:            1.62,
    bodyParaGap:               1.35,
    fontBody:                  '',
    fontVaultRepo:             DEFAULT_FONT_VAULT_REPO,
    starredVaultFonts:         Object.freeze([]),
    bodyStyleEnabled:          false,
    bodyFontSize:              16,
    bodyColor:                 '#fafffc',
    bodyOpacity:               100,
    bodyBrightness:            100,
    bodyGlowColor:             '#a5f3fc',
    bodyGlowSize:              0,
    bodyGlowAlpha:             75,

    // Module 9: Bottom Input Bar Outer RGB/Breathe FX, Frosted Blur, Custom Placeholder & Unified Toolbars
    inputBorderMode:           'classic_dual_rgb',
    inputFocusOnly:            false,
    inputBlurEnabled:          false,
    inputBackdropBlur:         12,
    inputBgColor:              '#0b0d14',
    inputBgAlpha:              0,
    inputColor1:               '#ff003c',
    inputColor2:               '#0099ff',
    inputAnimSpeed:            4,
    inputBorderWidth:          3,
    inputBorderOpacity:        100,
    inputBorderBrightness:     100,
    inputBorderRadius:         8,
    inputGlowBlur:             10,
    inputGlowAlpha:            35,

    inputPlaceholderEnabled:      false,
    inputPlaceholderText:         '输入想发送的消息，或输入 /? 获取帮助',
    inputNoConnText:              '未连接到 API',
    inputPlaceholderStyleEnabled: false,
    inputPlaceholderColor:        '#94a3b8',
    inputPlaceholderAlpha:        78,
    fontPlaceholder:              '',

    leftFuseWandEnabled:       true,
    hideLowFreqOptions:        true,
    hiddenOptionIds:           DEFAULT_HIDDEN_OPTION_IDS,
    rightToolbarMode:          'smart',

    // Smooth Gliding Typing Caret (Obsidian Prism-inspired)
    smoothCaretEnabled:        true,
    smoothCaretColor:          '#00ff91',
    smoothCaretGlow:           8,
    smoothCaretWidth:          2.5,
    smoothCaretSpeed:          65,
    smoothCaretOpacity:        100,
    smoothCaretBrightness:     100,

    // Module 11: Fused Luker Live Thinking & Completion System Notifier + Built-in Audio Suite
    notifierEnabled:           true,
    notifierFirstTokenOnly:    false,
    notifierRefreshSec:        1,
    notifierBgOnly:            false,
    notifierAlertComplete:     true,
    notifierAlertError:        true,
    notifierAlertForeground:   false,
    notifierFloatingBadge:     false,
    notifierSoundEnabled:      true,
    notifierSoundVolume:       10,
    notifierSuccessSound:      '曼波欧耶.mp3',
    notifierErrorSound:        '曼巴out.mp3',
    notifierSoundOnUserStop:   false,
    notifierVertinMigrated:    false,

    // Module 13: Fused On-Demand Chat Top Info Bar (Groove Ring) & Upgraded Chat History Manager
    topBarEnabled:             true,
    topBarAutoFitEnabled:      true,      // evenly divide & auto-fit native top bar / vertical sidebar icons
    topBarButtonPos:           'end',     // 'end' | 'before_right_nav' | 'start'
    topBarMode:                'overlay', // 'overlay' | 'push'
    topBarTapMode:             'topbar_then_floor', // 'topbar_then_floor' | 'floor_then_topbar' | 'topbar_only' | 'floor_only'
    upgradeNativeChatManager:  true,      // replace native Manage Chat Files with MLM upgraded manager
    topBarIconSize:            0,         // 0 = auto-fit, 12..40 px (clamped against overlap when auto-fit is on)
    topBarHeight:              0,         // 0 = follow native height, 24..64 px
    topBarShowSearch:          true,
    topBarRememberOpen:        false,
    topBarAutoCloseOutside:    true,
    topBarHideLegacy:          true,

    // Module 14: Story Driver (Fixed Multi-Floor Reply Queue + Zero-API Story Objective Injection)
    storyDriverEnabled:        true,
    storyDriver:               STORY_DRIVER_DEFAULTS,

    // Luker regex slow-execution popup guard & mobile swipe-counter tap fix
    autoAllowSlowRegex:        true,
    swipeCounterTapFixEnabled: true,

    // Full Config Save-Slot Presets (MLM + Media Background)
    configProfiles:            Object.freeze([]),
    activeConfigProfileId:     '',
});

let _panelObserver = null;
let _callbacks = { onToggle: null, onDebugToggle: null, onSync: null };
let _iconSearchTimer = null;
let _iconRenderSeq = 0;
const ICON_PAGE_SIZE = 60;
let _iconBrowseState = {
    seq: 0,
    sourceId: 'all_mix',
    query: '',
    filterMode: 'all',
    tintHex: '',
    offset: 0,
    loadedCount: 0,
    totalMatched: 0,
    totalCount: 0,
    sourcesLoaded: 0,
    hasMore: false,
    loading: false,
    queryUsed: '',
};

function getHostContext() {
    return globalThis.SillyTavern?.getContext?.() ?? null;
}

function loadProfilesBackup() {
    try {
        const raw = globalThis.localStorage?.getItem(PROFILES_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(p => p && typeof p === 'object' && p.id && p.name && p.settings && typeof p.settings === 'object');
    } catch {
        return [];
    }
}

function persistProfilesBackup(list) {
    try {
        if (!globalThis.localStorage) return;
        const safeList = Array.isArray(list) ? list : [];
        try {
            globalThis.localStorage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(safeList));
        } catch {
            // If large base64 icons exceed localStorage quota, store a lean fallback copy
            const lean = safeList.map(p => ({
                ...p,
                settings: p?.settings ? { ...p.settings, customModelIcons: [] } : {},
            }));
            globalThis.localStorage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(lean));
        }
    } catch {}
}

export function getSettings() {
    const ctx = getHostContext();
    if (!ctx) {
        return {
            ...DEFAULTS,
            hiddenActionKeys: ['cut'],
            customModelIcons: [],
            starredVaultFonts: [],
            configProfiles: loadProfilesBackup(),
            modelPresets: DEFAULT_MODEL_PRESETS.map(p => ({ ...p })),
            typingPresets: DEFAULT_TYPING_PRESETS.map(p => ({ ...p })),
        };
    }

    ctx.extensionSettings ??= {};
    if (!ctx.extensionSettings[EXT_NAME] || typeof ctx.extensionSettings[EXT_NAME] !== 'object') {
        ctx.extensionSettings[EXT_NAME] = {
            ...DEFAULTS,
            hiddenActionKeys: ['cut'],
            customModelIcons: [],
            starredVaultFonts: [],
            configProfiles: loadProfilesBackup(),
            modelPresets: DEFAULT_MODEL_PRESETS.map(p => ({ ...p })),
            typingPresets: DEFAULT_TYPING_PRESETS.map(p => ({ ...p })),
        };
    }

    const settings = ctx.extensionSettings[EXT_NAME];
    let dirty = false;

    if ((settings.schemaVersion ?? 1) < 2) {
        settings.rippleFeatherEnabled = true;
        settings.relocateMesMeta = true;
        settings.schemaVersion = 2;
        dirty = true;
    }
    if ((settings.schemaVersion ?? 1) < 4) {
        if (settings.forceUserAvatarLeft === undefined) {
            settings.forceUserAvatarLeft = false;
        }
        const userOnLeft = !!settings.forceUserAvatarLeft;
        settings.featherUserBottom = true;
        settings.featherUserLeft = !userOnLeft;
        settings.featherUserRight = userOnLeft;
        if (!Number.isFinite(Number(settings.rippleFeatherStrength)) || Number(settings.rippleFeatherStrength) < 10) {
            settings.rippleFeatherStrength = 100;
        }
        settings.schemaVersion = 4;
        dirty = true;
    }
    if ((settings.schemaVersion ?? 1) < 13) {
        if ('prevNativeAvatarStyle' in settings) {
            delete settings.prevNativeAvatarStyle;
        }
        settings.typingPlacement = 'replace_input';
        settings.schemaVersion = 13;
        dirty = true;
    }
    if ((settings.schemaVersion ?? 1) < 14) {
        settings.rippleAvatarRatio = 1.5;
        settings.rippleMatchCardHeight = true;
        if (!settings.rippleRatioMode) settings.rippleRatioMode = 'fixed';
        if (!Number.isFinite(Number(settings.lastMesBeamWidth)) || Number(settings.lastMesBeamWidth) < 1.2) {
            settings.lastMesBeamWidth = 1.5;
        }
        settings.schemaVersion = 14;
        dirty = true;
    }

    if ((settings.schemaVersion ?? 1) < 15) {
        if (settings.floorNavEnabled === undefined) settings.floorNavEnabled = true;
        if (!settings.fontVaultRepo) settings.fontVaultRepo = DEFAULT_FONT_VAULT_REPO;
        settings.schemaVersion = 15;
        dirty = true;
    }
    if ((settings.schemaVersion ?? 1) < 16) {
        settings.rippleAvatarGap = 0;
        settings.headerOuterInset = 0;
        settings.rippleAvatarCorner = 0;
        settings.rippleAvatarHeight = 0;
        settings.rippleAvatarMobileHeight = 0;
        settings.headerCardWidth = 100;
        settings.headerCardHeight = 0;
        settings.rippleMatchCardHeight = true;
        settings.schemaVersion = 16;
        dirty = true;
    }
    if ((settings.schemaVersion ?? 1) < 17) {
        if (settings.avatarZoomCloseOutside === undefined) settings.avatarZoomCloseOutside = false;
        if (settings.smoothCaretEnabled === undefined) settings.smoothCaretEnabled = true;
        if (settings.notifierEnabled === undefined) settings.notifierEnabled = true;
        settings.schemaVersion = 17;
        dirty = true;
    }
    if ((settings.schemaVersion ?? 1) < 18) {
        if (Number(settings.notifierRefreshSec) === 2 || settings.notifierRefreshSec === undefined) {
            settings.notifierRefreshSec = 1;
        }
        if (!Array.isArray(settings.configProfiles) || settings.configProfiles.length === 0) {
            const restored = loadProfilesBackup();
            if (restored.length) settings.configProfiles = restored;
        }
        settings.schemaVersion = 18;
        dirty = true;
    }
    if ((settings.schemaVersion ?? 1) < 19) {
        if (Number(settings.lastMesBeamGlowAlpha) === 42) {
            settings.lastMesBeamGlowAlpha = 58;
        }
        settings.schemaVersion = 19;
        dirty = true;
    }
    if ((settings.schemaVersion ?? 1) < 20) {
        // Rescue any custom icons stored solely inside saved configProfiles or modelPresets before deduplicating
        if (!Array.isArray(settings.customModelIcons)) settings.customModelIcons = [];
        const knownIconIds = new Set(settings.customModelIcons.map(x => x?.id).filter(Boolean));
        if (Array.isArray(settings.configProfiles)) {
            let strippedProfiles = false;
            for (const prof of settings.configProfiles) {
                const profIcons = prof?.settings?.customModelIcons;
                if (Array.isArray(profIcons)) {
                    for (const ico of profIcons) {
                        if (ico?.id && typeof ico.dataUrl === 'string' && ico.dataUrl.startsWith('data:') && !knownIconIds.has(ico.id)) {
                            settings.customModelIcons.push({
                                id: ico.id,
                                name: ico.name || 'Custom Icon',
                                fileName: ico.fileName || '',
                                mime: ico.mime || '',
                                dataUrl: ico.dataUrl,
                            });
                            knownIconIds.add(ico.id);
                        }
                    }
                    delete prof.settings.customModelIcons;
                    strippedProfiles = true;
                }
            }
            if (strippedProfiles) {
                persistProfilesBackup(settings.configProfiles);
            }
        }
        if (Array.isArray(settings.modelPresets)) {
            for (const p of settings.modelPresets) {
                if (p?.iconId && typeof p.iconDataUrl === 'string' && p.iconDataUrl.startsWith('data:')) {
                    if (!knownIconIds.has(p.iconId)) {
                        settings.customModelIcons.push({
                            id: p.iconId,
                            name: p.name || String(p.iconId).slice(4),
                            fileName: '',
                            mime: '',
                            dataUrl: p.iconDataUrl,
                        });
                        knownIconIds.add(p.iconId);
                    }
                    delete p.iconDataUrl;
                }
            }
        }
        settings.schemaVersion = 20;
        dirty = true;
    }
    if ((settings.schemaVersion ?? 1) < 21) {
        if (!Array.isArray(settings.hiddenOptionIds)) {
            settings.hiddenOptionIds = [...DEFAULT_HIDDEN_OPTION_IDS];
        }
        if (settings.topBarIconSize === undefined) settings.topBarIconSize = 0;
        if (settings.topBarHeight === undefined) settings.topBarHeight = 0;
        if (settings.autoAllowSlowRegex === undefined) settings.autoAllowSlowRegex = true;
        settings.schemaVersion = 21;
        dirty = true;
    }
    if ((settings.schemaVersion ?? 1) < 22) {
        if (settings.actionsAutoFit === undefined) settings.actionsAutoFit = true;
        settings.schemaVersion = 22;
        dirty = true;
    }
    if ((settings.schemaVersion ?? 1) < 23) {
        if (settings.notifierSoundEnabled === undefined) settings.notifierSoundEnabled = true;
        if (settings.notifierSoundVolume === undefined) settings.notifierSoundVolume = 10;
        if (settings.notifierSuccessSound === undefined) settings.notifierSuccessSound = '曼波欧耶.mp3';
        if (settings.notifierErrorSound === undefined) settings.notifierErrorSound = '曼巴out.mp3';
        if (settings.notifierSoundOnUserStop === undefined) settings.notifierSoundOnUserStop = false;
        if (settings.notifierVertinMigrated === undefined) settings.notifierVertinMigrated = false;
        settings.schemaVersion = 23;
        dirty = true;
    }
    if ((settings.schemaVersion ?? 1) < 24) {
        if (!Array.isArray(settings.hiddenActionKeys)) {
            settings.hiddenActionKeys = ['cut'];
        } else if (!settings.hiddenActionKeys.includes('cut')) {
            settings.hiddenActionKeys.push('cut');
        }
        if (settings.screenshotEnabled === undefined) settings.screenshotEnabled = true;
        if (settings.screenshotHideActionsRow === undefined) settings.screenshotHideActionsRow = false;
        if (settings.screenshotFormat === undefined) settings.screenshotFormat = 'png';
        if (settings.screenshotBgMode === undefined) settings.screenshotBgMode = 'theme_dark';
        if (settings.autoLatestOnEnterEnabled === undefined) settings.autoLatestOnEnterEnabled = true;
        if (settings.autoLatestAlignMode === undefined) settings.autoLatestAlignMode = 'top';
        if (settings.autoScrollOnUserSend === undefined) settings.autoScrollOnUserSend = false;
        if (settings.topBarTapMode === undefined) settings.topBarTapMode = 'topbar_then_floor';
        if (settings.upgradeNativeChatManager === undefined) settings.upgradeNativeChatManager = true;
        settings.schemaVersion = 24;
        dirty = true;
    }
    if ((settings.schemaVersion ?? 1) < 25) {
        if (settings.storyDriverEnabled === undefined) settings.storyDriverEnabled = true;
        if (!settings.storyDriver || typeof settings.storyDriver !== 'object') {
            settings.storyDriver = structuredClone(STORY_DRIVER_DEFAULTS);
        }
        settings.schemaVersion = 25;
        dirty = true;
    }

    for (const [key, defaultVal] of Object.entries(DEFAULTS)) {
        if (settings[key] === undefined) {
            if (Array.isArray(defaultVal)) {
                settings[key] = defaultVal.map(item => (item && typeof item === 'object' ? { ...item } : item));
            } else if (defaultVal && typeof defaultVal === 'object') {
                settings[key] = structuredClone(defaultVal);
            } else {
                settings[key] = defaultVal;
            }
        }
    }
    if (!Array.isArray(settings.hiddenActionKeys)) {
        settings.hiddenActionKeys = [];
    }
    if (!Array.isArray(settings.hiddenOptionIds)) {
        settings.hiddenOptionIds = [...DEFAULT_HIDDEN_OPTION_IDS];
    }
    if (!Array.isArray(settings.customModelIcons)) {
        settings.customModelIcons = [];
    }
    if (!Array.isArray(settings.starredVaultFonts)) {
        settings.starredVaultFonts = [];
    }
    if (!Array.isArray(settings.configProfiles)) {
        settings.configProfiles = loadProfilesBackup();
    } else if (settings.configProfiles.length === 0) {
        const backed = loadProfilesBackup();
        if (backed.length > 0) {
            settings.configProfiles = backed;
            dirty = true;
        }
    }
    if (!Array.isArray(settings.modelPresets)) {
        settings.modelPresets = DEFAULT_MODEL_PRESETS.map(p => ({ ...p }));
    }
    if (!Array.isArray(settings.typingPresets)) {
        settings.typingPresets = DEFAULT_TYPING_PRESETS.map(p => ({ ...p }));
    }

    if (dirty) saveSettings();
    return settings;
}

export function saveSettings() {
    getHostContext()?.saveSettingsDebounced?.();
}

export function clampNumber(value, min, max, fallback) {
    const num = Number(value);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, num));
}

function escapeHtml(raw) {
    return String(raw ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function buildFontOptionsHtml(currentVal = '', starredList = []) {
    const custom = getCustomFonts();
    const parts = [];

    // 1. Default
    const def = BUILTIN_FONTS.find(x => x.group === 'default');
    if (def) parts.push(`<option value="">${escapeHtml(def.label)}</option>`);

    // 2. Currently selected / Starred Git Cloud Vault fonts + 7 CJK Git Vault fonts
    const vaultPinIds = new Set();
    if (String(currentVal).startsWith('GIT:')) vaultPinIds.add(currentVal);
    if (Array.isArray(starredList)) {
        for (const sid of starredList) {
            if (String(sid).startsWith('GIT:')) vaultPinIds.add(sid);
        }
    }
    for (const vf of getVaultFonts()) {
        if (vf.hasCjk) vaultPinIds.add(vf.id);
    }
    if (vaultPinIds.size > 0) {
        const vOpts = [];
        for (const vid of vaultPinIds) {
            const entry = getVaultFontById(vid);
            const label = entry ? `[Git字库] ${entry.name}${entry.hasCjk ? ' (汉字)' : ''}` : `[Git字库] ${vid}`;
            vOpts.push(`<option value="${escapeHtml(vid)}">${escapeHtml(label)}</option>`);
        }
        parts.push(`<optgroup label="Git 云端字库 (点右侧[✦字库]看全231款实时预览)">${vOpts.join('')}</optgroup>`);
    }

    // 3. Local imported custom fonts
    const customItems = [...custom];
    if (String(currentVal).startsWith('USR:') && !customItems.some(c => c.id === currentVal)) {
        customItems.unshift({ id: currentVal, name: currentVal.slice(4) });
    }
    if (customItems.length) {
        const opts = customItems.map(c => `<option value="${escapeHtml(c.id)}">[自导入] ${escapeHtml(c.name)}</option>`).join('');
        parts.push(`<optgroup label="本地导入字库">${opts}</optgroup>`);
    }

    // 4. Bundled offline fonts (13)
    const bundled = BUILTIN_FONTS.filter(x => x.group === 'bundled');
    if (bundled.length) {
        const opts = bundled.map(f => `<option value="${escapeHtml(f.value)}">${escapeHtml(f.label)}</option>`).join('');
        parts.push(`<optgroup label="插件内置离线字库 (13款秒开)">${opts}</optgroup>`);
    }

    // 5. Curated Full-CJK Sliced WebFonts (10)
    if (CURATED_CJK_WEBFONTS.length) {
        const opts = CURATED_CJK_WEBFONTS.map(wf => `<option value="${escapeHtml(wf.id)}">${escapeHtml(wf.name)}</option>`).join('');
        parts.push(`<optgroup label="中文精选在线全字库 (10款按需分片)">${opts}</optgroup>`);
    }

    // 6. System generic stacks
    const sys = BUILTIN_FONTS.filter(x => x.group === 'system');
    if (sys.length) {
        const opts = sys.map(f => `<option value="${escapeHtml(f.value)}">${escapeHtml(f.label)}</option>`).join('');
        parts.push(`<optgroup label="系统通用字体栈">${opts}</optgroup>`);
    }

    return parts.join('');
}

function buildModelIconOptionsHtml(desiredIconId = '') {
    const allCustom = getCustomModelIcons();
    const custom = allCustom.filter(c => String(c.id).startsWith('ICO:'));
    const cachedRemote = allCustom.filter(c => String(c.id).startsWith('lobe:') || String(c.id).startsWith('ext:'));
    const lobeBundled = getBundledLobeIcons();
    const desired = String(desiredIconId || '');

    if (desired.startsWith('ICO:') && !custom.some(c => c.id === desired)) {
        custom.unshift({ id: desired, name: desired.slice(4) });
    } else if (desired.startsWith('ext:') && !cachedRemote.some(c => c.id === desired)) {
        const spec = resolveModelIconSpec(desired);
        cachedRemote.unshift({ id: desired, name: `${spec.label || desired.slice(4)} (在线直连)` });
    } else if (
        desired.startsWith('lobe:')
        && !cachedRemote.some(c => c.id === desired)
        && !lobeBundled.some(c => c.id === desired)
    ) {
        cachedRemote.unshift({ id: desired, name: desired.slice(5) });
    }

    const parts = [];
    if (custom.length) {
        const cOpts = custom.map(c => `<option value="${escapeHtml(c.id)}">[自上传] ${escapeHtml(c.name)}</option>`).join('');
        parts.push(`<optgroup label="本地上传图标 (SVG / PNG / GIF / WebP)">${cOpts}</optgroup>`);
    }
    if (cachedRemote.length) {
        const lOpts = cachedRemote.map(c => {
            const isExt = String(c.id).startsWith('ext:');
            const srcKey = isExt ? String(c.id).split(':')[1] : '';
            const tag = isExt
                ? `[${ICON_SOURCES.find(s => s.id === srcKey)?.shortTag || srcKey}]`
                : '[LobeHub]';
            return `<option value="${escapeHtml(c.id)}">${escapeHtml(tag)} ${escapeHtml(c.name)}</option>`;
        }).join('');
        parts.push(`<optgroup label="已缓存 / 外部图标库图标 (${cachedRemote.length})">${lOpts}</optgroup>`);
    }
    const bOpts = BUILTIN_MODEL_ICONS.map(b => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.label)}</option>`).join('');
    parts.push(`<optgroup label="精选预设模型图标">${bOpts}</optgroup>`);

    if (lobeBundled.length) {
        const lbOpts = lobeBundled.map(x => `<option value="${escapeHtml(x.id)}">[LobeHub] ${escapeHtml(x.label)}</option>`).join('');
        parts.push(`<optgroup label="内置 LobeHub AI 官方图标库 (${lobeBundled.length}枚离线)">${lbOpts}</optgroup>`);
    }
    return parts.join('');
}

function renderDirectionGrid(prefix, titleKey, titleFallback) {
    return `
            <div class="mlm-feather-group">
                <div class="mlm-feather-label" data-i18n="${titleKey}">${titleFallback}</div>
                <div class="mlm-dir-grid">
                    <label class="mlm-dir-cell"><input type="checkbox" id="${prefix}-top"><span>上</span></label>
                    <label class="mlm-dir-cell"><input type="checkbox" id="${prefix}-bottom"><span>下</span></label>
                    <label class="mlm-dir-cell"><input type="checkbox" id="${prefix}-left"><span>左</span></label>
                    <label class="mlm-dir-cell"><input type="checkbox" id="${prefix}-right"><span>右</span></label>
                </div>
            </div>`;
}

function renderSlider(id, label, min, max, step, unit = 'px') {
    return `
            <div class="mlm-range-row" style="margin:3px 0;">
                <div class="mlm-range-header">
                    <span>${label}</span>
                    <span class="mlm-range-value" id="${id}-val" data-unit="${unit}"></span>
                </div>
                <input type="range" class="mlm-slider" id="${id}" min="${min}" max="${max}" step="${step}">
            </div>`;
}

function renderColorCell(id, label) {
    return `<label class="mlm-color-cell"><span>${label}</span><input type="color" id="${id}"></label>`;
}

function renderFontRow(selectId, label) {
    return `
            <div class="mlm-font-row" style="margin:3px 0;">
                <span class="mlm-font-label">${label}</span>
                <div class="mlm-font-row-ctrl">
                    <select class="mlm-font-select" id="${selectId}"></select>
                    <button type="button" class="menu_button mlm-open-font-gallery-btn" data-target-select="${selectId}" title="打开可视化 Git 字体仓库预览点选">✦ 字库</button>
                </div>
            </div>`;
}

function injectSettingsPanelHtml() {
    $('#mlm-settings').remove();

    const html = `
<div id="mlm-settings" class="extension_settings">
    <div class="inline-drawer">
        <div class="inline-drawer-toggle inline-drawer-header mlm-ext-theme-bar">
            <div class="mlm-ext-bar-left">
                <b>✨ CN的视觉中心</b>
            </div>
            <div class="mlm-ext-bar-right">
                <span class="mlm-ext-bar-pill" id="mlm-drawer-pill">已启用 · 视觉</span>
                <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down mlm-ext-bar-icon"></div>
            </div>
        </div>
        <div class="inline-drawer-content">
            <div class="mlm-master-bar" style="padding:4px 8px;margin:2px 0 6px;border-radius:7px;border:1px solid rgba(0,255,135,0.28);background:rgba(8,14,22,0.56);">
                <label class="checkbox_label flexGap5" style="margin:0;font-weight:700;">
                    <input type="checkbox" id="mlm-enabled">
                    <span>启用 CN的视觉中心 · 全模块视觉引擎</span>
                </label>
            </div>

            <!-- 置顶：全套配置预设与存档管理 -->
            <details class="mlm-mod-card mlm-profile-drawer">
                <summary>💾 配置预设与存档管理（存档 · 读取）<span class="mlm-profile-count-badge" id="mlm-profile-count-badge">0 个存档</span></summary>
                <div class="mlm-mod-body">
                    <div style="font-size:0.76em;opacity:0.84;line-height:1.45;">
                        一键保存当前全部模块参数（布局、立绘尺寸/羽化、卡片配色、字号字体、模型徽标与自传图标、输入框/丝滑光标、通知栏及动态壁纸画面参数）为命名预设，随时一键切换读取或导出备份。
                    </div>
                    <div class="mlm-profile-create-row">
                        <input type="text" class="mlm-text-input" id="mlm-profile-name-input" placeholder="输入预设名称（留空自动按时间命名）">
                        <button type="button" class="menu_button menu_button_icon" id="mlm-profile-save-btn" style="flex-shrink:0;border-color:rgba(0,255,135,0.48);">
                            <i class="fa-solid fa-floppy-disk"></i>
                            <span>存为新预设</span>
                        </button>
                    </div>
                    <div class="mlm-profile-list" id="mlm-profile-list"></div>
                    <div class="mlm-section-title" style="margin:4px 0 2px;">跨设备文件备份（单预设或全量导出/导入）</div>
                    <div class="mlm-reset-row" style="justify-content:flex-start;gap:6px;flex-wrap:wrap;margin:2px 0;">
                        <input type="file" id="mlm-import-config-file" accept=".json,application/json" style="display:none;">
                        <button type="button" class="menu_button menu_button_icon" id="mlm-export-config-btn">
                            <i class="fa-solid fa-file-export"></i>
                            <span>导出完整备份 JSON</span>
                        </button>
                        <button type="button" class="menu_button menu_button_icon" id="mlm-import-config-btn">
                            <i class="fa-solid fa-file-import"></i>
                            <span>导入配置 / 存档 JSON</span>
                        </button>
                    </div>
                    <label class="checkbox_label flexGap5" style="margin:2px 0 0;">
                        <input type="checkbox" id="mlm-import-as-slot-only">
                        <span>导入单份配置 JSON 时仅存为新预设槽位（不立即覆盖当前正在使用的界面）</span>
                    </label>
                </div>
            </details>

            <!-- 模块 1：全局布局 · 正文左右对称与无滚动条 -->
            <details class="mlm-mod-card">
                <summary>① 全局布局 · 正文对称 · 真无滚动条</summary>
                <div class="mlm-mod-body">
                    <label class="checkbox_label flexGap5">
                        <input type="checkbox" id="mlm-text-justify">
                        <span>正文两端对齐（消除右侧字宽余数与标点避头留白，左右严格等宽）</span>
                    </label>
                    ${renderSlider('mlm-text-padding-x', '正文左右对称边距（同步控制时间卡片与正文字距）', 0, 32, 1, 'px')}
                    <label class="checkbox_label flexGap5">
                        <input type="checkbox" id="mlm-hide-scrollbar">
                        <span>彻底隐藏聊天区与面板滚动条（真·零滚动条占位）</span>
                    </label>
                    <label class="checkbox_label flexGap5">
                        <input type="checkbox" id="mlm-mes-tint-enabled">
                        <span>启用单楼层暗底衬色（对应原 CSS【10】）</span>
                    </label>
                    ${renderSlider('mlm-mes-bg-alpha', '单楼层暗底不透明度', 0, 50, 1, '%')}
                    <label class="checkbox_label flexGap5">
                        <input type="checkbox" id="mlm-global-blur-enabled">
                        <span>自定义全局聊天与背景毛玻璃模糊数值（不勾则跟随酒馆设置，拖动滑条自动启用）</span>
                    </label>
                    ${renderSlider('mlm-global-blur-strength', '全局聊天与背景模糊数值', 0, 40, 1, 'px')}
                    <label class="checkbox_label flexGap5">
                        <input type="checkbox" id="mlm-wrap">
                        <span>启用头像旁文字环绕</span>
                    </label>
                    <label class="checkbox_label flexGap5">
                        <input type="checkbox" id="mlm-disable-wide">
                        <span>桌面端宽屏自动禁用环绕 (≥1000px)</span>
                    </label>
                    <label class="checkbox_label flexGap5">
                        <input type="checkbox" id="mlm-force-left">
                        <span>统一用户与角色格式（头像均居左）</span>
                    </label>
                    <label class="checkbox_label flexGap5">
                        <input type="checkbox" id="mlm-relocate-meta">
                        <span>将楼层/耗时/Token 移至操作栏下方排布</span>
                    </label>
                </div>
            </details>

            <!-- 独立模块：尾楼发光与流光灯效引擎（最后一条消息发光） -->
            <details class="mlm-mod-card">
                <summary>★ 尾楼发光与流光灯效引擎（最后一条消息发光）</summary>
                <div class="mlm-mod-body">
                    <label class="checkbox_label flexGap5">
                        <input type="checkbox" id="mlm-last-beam-enabled">
                        <span>启用最后一条消息发光边框与辉光（贴边紧贴输入框原版布局）</span>
                    </label>
                    <div class="mlm-font-row" style="margin:2px 0;">
                        <span class="mlm-font-label">灯效模式</span>
                        <select class="mlm-font-select" id="mlm-last-beam-mode">
                            <option value="beam_sweep">经典原版【18】· 斜向单色扫掠流光</option>
                            <option value="dual_sweep">极光交织 · 双色斜向扫掠流光</option>
                            <option value="conic_chase">环绕追光 · 双色 360° 旋转追光灯带</option>
                            <option value="janitor_oklch">全彩光谱 · Janitor 同款 OKLCH 彩虹流光</option>
                            <option value="dual_breathe">柔光脉冲 · 双色正弦呼吸光框</option>
                            <option value="static_neon">静默常亮 · 双色霓虹描边（零动画开销）</option>
                        </select>
                    </div>
                    <label class="checkbox_label flexGap5">
                        <input type="checkbox" id="mlm-last-beam-only-gen">
                        <span>仅在 AI 思考 / 流式生成时点亮尾楼（生成结束自动熄灭）</span>
                    </label>
                    <div class="mlm-color-grid">
                        ${renderColorCell('mlm-last-beam-color', '主灯效色 A')}
                        ${renderColorCell('mlm-last-beam-color-2', '副灯效色 B（双色模式）')}
                    </div>
                    ${renderSlider('mlm-last-beam-width', '尾楼发光边框粗细', 0.5, 5, 0.5, 'px')}
                    ${renderSlider('mlm-last-beam-opacity', '尾楼边框本身不透明度', 10, 100, 1, '%')}
                    ${renderSlider('mlm-last-beam-brightness', '尾楼边框整体亮度', 50, 200, 2, '%')}
                    ${renderSlider('mlm-last-beam-base-alpha', '非高光段边框可见度（调高边缘更清晰）', 0, 100, 1, '%')}
                    ${renderSlider('mlm-last-beam-speed', '灯效流转 / 呼吸周期（越小越快）', 0.8, 12, 0.2, 's')}
                    ${renderSlider('mlm-last-beam-radius', '尾楼外框圆角大小', 0, 24, 1, 'px')}
                    ${renderSlider('mlm-last-beam-glow', '尾楼内外辉光扩散半径', 0, 32, 1, 'px')}
                    ${renderSlider('mlm-last-beam-glow-alpha', '尾楼辉光强度 / 不透明度', 0, 100, 1, '%')}
                </div>
            </details>

            <!-- 模块 2：头像宽高调节 · 零缝贴合玻璃面板 · 八向边缘羽化 -->
            <details class="mlm-mod-card">
                <summary>② 头像宽高调节 · 零缝贴合玻璃面板 · 八向羽化</summary>
                <div class="mlm-mod-body">
                    <label class="checkbox_label flexGap5"><input type="checkbox" id="mlm-ripple-enabled"><span>启用头像渐隐样式（零缝隙贴边立绘）</span></label>
                    <label class="checkbox_label flexGap5"><input type="checkbox" id="mlm-ripple-original"><span>使用原图高清头像</span></label>
                    <label class="checkbox_label flexGap5">
                        <input type="checkbox" id="mlm-ripple-match-card">
                        <span>头像与玻璃面板自动同步等高填满（取消勾选后头像高度与面板高度完全独立）</span>
                    </label>

                    <div class="mlm-font-row" style="margin:3px 0;">
                        <span class="mlm-font-label">比例模式</span>
                        <select class="mlm-font-select" id="mlm-ripple-ratio-mode">
                            <option value="fixed">默认 2:3 竖版立绘比例（1.50 · 可调下方宽高）</option>
                            <option value="natural_fill">原图自身比例自适应 + 贴合玻璃面板高度</option>
                            <option value="square">1:1 正方形头像比例（1.00）</option>
                        </select>
                    </div>

                    <div style="display:flex;justify-content:space-between;align-items:center;gap:5px;flex-wrap:wrap;margin:2px 0;">
                        <div style="display:flex;gap:4px;flex-wrap:wrap;">
                            <button type="button" class="menu_button mlm-avatar-sz-preset" data-mob-w="86" style="padding:2px 7px;font-size:0.78em;">紧凑 86px</button>
                            <button type="button" class="menu_button mlm-avatar-sz-preset" data-mob-w="100" style="padding:2px 7px;font-size:0.78em;">默认 100px</button>
                            <button type="button" class="menu_button mlm-avatar-sz-preset" data-mob-w="120" style="padding:2px 7px;font-size:0.78em;">偏大 120px</button>
                            <button type="button" class="menu_button mlm-avatar-sz-preset" data-mob-w="140" style="padding:2px 7px;font-size:0.78em;">巨幅 140px</button>
                        </div>
                        <button type="button" class="menu_button" id="mlm-avatar-size-reset-btn" style="padding:2px 8px;font-size:0.78em;border-color:rgba(0,255,135,0.45);">↺ 恢复默认宽高与零缝贴合</button>
                    </div>

                    ${renderSlider('mlm-ripple-mobile-width', '手机端头像宽度（默认 100px）', 40, 240, 1, 'px')}
                    ${renderSlider('mlm-ripple-mobile-height', '手机端头像高度（0=自动填满玻璃面板高度）', 0, 360, 1, 'px')}
                    ${renderSlider('mlm-ripple-width', '电脑端头像宽度（默认 180px）', 60, 360, 2, 'px')}
                    ${renderSlider('mlm-ripple-height', '电脑端头像高度（0=自动填满玻璃面板高度）', 0, 480, 2, 'px')}
                    ${renderSlider('mlm-ripple-gap', '头像与玻璃面板之间缝隙（默认 0px 直接紧贴）', 0, 24, 1, 'px')}
                    ${renderSlider('mlm-header-outer-inset', '头部顶/外侧/底外边距（默认 0px 贴边零留空）', 0, 16, 1, 'px')}
                    <div id="mlm-ripple-ratio-slider-wrap">
                        ${renderSlider('mlm-ripple-ratio', '自定义高宽比例（高度=0 时生效，默认 1.50）', 0.75, 2.20, 0.05, '')}
                    </div>
                    ${renderSlider('mlm-ripple-corner', '头像外顶角圆角大小（默认 0px 直角紧贴）', 0, 24, 1, 'px')}

                    <div class="mlm-section-title" style="margin:6px 0 2px;">八向边缘羽化与显隐</div>
                    <label class="checkbox_label flexGap5"><input type="checkbox" id="mlm-ripple-feather"><span>启用边缘羽化渐隐</span></label>
                    ${renderSlider('mlm-feather-strength', '羽化强度', 0, 100, 1, '%')}
                    ${renderSlider('mlm-feather-range', '羽化范围', 5, 80, 1, '%')}

                    ${renderDirectionGrid('mlm-feather-bot', 'mlm.settings.label_feather_bot_dirs', '角色头像羽化方向（你）')}
                    ${renderDirectionGrid('mlm-feather-user', 'mlm.settings.label_feather_user_dirs', '用户头像羽化方向（我）')}

                    <label class="checkbox_label flexGap5"><input type="checkbox" id="mlm-ripple-hide-user"><span>隐藏用户消息头像</span></label>
                </div>
            </details>

            <!-- 模块 3：头部毛玻璃卡片框 · 面板宽高调节 · 分割线与警戒条 -->
            <details class="mlm-mod-card">
                <summary>③ 头部毛玻璃面板宽高 · 分割线透明度 · 警戒条发光</summary>
                <div class="mlm-mod-body">
                    <label class="checkbox_label"><input type="checkbox" id="mlm-header-card-enabled"><span>启用头部毛玻璃卡片与横竖细分割线（与头像零缝隙平齐）</span></label>
                    <label class="checkbox_label"><input type="checkbox" id="mlm-header-hover-enabled"><span>启用卡片与单元格悬停/点按流光交互</span></label>

                    <div class="mlm-section-title" style="margin:4px 0 2px;">毛玻璃面板宽高调节（独立控制）</div>
                    ${renderSlider('mlm-card-width', '玻璃面板宽度占比（默认 100% 紧贴头像并填满剩余宽度）', 40, 100, 1, '%')}
                    ${renderSlider('mlm-card-height', '玻璃面板高度（0=自动随内容与头像填满，>0 锁定像素高）', 0, 360, 1, 'px')}

                    <div class="mlm-color-grid">
                        ${renderColorCell('mlm-card-left-color', '左边缘发光色')}
                        ${renderColorCell('mlm-card-right-color', '右边缘发光色')}
                        ${renderColorCell('mlm-card-bg-color', '卡片毛玻璃底色')}
                        ${renderColorCell('mlm-card-divider-color', '横竖分割线颜色')}
                    </div>
                    ${renderSlider('mlm-card-divider-alpha', '卡片内横竖分割线不透明度 (0%=全透明)', 0, 100, 1, '%')}
                    ${renderSlider('mlm-card-outer-alpha', '卡片上下外细边不透明度', 0, 100, 1, '%')}
                    ${renderSlider('mlm-card-bg-alpha', '卡片背景不透明度', 0, 95, 1, '%')}
                    ${renderSlider('mlm-card-blur', '卡片毛玻璃模糊度', 0, 20, 1, 'px')}
                    ${renderSlider('mlm-card-border-w', '左右发光边线粗细', 1, 6, 0.5, 'px')}
                    ${renderSlider('mlm-card-border-opacity', '左右发光边线不透明度', 0, 100, 1, '%')}
                    ${renderSlider('mlm-card-radius', '卡片圆角大小', 0, 16, 1, 'px')}
                    ${renderSlider('mlm-card-glow-size', '卡片边缘发光半径', 0, 28, 1, 'px')}
                    ${renderSlider('mlm-card-glow-alpha', '卡片边缘发光强度 / 不透明度', 0, 100, 1, '%')}
                    ${renderSlider('mlm-card-brightness', '头部玻璃面板整体亮度', 50, 180, 2, '%')}

                    <div class="mlm-section-title" style="margin:6px 0 2px;">全宽警戒条与警戒条发光</div>
                    <label class="checkbox_label"><input type="checkbox" id="mlm-hazard-bar-enabled"><span>启用全宽滚动警戒条</span></label>
                    <label class="checkbox_label"><input type="checkbox" id="mlm-hazard-glow-enabled"><span>启用警戒条外发光灯效（可独立开关与换色）</span></label>
                    <div class="mlm-color-grid">
                        ${renderColorCell('mlm-hazard-color-1', '警戒条主色')}
                        ${renderColorCell('mlm-hazard-color-2', '警戒条间隔色')}
                        ${renderColorCell('mlm-hazard-glow-color', '警戒条发光色')}
                    </div>
                    ${renderSlider('mlm-hazard-height', '警戒条粗细高度', 2, 14, 1, 'px')}
                    ${renderSlider('mlm-hazard-opacity', '警戒条本体不透明度', 10, 100, 1, '%')}
                    ${renderSlider('mlm-hazard-brightness', '警戒条本体亮度', 50, 180, 2, '%')}
                    ${renderSlider('mlm-hazard-glow-size', '警戒条发光扩散半径', 0, 32, 1, 'px')}
                    ${renderSlider('mlm-hazard-glow-alpha', '警戒条发光强度 / 不透明度', 0, 100, 1, '%')}
                    ${renderSlider('mlm-hazard-speed', '警戒条滚动周期 (0s=静止不滚)', 0, 8, 0.1, 's')}
                </div>
            </details>

            <!-- 模块 4：角色/用户名字 & 发送时间戳 -->
            <details class="mlm-mod-card">
                <summary>④ 角色/用户名字 &amp; 极光故障时间戳</summary>
                <div class="mlm-mod-body">
                    ${renderFontRow('mlm-font-name', '名字字体')}
                    <div class="mlm-color-grid">
                        ${renderColorCell('mlm-name-color', '名字文字颜色')}
                        ${renderColorCell('mlm-name-glow-color', '名字发光颜色')}
                    </div>
                    ${renderSlider('mlm-name-font-size', '名字字号 (0=默认)', 0, 30, 1, 'px')}
                    ${renderSlider('mlm-name-opacity', '名字文字不透明度', 20, 100, 1, '%')}
                    ${renderSlider('mlm-name-brightness', '名字文字亮度', 50, 180, 2, '%')}
                    ${renderSlider('mlm-name-glow-size', '名字发光扩散半径（0=完全关闭）', 0, 24, 1, 'px')}
                    ${renderSlider('mlm-name-glow-alpha', '名字发光强度 / 不透明度', 0, 100, 1, '%')}

                    <div class="mlm-section-title" style="margin:4px 0 2px;">发送时间戳（双色错位故障光）</div>
                    ${renderFontRow('mlm-font-timestamp', '时间戳字体')}
                    <div class="mlm-color-grid">
                        ${renderColorCell('mlm-ts-color', '时间戳文字主色')}
                        ${renderColorCell('mlm-ts-glow-left', '左侧错位故障色')}
                        ${renderColorCell('mlm-ts-glow-right', '右侧错位故障色')}
                    </div>
                    ${renderSlider('mlm-ts-font-size', '时间戳字号大小', 10, 28, 0.5, 'px')}
                    ${renderSlider('mlm-ts-opacity', '时间戳文字不透明度', 20, 100, 1, '%')}
                    ${renderSlider('mlm-ts-brightness', '时间戳整体亮度', 50, 180, 2, '%')}
                    ${renderSlider('mlm-ts-offset', '双色故障错位距离', 0, 6, 0.5, 'px')}
                    ${renderSlider('mlm-ts-glow-size', '时间戳发光半径', 0, 12, 0.5, 'px')}
                    ${renderSlider('mlm-ts-glow-alpha', '时间戳故障光强度 / 不透明度', 0, 100, 1, '%')}
                </div>
            </details>

            <!-- 模块 5：第二排操作图标栏 & 底部统计栏 -->
            <details class="mlm-mod-card">
                <summary>⑤ 第二排操作图标栏 &amp; 底部统计栏 (AI三格 / 用户三格总上传Token)</summary>
                <div class="mlm-mod-body">
                    <div style="font-size:0.86em;font-weight:700;opacity:0.9;">第二排操作图标显隐与样式 (A文 / 👁 / 📎 / ⚑ / ⑂ / ✂ / ❐ / ✎)</div>
                    <label class="checkbox_label">
                        <input type="checkbox" id="mlm-hide-actions-row">
                        <span>隐藏整排第二行操作图标栏（连同分割线收起）</span>
                    </label>
                    <label class="checkbox_label">
                        <input type="checkbox" id="mlm-actions-autofit">
                        <span>第二排图标自动均分补位与防遮挡全显（隐藏任意图标自动填补空位，开启再多也自动缩放绝不裁切半边）</span>
                    </label>
                    <div id="mlm-action-vis-box" style="padding:6px 8px;border-radius:7px;border:1px solid rgba(148,163,184,0.18);background:rgba(8,12,22,0.45);">
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px;">
                            <span style="font-size:0.82em;opacity:0.88;">点选隐藏单个工具图标（亮起=显示，暗灰划线=已隐藏；默认已隐藏剪刀 ✂）</span>
                            <button type="button" class="menu_button" id="mlm-actions-show-all-btn" style="padding:2px 8px;font-size:0.78em;white-space:nowrap;">全部恢复显示</button>
                        </div>
                        <div class="mlm-act-vis-grid" id="mlm-action-vis-chips"></div>
                    </div>
                    <div class="mlm-section-title" style="margin:6px 0 2px;">单条消息整气泡快速截图（📷 所见即所得长图）</div>
                    <label class="checkbox_label">
                        <input type="checkbox" id="mlm-screenshot-enabled">
                        <span>在头像栏第二排显示快速截图按钮（按当前所见画面整条出图，弹出大图预览后手动保存）</span>
                    </label>
                    <label class="checkbox_label">
                        <input type="checkbox" id="mlm-screenshot-hide-actions">
                        <span>截图时隐藏头像栏第二排操作图标（默认关闭：保持与当前屏幕看到的一致，预览窗也可临时切换）</span>
                    </label>
                    <div class="mlm-font-row" style="margin:2px 0;">
                        <span class="mlm-font-label">截图背景底色</span>
                        <select class="mlm-font-select" id="mlm-screenshot-bg-mode">
                            <option value="theme_dark">跟随主题深色底（默认 · 清晰锐利）</option>
                            <option value="wallpaper">保留当前聊天壁纸底</option>
                            <option value="transparent">透明背景（仅 PNG 生效）</option>
                        </select>
                    </div>
                    <div class="mlm-font-row" style="margin:2px 0;">
                        <span class="mlm-font-label">默认图片格式</span>
                        <select class="mlm-font-select" id="mlm-screenshot-format">
                            <option value="png">PNG 无损高清（默认）</option>
                            <option value="jpeg">JPG 轻量体积（适合超长楼层）</option>
                        </select>
                    </div>
                    <label class="checkbox_label"><input type="checkbox" id="mlm-actions-style-enabled"><span>启用第二排图标自定义颜色、透明度与发光（调节下方控件自动开启）</span></label>
                    <div class="mlm-color-grid">
                        ${renderColorCell('mlm-actions-color', '图标常态颜色')}
                        ${renderColorCell('mlm-actions-idle-glow-color', '常态发光色')}
                        ${renderColorCell('mlm-actions-hover-color', '悬停/点按色')}
                        ${renderColorCell('mlm-actions-glow-color', '悬停发光色')}
                    </div>
                    ${renderSlider('mlm-actions-opacity', '图标常态不透明度', 20, 100, 1, '%')}
                    ${renderSlider('mlm-actions-brightness', '图标本体亮度', 50, 180, 2, '%')}
                    ${renderSlider('mlm-actions-size', '操作图标尺寸大小', 10, 24, 0.5, 'px')}
                    ${renderSlider('mlm-actions-idle-glow-size', '图标常态发光半径', 0, 14, 0.5, 'px')}
                    ${renderSlider('mlm-actions-glow-size', '图标悬停发光半径', 0, 20, 0.5, 'px')}

                    <div class="mlm-section-title" style="margin:6px 0 2px;">底部统计数字、精确楼层直跳与进房自动定位最新一楼</div>
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin:2px 0;">
                        <label class="checkbox_label" style="margin:0;flex:1 1 200px;">
                            <input type="checkbox" id="mlm-floor-nav-enabled">
                            <span>点击 #楼层 号展开楼层预览直跳面板（同时在「显示更多消息」下方挂载 +50 层 / 全部展开直达 #0 快捷条）</span>
                        </label>
                        <button type="button" class="menu_button" id="mlm-open-floor-nav-btn" style="padding:2px 9px;font-size:0.8em;border-color:rgba(0,229,255,0.45);white-space:nowrap;">⌖ 打开楼层面板</button>
                    </div>
                    <label class="checkbox_label">
                        <input type="checkbox" id="mlm-auto-latest-enter">
                        <span>进入旧聊天或重启酒馆时自动定位最新一楼（无需开启酒馆原生自动滚动，AI 生成正文时绝不抢滚）</span>
                    </label>
                    <div class="mlm-font-row" style="margin:2px 0;">
                        <span class="mlm-font-label">进房定位落点</span>
                        <select class="mlm-font-select" id="mlm-auto-latest-align">
                            <option value="top">最新一楼开头（默认 · 顶栏正下方，适合长文从头读）</option>
                            <option value="bottom">聊天最底端（最新一楼末尾）</option>
                        </select>
                    </div>
                    <label class="checkbox_label">
                        <input type="checkbox" id="mlm-auto-scroll-send">
                        <span>自己发送消息后顺带滚到底部（默认关闭，仅在进房/重启时定位）</span>
                    </label>
                    <label class="checkbox_label">
                        <input type="checkbox" id="mlm-user-show-prompt-tokens">
                        <span>用户栏变为三等分 · 中间格显示本轮发送总上下文 Token（关则恢复二等分）</span>
                    </label>
                    <div class="mlm-font-row" style="margin:2px 0;">
                        <span class="mlm-font-label">总上传格式</span>
                        <select class="mlm-font-select" id="mlm-user-prompt-token-format">
                            <option value="arrow_full">上行箭头 + 完整数字（↑24680t）</option>
                            <option value="plain_full">纯完整数字（24680t）</option>
                            <option value="arrow_k">千位紧凑缩写（↑24.7kt）</option>
                        </select>
                    </div>
                    ${renderFontRow('mlm-font-meta', '统计数字字体')}
                    <div class="mlm-color-grid">
                        ${renderColorCell('mlm-meta-id-color', '#楼层文字色')}
                        ${renderColorCell('mlm-meta-id-glow', '#楼层发光色')}
                        ${renderColorCell('mlm-meta-timer-color', 'AI耗时文字色')}
                        ${renderColorCell('mlm-meta-timer-glow', 'AI耗时发光色')}
                        ${renderColorCell('mlm-meta-upload-color', '总上传文字色')}
                        ${renderColorCell('mlm-meta-upload-glow', '总上传发光色')}
                        ${renderColorCell('mlm-meta-token-color', '单条Token色')}
                        ${renderColorCell('mlm-meta-token-glow', '单条Token光色')}
                    </div>
                    ${renderSlider('mlm-meta-size-3col', '三等分 / 用户二等分数字字号', 10, 26, 0.5, 'px')}
                    ${renderSlider('mlm-meta-size-4col', '四格同排时数字字号', 9, 22, 0.5, 'px')}
                    ${renderSlider('mlm-meta-opacity', '统计数字不透明度', 20, 100, 1, '%')}
                    ${renderSlider('mlm-meta-brightness', '统计数字整体亮度', 50, 180, 2, '%')}
                    ${renderSlider('mlm-meta-glow-size', '统计数字发光半径', 0, 20, 0.5, 'px')}
                    ${renderSlider('mlm-meta-glow-alpha', '统计数字发光强度 / 不透明度', 0, 100, 1, '%')}
                </div>
            </details>

            <!-- 模块 6：AI 模型徽章（单排不折行 / 独立新行 / LobeHub 图标库） -->
            <details class="mlm-mod-card">
                <summary>⑥ AI 模型栏徽章（单排不折行 · 独立新行 · LobeHub 图标库）</summary>
                <div class="mlm-mod-body">
                    <label class="checkbox_label">
                        <input type="checkbox" id="mlm-model-badge-enabled">
                        <span>启用 AI 模型徽章（取消勾选后 AI 统计栏恢复三等分）</span>
                    </label>
                    <div id="mlm-model-editor-box" style="display:flex;flex-direction:column;gap:6px;">
                        <div class="mlm-font-chips" id="mlm-model-presets-row" style="margin:0;"></div>

                        <div class="mlm-font-row" style="margin:2px 0;">
                            <span class="mlm-font-label">模型名称</span>
                            <div style="display:flex;gap:6px;flex:1 1 auto;min-width:0;">
                                <input type="text" class="mlm-text-input" id="mlm-model-custom-name" placeholder="例如 Gemini 4 Carbon">
                                <button type="button" class="menu_button" id="mlm-model-save-preset-btn" style="white-space:nowrap;padding:4px 8px;">+ 存预设</button>
                            </div>
                        </div>

                        <div class="mlm-font-row" style="margin:2px 0;">
                            <span class="mlm-font-label">模型图标</span>
                            <div style="display:flex;align-items:center;gap:6px;flex:1 1 auto;max-width:68%;min-width:0;">
                                <span class="mlm-icon-live-preview"><img id="mlm-model-icon-preview" src="" alt=""></span>
                                <select class="mlm-font-select" id="mlm-model-icon-select" style="max-width:none;width:100%;"></select>
                            </div>
                        </div>

                        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                            <input type="file" id="mlm-model-icon-file-input" accept=".svg,.png,.gif,.webp,.jpg,.jpeg,.avif,image/*" multiple style="display:none;">
                            <button type="button" class="menu_button menu_button_icon" id="mlm-model-icon-upload-btn">
                                <i class="fa-solid fa-upload"></i>
                                <span>上传图标 (SVG/PNG/GIF)</span>
                            </button>
                            <label class="checkbox_label" style="margin:0;font-size:0.85em;">
                                <input type="checkbox" id="mlm-hide-native-q">
                                <span>屏蔽原生问号图标</span>
                            </label>
                        </div>
                        <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">
                            <input type="text" class="mlm-text-input" id="mlm-favicon-domain-input" style="flex:1 1 150px;" placeholder="从任意网址抓图标：bilibili.com / steam...">
                            <button type="button" class="menu_button" id="mlm-favicon-fetch-btn" style="white-space:nowrap;padding:4px 9px;font-size:0.84em;">
                                <i class="fa-solid fa-globe"></i> 获取网页图标
                            </button>
                        </div>
                        <div class="mlm-font-chips" id="mlm-custom-icon-chips" style="margin:0;"></div>

                        <details id="mlm-lobe-picker-box" style="border:1px solid rgba(148,163,184,0.22);border-radius:7px;padding:6px 8px;background:rgba(8,11,20,0.48);">
                            <summary style="cursor:pointer;font-size:0.84em;font-weight:600;color:#c4b5fd;user-select:none;">
                                ✦ 展开多源开源图标库（17 大全彩开源库含 Discord 表情 · 全库混合搜索 · 零裂图护盾）
                            </summary>
                            <div style="display:flex;flex-direction:column;gap:6px;margin-top:7px;">
                                <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">
                                    <select class="mlm-font-select" id="mlm-icon-source" style="flex:1 1 180px;max-width:none;">
                                        ${ICON_SOURCES.map(src => `<option value="${escapeHtml(src.id)}">${escapeHtml(src.label)}</option>`).join('')}
                                    </select>
                                    <button type="button" class="menu_button" id="mlm-icon-clear-cache-btn" title="清除已缓存的远程图标目录索引并重新拉取" style="white-space:nowrap;padding:3px 7px;font-size:0.78em;">
                                        ↺ 刷新索引
                                    </button>
                                </div>
                                <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">
                                    <input type="text" class="mlm-text-input" id="mlm-lobe-search" style="flex:1 1 135px;" placeholder="一次搜遍 17 大图标库：服务器名 / 品牌 / 游戏 / AI / Emoji（支持中文）...">
                                    <select class="mlm-font-select" id="mlm-lobe-filter" style="width:88px;max-width:88px;">
                                        <option value="all">全部样式</option>
                                        <option value="color">彩色优先</option>
                                        <option value="mono">单色极简</option>
                                        <option value="light">浅色变体</option>
                                        <option value="dark">深色变体</option>
                                        <option value="offline">仅离线包</option>
                                    </select>
                                </div>
                                <div id="mlm-icon-tint-row" style="display:none;gap:5px;align-items:center;flex-wrap:wrap;font-size:0.8em;">
                                    <span style="opacity:0.82;white-space:nowrap;">单色染色</span>
                                    <select class="mlm-font-select" id="mlm-icon-tint-mode" style="flex:1 1 120px;max-width:none;">
                                        <option value="auto">默认 / 品牌原色</option>
                                        <option value="white">纯白 (#F8FAFC)</option>
                                        <option value="glow">跟随徽章发光色</option>
                                        <option value="text">跟随模型文字色</option>
                                        <option value="custom">自定义颜色</option>
                                    </select>
                                    <input type="color" id="mlm-icon-tint-custom" value="#c084fc" style="display:none;width:28px;height:24px;padding:0;border:none;background:transparent;cursor:pointer;">
                                </div>
                                <div id="mlm-icon-hub-status" style="font-size:0.75em;opacity:0.76;line-height:1.3;">展开后按需加载所选仓库索引（点选图标自动清洗并离线缓存）</div>
                                <div id="mlm-lobe-grid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(64px,1fr));gap:5px;max-height:215px;overflow-y:auto;padding:2px;"></div>
                            </div>
                        </details>

                        <div class="mlm-font-row" style="margin:2px 0;">
                            <span class="mlm-font-label">AI栏排布</span>
                            <select class="mlm-font-select" id="mlm-model-grid-mode">
                                <option value="smart">四格同排 · 智能比例（长名自动双行）</option>
                                <option value="nowrap">四格同排 · 完整单排显示（绝不换行）</option>
                                <option value="separate_row">单独新增一行完整显示（统计维持三等分）</option>
                                <option value="equal">四格同排 · 严格四等分 (1:1:1:1)</option>
                            </select>
                        </div>

                        <div id="mlm-model-row-offset-wrap">
                            ${renderSlider('mlm-model-row-offset', '单独一行时左右位置 (0%=默认居中，负左正右)', -100, 100, 1, '%')}
                        </div>

                        <div class="mlm-font-row" style="margin:2px 0;">
                            <span class="mlm-font-label">展示样式</span>
                            <select class="mlm-font-select" id="mlm-model-badge-display">
                                <option value="icon_and_name">图标 + 模型名称</option>
                                <option value="icon_only">仅显示图标</option>
                                <option value="name_only">仅显示模型名称</option>
                            </select>
                        </div>

                        ${renderFontRow('mlm-font-model', '模型名称字体')}
                        <div class="mlm-color-grid">
                            ${renderColorCell('mlm-model-text-color', '模型文字色')}
                            ${renderColorCell('mlm-model-glow-color', '徽章发光色')}
                        </div>
                        ${renderSlider('mlm-model-icon-size', '模型图标尺寸', 10, 28, 1, 'px')}
                        ${renderSlider('mlm-model-font-size', '模型名称字号', 8, 20, 0.5, 'px')}
                        ${renderSlider('mlm-model-opacity', '徽章整体不透明度', 20, 100, 1, '%')}
                        ${renderSlider('mlm-model-brightness', '徽章整体亮度', 50, 180, 2, '%')}
                        ${renderSlider('mlm-model-glow-size', '徽章发光半径', 0, 18, 0.5, 'px')}
                        ${renderSlider('mlm-model-glow-alpha', '徽章发光强度 / 不透明度', 0, 100, 1, '%')}
                    </div>
                </div>
            </details>

            <!-- 模块 7：内置输入提示器（可替代原插件）& 旋转菱形 -->
            <details class="mlm-mod-card">
                <summary>⑦ 内置输入提示器（自定义整条文字）&amp; 思考菱形</summary>
                <div class="mlm-mod-body">
                    <label class="checkbox_label">
                        <input type="checkbox" id="mlm-builtin-typing-enabled">
                        <span>启用内置输入提示器（可直接卸载/关闭原「输入提示器」插件）</span>
                    </label>
                    <div class="mlm-font-row" style="margin:2px 0;">
                        <span class="mlm-font-label">显示位置</span>
                        <select class="mlm-font-select" id="mlm-typing-placement">
                            <option value="replace_input">内置替换输入框原文字（三横杠与右侧框圆原位保留）</option>
                            <option value="chat_bottom">聊天区底部独立行（传统位置）</option>
                        </select>
                    </div>
                    <label class="checkbox_label">
                        <input type="checkbox" id="mlm-typing-diamond-enabled">
                        <span>去框去三点，替换为旋转变形菱形与流光呼吸字</span>
                    </label>
                    <label class="checkbox_label">
                        <input type="checkbox" id="mlm-live-meta-motion">
                        <span>思考与输出时启用底部网格旋转菱形与扫描游标（方案 B）</span>
                    </label>

                    <div class="mlm-font-chips" id="mlm-typing-presets-row" style="margin:2px 0;"></div>

                    <div class="mlm-font-row" style="margin:2px 0;">
                        <span class="mlm-font-label">提示文字</span>
                        <div style="display:flex;gap:6px;flex:1 1 auto;min-width:0;">
                            <input type="text" class="mlm-text-input" id="mlm-typing-custom-text" placeholder="例如：正在雷霆思考... 或 {{char}} 正在雷霆思考">
                            <button type="button" class="menu_button" id="mlm-typing-save-preset-btn" style="white-space:nowrap;padding:4px 8px;">+ 存预设</button>
                        </div>
                    </div>
                    <div style="font-size:0.8em;opacity:0.75;line-height:1.4;">
                        支持变量：<code>{{char}}</code> 角色名、<code>{{user}}</code> 用户名、<code>{{model}}</code> 模型名、<code>{{time}}</code> 秒数；不写变量即可连同角色名整条完全改写。
                    </div>

                    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                        <label class="checkbox_label" style="margin:0;font-size:0.86em;">
                            <input type="checkbox" id="mlm-typing-show-elapsed">
                            <span>末尾附加实时跳秒</span>
                        </label>
                        <label class="checkbox_label" style="margin:0;font-size:0.86em;">
                            <input type="checkbox" id="mlm-typing-hide-on-stream">
                            <span>出字后自动隐藏提示条</span>
                        </label>
                        <button type="button" class="menu_button" id="mlm-typing-preview-btn" style="padding:3px 9px;font-size:0.84em;">
                            常驻预览提示条：关
                        </button>
                    </div>

                    ${renderFontRow('mlm-font-typing', '输入提示器字体')}
                    <div class="mlm-color-grid">
                        ${renderColorCell('mlm-diamond-color', '菱形与提示字色')}
                        ${renderColorCell('mlm-diamond-glow-color', '菱形脉动发光色')}
                        ${renderColorCell('mlm-scan-color-1', '扫描游标左色')}
                        ${renderColorCell('mlm-scan-color-2', '扫描游标右色')}
                    </div>
                    ${renderSlider('mlm-diamond-size', '旋转几何菱形大小', 7, 22, 1, 'px')}
                    ${renderSlider('mlm-typing-font-size', '输入提示器字号', 11, 24, 0.5, 'px')}
                    ${renderSlider('mlm-typing-opacity', '提示文字与菱形不透明度', 20, 100, 1, '%')}
                    ${renderSlider('mlm-typing-brightness', '提示文字与菱形亮度', 50, 180, 2, '%')}
                    ${renderSlider('mlm-diamond-glow-size', '菱形脉动发光半径', 0, 22, 1, 'px')}
                </div>
            </details>

            <!-- 模块 8：消息正文排版（1.62行高 / 1.35em段距）与 Git 云端可视化字库 -->
            <details class="mlm-mod-card">
                <summary>⑧ 消息正文排版 &amp; Git 云端可视化字体库 (257款)</summary>
                <div class="mlm-mod-body">
                    <button type="button" class="menu_button mlm-vault-banner-btn" id="mlm-open-vault-gallery-main">
                        <span>✦ 打开可视化 Git 字体仓库画廊（231 款云端 + 10 款中文全字库 + 13 款离线）</span>
                    </button>
                    <div class="mlm-font-row" style="margin:2px 0 5px;">
                        <span class="mlm-font-label">Git 字库源</span>
                        <div class="mlm-font-row-ctrl">
                            <input type="text" class="mlm-text-input" id="mlm-font-vault-repo" placeholder="CNAkria/moonlit-font-vault">
                            <button type="button" class="menu_button" id="mlm-font-vault-repo-reset" style="padding:2px 8px;font-size:0.78em;white-space:nowrap;">↺ 默认源</button>
                        </div>
                    </div>

                    <label class="checkbox_label"><input type="checkbox" id="mlm-body-spacing-enabled"><span>启用正文舒适行高与段落间距微调（默认 1.62 行高 + 1.35em 段距）</span></label>
                    ${renderSlider('mlm-body-line-height', '正文行高 (Line Height)', 1.20, 2.20, 0.02, '')}
                    ${renderSlider('mlm-body-para-gap', '段落空行间距 (Paragraph Gap)', 0.20, 2.50, 0.05, 'em')}

                    <div class="mlm-section-title" style="margin:6px 0 2px;">正文字体与全局字色覆写</div>
                    ${renderFontRow('mlm-font-body', '消息正文字体')}
                    <label class="checkbox_label"><input type="checkbox" id="mlm-body-style-enabled"><span>强制覆写正文全局字号、颜色、不透明度、亮度与发光（调节下方控件自动开启）</span></label>
                    <div class="mlm-color-grid">
                        ${renderColorCell('mlm-body-color', '正文文字颜色')}
                        ${renderColorCell('mlm-body-glow-color', '正文微光颜色')}
                    </div>
                    ${renderSlider('mlm-body-font-size', '正文字号大小', 12, 24, 0.5, 'px')}
                    ${renderSlider('mlm-body-opacity', '正文文字不透明度', 20, 100, 1, '%')}
                    ${renderSlider('mlm-body-brightness', '正文文字亮度', 50, 180, 2, '%')}
                    ${renderSlider('mlm-body-glow-size', '正文发光半径', 0, 14, 0.5, 'px')}
                    ${renderSlider('mlm-body-glow-alpha', '正文微光强度 / 不透明度', 0, 100, 1, '%')}

                    <div class="mlm-reset-row" style="justify-content:space-between;align-items:center;margin-top:4px;">
                        <input type="file" id="mlm-font-file-input" accept=".ttf,.otf,.woff,.woff2" multiple style="display:none;">
                        <button type="button" class="menu_button menu_button_icon" id="mlm-font-import-btn">
                            <i class="fa-solid fa-file-import"></i>
                            <span>导入本地字体 (.ttf/.otf/.woff2)</span>
                        </button>
                    </div>
                    <div class="mlm-font-chips" id="mlm-custom-font-chips"></div>
                    <div class="mlm-reset-row" style="justify-content:space-between;align-items:center;margin-top:4px;gap:6px;flex-wrap:wrap;">
                        <span id="mlm-vault-cache-stats" style="font-size:0.78em;opacity:0.78;">离线字库缓存：读取中...</span>
                        <button type="button" class="menu_button" id="mlm-vault-cache-clear-btn" style="padding:2px 8px;font-size:0.78em;white-space:nowrap;">清理未使用字库缓存</button>
                    </div>
                </div>
            </details>

            <!-- 模块 9：底部输入栏外框 RGB / 呼吸 · 占位词 · 左右融合工具栏 -->
            <details class="mlm-mod-card">
                <summary>⑨ 底部输入栏外框 RGB · 占位文字 · 融合工具栏</summary>
                <div class="mlm-mod-body">
                    <div style="font-size:0.86em;font-weight:700;opacity:0.92;">1. 输入框外框流光与呼吸引擎</div>
                    <div class="mlm-font-row" style="margin:2px 0;">
                        <span class="mlm-font-label">外框光效</span>
                        <select class="mlm-font-select" id="mlm-input-border-mode">
                            <option value="classic_dual_rgb">当前原版【11】默认 · 红蓝双层错相流光</option>
                            <option value="janitor_oklch">Janitor 网页同款 · OKLCH 全彩流光外框 + 柔光晕</option>
                            <option value="dual_breathe">双色定制柔光呼吸（无杂色纯呼吸渐变）</option>
                            <option value="dual_conic">双色极光环绕追光灯带</option>
                            <option value="none">关闭输入栏外框光效</option>
                        </select>
                    </div>
                    <label class="checkbox_label">
                        <input type="checkbox" id="mlm-input-focus-only">
                        <span>静默阅读：平时低亮暂停，仅点入输入框打字时唤醒光效</span>
                    </label>
                    <div class="mlm-color-grid">
                        ${renderColorCell('mlm-input-color-1', '主色 A（原版/双色）')}
                        ${renderColorCell('mlm-input-color-2', '副色 B（原版/双色）')}
                        ${renderColorCell('mlm-input-bg-color', '附加底板衬色')}
                    </div>
                    ${renderSlider('mlm-input-anim-speed', '流光 / 呼吸周期（默认 4s）', 0.8, 12, 0.2, 's')}
                    ${renderSlider('mlm-input-border-w', '外框流光线宽粗细（默认 3px）', 1, 5, 0.2, 'px')}
                    ${renderSlider('mlm-input-border-opacity', '输入栏外框本身不透明度', 10, 100, 1, '%')}
                    ${renderSlider('mlm-input-border-brightness', '输入栏外框整体亮度', 50, 200, 2, '%')}
                    ${renderSlider('mlm-input-radius', '输入框圆角大小（默认 8px）', 0, 24, 1, 'px')}
                    ${renderSlider('mlm-input-glow-blur', '外圈柔光晕扩散半径（Janitor/追光）', 0, 24, 1, 'px')}
                    ${renderSlider('mlm-input-glow-alpha', '外圈柔光晕不透明度（Janitor/追光）', 0, 100, 1, '%')}
                    <label class="checkbox_label">
                        <input type="checkbox" id="mlm-input-blur-enabled">
                        <span>自定义输入框毛玻璃模糊数值（纯模糊不加暗底，不勾则跟随酒馆模糊度）</span>
                    </label>
                    ${renderSlider('mlm-input-backdrop-blur', '输入框毛玻璃模糊数值 (backdrop-filter)', 0, 40, 1, 'px')}
                    ${renderSlider('mlm-input-bg-alpha', '附加底板色不透明度 (默认 0%=全透明无暗底)', 0, 96, 1, '%')}

                    <div class="mlm-section-title" style="margin:6px 0 2px;">2. 输入框内置占位文字（免改 JSON 文件）</div>
                    <label class="checkbox_label">
                        <input type="checkbox" id="mlm-input-ph-enabled">
                        <span>自定义输入框默认提示语（支持 {{char}} / {{user}} / {{model}}）</span>
                    </label>
                    <div class="mlm-font-row" style="margin:2px 0;">
                        <span class="mlm-font-label">已连接词</span>
                        <input type="text" class="mlm-text-input" id="mlm-input-ph-text" placeholder="例如：向 {{char}} 发送消息，或按回车推进剧情...">
                    </div>
                    <div class="mlm-font-row" style="margin:2px 0;">
                        <span class="mlm-font-label">未连接词</span>
                        <input type="text" class="mlm-text-input" id="mlm-input-noconn-text" placeholder="例如：未连接到 API">
                    </div>
                    ${renderFontRow('mlm-font-placeholder', '占位词字体')}
                    <label class="checkbox_label">
                        <input type="checkbox" id="mlm-input-ph-style-enabled">
                        <span>自定义占位文字颜色与透明度</span>
                    </label>
                    <div class="mlm-color-grid">
                        ${renderColorCell('mlm-input-ph-color', '占位文字颜色')}
                    </div>
                    ${renderSlider('mlm-input-ph-alpha', '占位文字不透明度', 15, 100, 1, '%')}

                    <div class="mlm-section-title" style="margin:6px 0 2px;">3. 两侧工具栏重构（方向 A + 方向 D）</div>
                    <label class="checkbox_label">
                        <input type="checkbox" id="mlm-fuse-wand-enabled">
                        <span>左侧方向 A：将魔法棒融合进三横杠 ☰（单按钮弹出双区毛玻璃磁贴面板）</span>
                    </label>
                    <label class="checkbox_label">
                        <input type="checkbox" id="mlm-hide-lowfreq-opts">
                        <span>启用左下角三横杠 ☰ 自定义隐藏列表（融合面板底栏仍可一键临时展开，原生菜单模式同样生效）</span>
                    </label>
                    <div id="mlm-left-menu-vis-box" style="border:1px solid rgba(148,163,184,0.22);border-radius:7px;padding:6px 8px;background:rgba(8,11,20,0.42);display:flex;flex-direction:column;gap:5px;">
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;font-size:0.78em;">
                            <span style="opacity:0.86;">点按按钮切换显示 / 隐藏（灰线=已收纳）：</span>
                            <div style="display:flex;gap:4px;">
                                <button type="button" class="menu_button" id="mlm-left-opts-show-all-btn" style="padding:2px 7px;font-size:0.92em;">全部显示</button>
                                <button type="button" class="menu_button" id="mlm-left-opts-reset-def-btn" style="padding:2px 7px;font-size:0.92em;">恢复默认3项</button>
                            </div>
                        </div>
                        <div style="font-size:0.74em;opacity:0.7;">会话操作（原三横杠菜单）</div>
                        <div class="mlm-act-vis-grid" id="mlm-left-opts-vis-chips"></div>
                        <div style="font-size:0.74em;opacity:0.7;margin-top:2px;">魔法棒扩展与附件项</div>
                        <div class="mlm-act-vis-grid" id="mlm-left-wand-vis-chips"></div>
                    </div>
                    <div class="mlm-font-row" style="margin:2px 0;">
                        <span class="mlm-font-label">右侧模式</span>
                        <select class="mlm-font-select" id="mlm-right-toolbar-mode">
                            <option value="smart">方向 D 智能切换（空框直显续写 → / 打字显发送 ➤ / 生成显停止 ⏹）</option>
                            <option value="drawer">保留原【04】悬停/聚焦展开式</option>
                            <option value="native">酒馆原生常驻不折叠</option>
                        </select>
                    </div>
                    <label class="checkbox_label">
                        <input type="checkbox" id="mlm-input-replace-typing-mirror">
                        <span>生成时将输入提示器内置替换输入框原位显示（与模块 ⑦ 同步，点按可随时切回打字）</span>
                    </label>

                    <div class="mlm-section-title" style="margin:6px 0 2px;">4. 黑曜棱镜同款丝滑打字光标（GPU 平滑跟手）</div>
                    <label class="checkbox_label">
                        <input type="checkbox" id="mlm-smooth-caret-enabled">
                        <span>启用丝滑跟手打字光标（打字与移动光标时平滑滑动，拖选文本自动回退原生手柄）</span>
                    </label>
                    <div class="mlm-color-grid">
                        ${renderColorCell('mlm-smooth-caret-color', '光标发光颜色')}
                    </div>
                    ${renderSlider('mlm-smooth-caret-width', '光标竖条粗细', 1.5, 5, 0.5, 'px')}
                    ${renderSlider('mlm-smooth-caret-opacity', '光标本身不透明度', 20, 100, 1, '%')}
                    ${renderSlider('mlm-smooth-caret-brightness', '光标本体亮度', 50, 200, 2, '%')}
                    ${renderSlider('mlm-smooth-caret-glow', '光标发光扩散半径', 0, 18, 1, 'px')}
                    ${renderSlider('mlm-smooth-caret-speed', '跟手滑动速度（毫秒，越小越灵敏）', 20, 160, 5, 'ms')}
                </div>
            </details>

            <!-- 模块 10：无遮罩悬浮立绘 · 调试与重置 -->
            <details class="mlm-mod-card">
                <summary>⑩ 无遮罩悬浮立绘（双指缩放旋转）· 调试 · 重置</summary>
                <div class="mlm-mod-body">
                    <label class="checkbox_label flexGap5"><input type="checkbox" id="mlm-avatarzoom-desktop"><span>头像点击悬浮放大（电脑版 · 无背景遮罩 · 滚轮缩放 + Shift/Alt 旋转）</span></label>
                    <label class="checkbox_label flexGap5"><input type="checkbox" id="mlm-avatarzoom-mobile"><span>头像点击悬浮放大（手机版 · 无背景遮罩 · 双指捏合缩放与自由旋转）</span></label>
                    <label class="checkbox_label flexGap5"><input type="checkbox" id="mlm-avatarzoom-close-outside"><span>点按图片外部空白处关闭悬浮立绘（默认关闭：仅点左上角 ✕ 关闭，可常驻边看边聊）</span></label>
                    <div style="font-size:0.76em;opacity:0.8;padding:4px 8px;border-radius:6px;background:rgba(15,23,42,0.42);border:1px solid rgba(148,163,184,0.18);">
                        全套配置存档、预设切换与 JSON 备份导出/导入已置顶至上方 <b>「💾 配置预设与存档管理」</b> 面板。
                    </div>
                    <label class="checkbox_label flexGap5">
                        <input type="checkbox" id="mlm-auto-allow-slow-regex">
                        <span>自动放行 Luker 慢正则警告（静默点「始终允许」，避免超 500ms 弹窗并暂停正则）</span>
                    </label>
                    <div style="font-size:0.74em;opacity:0.72;line-height:1.4;margin-top:-2px;">
                        Luker 内置「始终允许」仅保存在内存中、刷新即失效；开启后会自动确认放行。若某条正则存在真实死循环回溯导致页面卡死，请关闭此项并优化该正则写法。
                    </div>
                    <label class="checkbox_label flexGap5">
                        <input type="checkbox" id="mlm-swipe-tap-fix">
                        <span>修复手机端点击 Swipe 数字打开选择界面（扩大热区、支持单击与防抖长按，不误触翻页）</span>
                    </label>
                    <div style="font-size:0.74em;opacity:0.72;line-height:1.4;margin-top:-2px;">
                        修复酒馆原生 <code>addLongPressEvent</code> 在手机高分屏微抖动或系统选字下无法弹出 Swipe 选择界面的问题；回复有 2 条及以上 Swipe 时点按右下角数字即可打开。
                    </div>
                    <label class="checkbox_label flexGap5"><input type="checkbox" id="mlm-debug"><span>启用控制台调试日志</span></label>
                    <div class="mlm-reset-row" style="justify-content:flex-start;margin-top:4px;">
                        <button type="button" class="menu_button menu_button_icon" id="mlm-ripple-reset">
                            <i class="fa-solid fa-rotate-left"></i>
                            <span>恢复视觉与布局默认参数（保留自传图标/字库/配置存档）</span>
                        </button>
                    </div>
                </div>
            </details>

            <!-- 模块 11：实时思考通知栏与完成提示音（已内置全套音效） -->
            <details class="mlm-mod-card">
                <summary>⑪ Akria 实时思考通知栏与提示音（已内置全套音效）</summary>
                <div class="mlm-mod-body">
                    <div id="mlm-notifier-vertin-conflict-box" style="display:none;font-size:0.78em;padding:6px 8px;border-radius:6px;background:rgba(245,158,11,0.14);border:1px solid rgba(251,191,36,0.42);color:#fde68a;line-height:1.45;">
                        检测到旧版 Vertin的小提示 仍在运行，本模块已完整内置其全部音效并修复更新插件误响，建议在扩展管理中禁用或卸载原插件以免双重发声
                    </div>
                    <div id="mlm-notifier-bridge-status" style="font-size:0.79em;padding:5px 8px;border-radius:6px;background:rgba(8,14,26,0.55);border:1px solid rgba(148,163,184,0.22);color:#cbd5e1;">正在检测 LukerAndroid 通知桥接...</div>
                    <div style="font-size:0.76em;padding:5px 8px;border-radius:6px;background:rgba(56,189,248,0.1);border:1px solid rgba(56,189,248,0.28);color:#bae6fd;line-height:1.45;">
                        防止小米/澎湃将思考通知与「Luker 本地服务正在后台运行」合并：在手机 <b>设置 → 应用管理 → Luker → 通知管理</b> 中，仅关闭<b>「后台运行服务」</b>通道，保留<b>「消息进度」</b>与<b>「消息提醒」</b>（不影响后台保活）。通知栏自动沿用模块 ⑦ 的思考文案并采用 <code>卡名 / 时间（秒），状态</code> 简洁双行排布，默认按整秒对齐每 1 秒刷新。
                    </div>
                    <div id="mlm-notifier-conflict-box" style="display:none;font-size:0.78em;padding:6px 8px;border-radius:6px;background:rgba(245,158,11,0.14);border:1px solid rgba(251,191,36,0.42);color:#fde68a;line-height:1.45;">
                        检测到旧版独立扩展 <b>luker-live-notifier</b> 仍在启用。建议直接卸载旧版扩展，由本模块统一接管，避免双插件同时抢写系统通知栏。
                    </div>
                    <label class="checkbox_label flexGap5"><input type="checkbox" id="mlm-notifier-enabled"><span>启用系统通知栏实时思考跳秒与后台完成提醒</span></label>
                    <label class="checkbox_label flexGap5"><input type="checkbox" id="mlm-notifier-first-token-only"><span>仅在收到首个 Token 后才弹出进度通知（默认关闭：发出请求立刻显示）</span></label>
                    <label class="checkbox_label flexGap5"><input type="checkbox" id="mlm-notifier-bg-only"><span>仅切到手机后台时推送思考进度通知</span></label>
                    <label class="checkbox_label flexGap5"><input type="checkbox" id="mlm-notifier-alert-complete"><span>后台回复完成时弹出系统完成提醒（绕过 Luker 保活假前台误判）</span></label>
                    <label class="checkbox_label flexGap5"><input type="checkbox" id="mlm-notifier-alert-error"><span>遭遇 502 / 空回 / 仅输出思维链异常中断时发送提醒</span></label>
                    <label class="checkbox_label flexGap5"><input type="checkbox" id="mlm-notifier-alert-fg"><span>停留在 Luker 前台时也弹出完成 / 异常通知</span></label>
                    <label class="checkbox_label flexGap5"><input type="checkbox" id="mlm-notifier-floating-badge"><span>页面右上角附带轻量进度状态胶囊（浏览器或调试可见）</span></label>
                    ${renderSlider('mlm-notifier-refresh-sec', '通知栏跳秒刷新间隔（默认 1s 整秒实时刷新）', 1, 10, 1, 's')}

                    <div style="margin-top:8px;padding-top:8px;border-top:1px solid rgba(148,163,184,0.22);display:flex;flex-direction:column;gap:6px;">
                        <div style="font-size:0.84em;font-weight:700;color:#a5f3fc;">🔊 回复完成 / 异常提示音（零误报内置音效引擎）</div>
                        <label class="checkbox_label flexGap5"><input type="checkbox" id="mlm-notifier-sound-enabled"><span>启用回复完成 / 异常提示音</span></label>
                        <label class="checkbox_label flexGap5"><input type="checkbox" id="mlm-notifier-sound-on-stop"><span>手动停止生成时也播放异常音（默认关）</span></label>

                        <div style="display:flex;flex-direction:column;gap:4px;">
                            <span style="font-size:0.8em;opacity:0.9;">成功提示音</span>
                            <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">
                                <select class="mlm-font-select" id="mlm-notifier-success-sound" style="flex:1;min-width:150px;"></select>
                                <button type="button" class="menu_button" id="mlm-notifier-test-success-sound" title="试听成功提示音">▶ 试听</button>
                                <button type="button" class="menu_button" id="mlm-notifier-upload-success-sound" title="上传本地自定义成功提示音">上传音频</button>
                                <button type="button" class="menu_button" id="mlm-notifier-delete-success-sound" title="删除当前自定义成功提示音" style="display:none;color:#fb7185;border-color:rgba(251,113,133,0.45);">删除自定义</button>
                                <input type="file" id="mlm-notifier-file-success-sound" accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac,.aac,.webm" style="display:none;">
                            </div>
                        </div>

                        <div style="display:flex;flex-direction:column;gap:4px;">
                            <span style="font-size:0.8em;opacity:0.9;">异常提示音</span>
                            <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">
                                <select class="mlm-font-select" id="mlm-notifier-error-sound" style="flex:1;min-width:150px;"></select>
                                <button type="button" class="menu_button" id="mlm-notifier-test-error-sound" title="试听异常提示音">▶ 试听</button>
                                <button type="button" class="menu_button" id="mlm-notifier-upload-error-sound" title="上传本地自定义异常提示音">上传音频</button>
                                <button type="button" class="menu_button" id="mlm-notifier-delete-error-sound" title="删除当前自定义异常提示音" style="display:none;color:#fb7185;border-color:rgba(251,113,133,0.45);">删除自定义</button>
                                <input type="file" id="mlm-notifier-file-error-sound" accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac,.aac,.webm" style="display:none;">
                            </div>
                        </div>

                        ${renderSlider('mlm-notifier-sound-volume', '提示音音量', 0, 100, 1, '%')}
                    </div>

                    <div class="mlm-reset-row" style="justify-content:flex-start;margin-top:4px;">
                        <button type="button" class="menu_button menu_button_icon" id="mlm-notifier-test-btn" style="border-color:rgba(0,255,135,0.45);">
                            <i class="fa-solid fa-bell"></i>
                            <span>发送 3 秒思考跳秒 + 完成测试通知</span>
                        </button>
                    </div>
                </div>
            </details>

            <!-- 模块 12：全格式动态媒体壁纸引擎 -->
            <details class="mlm-mod-card">
                <summary>⑫ 全格式动态壁纸引擎（视频 / GIF / 图片 · 反重力同步）</summary>
                <div class="mlm-mod-body">
                    <div id="mlm-media-bg-mount"></div>
                </div>
            </details>

            <!-- 模块 13：融合聊天顶栏（唱片圆环图标 · 升级版聊天记录管理 · 楼层面板联动） -->
            <details class="mlm-mod-card">
                <summary>⑬ 融合聊天顶栏 · 唱片圆环 &amp; 聊天记录管理面板</summary>
                <div class="mlm-mod-body">
                    <div id="mlm-topbar-legacy-box" style="display:none;font-size:0.78em;padding:6px 8px;border-radius:6px;background:rgba(245,158,11,0.14);border:1px solid rgba(251,191,36,0.42);color:#fde68a;line-height:1.45;">
                        检测到独立扩展 <b>Extension-TopInfoBar</b> 也在运行，勾选下方「自动隐藏旧版独立顶栏」即可消除双顶栏冲突，推荐直接关闭或卸载旧版插件。
                    </div>
                    <label class="checkbox_label flexGap5">
                        <input type="checkbox" id="mlm-topbar-enabled">
                        <span>在 Luker 最顶部工具栏添加唱片圆环按钮（短按展开聊天顶栏，长按直达楼层面板）</span>
                    </label>
                    <div class="mlm-font-row" style="margin:2px 0;">
                        <span class="mlm-font-label">圆环手势模式</span>
                        <select class="mlm-font-select" id="mlm-topbar-tap-mode">
                            <option value="topbar_then_floor">短按展开顶栏 / 长按打开楼层面板（默认）</option>
                            <option value="floor_then_topbar">短按打开楼层面板 / 长按展开顶栏</option>
                            <option value="topbar_only">仅展开聊天顶栏</option>
                            <option value="floor_only">仅打开楼层面板</option>
                        </select>
                    </div>
                    <label class="checkbox_label flexGap5">
                        <input type="checkbox" id="mlm-upgrade-chat-manager">
                        <span>用优化版聊天记录管理面板接管顶栏聊天选择与酒馆原生「管理聊天文件」（含全角色近期对话、搜索、展开预览、行内重命名、导出与防误删）</span>
                    </label>
                    <div class="mlm-font-row" style="margin:2px 0;">
                        <span class="mlm-font-label">按钮位置</span>
                        <select class="mlm-font-select" id="mlm-topbar-button-pos">
                            <option value="end">工具栏最右侧（默认 · 单手顺手）</option>
                            <option value="before_right_nav">角色卡列表图标左侧</option>
                            <option value="start">工具栏最左侧</option>
                        </select>
                    </div>
                    <div class="mlm-font-row" style="margin:2px 0;">
                        <span class="mlm-font-label">展开方式</span>
                        <select class="mlm-font-select" id="mlm-topbar-mode">
                            <option value="overlay">悬浮覆盖在顶栏正下方（默认 · 零重排不挤压聊天）</option>
                            <option value="push">展开时顺势下推聊天区（不遮挡最上方文字）</option>
                        </select>
                    </div>
                    <label class="checkbox_label flexGap5">
                        <input type="checkbox" id="mlm-topbar-autofit">
                        <span>原生顶栏 / 竖排侧边栏图标自动等分与防重叠缩放（兼容电脑与手机、第三方扩展新增图标自动平分）</span>
                    </label>
                    ${renderSlider('mlm-topbar-icon-size', '顶部工具栏图标大小（0 = 全自动适配，手动设置时仍防重叠裁边）', 0, 40, 0.5, 'px')}
                    ${renderSlider('mlm-topbar-height', '顶部工具栏整体高度（0 = 原生默认，同步更新主页避让距离）', 0, 64, 1, 'px')}
                    <label class="checkbox_label flexGap5">
                        <input type="checkbox" id="mlm-topbar-show-search">
                        <span>显示楼层内高亮搜索框（支持命中计数、上/下一处跳转及一键移交全楼层搜索）</span>
                    </label>
                    <label class="checkbox_label flexGap5">
                        <input type="checkbox" id="mlm-topbar-autoclose">
                        <span>点击聊天区空白处自动收起顶栏（搜索高亮进行中保持展开）</span>
                    </label>
                    <label class="checkbox_label flexGap5">
                        <input type="checkbox" id="mlm-topbar-remember-open">
                        <span>刷新后记住上次展开状态（默认关闭：每次进入均收起不常驻）</span>
                    </label>
                    <label class="checkbox_label flexGap5">
                        <input type="checkbox" id="mlm-topbar-hide-legacy">
                        <span>自动隐藏旧版独立 Extension-TopInfoBar 防止重影冲突</span>
                    </label>
                    <div style="font-size:0.76em;opacity:0.78;line-height:1.45;">
                        集成功能：唱片圆环短按顶栏 / 长按楼层面板、优化版聊天记录管理面板（当前角色 + 全角色近期聊天、搜索排序、预览展开、重命名、JSONL/TXT 导出、二次确认删除、新建与导入）、MLM 楼层快速跳转入口、Connection Profiles API 状态与切换子栏及楼层关键词高亮搜索。
                    </div>
                    <div class="mlm-reset-row" style="justify-content:flex-start;gap:6px;flex-wrap:wrap;margin-top:2px;">
                        <button type="button" class="menu_button menu_button_icon" id="mlm-topbar-preview-toggle-btn">
                            <i class="fa-solid fa-compact-disc"></i>
                            <span>立即展开 / 收起聊天顶栏</span>
                        </button>
                        <button type="button" class="menu_button menu_button_icon" id="mlm-open-chat-manager-btn" style="border-color:rgba(190,90,255,0.45);">
                            <i class="fa-solid fa-comments"></i>
                            <span>打开聊天记录管理面板</span>
                        </button>
                    </div>
                </div>
            </details>

            <!-- 模块 14：剧情推进引擎 · 固定多层回复队列 & 轻目标注入 -->
            <details class="mlm-mod-card">
                <summary>⑭ 剧情推进引擎 · 固定回复队列 &amp; 轻目标注入</summary>
                <div class="mlm-mod-body">
                    <div id="mlm-sd-legacy-box" style="display:none;font-size:0.78em;padding:6px 8px;border-radius:6px;background:rgba(245,158,11,0.14);border:1px solid rgba(251,191,36,0.42);color:#fde68a;line-height:1.45;">
                        检测到旧版独立扩展 <b>luker-reply-queue</b> 仍在运行。本模块已完整修复底层重试与质检并接管原功能，建议在扩展管理中卸载旧版避免重复监听发送键。
                    </div>
                    <label class="checkbox_label flexGap5">
                        <input type="checkbox" id="mlm-story-driver-enabled">
                        <span>启用剧情推进引擎（长按右侧纸飞机发送键打开抽屉，短按保持原生发送）</span>
                    </label>
                    <div style="font-size:0.76em;opacity:0.78;line-height:1.5;">
                        内置两项能力：① <b>固定多层回复队列</b>（逐层编辑、<code>---</code> 批量拆分、502/503 自动退避重成、6 闸门长文质检、与内置通知栏和音效直连）；② <b>轻剧情目标注入</b>（纯 <code>setExtensionPrompt</code> 零额外 API 消耗，按幕勾选稳步推进剧情）。生成中亦可从左下 <code>☰</code> 融合菜单随时打开。
                    </div>
                    <div class="mlm-reset-row" style="justify-content:flex-start;gap:6px;flex-wrap:wrap;margin-top:2px;">
                        <button type="button" class="menu_button menu_button_icon" id="mlm-open-story-driver-btn" style="border-color:rgba(56,189,248,0.48);">
                            <i class="fa-solid fa-paper-plane"></i>
                            <span>打开回复队列面板</span>
                        </button>
                        <button type="button" class="menu_button menu_button_icon" id="mlm-open-story-objective-btn" style="border-color:rgba(52,211,153,0.45);">
                            <i class="fa-solid fa-compass"></i>
                            <span>编辑本聊天剧情目标</span>
                        </button>
                    </div>
                </div>
            </details>
        </div>
    </div>
</div>`;
    $('#extensions_settings').append(html);
    log(MODULE, 'Modular settings panel v16 (14 unified cards) injected');
}

export function removeSettingsPanel() {
    if (_panelObserver) {
        _panelObserver.disconnect();
        _panelObserver = null;
    }
    if (_iconSearchTimer) {
        clearTimeout(_iconSearchTimer);
        _iconSearchTimer = null;
    }
    $('#mlm-settings').remove();
}

const BOOL_BINDINGS = [
    ['#mlm-text-justify',             'textJustifyEnabled'],
    ['#mlm-hide-scrollbar',           'hideScrollbarEnabled'],
    ['#mlm-mes-tint-enabled',         'mesBgTintEnabled'],
    ['#mlm-global-blur-enabled',      'globalBlurEnabled'],
    ['#mlm-last-beam-enabled',        'lastMesBeamEnabled'],
    ['#mlm-last-beam-only-gen',       'lastMesOnlyGenerating'],
    ['#mlm-disable-wide',             'disableOnWideScreens'],
    ['#mlm-wrap',                     'enableTextWrap'],
    ['#mlm-relocate-meta',            'relocateMesMeta'],
    ['#mlm-header-card-enabled',      'headerCardEnabled'],
    ['#mlm-header-hover-enabled',     'headerHoverEnabled'],
    ['#mlm-hazard-bar-enabled',       'hazardBarEnabled'],
    ['#mlm-hazard-glow-enabled',      'hazardGlowEnabled'],
    ['#mlm-hide-actions-row',         'hideAllActionsRow'],
    ['#mlm-actions-autofit',          'actionsAutoFit'],
    ['#mlm-screenshot-enabled',       'screenshotEnabled'],
    ['#mlm-screenshot-hide-actions',  'screenshotHideActionsRow'],
    ['#mlm-actions-style-enabled',    'actionsStyleEnabled'],
    ['#mlm-floor-nav-enabled',        'floorNavEnabled'],
    ['#mlm-auto-latest-enter',        'autoLatestOnEnterEnabled'],
    ['#mlm-auto-scroll-send',         'autoScrollOnUserSend'],
    ['#mlm-user-show-prompt-tokens',  'userShowPromptTokens'],
    ['#mlm-builtin-typing-enabled',   'builtinTypingEnabled'],
    ['#mlm-typing-show-elapsed',      'typingShowElapsed'],
    ['#mlm-typing-hide-on-stream',    'typingHideOnStream'],
    ['#mlm-live-meta-motion',         'liveMetaMotionEnabled'],
    ['#mlm-typing-diamond-enabled',   'enhanceTypingIndicator'],
    ['#mlm-hide-native-q',            'hideNativeQuestionIcon'],
    ['#mlm-body-spacing-enabled',     'bodySpacingEnabled'],
    ['#mlm-body-style-enabled',       'bodyStyleEnabled'],
    ['#mlm-input-focus-only',         'inputFocusOnly'],
    ['#mlm-input-blur-enabled',       'inputBlurEnabled'],
    ['#mlm-input-ph-enabled',         'inputPlaceholderEnabled'],
    ['#mlm-input-ph-style-enabled',   'inputPlaceholderStyleEnabled'],
    ['#mlm-fuse-wand-enabled',        'leftFuseWandEnabled'],
    ['#mlm-hide-lowfreq-opts',        'hideLowFreqOptions'],
    ['#mlm-ripple-enabled',           'rippleAvatarEnabled'],
    ['#mlm-ripple-original',          'rippleUseOriginalAvatar'],
    ['#mlm-ripple-match-card',        'rippleMatchCardHeight'],
    ['#mlm-ripple-feather',           'rippleFeatherEnabled'],
    ['#mlm-ripple-hide-user',         'rippleHideUserAvatar'],
    ['#mlm-avatarzoom-desktop',       'avatarZoomDesktop'],
    ['#mlm-avatarzoom-mobile',        'avatarZoomMobile'],
    ['#mlm-avatarzoom-close-outside', 'avatarZoomCloseOutside'],
    ['#mlm-smooth-caret-enabled',     'smoothCaretEnabled'],
    ['#mlm-notifier-enabled',         'notifierEnabled'],
    ['#mlm-notifier-first-token-only','notifierFirstTokenOnly'],
    ['#mlm-notifier-bg-only',         'notifierBgOnly'],
    ['#mlm-notifier-alert-complete',  'notifierAlertComplete'],
    ['#mlm-notifier-alert-error',     'notifierAlertError'],
    ['#mlm-notifier-alert-fg',        'notifierAlertForeground'],
    ['#mlm-notifier-floating-badge',  'notifierFloatingBadge'],
    ['#mlm-notifier-sound-enabled',   'notifierSoundEnabled'],
    ['#mlm-notifier-sound-on-stop',   'notifierSoundOnUserStop'],
    ['#mlm-feather-bot-top',          'featherBotTop'],
    ['#mlm-feather-bot-bottom',       'featherBotBottom'],
    ['#mlm-feather-bot-left',         'featherBotLeft'],
    ['#mlm-feather-bot-right',        'featherBotRight'],
    ['#mlm-feather-user-top',         'featherUserTop'],
    ['#mlm-feather-user-bottom',      'featherUserBottom'],
    ['#mlm-feather-user-left',        'featherUserLeft'],
    ['#mlm-feather-user-right',       'featherUserRight'],
    ['#mlm-topbar-enabled',           'topBarEnabled'],
    ['#mlm-upgrade-chat-manager',     'upgradeNativeChatManager'],
    ['#mlm-topbar-autofit',           'topBarAutoFitEnabled'],
    ['#mlm-topbar-show-search',       'topBarShowSearch'],
    ['#mlm-topbar-autoclose',         'topBarAutoCloseOutside'],
    ['#mlm-topbar-remember-open',     'topBarRememberOpen'],
    ['#mlm-topbar-hide-legacy',       'topBarHideLegacy'],
    ['#mlm-story-driver-enabled',     'storyDriverEnabled'],
    ['#mlm-auto-allow-slow-regex',    'autoAllowSlowRegex'],
    ['#mlm-swipe-tap-fix',            'swipeCounterTapFixEnabled'],
];

const ACTION_CONTROL_KEYS = new Set([
    'actionsColor',
    'actionsIdleGlowColor',
    'actionsHoverColor',
    'actionsGlowColor',
    'actionsOpacity',
    'actionsBrightness',
    'actionsSize',
    'actionsIdleGlowSize',
    'actionsGlowSize',
]);

const LAST_BEAM_CONTROL_KEYS = new Set([
    'lastMesBeamColor',
    'lastMesBeamColor2',
    'lastMesBeamWidth',
    'lastMesBeamOpacity',
    'lastMesBeamBrightness',
    'lastMesBeamBaseAlpha',
    'lastMesBeamSpeed',
    'lastMesBeamRadius',
    'lastMesBeamGlow',
    'lastMesBeamGlowAlpha',
]);

const BODY_STYLE_CONTROL_KEYS = new Set([
    'bodyFontSize',
    'bodyColor',
    'bodyOpacity',
    'bodyBrightness',
    'bodyGlowColor',
    'bodyGlowSize',
    'bodyGlowAlpha',
]);

const HAZARD_GLOW_CONTROL_KEYS = new Set([
    'hazardGlowColor',
    'hazardGlowSize',
    'hazardGlowAlpha',
]);

const RANGE_BINDINGS = [
    ['#mlm-text-padding-x',         'textPaddingX',            0,   32,   'px', 0],
    ['#mlm-mes-bg-alpha',           'mesBgAlpha',              0,   50,   '%',  0],
    ['#mlm-global-blur-strength',   'globalBlurStrength',      0,   40,   'px', 0],
    ['#mlm-last-beam-width',        'lastMesBeamWidth',        0.5, 5,    'px', 1],
    ['#mlm-last-beam-opacity',      'lastMesBeamOpacity',      10,  100,  '%',  0],
    ['#mlm-last-beam-brightness',   'lastMesBeamBrightness',   50,  200,  '%',  0],
    ['#mlm-last-beam-base-alpha',   'lastMesBeamBaseAlpha',    0,   100,  '%',  0],
    ['#mlm-last-beam-speed',        'lastMesBeamSpeed',        0.8, 12,   's',  1],
    ['#mlm-last-beam-radius',       'lastMesBeamRadius',       0,   24,   'px', 0],
    ['#mlm-last-beam-glow',         'lastMesBeamGlow',         0,   32,   'px', 0],
    ['#mlm-last-beam-glow-alpha',   'lastMesBeamGlowAlpha',    0,   100,  '%',  0],
    ['#mlm-card-width',             'headerCardWidth',         40,  100,  '%',  0],
    ['#mlm-card-height',            'headerCardHeight',        0,   360,  'px', 0],
    ['#mlm-card-divider-alpha',     'cardDividerAlpha',        0,   100,  '%',  0],
    ['#mlm-card-outer-alpha',       'cardOuterLineAlpha',      0,   100,  '%',  0],
    ['#mlm-card-bg-alpha',          'cardBgAlpha',             0,   95,   '%',  0],
    ['#mlm-card-blur',              'cardBlur',                0,   20,   'px', 0],
    ['#mlm-card-border-w',          'cardBorderWidth',         1,   6,    'px', 1],
    ['#mlm-card-border-opacity',    'cardBorderOpacity',       0,   100,  '%',  0],
    ['#mlm-card-radius',            'cardRadius',              0,   16,   'px', 0],
    ['#mlm-card-glow-size',         'cardGlowSize',            0,   28,   'px', 0],
    ['#mlm-card-glow-alpha',        'cardGlowAlpha',           0,   100,  '%',  0],
    ['#mlm-card-brightness',        'cardBrightness',          50,  180,  '%',  0],
    ['#mlm-hazard-height',          'hazardHeight',            2,   14,   'px', 0],
    ['#mlm-hazard-opacity',         'hazardOpacity',           10,  100,  '%',  0],
    ['#mlm-hazard-brightness',      'hazardBrightness',        50,  180,  '%',  0],
    ['#mlm-hazard-glow-size',       'hazardGlowSize',          0,   32,   'px', 0],
    ['#mlm-hazard-glow-alpha',      'hazardGlowAlpha',         0,   100,  '%',  0],
    ['#mlm-hazard-speed',           'hazardSpeed',             0,   8,    's',  1],
    ['#mlm-name-font-size',         'nameFontSize',            0,   30,   'px', 0],
    ['#mlm-name-opacity',           'nameOpacity',             20,  100,  '%',  0],
    ['#mlm-name-brightness',        'nameBrightness',          50,  180,  '%',  0],
    ['#mlm-name-glow-size',         'nameGlowSize',            0,   24,   'px', 0],
    ['#mlm-name-glow-alpha',        'nameGlowAlpha',           0,   100,  '%',  0],
    ['#mlm-ts-font-size',           'tsFontSize',              10,  28,   'px', 1],
    ['#mlm-ts-opacity',             'tsOpacity',               20,  100,  '%',  0],
    ['#mlm-ts-brightness',          'tsBrightness',            50,  180,  '%',  0],
    ['#mlm-ts-offset',              'tsGlitchOffset',          0,   6,    'px', 1],
    ['#mlm-ts-glow-size',           'tsGlowSize',              0,   12,   'px', 1],
    ['#mlm-ts-glow-alpha',          'tsGlowAlpha',             0,   100,  '%',  0],
    ['#mlm-actions-opacity',        'actionsOpacity',          20,  100,  '%',  0],
    ['#mlm-actions-brightness',     'actionsBrightness',       50,  180,  '%',  0],
    ['#mlm-actions-size',           'actionsSize',             10,  24,   'px', 1],
    ['#mlm-actions-idle-glow-size', 'actionsIdleGlowSize',     0,   14,   'px', 1],
    ['#mlm-actions-glow-size',      'actionsGlowSize',         0,   20,   'px', 1],
    ['#mlm-meta-size-3col',         'metaSize3Col',            10,  26,   'px', 1],
    ['#mlm-meta-size-4col',         'metaSize4Col',            9,   22,   'px', 1],
    ['#mlm-meta-opacity',           'metaOpacity',             20,  100,  '%',  0],
    ['#mlm-meta-brightness',        'metaBrightness',          50,  180,  '%',  0],
    ['#mlm-meta-glow-size',         'metaGlowSize',            0,   20,   'px', 1],
    ['#mlm-meta-glow-alpha',        'metaGlowAlpha',           0,   100,  '%',  0],
    ['#mlm-model-row-offset',       'modelRowOffset',          -100, 100, '%',  0],
    ['#mlm-model-icon-size',        'modelIconSize',           10,  28,   'px', 0],
    ['#mlm-model-font-size',        'modelFontSize',           8,   20,   'px', 1],
    ['#mlm-model-opacity',          'modelOpacity',            20,  100,  '%',  0],
    ['#mlm-model-brightness',       'modelBrightness',         50,  180,  '%',  0],
    ['#mlm-model-glow-size',        'modelGlowSize',           0,   18,   'px', 1],
    ['#mlm-model-glow-alpha',       'modelGlowAlpha',          0,   100,  '%',  0],
    ['#mlm-diamond-size',           'diamondSize',             7,   22,   'px', 0],
    ['#mlm-typing-font-size',       'typingFontSize',          11,  24,   'px', 1],
    ['#mlm-typing-opacity',         'typingOpacity',           20,  100,  '%',  0],
    ['#mlm-typing-brightness',      'typingBrightness',        50,  180,  '%',  0],
    ['#mlm-diamond-glow-size',      'diamondGlowSize',         0,   22,   'px', 0],
    ['#mlm-body-line-height',       'bodyLineHeight',          1.2, 2.2,  '',   2],
    ['#mlm-body-para-gap',          'bodyParaGap',             0.2, 2.5,  'em', 2],
    ['#mlm-body-font-size',         'bodyFontSize',            12,  24,   'px', 1],
    ['#mlm-body-opacity',           'bodyOpacity',             20,  100,  '%',  0],
    ['#mlm-body-brightness',        'bodyBrightness',          50,  180,  '%',  0],
    ['#mlm-body-glow-size',         'bodyGlowSize',            0,   14,   'px', 1],
    ['#mlm-body-glow-alpha',        'bodyGlowAlpha',           0,   100,  '%',  0],
    ['#mlm-input-anim-speed',       'inputAnimSpeed',          0.8, 12,   's',  1],
    ['#mlm-input-border-w',         'inputBorderWidth',        1,   5,    'px', 1],
    ['#mlm-input-border-opacity',   'inputBorderOpacity',      10,  100,  '%',  0],
    ['#mlm-input-border-brightness','inputBorderBrightness',   50,  200,  '%',  0],
    ['#mlm-input-radius',           'inputBorderRadius',       0,   24,   'px', 0],
    ['#mlm-input-glow-blur',        'inputGlowBlur',           0,   24,   'px', 0],
    ['#mlm-input-glow-alpha',       'inputGlowAlpha',          0,   100,  '%',  0],
    ['#mlm-input-backdrop-blur',    'inputBackdropBlur',       0,   40,   'px', 0],
    ['#mlm-input-bg-alpha',         'inputBgAlpha',            0,   96,   '%',  0],
    ['#mlm-input-ph-alpha',         'inputPlaceholderAlpha',   15,  100,  '%',  0],
    ['#mlm-feather-strength',       'rippleFeatherStrength',    0,   100,  '%',  0],
    ['#mlm-feather-range',          'rippleFeatherRange',       5,   80,   '%',  0],
    ['#mlm-ripple-width',           'rippleAvatarWidth',        60,  360,  'px', 0],
    ['#mlm-ripple-height',          'rippleAvatarHeight',       0,   480,  'px', 0],
    ['#mlm-ripple-mobile-width',    'rippleAvatarMobileWidth',  40,  240,  'px', 0],
    ['#mlm-ripple-mobile-height',   'rippleAvatarMobileHeight', 0,   360,  'px', 0],
    ['#mlm-ripple-gap',             'rippleAvatarGap',          0,   24,   'px', 0],
    ['#mlm-header-outer-inset',     'headerOuterInset',         0,   16,   'px', 0],
    ['#mlm-ripple-ratio',           'rippleAvatarRatio',        0.75, 2.2, '',   2],
    ['#mlm-ripple-corner',          'rippleAvatarCorner',       0,   24,   'px', 0],
    ['#mlm-smooth-caret-width',     'smoothCaretWidth',         1.5, 5,    'px', 1],
    ['#mlm-smooth-caret-opacity',   'smoothCaretOpacity',       20,  100,  '%',  0],
    ['#mlm-smooth-caret-brightness','smoothCaretBrightness',    50,  200,  '%',  0],
    ['#mlm-smooth-caret-glow',      'smoothCaretGlow',          0,   18,   'px', 0],
    ['#mlm-smooth-caret-speed',     'smoothCaretSpeed',         20,  160,  'ms', 0],
    ['#mlm-notifier-refresh-sec',   'notifierRefreshSec',       1,   10,   's',  0],
    ['#mlm-notifier-sound-volume',  'notifierSoundVolume',      0,   100,  '%',  0],
    ['#mlm-topbar-icon-size',       'topBarIconSize',           0,   40,   'px', 1],
    ['#mlm-topbar-height',          'topBarHeight',             0,   64,   'px', 0],
];

const COLOR_BINDINGS = [
    ['#mlm-card-left-color',         'cardLeftColor'],
    ['#mlm-card-right-color',        'cardRightColor'],
    ['#mlm-card-bg-color',           'cardBgColor'],
    ['#mlm-card-divider-color',      'cardDividerColor'],
    ['#mlm-hazard-color-1',          'hazardColor1'],
    ['#mlm-hazard-color-2',          'hazardColor2'],
    ['#mlm-hazard-glow-color',       'hazardGlowColor'],
    ['#mlm-name-color',              'nameColor'],
    ['#mlm-name-glow-color',         'nameGlowColor'],
    ['#mlm-ts-color',                'tsColor'],
    ['#mlm-ts-glow-left',            'tsGlowLeftColor'],
    ['#mlm-ts-glow-right',           'tsGlowRightColor'],
    ['#mlm-actions-color',           'actionsColor'],
    ['#mlm-actions-idle-glow-color', 'actionsIdleGlowColor'],
    ['#mlm-actions-hover-color',     'actionsHoverColor'],
    ['#mlm-actions-glow-color',      'actionsGlowColor'],
    ['#mlm-meta-id-color',           'metaIdColor'],
    ['#mlm-meta-id-glow',            'metaIdGlowColor'],
    ['#mlm-meta-timer-color',        'metaTimerColor'],
    ['#mlm-meta-timer-glow',         'metaTimerGlowColor'],
    ['#mlm-meta-upload-color',       'metaUploadColor'],
    ['#mlm-meta-upload-glow',        'metaUploadGlowColor'],
    ['#mlm-meta-token-color',        'metaTokenColor'],
    ['#mlm-meta-token-glow',         'metaTokenGlowColor'],
    ['#mlm-model-text-color',        'modelTextColor'],
    ['#mlm-model-glow-color',        'modelGlowColor'],
    ['#mlm-diamond-color',           'diamondColor'],
    ['#mlm-diamond-glow-color',      'diamondGlowColor'],
    ['#mlm-scan-color-1',            'scanColor1'],
    ['#mlm-scan-color-2',            'scanColor2'],
    ['#mlm-body-color',              'bodyColor'],
    ['#mlm-body-glow-color',         'bodyGlowColor'],
    ['#mlm-last-beam-color',         'lastMesBeamColor'],
    ['#mlm-last-beam-color-2',       'lastMesBeamColor2'],
    ['#mlm-input-color-1',           'inputColor1'],
    ['#mlm-input-color-2',           'inputColor2'],
    ['#mlm-input-bg-color',          'inputBgColor'],
    ['#mlm-input-ph-color',          'inputPlaceholderColor'],
    ['#mlm-smooth-caret-color',      'smoothCaretColor'],
];

const FONT_BINDINGS = [
    ['#mlm-font-name',        'fontName'],
    ['#mlm-font-timestamp',   'fontTimestamp'],
    ['#mlm-font-meta',        'fontMeta'],
    ['#mlm-font-model',       'fontModel'],
    ['#mlm-font-typing',      'fontTyping'],
    ['#mlm-font-body',        'fontBody'],
    ['#mlm-font-placeholder', 'fontPlaceholder'],
];

function formatRangeVal(num, unit, decimals) {
    if (num === 0 && unit === 'px' && decimals === 0) return '0' + unit;
    const str = decimals > 0 ? Number(num).toFixed(decimals).replace(/\.0$/, '') : String(Math.round(num));
    return str + unit;
}

function refreshTypingControls(settings) {
    const placeSel = document.getElementById('mlm-typing-placement');
    if (placeSel) placeSel.value = settings.typingPlacement || 'replace_input';

    const mirrorChk = document.getElementById('mlm-input-replace-typing-mirror');
    if (mirrorChk) mirrorChk.checked = (settings.typingPlacement === 'replace_input');

    const inp = document.getElementById('mlm-typing-custom-text');
    if (inp && document.activeElement !== inp) {
        inp.value = settings.typingCustomText ?? '{{char}} 正在输入...';
    }

    const prevBtn = document.getElementById('mlm-typing-preview-btn');
    if (prevBtn) {
        const on = isTypingPreviewForced();
        prevBtn.textContent = on ? '常驻预览提示条：开' : '常驻预览提示条：关';
        prevBtn.style.borderColor = on ? 'rgba(0, 255, 135, 0.75)' : '';
    }

    const row = document.getElementById('mlm-typing-presets-row');
    if (!row) return;
    row.innerHTML = '';
    const presets = Array.isArray(settings.typingPresets) ? settings.typingPresets : [];
    for (const p of presets) {
        const isActive = settings.typingCustomText === p.text;
        const chip = document.createElement('span');
        chip.className = 'mlm-preset-chip' + (isActive ? ' active' : '');
        const txt = document.createElement('span');
        txt.textContent = p.text;
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.title = '删除预设';
        delBtn.textContent = '✕';
        delBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            const s = getSettings();
            s.typingPresets = (s.typingPresets || []).filter(x => x.id !== p.id);
            saveSettings();
            syncSettingsDrawerUI();
        });
        chip.append(txt, delBtn);
        chip.addEventListener('click', () => {
            const s = getSettings();
            s.typingCustomText = p.text;
            saveSettings();
            syncSettingsDrawerUI();
            if (typeof _callbacks.onSync === 'function') _callbacks.onSync();
        });
        row.appendChild(chip);
    }
}

function refreshModelBadgeControls(settings) {
    const editorBox = document.getElementById('mlm-model-editor-box');
    if (editorBox) {
        editorBox.style.opacity = settings.modelBadgeEnabled ? '1' : '0.45';
        editorBox.style.pointerEvents = settings.modelBadgeEnabled ? 'auto' : 'none';
    }

    const nameInput = document.getElementById('mlm-model-custom-name');
    if (nameInput && document.activeElement !== nameInput) {
        nameInput.value = settings.modelCustomName ?? '';
    }

    const iconSelect = document.getElementById('mlm-model-icon-select');
    if (iconSelect) {
        const desiredIcon = settings.modelIconId || 'builtin:gemini-4color';
        iconSelect.innerHTML = buildModelIconOptionsHtml(desiredIcon);
        iconSelect.value = desiredIcon;
        if (iconSelect.value !== desiredIcon) {
            iconSelect.value = 'builtin:gemini-4color';
        }
    }

    const previewImg = document.getElementById('mlm-model-icon-preview');
    if (previewImg) {
        const spec = resolveModelIconSpec(settings.modelIconId);
        previewImg.src = spec.src;
        previewImg.style.filter = spec.tintCss || '';
        previewImg.onerror = () => {
            if (spec.fallbackSrc && previewImg.src !== spec.fallbackSrc) {
                previewImg.style.filter = '';
                previewImg.src = spec.fallbackSrc;
            }
        };
    }

    const dispSel = document.getElementById('mlm-model-badge-display');
    if (dispSel) dispSel.value = settings.modelBadgeDisplay || 'icon_and_name';

    const gridSel = document.getElementById('mlm-model-grid-mode');
    if (gridSel) gridSel.value = settings.modelGridMode || 'smart';

    const presetsRow = document.getElementById('mlm-model-presets-row');
    if (presetsRow) {
        presetsRow.innerHTML = '';
        const presets = Array.isArray(settings.modelPresets) ? settings.modelPresets : [];
        for (const p of presets) {
            const isActive = (settings.modelCustomName === p.name) && (settings.modelIconId === p.iconId);
            const chip = document.createElement('span');
            chip.className = 'mlm-preset-chip' + (isActive ? ' active' : '');
            const pSpec = resolveModelIconSpec(p.iconId);
            const imgEl = document.createElement('img');
            imgEl.src = pSpec.src;
            imgEl.alt = '';
            if (pSpec.tintCss) imgEl.style.filter = pSpec.tintCss;
            imgEl.onerror = () => {
                if (pSpec.fallbackSrc && imgEl.src !== pSpec.fallbackSrc) {
                    imgEl.style.filter = '';
                    imgEl.src = pSpec.fallbackSrc;
                }
            };
            const txtEl = document.createElement('span');
            txtEl.textContent = p.name || '仅图标';

            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.title = '删除预设';
            delBtn.textContent = '✕';
            delBtn.addEventListener('click', (ev) => {
                ev.stopPropagation();
                const s = getSettings();
                s.modelPresets = (s.modelPresets || []).filter(item => item.id !== p.id);
                saveSettings();
                syncSettingsDrawerUI();
            });

            chip.append(imgEl, txtEl, delBtn);
            chip.addEventListener('click', () => {
                const s = getSettings();
                s.modelCustomName = p.name;
                s.modelIconId = p.iconId;
                saveSettings();
                syncSettingsDrawerUI();
                if (typeof _callbacks.onSync === 'function') _callbacks.onSync();
            });
            presetsRow.appendChild(chip);
        }
    }

    const iconChips = document.getElementById('mlm-custom-icon-chips');
    if (iconChips) {
        iconChips.innerHTML = '';
        const savedIcons = getCustomModelIcons();
        for (const ico of savedIcons) {
            const chip = document.createElement('span');
            chip.className = 'mlm-font-chip';
            chip.style.cursor = 'pointer';
            if (settings.modelIconId === ico.id) {
                chip.style.borderColor = '#a855f7';
            }
            const img = document.createElement('img');
            img.src = ico.dataUrl;
            img.alt = '';
            img.style.cssText = 'width:13px;height:13px;object-fit:contain;';
            const nameSpan = document.createElement('span');
            nameSpan.textContent = ico.name;
            const rmBtn = document.createElement('button');
            rmBtn.type = 'button';
            rmBtn.title = '移除离线缓存图标';
            rmBtn.textContent = '✕';
            chip.addEventListener('click', (ev) => {
                if (ev.target === rmBtn) return;
                const s = getSettings();
                s.modelIconId = ico.id;
                saveSettings();
                refreshModelBadgeControls(s);
                if (typeof _callbacks.onSync === 'function') _callbacks.onSync();
            });
            rmBtn.addEventListener('click', async (ev) => {
                ev.stopPropagation();
                await removeCustomModelIcon(ico.id);
                const s = getSettings();
                if (s.modelIconId === ico.id) s.modelIconId = 'builtin:gemini-4color';
                saveSettings();
                refreshModelBadgeControls(s);
                if (typeof _callbacks.onSync === 'function') _callbacks.onSync();
            });
            chip.append(img, nameSpan, rmBtn);
            iconChips.appendChild(chip);
        }
    }

    const pickerBox = document.getElementById('mlm-lobe-picker-box');
    if (pickerBox?.open) {
        const grid = document.getElementById('mlm-lobe-grid');
        const curSourceId = document.getElementById('mlm-icon-source')?.value || 'all_mix';
        const curTintHex = resolvePickerTintHex(settings, getIconSourceMeta(curSourceId));
        if (grid && grid.querySelector('[data-icon-id]') && _iconBrowseState.sourceId === curSourceId && _iconBrowseState.tintHex === curTintHex) {
            highlightActiveIconTile(settings.modelIconId);
        } else {
            void renderLobePickerGrid(settings);
        }
    }
}

function highlightActiveIconTile(activeIconId) {
    const grid = document.getElementById('mlm-lobe-grid');
    if (!grid) return;
    const target = String(activeIconId || '');
    grid.querySelectorAll('button[data-icon-id]').forEach(btn => {
        const isAct = btn.dataset.iconId === target;
        btn.style.background = isAct ? 'rgba(139,92,246,0.26)' : 'rgba(15,23,42,0.65)';
        btn.style.borderColor = isAct ? '#a855f7' : 'rgba(148,163,184,0.18)';
    });
}

function syncModelPresetActiveChips(settings) {
    const presetsRow = document.getElementById('mlm-model-presets-row');
    if (!presetsRow) return;
    const presets = Array.isArray(settings.modelPresets) ? settings.modelPresets : [];
    const chips = presetsRow.querySelectorAll(':scope > .mlm-preset-chip');
    chips.forEach((chip, idx) => {
        const p = presets[idx];
        if (!p) return;
        const isActive = (settings.modelCustomName === p.name) && (settings.modelIconId === p.iconId);
        chip.classList.toggle('active', isActive);
    });
}

function resolvePickerTintHex(settings, sourceMeta) {
    if (!sourceMeta?.tintable) return '';
    const mode = document.getElementById('mlm-icon-tint-mode')?.value || 'auto';
    if (mode === 'white') return 'f8fafc';
    if (mode === 'glow') return normalizeHex6(settings.modelGlowColor || DEFAULTS.modelGlowColor);
    if (mode === 'text') return normalizeHex6(settings.modelTextColor || DEFAULTS.modelTextColor);
    if (mode === 'custom') return normalizeHex6(document.getElementById('mlm-icon-tint-custom')?.value || '#c084fc');
    return '';
}

function syncIconHubToolbarUi() {
    const sourceId = document.getElementById('mlm-icon-source')?.value || 'all_mix';
    const meta = getIconSourceMeta(sourceId);
    const searchEl = document.getElementById('mlm-lobe-search');
    if (searchEl && meta.hint) {
        searchEl.placeholder = meta.hint;
    }
    const tintRow = document.getElementById('mlm-icon-tint-row');
    if (tintRow) {
        tintRow.style.display = meta.tintable ? 'flex' : 'none';
    }
    const tintMode = document.getElementById('mlm-icon-tint-mode')?.value || 'auto';
    const tintCustom = document.getElementById('mlm-icon-tint-custom');
    if (tintCustom) {
        tintCustom.style.display = (meta.tintable && tintMode === 'custom') ? '' : 'none';
    }
}

function createIconTileButton(entry, isActive, onPick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    if (entry.id) btn.dataset.iconId = entry.id;
    const tagPrefix = entry.sourceTag ? `[${entry.sourceTag}] ` : '';
    btn.title = entry.subtitle ? `${tagPrefix}${entry.title} (${entry.subtitle})` : `${tagPrefix}${entry.title}`;
    btn.style.cssText = `position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;padding:6px 4px;border-radius:6px;cursor:pointer;background:${isActive ? 'rgba(139,92,246,0.26)' : 'rgba(15,23,42,0.65)'};border:1px solid ${isActive ? '#a855f7' : 'rgba(148,163,184,0.18)'};color:#e2e8f0;min-width:0;`;
    if (entry.sourceTag && _iconBrowseState.sourceId === 'all_mix') {
        const badge = document.createElement('span');
        badge.style.cssText = 'position:absolute;top:2px;right:2px;font-size:8px;line-height:1.1;padding:1px 3px;border-radius:3px;background:rgba(15,23,42,0.86);color:#a5b4fc;border:1px solid rgba(148,163,184,0.26);max-width:80%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;pointer-events:none;';
        badge.textContent = entry.sourceTag;
        btn.appendChild(badge);
    }
    const img = document.createElement('img');
    img.loading = 'lazy';
    img.decoding = 'async';
    img.src = entry.previewUrl;
    img.style.width = '20px';
    img.style.height = '20px';
    img.style.objectFit = 'contain';
    if (entry.tintCss) img.style.filter = entry.tintCss;
    if (entry.blendMode) img.style.mixBlendMode = entry.blendMode;
    img.onerror = () => {
        if (entry.fallbackUrl && img.dataset.mlmFallbackTried !== '1' && img.src !== entry.fallbackUrl) {
            img.dataset.mlmFallbackTried = '1';
            img.style.filter = entry.fallbackTintCss || '';
            img.style.mixBlendMode = '';
            img.src = entry.fallbackUrl;
            return;
        }
        btn.style.display = 'none';
    };
    const lbl = document.createElement('span');
    lbl.style.cssText = 'font-size:10px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;opacity:0.88;';
    lbl.textContent = entry.title;
    btn.append(img, lbl);
    btn.addEventListener('click', () => void onPick(btn));
    return btn;
}

function updateIconGridFooterAndStatus() {
    const grid = document.getElementById('mlm-lobe-grid');
    const statusEl = document.getElementById('mlm-icon-hub-status');
    const st = _iconBrowseState;
    if (!grid) return;

    grid.querySelector('.mlm-icon-loadmore-row')?.remove();

    if (statusEl) {
        if (st.sourceId === 'all_mix') {
            const totalLibs = Math.max(1, ICON_SOURCES.length - 1);
            const loadedLibs = st.sourcesLoaded || totalLibs;
            statusEl.textContent = st.query.trim()
                ? `✦ 全库混合（已接入 ${loadedLibs}/${totalLibs} 库）匹配 ${st.totalMatched.toLocaleString()} 枚 · 已加载 ${st.loadedCount} 枚${st.hasMore ? '（下滑自动续载）' : ''}`
                : `✦ 全库混合（已接入 ${loadedLibs}/${totalLibs} 库 · 共 ${st.totalCount.toLocaleString()} 枚）精选展示 ${st.loadedCount} / ${st.totalMatched.toLocaleString()} 枚${st.hasMore ? '（下滑自动续载）' : ''}`;
        } else if (st.sourceId === 'lobe') {
            statusEl.textContent = st.query.trim()
                ? `LobeHub 匹配 ${st.totalMatched} 枚 · 已加载 ${st.loadedCount} 枚${st.hasMore ? '（下滑自动续载）' : ''}`
                : `LobeHub 全库 ${st.totalCount} 枚（前 127 枚离线）· 已加载 ${st.loadedCount} / ${st.totalMatched} 枚${st.hasMore ? '（下滑自动续载）' : ''}`;
        } else {
            const tintNote = st.tintHex ? ` · 染色 #${st.tintHex}` : '';
            statusEl.textContent = `索引就绪（全库 ${st.totalCount.toLocaleString()} 枚）· 已加载 ${st.loadedCount} / ${st.totalMatched.toLocaleString()} 枚${tintNote}${st.hasMore ? '（下滑自动续载）' : ''}`;
        }
    }

    if (st.loadedCount === 0) return;

    const footer = document.createElement('div');
    footer.className = 'mlm-icon-loadmore-row';
    footer.style.cssText = 'grid-column:1/-1;display:flex;justify-content:center;align-items:center;padding:6px 2px 2px;';

    if (st.hasMore) {
        const moreBtn = document.createElement('button');
        moreBtn.type = 'button';
        moreBtn.className = 'menu_button';
        moreBtn.style.cssText = 'font-size:11px;padding:4px 10px;opacity:0.9;';
        moreBtn.textContent = st.loading
            ? '正在加载下一批图标...'
            : `下滑自动续载 · 或点此加载更多 (${st.loadedCount} / ${st.totalMatched.toLocaleString()})`;
        moreBtn.disabled = st.loading;
        moreBtn.addEventListener('click', () => void appendNextIconPage());
        footer.appendChild(moreBtn);
    } else {
        const endSpan = document.createElement('span');
        endSpan.style.cssText = 'font-size:10.5px;opacity:0.55;';
        endSpan.textContent = `已加载全部 ${st.loadedCount.toLocaleString()} 枚图标`;
        footer.appendChild(endSpan);
    }
    grid.appendChild(footer);
}

async function appendNextIconPage() {
    const grid = document.getElementById('mlm-lobe-grid');
    const st = _iconBrowseState;
    if (!grid || st.loading || !st.hasMore) return;

    const reqSeq = st.seq;
    st.loading = true;
    updateIconGridFooterAndStatus();

    const settings = getSettings();
    const base = getExtensionBaseUrl();
    const statusEl = document.getElementById('mlm-icon-hub-status');

    try {
        if (st.sourceId === 'lobe') {
            const lobeFilter = (st.filterMode === 'color' || st.filterMode === 'mono' || st.filterMode === 'offline')
                ? st.filterMode
                : 'all';
            const res = searchLobeIconsPaged(st.query, lobeFilter, st.offset, ICON_PAGE_SIZE);
            if (reqSeq !== _iconRenderSeq) return;
            const frag = document.createDocumentFragment();
            for (const item of res.items) {
                const id = 'lobe:' + item.slug;
                const spec = resolveModelIconSpec(id);
                frag.appendChild(createIconTileButton({
                    id,
                    sourceTag: 'Lobe',
                    title: item.brandTitle,
                    subtitle: item.slug,
                    previewUrl: item.bundled ? `${base}/icons/lobehub/${item.slug}.svg` : spec.src,
                    fallbackUrl: spec.fallbackSrc,
                    tintCss: !item.bundled ? spec.tintCss : '',
                    fallbackTintCss: !item.bundled ? spec.fallbackTintCss : '',
                }, settings.modelIconId === id, async () => {
                    const finalId = await ensureLobeIconCached(item.slug);
                    const s = getSettings();
                    s.modelIconId = finalId;
                    if (!String(s.modelCustomName || '').trim()) {
                        s.modelCustomName = item.brandTitle;
                    }
                    saveSettings();
                    refreshModelBadgeControls(s);
                    if (typeof _callbacks.onSync === 'function') _callbacks.onSync();
                }));
            }
            grid.querySelector('.mlm-icon-loadmore-row')?.remove();
            grid.appendChild(frag);
            st.offset += res.items.length;
            st.loadedCount += res.items.length;
            st.totalMatched = res.totalMatched;
            st.totalCount = res.totalCount;
            st.hasMore = res.hasMore;
            st.loading = false;
            updateIconGridFooterAndStatus();
            return;
        }

        const res = await searchRemoteIconSource(st.sourceId, {
            query: st.query,
            filterMode: st.filterMode,
            tintHex: st.tintHex,
            offset: st.offset,
            limit: ICON_PAGE_SIZE,
            extBaseUrl: base,
        });
        if (reqSeq !== _iconRenderSeq) return;
        const items = res.items || [];
        const frag = document.createDocumentFragment();
        for (const item of items) {
            frag.appendChild(createIconTileButton(item, settings.modelIconId === item.id, async (btnEl) => {
                const cleanTitle = item.cleanTitle || String(item.title || '').replace(/^★\s+/, '');
                const prevOpacity = btnEl.style.opacity;
                btnEl.style.opacity = '0.5';
                if (statusEl) statusEl.textContent = `正在下载并离线缓存「${cleanTitle}」...`;
                let finalId = item.id;
                let cachedOffline = true;
                if (String(item.id).startsWith('lobe:')) {
                    finalId = await ensureLobeIconCached(String(item.id).slice(5));
                } else {
                    const cached = await ensureExternalIconCached(item.id, cleanTitle, {
                        monochrome: item.monochrome,
                        tintHex: item.tintHex,
                        stripBlackBg: item.stripBlackBg,
                    });
                    finalId = cached.id;
                    cachedOffline = cached.cachedOffline;
                }
                btnEl.style.opacity = prevOpacity;
                const s = getSettings();
                s.modelIconId = finalId;
                if (!String(s.modelCustomName || '').trim()) {
                    s.modelCustomName = cleanTitle;
                }
                saveSettings();
                refreshModelBadgeControls(s);
                if (typeof _callbacks.onSync === 'function') _callbacks.onSync();
                if (statusEl) {
                    statusEl.textContent = cachedOffline
                        ? `已应用并离线缓存：${cleanTitle}`
                        : `已应用在线直连：${cleanTitle}（跨域或网络限制未转存离线）`;
                }
            }));
        }
        grid.querySelector('.mlm-icon-loadmore-row')?.remove();
        grid.appendChild(frag);
        st.offset += items.length;
        st.loadedCount += items.length;
        st.totalMatched = res.totalMatched ?? st.loadedCount;
        st.totalCount = res.totalCount ?? st.totalMatched;
        if (res.sourcesLoaded !== undefined) st.sourcesLoaded = res.sourcesLoaded;
        st.hasMore = Boolean(res.hasMore);
        if (res.queryUsed) st.queryUsed = res.queryUsed;
        st.loading = false;
        updateIconGridFooterAndStatus();
    } catch (err) {
        if (reqSeq !== _iconRenderSeq) return;
        st.loading = false;
        if (st.loadedCount === 0) {
            grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;font-size:11px;color:#fca5a5;padding:12px 6px;">目录加载失败，请检查手机网络后点「刷新索引」，或切换到其他图标源 / 使用网址抓取图标。</div>';
        } else {
            updateIconGridFooterAndStatus();
        }
        if (statusEl) statusEl.textContent = `加载失败：${err?.message || err}`;
    }
}

async function renderLobePickerGrid(settings) {
    const grid = document.getElementById('mlm-lobe-grid');
    if (!grid) return;
    syncIconHubToolbarUi();
    const statusEl = document.getElementById('mlm-icon-hub-status');
    const sourceId = document.getElementById('mlm-icon-source')?.value || 'all_mix';
    const meta = getIconSourceMeta(sourceId);
    const q = document.getElementById('mlm-lobe-search')?.value || '';
    const flt = document.getElementById('mlm-lobe-filter')?.value || 'all';
    const tintHex = resolvePickerTintHex(settings, meta);
    const reqSeq = ++_iconRenderSeq;

    _iconBrowseState = {
        seq: reqSeq,
        sourceId,
        query: q,
        filterMode: flt,
        tintHex,
        offset: 0,
        loadedCount: 0,
        totalMatched: 0,
        totalCount: 0,
        sourcesLoaded: 0,
        hasMore: true,
        loading: false,
        queryUsed: q.trim() || 'star',
    };

    grid.scrollTop = 0;
    grid.textContent = '';

    if (sourceId !== 'lobe') {
        if (statusEl) {
            statusEl.textContent = sourceId === 'all_mix'
                ? `正在并行检索全部 ${ICON_SOURCES.length - 1} 大图标库（首次加载后自动本地缓存 7 天）...`
                : `正在加载 ${meta.label} 索引（首次拉取后自动本地缓存 7 天）...`;
        }
        grid.innerHTML = '<div class="mlm-icon-loadmore-row" style="grid-column:1/-1;text-align:center;font-size:11px;opacity:0.7;padding:16px 0;"><i class="fa-solid fa-spinner fa-spin"></i> 加载图标目录...</div>';
    }

    await appendNextIconPage();
    if (reqSeq !== _iconRenderSeq) return;
    if (_iconBrowseState.loadedCount === 0 && !grid.querySelector('.mlm-icon-loadmore-row')) {
        grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;font-size:11px;opacity:0.65;padding:14px 0;">未找到匹配图标，可尝试英文关键词、常用中文、Emoji 或切换到「✦ 全库混合搜索」</div>';
    }
}

function scheduleIconPickerRender(immediate = false) {
    const pickerBox = document.getElementById('mlm-lobe-picker-box');
    if (!pickerBox?.open) return;
    if (_iconSearchTimer) {
        clearTimeout(_iconSearchTimer);
        _iconSearchTimer = null;
    }
    const sourceId = document.getElementById('mlm-icon-source')?.value || 'all_mix';
    const delay = immediate ? 0 : (sourceId === 'all_mix' ? 220 : 160);
    if (delay === 0) {
        void renderLobePickerGrid(getSettings());
        return;
    }
    _iconSearchTimer = setTimeout(() => {
        _iconSearchTimer = null;
        void renderLobePickerGrid(getSettings());
    }, delay);
}

function refreshFontSelectsAndChips(settings) {
    const repoInp = document.getElementById('mlm-font-vault-repo');
    if (repoInp && document.activeElement !== repoInp) {
        repoInp.value = settings.fontVaultRepo || DEFAULT_FONT_VAULT_REPO;
    }

    for (const [selector, key] of FONT_BINDINGS) {
        const el = document.querySelector(selector);
        if (!el) continue;
        const curVal = settings[key] || '';
        el.innerHTML = buildFontOptionsHtml(curVal, settings.starredVaultFonts);
        el.value = curVal;
    }

    const chipsBox = document.getElementById('mlm-custom-font-chips');
    if (!chipsBox) return;
    const custom = getCustomFonts();
    chipsBox.innerHTML = '';
    for (const c of custom) {
        const chip = document.createElement('span');
        chip.className = 'mlm-font-chip';
        chip.innerHTML = `<span></span><button type="button" title="移除该自导入字体">✕</button>`;
        chip.querySelector('span').textContent = c.name;
        chip.querySelector('button')?.addEventListener('click', async () => {
            await removeCustomFont(c.id);
            const s = getSettings();
            for (const [, key] of FONT_BINDINGS) {
                if (s[key] === c.id) s[key] = '';
            }
            saveSettings();
            syncSettingsDrawerUI();
            if (typeof _callbacks.onSync === 'function') _callbacks.onSync();
        });
        chipsBox.appendChild(chip);
    }
}

function refreshInputBarControls(settings) {
    const borderSel = document.getElementById('mlm-input-border-mode');
    if (borderSel) borderSel.value = settings.inputBorderMode || 'classic_dual_rgb';

    const rightSel = document.getElementById('mlm-right-toolbar-mode');
    if (rightSel) rightSel.value = settings.rightToolbarMode || 'smart';

    const phInput = document.getElementById('mlm-input-ph-text');
    if (phInput && document.activeElement !== phInput) {
        phInput.value = settings.inputPlaceholderText ?? '';
    }

    const ncInput = document.getElementById('mlm-input-noconn-text');
    if (ncInput && document.activeElement !== ncInput) {
        ncInput.value = settings.inputNoConnText ?? '';
    }
}

function refreshActionVisControls(settings) {
    const box = document.getElementById('mlm-action-vis-box');
    if (box) {
        box.style.opacity = settings.hideAllActionsRow ? '0.45' : '1';
        box.style.pointerEvents = settings.hideAllActionsRow ? 'none' : 'auto';
    }

    const grid = document.getElementById('mlm-action-vis-chips');
    if (!grid) return;
    grid.innerHTML = '';

    const hiddenSet = new Set(Array.isArray(settings.hiddenActionKeys) ? settings.hiddenActionKeys : []);
    const allItems = [...ACTION_ICON_DEFS.map(d => ({ key: d.key, label: d.label }))];
    const seenKeys = new Set(allItems.map(x => x.key));

    for (const extra of discoverExtraActionButtons()) {
        if (!seenKeys.has(extra.key)) {
            seenKeys.add(extra.key);
            allItems.push(extra);
        }
    }
    for (const savedKey of hiddenSet) {
        if (!seenKeys.has(savedKey)) {
            seenKeys.add(savedKey);
            allItems.push({ key: savedKey, label: `[扩展] ${savedKey.replace(/^(id|cls|title):/, '')}` });
        }
    }

    for (const item of allItems) {
        const isHidden = hiddenSet.has(item.key);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mlm-act-vis-chip' + (isHidden ? ' is-hidden' : '');
        btn.dataset.actKey = item.key;
        btn.title = isHidden ? `当前已隐藏，点按恢复显示：${item.label}` : `当前显示中，点按隐藏：${item.label}`;
        btn.textContent = item.label;
        btn.addEventListener('click', () => {
            const s = getSettings();
            const cur = new Set(Array.isArray(s.hiddenActionKeys) ? s.hiddenActionKeys : []);
            if (cur.has(item.key)) cur.delete(item.key);
            else cur.add(item.key);
            s.hiddenActionKeys = Array.from(cur);
            saveSettings();
            refreshActionVisControls(s);
            if (typeof _callbacks.onSync === 'function') _callbacks.onSync();
        });
        grid.appendChild(btn);
    }
}

function refreshLeftMenuVisControls(settings) {
    const box = document.getElementById('mlm-left-menu-vis-box');
    if (box) {
        box.style.opacity = settings.hideLowFreqOptions ? '1' : '0.58';
    }
    const optsGrid = document.getElementById('mlm-left-opts-vis-chips');
    const wandGrid = document.getElementById('mlm-left-wand-vis-chips');
    if (!optsGrid && !wandGrid) return;

    const { opts, wand } = discoverLeftMenuItems();
    const hiddenSet = new Set(Array.isArray(settings.hiddenOptionIds) ? settings.hiddenOptionIds : DEFAULT_HIDDEN_OPTION_IDS);
    const knownKeys = new Set([...opts.map(x => x.key), ...wand.map(x => x.key)]);
    for (const savedKey of hiddenSet) {
        if (!knownKeys.has(savedKey)) {
            const label = savedKey.replace(/^(wand|opt):/, '');
            if (savedKey.startsWith('wand:')) wand.push({ key: savedKey, label: `[已存] ${label}` });
            else opts.push({ key: savedKey, label: `[已存] ${label}` });
        }
    }

    const renderZone = (grid, list, emptyText) => {
        if (!grid) return;
        grid.textContent = '';
        if (!list.length) {
            const tip = document.createElement('span');
            tip.style.cssText = 'font-size:0.75em;opacity:0.55;';
            tip.textContent = emptyText;
            grid.appendChild(tip);
            return;
        }
        const frag = document.createDocumentFragment();
        for (const item of list) {
            const isHidden = hiddenSet.has(item.key);
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'mlm-act-vis-chip' + (isHidden ? ' is-hidden' : '');
            btn.dataset.optKey = item.key;
            btn.title = isHidden ? `当前已隐藏，点按恢复显示：${item.label}` : `当前显示中，点按隐藏：${item.label}`;
            btn.textContent = item.label;
            btn.addEventListener('click', () => {
                const s = getSettings();
                const cur = new Set(Array.isArray(s.hiddenOptionIds) ? s.hiddenOptionIds : DEFAULT_HIDDEN_OPTION_IDS);
                if (cur.has(item.key)) {
                    cur.delete(item.key);
                } else {
                    cur.add(item.key);
                    if (!s.hideLowFreqOptions) {
                        s.hideLowFreqOptions = true;
                        $('#mlm-hide-lowfreq-opts').prop('checked', true);
                    }
                }
                s.hiddenOptionIds = Array.from(cur);
                saveSettings();
                refreshLeftMenuVisControls(s);
                if (typeof _callbacks.onSync === 'function') _callbacks.onSync();
            });
            frag.appendChild(btn);
        }
        grid.appendChild(frag);
    };

    renderZone(optsGrid, opts, '暂无可识别的会话菜单项');
    renderZone(wandGrid, wand, '当前暂无挂载至魔法棒的扩展项');
}

function formatSpecialRangeLabel(key, val, unit, dec) {
    if (key === 'topBarIconSize' && val < 12) return '自动适配';
    if (key === 'topBarHeight' && val < 24) return '原生默认';
    if (key === 'nameFontSize' && val === 0) return '默认';
    if (key === 'hazardSpeed' && val === 0) return '静止';
    if ((key === 'rippleAvatarHeight' || key === 'rippleAvatarMobileHeight' || key === 'headerCardHeight') && val === 0) {
        return '自动填满';
    }
    if (key === 'headerCardWidth' && val >= 100) return '100% (贴边填满)';
    if (key === 'rippleAvatarGap' && val === 0) return '0px (零缝紧贴)';
    if (key === 'headerOuterInset' && val === 0) return '0px (贴边零留空)';
    if (key === 'modelRowOffset') {
        if (val === 0) return '0% (居中)';
        return (val > 0 ? `+${Math.round(val)}%` : `${Math.round(val)}%`);
    }
    return formatRangeVal(val, unit, dec);
}

const PROFILE_EXCLUDED_KEYS = new Set([
    'schemaVersion',
    'configProfiles',
    'activeConfigProfileId',
    'customModelIcons',
    'notifierVertinMigrated',
    'storyDriver',
]);

function deepCloneJson(obj) {
    try {
        return JSON.parse(JSON.stringify(obj));
    } catch {
        return {};
    }
}

function buildConfigSnapshot() {
    const s = getSettings();
    const snapSettings = {};
    for (const key of Object.keys(DEFAULTS)) {
        if (PROFILE_EXCLUDED_KEYS.has(key)) continue;
        snapSettings[key] = deepCloneJson(s[key]);
    }
    return {
        settings: snapSettings,
        mediaBackground: exportMediaBackgroundConfigSnapshot(),
    };
}

function applyConfigSnapshot(snap, activeProfileId = '') {
    if (!snap || typeof snap !== 'object') return 0;
    const incoming = (snap.settings && typeof snap.settings === 'object') ? snap.settings : snap;
    const s = getSettings();
    let applied = 0;
    for (const key of Object.keys(DEFAULTS)) {
        if (PROFILE_EXCLUDED_KEYS.has(key)) continue;
        if (Object.hasOwn(incoming, key) && incoming[key] !== undefined) {
            s[key] = deepCloneJson(incoming[key]);
            applied++;
        }
    }
    if (snap.mediaBackground && typeof snap.mediaBackground === 'object') {
        importMediaBackgroundConfigSnapshot(snap.mediaBackground);
    }
    if (activeProfileId !== undefined) {
        s.activeConfigProfileId = String(activeProfileId || '');
    }
    saveSettings();
    return applied;
}

function formatProfileTimestamp(iso) {
    const d = iso ? new Date(iso) : new Date();
    if (Number.isNaN(d.getTime())) return '';
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${mm}-${dd} ${hh}:${mi}`;
}

function defaultProfileName() {
    const d = new Date();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `存档 ${mm}${dd}-${hh}${mi}`;
}

function downloadJsonFile(filename, payload) {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function refreshConfigProfilesUi(settings) {
    const listEl = document.getElementById('mlm-profile-list');
    const badgeEl = document.getElementById('mlm-profile-count-badge');
    const profiles = Array.isArray(settings.configProfiles) ? settings.configProfiles : [];

    if (badgeEl) {
        badgeEl.textContent = `${profiles.length} 个存档`;
    }
    if (!listEl) return;

    listEl.innerHTML = '';
    if (profiles.length === 0) {
        listEl.innerHTML = '<div class="mlm-profile-empty">暂无本地配置存档。输入名称后点击「存为新预设」，即可将当前全部视觉参数、字库选择、模型徽标、通知栏与动态壁纸设置保存为一个槽位。</div>';
        return;
    }

    const notifySync = () => {
        if (typeof _callbacks.onSync === 'function') _callbacks.onSync();
    };

    for (const prof of profiles) {
        if (!prof || typeof prof !== 'object' || !prof.id) continue;
        const isActive = Boolean(settings.activeConfigProfileId && settings.activeConfigProfileId === prof.id);
        const card = document.createElement('div');
        card.className = 'mlm-profile-item' + (isActive ? ' is-active' : '');
        card.dataset.profileId = prof.id;

        const head = document.createElement('div');
        head.className = 'mlm-profile-head';

        const titleWrap = document.createElement('div');
        titleWrap.className = 'mlm-profile-title-wrap';
        const nameSpan = document.createElement('span');
        nameSpan.className = 'mlm-profile-name';
        nameSpan.textContent = prof.name || '未命名预设';
        titleWrap.appendChild(nameSpan);
        if (isActive) {
            const actTag = document.createElement('span');
            actTag.className = 'mlm-profile-active-tag';
            actTag.textContent = '已应用';
            titleWrap.appendChild(actTag);
        }

        const timeSpan = document.createElement('span');
        timeSpan.className = 'mlm-profile-time';
        timeSpan.textContent = formatProfileTimestamp(prof.updatedAt || prof.createdAt);

        head.append(titleWrap, timeSpan);

        const ps = prof.settings || {};
        const mb = prof.mediaBackground || {};
        const meta = document.createElement('div');
        meta.className = 'mlm-profile-meta';
        const cLeft = ps.cardLeftColor || DEFAULTS.cardLeftColor;
        const cRight = ps.cardRightColor || DEFAULTS.cardRightColor;
        const mobW = ps.rippleAvatarMobileWidth ?? DEFAULTS.rippleAvatarMobileWidth;
        const modelLabel = String(ps.modelCustomName || '').trim() || '默认模型';
        const bgTag = mb.activeItemId ? '含壁纸绑定' : (mb.enabled ? '壁纸待选' : '壁纸关闭');
        meta.innerHTML = `<span class="mlm-profile-swatch" style="background:${escapeHtml(cLeft)};"></span><span class="mlm-profile-swatch" style="background:${escapeHtml(cRight)};"></span><span>头像 ${escapeHtml(mobW)}px</span><span>·</span><span>${escapeHtml(modelLabel.slice(0, 14))}</span><span>·</span><span>${escapeHtml(bgTag)}</span>`;

        const actions = document.createElement('div');
        actions.className = 'mlm-profile-actions';

        // Load button
        const loadBtn = document.createElement('button');
        loadBtn.type = 'button';
        loadBtn.className = 'mlm-profile-btn is-primary mlm-prof-load-btn';
        loadBtn.textContent = '读取';
        loadBtn.addEventListener('click', () => {
            const applied = applyConfigSnapshot(prof, prof.id);
            syncSettingsDrawerUI(true);
            notifySync();
            globalThis.toastr?.success?.(`已读取预设「${prof.name}」（恢复 ${applied} 项参数及壁纸设定）`, 'CN的模块化视觉中心');
        });

        // 2-tap Overwrite button
        const overwriteBtn = document.createElement('button');
        overwriteBtn.type = 'button';
        overwriteBtn.className = 'mlm-profile-btn mlm-prof-overwrite-btn';
        overwriteBtn.textContent = '覆盖';
        let overwriteArmed = false;
        let overwriteTimer = null;
        overwriteBtn.addEventListener('click', () => {
            if (!overwriteArmed) {
                overwriteArmed = true;
                overwriteBtn.textContent = '再点确认覆盖';
                overwriteBtn.classList.add('is-warn');
                overwriteTimer = setTimeout(() => {
                    overwriteArmed = false;
                    overwriteBtn.textContent = '覆盖';
                    overwriteBtn.classList.remove('is-warn');
                }, 3500);
                return;
            }
            if (overwriteTimer) clearTimeout(overwriteTimer);
            const s = getSettings();
            const target = (s.configProfiles || []).find(item => item.id === prof.id);
            if (target) {
                const snap = buildConfigSnapshot();
                target.settings = snap.settings;
                target.mediaBackground = snap.mediaBackground;
                target.updatedAt = new Date().toISOString();
                s.activeConfigProfileId = target.id;
                persistProfilesBackup(s.configProfiles);
                saveSettings();
                refreshConfigProfilesUi(s);
                globalThis.toastr?.success?.(`已用当前全部设置覆盖预设「${target.name}」`, 'CN的模块化视觉中心');
            }
        });

        // Inline Rename button
        const renameBtn = document.createElement('button');
        renameBtn.type = 'button';
        renameBtn.className = 'mlm-profile-btn mlm-prof-rename-btn';
        renameBtn.textContent = '改名';

        // Export single slot button
        const expBtn = document.createElement('button');
        expBtn.type = 'button';
        expBtn.className = 'mlm-profile-btn mlm-prof-export-btn';
        expBtn.textContent = '导出';
        expBtn.addEventListener('click', () => {
            try {
                const safeName = String(prof.name || 'preset').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 32);
                const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
                downloadJsonFile(`mlm-preset-${safeName}-${stamp}.json`, {
                    schema: 'mlm-config-preset-v2',
                    version: '1.4.3',
                    exportedAt: new Date().toISOString(),
                    name: prof.name,
                    settings: prof.settings,
                    mediaBackground: prof.mediaBackground || null,
                });
                globalThis.toastr?.success?.(`已导出预设「${prof.name}」JSON 文件`, 'CN的模块化视觉中心');
            } catch (err) {
                globalThis.toastr?.error?.(`导出失败：${err?.message || err}`, 'CN的模块化视觉中心');
            }
        });

        // 2-tap Delete button
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'mlm-profile-btn mlm-prof-delete-btn';
        delBtn.textContent = '删除';
        let delArmed = false;
        let delTimer = null;
        delBtn.addEventListener('click', () => {
            if (!delArmed) {
                delArmed = true;
                delBtn.textContent = '再点确认删';
                delBtn.classList.add('is-danger');
                delTimer = setTimeout(() => {
                    delArmed = false;
                    delBtn.textContent = '删除';
                    delBtn.classList.remove('is-danger');
                }, 3500);
                return;
            }
            if (delTimer) clearTimeout(delTimer);
            const s = getSettings();
            s.configProfiles = (s.configProfiles || []).filter(item => item.id !== prof.id);
            if (s.activeConfigProfileId === prof.id) s.activeConfigProfileId = '';
            persistProfilesBackup(s.configProfiles);
            saveSettings();
            refreshConfigProfilesUi(s);
            globalThis.toastr?.info?.(`已删除配置存档「${prof.name}」`, 'CN的模块化视觉中心');
        });

        actions.append(loadBtn, overwriteBtn, renameBtn, expBtn, delBtn);
        card.append(head, meta, actions);

        renameBtn.addEventListener('click', () => {
            const existing = card.querySelector('.mlm-profile-rename-row');
            if (existing) {
                existing.remove();
                return;
            }
            const row = document.createElement('div');
            row.className = 'mlm-profile-rename-row';
            const inp = document.createElement('input');
            inp.type = 'text';
            inp.className = 'mlm-text-input';
            inp.value = prof.name || '';
            inp.placeholder = '输入新名称';
            const okBtn = document.createElement('button');
            okBtn.type = 'button';
            okBtn.className = 'mlm-profile-btn is-primary';
            okBtn.textContent = '保存名称';
            const commitRename = () => {
                const nextName = String(inp.value || '').trim();
                if (!nextName) return;
                const s = getSettings();
                const target = (s.configProfiles || []).find(item => item.id === prof.id);
                if (target) {
                    target.name = nextName;
                    target.updatedAt = new Date().toISOString();
                    persistProfilesBackup(s.configProfiles);
                    saveSettings();
                    refreshConfigProfilesUi(s);
                }
            };
            okBtn.addEventListener('click', commitRename);
            inp.addEventListener('keydown', (ev) => {
                if (ev.key === 'Enter') {
                    ev.preventDefault();
                    commitRename();
                } else if (ev.key === 'Escape') {
                    row.remove();
                }
            });
            row.append(inp, okBtn);
            card.appendChild(row);
            inp.focus();
            inp.select();
        });

        listEl.appendChild(card);
    }
}

function buildNotifierAudioOptionsHtml(kind, currentVal = '') {
    const builtins = kind === 'error' ? BUILTIN_ERROR_SOUNDS : BUILTIN_SUCCESS_SOUNDS;
    const customs = getCustomNotifierAudios(kind);
    const parts = ['<option value="">无</option>'];

    const bOpts = builtins.map((file) => {
        const label = file.replace(/\.[^/.]+$/, '');
        return `<option value="${escapeHtml(file)}">${escapeHtml(label)}</option>`;
    }).join('');
    parts.push(`<optgroup label="内置音效 (${builtins.length} 款离线)">${bOpts}</optgroup>`);

    const customItems = [...customs];
    const desired = String(currentVal || '');
    if (desired.startsWith('idb:') && !customItems.some(c => `idb:${c.id}` === desired)) {
        customItems.unshift({ id: desired.slice(4), name: `音频 ${desired.slice(4, 10)}` });
    }
    if (customItems.length > 0) {
        const cOpts = customItems.map((rec) => {
            const val = `idb:${rec.id}`;
            const label = `[自定义] ${rec.name || (`音频 ${String(rec.id).slice(0, 6)}`)}`;
            return `<option value="${escapeHtml(val)}">${escapeHtml(label)}</option>`;
        }).join('');
        parts.push(`<optgroup label="自定义上传音频">${cOpts}</optgroup>`);
    }
    return parts.join('');
}

function updateNotifierAudioDeleteVisibility(settings) {
    const s = settings || getSettings();
    const isSuccCustom = typeof s.notifierSuccessSound === 'string' && s.notifierSuccessSound.startsWith('idb:');
    const isErrCustom = typeof s.notifierErrorSound === 'string' && s.notifierErrorSound.startsWith('idb:');
    const succDel = document.getElementById('mlm-notifier-delete-success-sound');
    const errDel = document.getElementById('mlm-notifier-delete-error-sound');
    if (succDel) succDel.style.display = isSuccCustom ? '' : 'none';
    if (errDel) errDel.style.display = isErrCustom ? '' : 'none';
}

function refreshNotifierAudioControls(settings) {
    const s = settings || getSettings();
    const succSel = document.getElementById('mlm-notifier-success-sound');
    const errSel = document.getElementById('mlm-notifier-error-sound');

    if (succSel) {
        const cur = String(s.notifierSuccessSound ?? '');
        succSel.innerHTML = buildNotifierAudioOptionsHtml('success', cur);
        succSel.value = cur;
        if (succSel.value !== cur) succSel.value = '';
    }
    if (errSel) {
        const cur = String(s.notifierErrorSound ?? '');
        errSel.innerHTML = buildNotifierAudioOptionsHtml('error', cur);
        errSel.value = cur;
        if (errSel.value !== cur) errSel.value = '';
    }
    updateNotifierAudioDeleteVisibility(s);
}

function refreshNotifierStatusUi(settings) {
    const statusEl = document.getElementById('mlm-notifier-bridge-status');
    if (statusEl) {
        const hasProg = hasLukerAndroidProgressBridge();
        const hasAlert = hasLukerAndroidAlertBridge();
        if (hasProg && hasAlert) {
            statusEl.textContent = '原生桥接已就绪：已连接手机端 LukerAndroid 通知栏与完成提醒通道';
            statusEl.style.borderColor = 'rgba(0, 255, 135, 0.42)';
            statusEl.style.color = '#bbf7d0';
        } else {
            statusEl.textContent = '当前为桌面/浏览器环境：将自动降级为浏览器系统通知（安装至手机端 Luker 后自动启用原生桥接）';
            statusEl.style.borderColor = 'rgba(148, 163, 184, 0.25)';
            statusEl.style.color = '#cbd5e1';
        }
    }
    const conflictEl = document.getElementById('mlm-notifier-conflict-box');
    if (conflictEl) {
        conflictEl.style.display = hasLegacyNotifierConflict() ? '' : 'none';
    }
    const vertinEl = document.getElementById('mlm-notifier-vertin-conflict-box');
    if (vertinEl) {
        vertinEl.style.display = hasVertinTipsConflict() ? '' : 'none';
    }
    refreshNotifierAudioControls(settings);
}

async function refreshVaultCacheStatsUi() {
    const el = document.getElementById('mlm-vault-cache-stats');
    if (!el) return;
    const stats = await getVaultCacheStats();
    const mb = (stats.totalBytes / (1024 * 1024)).toFixed(2);
    el.textContent = `云端字体离线缓存：${stats.count} 款（约 ${mb} MB）`;
}

function isSettingsDrawerVisible() {
    const content = document.querySelector('#mlm-settings > .inline-drawer > .inline-drawer-content');
    if (!content) return false;
    return globalThis.getComputedStyle(content).display !== 'none';
}

export function syncSettingsDrawerUI(forceHeavy = false) {
    if (!document.getElementById('mlm-settings')) return;
    const settings = getSettings();

    $('#mlm-enabled').prop('checked', !!settings.enabled);
    const drawerPill = document.getElementById('mlm-drawer-pill');
    if (drawerPill) {
        const on = !!settings.enabled;
        drawerPill.textContent = on ? '已启用 · 视觉' : '已停用';
        drawerPill.classList.toggle('is-paused', !on);
    }
    $('#mlm-force-left').prop('checked', !!settings.forceUserAvatarLeft);
    $('#mlm-model-badge-enabled').prop('checked', !!settings.modelBadgeEnabled);
    $('#mlm-debug').prop('checked', !!settings.debugLogging);

    for (const [sel, key] of BOOL_BINDINGS) {
        $(sel).prop('checked', !!settings[key]);
    }

    for (const [sel, key, min, max, unit, dec] of RANGE_BINDINGS) {
        const val = clampNumber(settings[key], min, max, DEFAULTS[key]);
        $(sel).val(val);
        $(`${sel}-val`).text(formatSpecialRangeLabel(key, val, unit, dec));
    }

    for (const [sel, key] of COLOR_BINDINGS) {
        const el = document.querySelector(sel);
        if (el && settings[key]) el.value = settings[key];
    }

    const lastModeSel = document.getElementById('mlm-last-beam-mode');
    if (lastModeSel) lastModeSel.value = settings.lastMesBeamMode || 'beam_sweep';

    const promptTokFmtSel = document.getElementById('mlm-user-prompt-token-format');
    if (promptTokFmtSel) promptTokFmtSel.value = settings.userPromptTokenFormat || 'arrow_full';

    const ratioModeSel = document.getElementById('mlm-ripple-ratio-mode');
    if (ratioModeSel) ratioModeSel.value = settings.rippleRatioMode || 'fixed';

    const tbPosSel = document.getElementById('mlm-topbar-button-pos');
    if (tbPosSel) tbPosSel.value = settings.topBarButtonPos || 'end';

    const tbModeSel = document.getElementById('mlm-topbar-mode');
    if (tbModeSel) tbModeSel.value = settings.topBarMode || 'overlay';

    const tbTapSel = document.getElementById('mlm-topbar-tap-mode');
    if (tbTapSel) tbTapSel.value = settings.topBarTapMode || 'topbar_then_floor';

    const shotBgSel = document.getElementById('mlm-screenshot-bg-mode');
    if (shotBgSel) shotBgSel.value = settings.screenshotBgMode || 'theme_dark';

    const shotFmtSel = document.getElementById('mlm-screenshot-format');
    if (shotFmtSel) shotFmtSel.value = settings.screenshotFormat || 'png';

    const latestAlignSel = document.getElementById('mlm-auto-latest-align');
    if (latestAlignSel) latestAlignSel.value = settings.autoLatestAlignMode || 'top';

    const tbLegacyBox = document.getElementById('mlm-topbar-legacy-box');
    if (tbLegacyBox) tbLegacyBox.style.display = hasLegacyTopBarInstalled() ? '' : 'none';

    const sdLegacyBox = document.getElementById('mlm-sd-legacy-box');
    if (sdLegacyBox) sdLegacyBox.style.display = hasLegacyReplyQueueConflict() ? '' : 'none';

    const ratioSliderWrap = document.getElementById('mlm-ripple-ratio-slider-wrap');
    if (ratioSliderWrap) {
        const isFixed = (settings.rippleRatioMode || 'fixed') === 'fixed';
        ratioSliderWrap.style.opacity = isFixed ? '1' : '0.48';
    }

    const offsetWrap = document.getElementById('mlm-model-row-offset-wrap');
    if (offsetWrap) {
        offsetWrap.style.opacity = (settings.modelGridMode === 'separate_row') ? '1' : '0.62';
    }

    refreshTypingControls(settings);
    refreshInputBarControls(settings);
    refreshNotifierStatusUi(settings);
    refreshConfigProfilesUi(settings);

    // Skip expensive DOM rebuilds (120 LobeHub icons + 7 font dropdowns + action discovery) while drawer is collapsed
    if (!forceHeavy && !isSettingsDrawerVisible()) {
        return;
    }

    refreshActionVisControls(settings);
    refreshLeftMenuVisControls(settings);
    refreshModelBadgeControls(settings);
    refreshFontSelectsAndChips(settings);
    syncMediaBackgroundControls();
    void refreshVaultCacheStatsUi();
}

function bindSettingsPanelListeners() {
    const notifySync = () => {
        if (typeof _callbacks.onSync === 'function') _callbacks.onSync();
    };

    $('#mlm-enabled').on('change', function () {
        const s = getSettings();
        s.enabled = this.checked;
        saveSettings();
        if (typeof _callbacks.onToggle === 'function') _callbacks.onToggle(s.enabled);
        notifySync();
    });

    $('#mlm-force-left').on('change', function () {
        const s = getSettings();
        s.forceUserAvatarLeft = this.checked;
        s.featherUserLeft = !this.checked;
        s.featherUserRight = this.checked;
        saveSettings();
        syncSettingsDrawerUI();
        notifySync();
    });

    $('#mlm-model-badge-enabled').on('change', function () {
        const s = getSettings();
        s.modelBadgeEnabled = this.checked;
        saveSettings();
        refreshModelBadgeControls(s);
        notifySync();
    });

    for (const [sel, key] of BOOL_BINDINGS) {
        $(sel).on('change', function () {
            const s = getSettings();
            s[key] = this.checked;
            saveSettings();
            if (key === 'hideAllActionsRow') {
                refreshActionVisControls(s);
            }
            if (key === 'hideLowFreqOptions') {
                refreshLeftMenuVisControls(s);
            }
            notifySync();
        });
    }

    $('#mlm-left-opts-show-all-btn').on('click', () => {
        const s = getSettings();
        s.hiddenOptionIds = [];
        saveSettings();
        refreshLeftMenuVisControls(s);
        notifySync();
    });

    $('#mlm-left-opts-reset-def-btn').on('click', () => {
        const s = getSettings();
        s.hideLowFreqOptions = true;
        s.hiddenOptionIds = [...DEFAULT_HIDDEN_OPTION_IDS];
        $('#mlm-hide-lowfreq-opts').prop('checked', true);
        saveSettings();
        refreshLeftMenuVisControls(s);
        notifySync();
    });

    $('#mlm-actions-show-all-btn').on('click', () => {
        const s = getSettings();
        s.hideAllActionsRow = false;
        s.hiddenActionKeys = [];
        saveSettings();
        syncSettingsDrawerUI();
        notifySync();
    });

    for (const [sel, key, min, max, unit, dec] of RANGE_BINDINGS) {
        $(sel).on('input', function () {
            const s = getSettings();
            const val = clampNumber(this.value, min, max, DEFAULTS[key]);
            s[key] = val;
            if (ACTION_CONTROL_KEYS.has(key) && !s.actionsStyleEnabled) {
                s.actionsStyleEnabled = true;
                $('#mlm-actions-style-enabled').prop('checked', true);
            }
            if (LAST_BEAM_CONTROL_KEYS.has(key) && !s.lastMesBeamEnabled) {
                s.lastMesBeamEnabled = true;
                $('#mlm-last-beam-enabled').prop('checked', true);
            }
            if (HAZARD_GLOW_CONTROL_KEYS.has(key) && !s.hazardGlowEnabled) {
                s.hazardGlowEnabled = true;
                $('#mlm-hazard-glow-enabled').prop('checked', true);
            }
            if (BODY_STYLE_CONTROL_KEYS.has(key) && !s.bodyStyleEnabled) {
                s.bodyStyleEnabled = true;
                $('#mlm-body-style-enabled').prop('checked', true);
            }
            if (key === 'globalBlurStrength' && !s.globalBlurEnabled) {
                s.globalBlurEnabled = true;
                $('#mlm-global-blur-enabled').prop('checked', true);
            }
            if (key === 'inputBackdropBlur' && !s.inputBlurEnabled) {
                s.inputBlurEnabled = true;
                $('#mlm-input-blur-enabled').prop('checked', true);
            }
            if (key === 'inputPlaceholderAlpha' && !s.inputPlaceholderStyleEnabled) {
                s.inputPlaceholderStyleEnabled = true;
                $('#mlm-input-ph-style-enabled').prop('checked', true);
            }
            $(`${sel}-val`).text(formatSpecialRangeLabel(key, val, unit, dec));
            notifySync();
        }).on('change', saveSettings);
    }

    for (const [sel, key] of COLOR_BINDINGS) {
        $(sel).on('input', function () {
            const s = getSettings();
            s[key] = this.value;
            if (ACTION_CONTROL_KEYS.has(key) && !s.actionsStyleEnabled) {
                s.actionsStyleEnabled = true;
                $('#mlm-actions-style-enabled').prop('checked', true);
            }
            if (LAST_BEAM_CONTROL_KEYS.has(key) && !s.lastMesBeamEnabled) {
                s.lastMesBeamEnabled = true;
                $('#mlm-last-beam-enabled').prop('checked', true);
            }
            if (HAZARD_GLOW_CONTROL_KEYS.has(key) && !s.hazardGlowEnabled) {
                s.hazardGlowEnabled = true;
                $('#mlm-hazard-glow-enabled').prop('checked', true);
            }
            if (BODY_STYLE_CONTROL_KEYS.has(key) && !s.bodyStyleEnabled) {
                s.bodyStyleEnabled = true;
                $('#mlm-body-style-enabled').prop('checked', true);
            }
            if (key === 'inputPlaceholderColor' && !s.inputPlaceholderStyleEnabled) {
                s.inputPlaceholderStyleEnabled = true;
                $('#mlm-input-ph-style-enabled').prop('checked', true);
            }
            if (key === 'modelGlowColor' || key === 'modelTextColor') {
                const pickerBox = document.getElementById('mlm-lobe-picker-box');
                if (pickerBox?.open) {
                    const curSourceId = document.getElementById('mlm-icon-source')?.value || 'all_mix';
                    const nextTintHex = resolvePickerTintHex(s, getIconSourceMeta(curSourceId));
                    if (nextTintHex !== _iconBrowseState.tintHex) {
                        scheduleIconPickerRender(false);
                    }
                }
            }
            notifySync();
        }).on('change', saveSettings);
    }

    $('#mlm-last-beam-mode').on('change', function () {
        const s = getSettings();
        s.lastMesBeamMode = this.value || 'beam_sweep';
        if (!s.lastMesBeamEnabled) {
            s.lastMesBeamEnabled = true;
            $('#mlm-last-beam-enabled').prop('checked', true);
        }
        saveSettings();
        notifySync();
    });

    $('#mlm-user-prompt-token-format').on('change', function () {
        const s = getSettings();
        s.userPromptTokenFormat = this.value || 'arrow_full';
        if (!s.userShowPromptTokens) {
            s.userShowPromptTokens = true;
            $('#mlm-user-show-prompt-tokens').prop('checked', true);
        }
        saveSettings();
        notifySync();
    });

    $('#mlm-ripple-ratio-mode').on('change', function () {
        const s = getSettings();
        s.rippleRatioMode = this.value || 'fixed';
        saveSettings();
        syncSettingsDrawerUI();
        notifySync();
    });

    $('#mlm-settings .mlm-avatar-sz-preset').on('click', function () {
        const mobW = Number(this.dataset.mobW);
        if (!Number.isFinite(mobW)) return;
        const s = getSettings();
        s.rippleAvatarMobileWidth = mobW;
        s.rippleAvatarWidth = Math.round(mobW * 1.8);
        saveSettings();
        syncSettingsDrawerUI();
        notifySync();
    });

    $('#mlm-avatar-size-reset-btn').on('click', () => {
        const s = getSettings();
        s.rippleAvatarMobileWidth = DEFAULTS.rippleAvatarMobileWidth;
        s.rippleAvatarMobileHeight = DEFAULTS.rippleAvatarMobileHeight;
        s.rippleAvatarWidth = DEFAULTS.rippleAvatarWidth;
        s.rippleAvatarHeight = DEFAULTS.rippleAvatarHeight;
        s.rippleAvatarGap = 0;
        s.headerOuterInset = 0;
        s.headerCardWidth = 100;
        s.headerCardHeight = 0;
        s.rippleAvatarRatio = DEFAULTS.rippleAvatarRatio;
        s.rippleRatioMode = 'fixed';
        s.rippleMatchCardHeight = true;
        s.rippleAvatarCorner = DEFAULTS.rippleAvatarCorner;
        saveSettings();
        syncSettingsDrawerUI();
        notifySync();
        globalThis.toastr?.success?.('已恢复头像与玻璃面板默认宽高及零缝隙贴合', 'CN的模块化视觉中心');
    });

    for (const [sel, key] of FONT_BINDINGS) {
        $(sel).on('change', function () {
            const s = getSettings();
            s[key] = this.value || '';
            saveSettings();
            notifySync();
        });
    }

    // Typing Indicator Custom Text & Presets
    $('#mlm-typing-custom-text').on('input', function () {
        const s = getSettings();
        s.typingCustomText = this.value;
        refreshTypingControls(s);
        notifySync();
    }).on('change', saveSettings);

    $('#mlm-typing-save-preset-btn').on('click', () => {
        const s = getSettings();
        const txt = String(s.typingCustomText ?? '').trim();
        if (!txt) return;
        s.typingPresets = Array.isArray(s.typingPresets) ? s.typingPresets : [];
        if (!s.typingPresets.some(p => p.text === txt)) {
            s.typingPresets.push({ id: 'tp-' + Date.now().toString(36), text: txt });
        }
        saveSettings();
        syncSettingsDrawerUI();
        globalThis.toastr?.success?.(`已保存输入提示预设：${txt}`, 'CN的模块化视觉中心');
    });

    $('#mlm-typing-preview-btn').on('click', () => {
        setTypingPreviewForced(!isTypingPreviewForced(), () => refreshTypingControls(getSettings()));
        refreshTypingControls(getSettings());
    });

    $('#mlm-typing-placement').on('change', function () {
        const s = getSettings();
        s.typingPlacement = this.value === 'replace_input' ? 'replace_input' : 'chat_bottom';
        saveSettings();
        refreshTypingControls(s);
        notifySync();
    });

    $('#mlm-input-replace-typing-mirror').on('change', function () {
        const s = getSettings();
        s.typingPlacement = this.checked ? 'replace_input' : 'chat_bottom';
        saveSettings();
        refreshTypingControls(s);
        notifySync();
    });

    // Bottom Input Bar Border FX, Placeholder & Toolbar Modes
    $('#mlm-input-border-mode').on('change', function () {
        const s = getSettings();
        s.inputBorderMode = this.value || 'classic_dual_rgb';
        saveSettings();
        notifySync();
    });

    $('#mlm-right-toolbar-mode').on('change', function () {
        const s = getSettings();
        s.rightToolbarMode = this.value || 'smart';
        saveSettings();
        notifySync();
    });

    $('#mlm-input-ph-text').on('input', function () {
        const s = getSettings();
        s.inputPlaceholderText = this.value;
        if (!s.inputPlaceholderEnabled && this.value.trim().length > 0) {
            s.inputPlaceholderEnabled = true;
            $('#mlm-input-ph-enabled').prop('checked', true);
        }
        notifySync();
    }).on('change', saveSettings);

    $('#mlm-input-noconn-text').on('input', function () {
        const s = getSettings();
        s.inputNoConnText = this.value;
        if (!s.inputPlaceholderEnabled && this.value.trim().length > 0) {
            s.inputPlaceholderEnabled = true;
            $('#mlm-input-ph-enabled').prop('checked', true);
        }
        notifySync();
    }).on('change', saveSettings);

    // Model Badge Custom Name & Presets
    $('#mlm-model-custom-name').on('input', function () {
        const s = getSettings();
        s.modelCustomName = this.value;
        syncModelPresetActiveChips(s);
        notifySync();
    }).on('change', saveSettings);

    $('#mlm-model-icon-select').on('change', function () {
        const s = getSettings();
        s.modelIconId = this.value || 'builtin:gemini-4color';
        saveSettings();
        refreshModelBadgeControls(s);
        notifySync();
    });

    const pickerBoxEl = document.getElementById('mlm-lobe-picker-box');
    pickerBoxEl?.addEventListener('toggle', () => {
        if (pickerBoxEl.open) {
            scheduleIconPickerRender(true);
        }
    });
    const iconGridEl = document.getElementById('mlm-lobe-grid');
    iconGridEl?.addEventListener('scroll', () => {
        if (!_iconBrowseState.hasMore || _iconBrowseState.loading) return;
        if (iconGridEl.scrollTop + iconGridEl.clientHeight >= iconGridEl.scrollHeight - 140) {
            void appendNextIconPage();
        }
    }, { passive: true });
    $('#mlm-icon-source').on('change', () => scheduleIconPickerRender(true));
    $('#mlm-lobe-search').on('input', () => scheduleIconPickerRender(false));
    $('#mlm-lobe-filter').on('change', () => scheduleIconPickerRender(true));
    $('#mlm-icon-tint-mode').on('change', () => scheduleIconPickerRender(true));
    $('#mlm-icon-tint-custom').on('input', () => scheduleIconPickerRender(false));
    $('#mlm-icon-clear-cache-btn').on('click', async () => {
        await clearRemoteIconCatalogCache();
        globalThis.toastr?.info?.('已清除远程图标索引缓存，正在重新加载', 'CN的模块化视觉中心');
        scheduleIconPickerRender(true);
    });

    const runFaviconImport = async () => {
        const inp = document.getElementById('mlm-favicon-domain-input');
        const btn = document.getElementById('mlm-favicon-fetch-btn');
        const raw = inp?.value || '';
        if (!raw.trim()) {
            globalThis.toastr?.warning?.('请先输入网站域名或完整网址', 'CN的模块化视觉中心');
            return;
        }
        if (btn) btn.disabled = true;
        try {
            const res = await importWebsiteFavicon(raw);
            if (!res.ok) {
                globalThis.toastr?.error?.(res.error || '获取网页图标失败', 'CN的模块化视觉中心');
                return;
            }
            const s = getSettings();
            s.modelIconId = res.id;
            if (!String(s.modelCustomName || '').trim()) {
                s.modelCustomName = res.domain;
            }
            if (inp) inp.value = '';
            saveSettings();
            refreshModelBadgeControls(s);
            notifySync();
            globalThis.toastr?.success?.(
                res.cachedOffline ? `已抓取并离线缓存 ${res.domain} 图标` : `已应用 ${res.domain} 在线站点图标`,
                'CN的模块化视觉中心',
            );
        } finally {
            if (btn) btn.disabled = false;
        }
    };
    $('#mlm-favicon-fetch-btn').on('click', () => void runFaviconImport());
    $('#mlm-favicon-domain-input').on('keydown', (ev) => {
        if (ev.key === 'Enter') {
            ev.preventDefault();
            void runFaviconImport();
        }
    });

    // Module 13: Fused On-Demand Chat Top Info Bar & Upgraded Chat History Manager
    $('#mlm-topbar-tap-mode').on('change', function () {
        const s = getSettings();
        s.topBarTapMode = this.value || 'topbar_then_floor';
        saveSettings();
        notifySync();
    });
    $('#mlm-topbar-button-pos').on('change', function () {
        const s = getSettings();
        s.topBarButtonPos = this.value || 'end';
        saveSettings();
        notifySync();
    });
    $('#mlm-topbar-mode').on('change', function () {
        const s = getSettings();
        s.topBarMode = this.value === 'push' ? 'push' : 'overlay';
        saveSettings();
        notifySync();
    });
    $('#mlm-topbar-preview-toggle-btn').on('click', () => {
        const s = getSettings();
        if (s.topBarEnabled === false) {
            s.topBarEnabled = true;
            $('#mlm-topbar-enabled').prop('checked', true);
            saveSettings();
            notifySync();
        }
        setTopBarOpen(!isTopBarOpen());
    });
    $('#mlm-open-chat-manager-btn').on('click', () => {
        openChatManager();
    });
    $('#mlm-open-story-driver-btn').on('click', () => {
        const s = getSettings();
        if (s.storyDriverEnabled === false) {
            s.storyDriverEnabled = true;
            $('#mlm-story-driver-enabled').prop('checked', true);
            saveSettings();
            notifySync();
        }
        openStoryDriverDrawer('queue');
    });
    $('#mlm-open-story-objective-btn').on('click', () => {
        const s = getSettings();
        if (s.storyDriverEnabled === false) {
            s.storyDriverEnabled = true;
            $('#mlm-story-driver-enabled').prop('checked', true);
            saveSettings();
            notifySync();
        }
        openStoryDriverDrawer('objective');
    });

    // Module 5: Message Screenshot & Auto-Latest-On-Enter Controls
    $('#mlm-screenshot-bg-mode').on('change', function () {
        const s = getSettings();
        s.screenshotBgMode = this.value || 'theme_dark';
        saveSettings();
        notifySync();
    });
    $('#mlm-screenshot-format').on('change', function () {
        const s = getSettings();
        s.screenshotFormat = this.value === 'jpeg' ? 'jpeg' : 'png';
        saveSettings();
        notifySync();
    });
    $('#mlm-auto-latest-align').on('change', function () {
        const s = getSettings();
        s.autoLatestAlignMode = this.value === 'bottom' ? 'bottom' : 'top';
        saveSettings();
        notifySync();
    });

    $('#mlm-model-badge-display').on('change', function () {
        const s = getSettings();
        s.modelBadgeDisplay = this.value || 'icon_and_name';
        saveSettings();
        notifySync();
    });

    $('#mlm-model-grid-mode').on('change', function () {
        const s = getSettings();
        s.modelGridMode = this.value || 'smart';
        saveSettings();
        const offsetWrap = document.getElementById('mlm-model-row-offset-wrap');
        if (offsetWrap) {
            offsetWrap.style.opacity = (s.modelGridMode === 'separate_row') ? '1' : '0.62';
        }
        notifySync();
    });

    $('#mlm-model-save-preset-btn').on('click', () => {
        const s = getSettings();
        const label = String(s.modelCustomName ?? '').trim();
        s.modelPresets = Array.isArray(s.modelPresets) ? s.modelPresets : [];
        const iconId = s.modelIconId || 'builtin:gemini-4color';
        const existing = s.modelPresets.find(p => p.name === label && p.iconId === iconId);
        if (!existing) {
            s.modelPresets.push({
                id: 'preset-' + Date.now().toString(36),
                name: label,
                iconId,
            });
        }
        saveSettings();
        syncSettingsDrawerUI();
        globalThis.toastr?.success?.(`已保存快捷预设：${label || '仅图标'}`, 'CN的模块化视觉中心');
    });

    const iconFileInput = document.getElementById('mlm-model-icon-file-input');
    $('#mlm-model-icon-upload-btn').on('click', () => iconFileInput?.click());
    if (iconFileInput) {
        iconFileInput.addEventListener('change', async () => {
            if (!iconFileInput.files?.length) return;
            const res = await importCustomModelIconFiles(iconFileInput.files);
            iconFileInput.value = '';
            if (res?.lastAddedId) {
                const s = getSettings();
                s.modelIconId = res.lastAddedId;
                saveSettings();
            }
            syncSettingsDrawerUI();
            notifySync();
            globalThis.toastr?.success?.('已导入并应用自定义模型图标', 'CN的模块化视觉中心');
        });
    }

    const fontFileInput = document.getElementById('mlm-font-file-input');
    $('#mlm-font-import-btn').on('click', () => fontFileInput?.click());
    if (fontFileInput) {
        fontFileInput.addEventListener('change', async () => {
            if (!fontFileInput.files?.length) return;
            const updated = await importLocalFontFiles(fontFileInput.files);
            fontFileInput.value = '';
            syncSettingsDrawerUI();
            notifySync();
            globalThis.toastr?.success?.(`已导入本地字体（共 ${updated.length} 款）`, 'CN的模块化视觉中心');
        });
    }

    // Visual Cloud Git Font Vault Gallery & Floor Navigator Triggers
    $('#mlm-settings .mlm-open-font-gallery-btn').on('click', function () {
        const targetSelect = this.dataset.targetSelect || 'mlm-font-timestamp';
        openFontGalleryModal(targetSelect);
    });

    $('#mlm-open-vault-gallery-main').on('click', () => {
        openFontGalleryModal('fontBody');
    });

    $('#mlm-font-vault-repo').on('change', function () {
        const s = getSettings();
        s.fontVaultRepo = normalizeFontVaultRepo(this.value);
        this.value = s.fontVaultRepo;
        saveSettings();
        notifySync();
    });

    $('#mlm-font-vault-repo-reset').on('click', () => {
        const s = getSettings();
        s.fontVaultRepo = DEFAULT_FONT_VAULT_REPO;
        saveSettings();
        syncSettingsDrawerUI();
        notifySync();
        globalThis.toastr?.success?.(`已恢复默认 Git 字体仓库：${DEFAULT_FONT_VAULT_REPO}`, 'CN的模块化视觉中心');
    });

    $('#mlm-open-floor-nav-btn').on('click', () => {
        openFloorNavigator(-1);
    });

    // Hydrate heavy controls lazily whenever user opens the settings drawer
    $('#mlm-settings > .inline-drawer > .inline-drawer-toggle').on('click', () => {
        setTimeout(() => syncSettingsDrawerUI(true), 25);
    });

    // Cloud Font Vault cache cleanup
    $('#mlm-vault-cache-clear-btn').on('click', async () => {
        const s = getSettings();
        const activeFonts = [
            s.fontName,
            s.fontTimestamp,
            s.fontMeta,
            s.fontModel,
            s.fontTyping,
            s.fontBody,
            s.fontPlaceholder,
        ].filter(Boolean);
        const res = await clearUnusedVaultFontCache(activeFonts);
        await refreshVaultCacheStatsUi();
        globalThis.toastr?.success?.(
            `已清理 ${res.removed} 款未使用云端字体缓存（保留 ${res.remaining} 款在用字体）`,
            'CN的模块化视觉中心',
        );
    });

    // Top Save-Slot Manager: Save New Profile, Full JSON Export & Smart Import
    const saveNewProfile = () => {
        const nameInput = document.getElementById('mlm-profile-name-input');
        const rawName = String(nameInput?.value || '').trim();
        const finalName = rawName || defaultProfileName();
        const s = getSettings();
        const snap = buildConfigSnapshot();
        const nowIso = new Date().toISOString();
        const prof = {
            id: `prof-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            name: finalName,
            createdAt: nowIso,
            updatedAt: nowIso,
            settings: snap.settings,
            mediaBackground: snap.mediaBackground,
        };
        s.configProfiles = [prof, ...(Array.isArray(s.configProfiles) ? s.configProfiles : [])];
        s.activeConfigProfileId = prof.id;
        persistProfilesBackup(s.configProfiles);
        saveSettings();
        if (nameInput) nameInput.value = '';
        refreshConfigProfilesUi(s);
        globalThis.toastr?.success?.(`已保存当前全部配置为新预设「${finalName}」`, 'CN的模块化视觉中心');
    };

    $('#mlm-profile-save-btn').on('click', saveNewProfile);
    $('#mlm-profile-name-input').on('keydown', (ev) => {
        if (ev.key === 'Enter') {
            ev.preventDefault();
            saveNewProfile();
        }
    });

    $('#mlm-export-config-btn').on('click', () => {
        try {
            const s = getSettings();
            const snap = buildConfigSnapshot();
            const payload = {
                schema: 'mlm-config-backup-v2',
                version: '1.7.1',
                exportedAt: new Date().toISOString(),
                settings: snap.settings,
                mediaBackground: snap.mediaBackground,
                configProfiles: deepCloneJson(Array.isArray(s.configProfiles) ? s.configProfiles : []),
            };
            const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
            downloadJsonFile(`mobilyze-lite-moonlit-backup-${stamp}.json`, payload);
            globalThis.toastr?.success?.(
                `已导出完整配置备份（含 ${payload.configProfiles.length} 个预设存档与动态壁纸参数）`,
                'CN的模块化视觉中心',
            );
        } catch (err) {
            globalThis.toastr?.error?.(`配置导出失败：${err?.message || err}`, 'CN的模块化视觉中心');
        }
    });

    const importCfgInput = document.getElementById('mlm-import-config-file');
    $('#mlm-import-config-btn').on('click', () => importCfgInput?.click());
    if (importCfgInput) {
        importCfgInput.addEventListener('change', async () => {
            const file = importCfgInput.files?.[0];
            importCfgInput.value = '';
            if (!file) return;
            try {
                const raw = await file.text();
                const parsed = JSON.parse(raw);
                if (!parsed || typeof parsed !== 'object') {
                    throw new Error('无效的 JSON 配置结构');
                }
                const s = getSettings();
                let mergedSlots = 0;

                // Merge bundled multi-slot backup profiles if present
                if (Array.isArray(parsed.configProfiles) && parsed.configProfiles.length > 0) {
                    const existingIds = new Set((s.configProfiles || []).map(p => p.id));
                    const additions = [];
                    for (const p of parsed.configProfiles) {
                        if (!p || typeof p !== 'object' || !p.settings || typeof p.settings !== 'object') continue;
                        const pid = p.id && !existingIds.has(p.id)
                            ? p.id
                            : `prof-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
                        existingIds.add(pid);
                        additions.push({
                            id: pid,
                            name: String(p.name || '导入预设').trim() || '导入预设',
                            createdAt: p.createdAt || new Date().toISOString(),
                            updatedAt: p.updatedAt || new Date().toISOString(),
                            settings: deepCloneJson(p.settings),
                            mediaBackground: p.mediaBackground ? deepCloneJson(p.mediaBackground) : null,
                        });
                    }
                    if (additions.length) {
                        s.configProfiles = [...additions, ...(s.configProfiles || [])];
                        mergedSlots = additions.length;
                    }
                }

                const incomingSettings = (parsed.settings && typeof parsed.settings === 'object')
                    ? parsed.settings
                    : parsed;
                const slotOnly = Boolean(document.getElementById('mlm-import-as-slot-only')?.checked);

                const cleanedIncoming = {};
                let validKeys = 0;
                for (const key of Object.keys(DEFAULTS)) {
                    if (PROFILE_EXCLUDED_KEYS.has(key)) continue;
                    if (Object.hasOwn(incomingSettings, key) && incomingSettings[key] !== undefined) {
                        cleanedIncoming[key] = deepCloneJson(incomingSettings[key]);
                        validKeys++;
                    }
                }

                if (validKeys === 0 && mergedSlots === 0) {
                    throw new Error('未在文件中找到可识别的 MLM 配置项或存档');
                }

                if (slotOnly && validKeys > 0) {
                    const baseName = String(parsed.name || file.name.replace(/\.json$/i, '') || defaultProfileName()).trim();
                    const nowIso = new Date().toISOString();
                    const newProf = {
                        id: `prof-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
                        name: baseName,
                        createdAt: nowIso,
                        updatedAt: nowIso,
                        settings: cleanedIncoming,
                        mediaBackground: parsed.mediaBackground ? deepCloneJson(parsed.mediaBackground) : null,
                    };
                    s.configProfiles = [newProf, ...(s.configProfiles || [])];
                    persistProfilesBackup(s.configProfiles);
                    saveSettings();
                    syncSettingsDrawerUI(true);
                    globalThis.toastr?.success?.(
                        `已将文件导入为新预设「${baseName}」（未覆盖当前界面${mergedSlots ? `，另合并 ${mergedSlots} 个存档` : ''}）`,
                        'CN的模块化视觉中心',
                    );
                } else {
                    let applied = 0;
                    if (validKeys > 0) {
                        applied = applyConfigSnapshot({
                            settings: cleanedIncoming,
                            mediaBackground: parsed.mediaBackground || null,
                        }, '');
                    }
                    persistProfilesBackup(s.configProfiles);
                    saveSettings();
                    syncSettingsDrawerUI(true);
                    notifySync();
                    globalThis.toastr?.success?.(
                        `已导入并应用 ${applied} 项配置${parsed.mediaBackground ? '与动态壁纸参数' : ''}${mergedSlots ? `，并恢复 ${mergedSlots} 个预设存档` : ''}`,
                        'CN的模块化视觉中心',
                    );
                }
            } catch (err) {
                globalThis.toastr?.error?.(`配置导入失败：${err?.message || err}`, 'CN的模块化视觉中心');
            }
        });
    }

    // Module 11: Luker Notifier 3-second test button & built-in audio suite controls
    $('#mlm-notifier-test-btn').on('click', () => {
        runLukerNotifierTest();
    });

    const bindNotifierSoundSelect = (selId, key) => {
        $(selId).on('change', function () {
            const s = getSettings();
            s[key] = String($(this).val() || '');
            saveSettings();
            updateNotifierAudioDeleteVisibility(s);
            notifySync();
        });
    };
    bindNotifierSoundSelect('#mlm-notifier-success-sound', 'notifierSuccessSound');
    bindNotifierSoundSelect('#mlm-notifier-error-sound', 'notifierErrorSound');

    $('#mlm-notifier-test-success-sound').on('click', () => {
        const s = getSettings();
        const val = String($('#mlm-notifier-success-sound').val() || s.notifierSuccessSound || '');
        if (!val) {
            globalThis.toastr?.info?.('当前成功提示音设为「无」', 'CN的模块化视觉中心');
            return;
        }
        void previewNotifierSound('success', val, s.notifierSoundVolume);
    });
    $('#mlm-notifier-test-error-sound').on('click', () => {
        const s = getSettings();
        const val = String($('#mlm-notifier-error-sound').val() || s.notifierErrorSound || '');
        if (!val) {
            globalThis.toastr?.info?.('当前异常提示音设为「无」', 'CN的模块化视觉中心');
            return;
        }
        void previewNotifierSound('error', val, s.notifierSoundVolume);
    });

    const bindNotifierAudioUpload = (btnId, inputId, kind, key) => {
        const inputEl = document.getElementById(inputId);
        $(btnId).on('click', () => {
            if (inputEl) {
                inputEl.value = '';
                inputEl.click();
            }
        });
        if (inputEl) {
            inputEl.addEventListener('change', async () => {
                const file = inputEl.files?.[0];
                inputEl.value = '';
                if (!file) return;
                try {
                    const rec = await addCustomNotifierAudio(kind, file);
                    const s = getSettings();
                    s[key] = `idb:${rec.id}`;
                    saveSettings();
                    refreshNotifierAudioControls(s);
                    notifySync();
                    globalThis.toastr?.success?.(`已上传并选中自定义音频「${rec.name}」`, 'CN的模块化视觉中心');
                } catch (err) {
                    globalThis.toastr?.error?.(`音频上传失败：${err?.message || err}`, 'CN的模块化视觉中心');
                }
            });
        }
    };
    bindNotifierAudioUpload('#mlm-notifier-upload-success-sound', 'mlm-notifier-file-success-sound', 'success', 'notifierSuccessSound');
    bindNotifierAudioUpload('#mlm-notifier-upload-error-sound', 'mlm-notifier-file-error-sound', 'error', 'notifierErrorSound');

    const bindNotifierAudioDelete = (btnId, kind, key) => {
        $(btnId).on('click', async () => {
            const s = getSettings();
            const val = String(s[key] || '');
            if (!val.startsWith('idb:')) return;
            const id = val.slice(4);
            const rec = getCustomNotifierAudios(kind).find(x => x.id === id);
            const label = rec?.name || '当前自定义音频';
            if (typeof globalThis.confirm === 'function' && !globalThis.confirm(`确定删除自定义音频「${label}」吗？此操作不可恢复。`)) {
                return;
            }
            try {
                await deleteCustomNotifierAudio(id);
                s[key] = '';
                saveSettings();
                refreshNotifierAudioControls(s);
                notifySync();
                globalThis.toastr?.info?.(`已删除自定义音频「${label}」`, 'CN的模块化视觉中心');
            } catch (err) {
                globalThis.toastr?.error?.(`删除失败：${err?.message || err}`, 'CN的模块化视觉中心');
            }
        });
    };
    bindNotifierAudioDelete('#mlm-notifier-delete-success-sound', 'success', 'notifierSuccessSound');
    bindNotifierAudioDelete('#mlm-notifier-delete-error-sound', 'error', 'notifierErrorSound');

    $('#mlm-ripple-reset').on('click', () => {
        const s = getSettings();
        const keepModelPresets = s.modelPresets;
        const keepCustomModelIcons = s.customModelIcons;
        const keepStarredVaultFonts = s.starredVaultFonts;
        const keepFontVaultRepo = s.fontVaultRepo;
        const keepTypingPresets = s.typingPresets;
        const keepModelName = s.modelCustomName;
        const keepModelIcon = s.modelIconId;
        const keepConfigProfiles = s.configProfiles;
        const keepVertinMigrated = !!s.notifierVertinMigrated;
        const keepStoryDriver = s.storyDriver;
        for (const [k, defVal] of Object.entries(DEFAULTS)) {
            if (
                k === 'enabled'
                || k === 'schemaVersion'
                || k === 'modelPresets'
                || k === 'customModelIcons'
                || k === 'starredVaultFonts'
                || k === 'fontVaultRepo'
                || k === 'typingPresets'
                || k === 'modelCustomName'
                || k === 'modelIconId'
                || k === 'configProfiles'
                || k === 'notifierVertinMigrated'
                || k === 'storyDriver'
            ) {
                continue;
            }
            s[k] = Array.isArray(defVal)
                ? defVal.map(item => (item && typeof item === 'object' ? { ...item } : item))
                : (defVal && typeof defVal === 'object' ? structuredClone(defVal) : defVal);
        }
        s.modelPresets = keepModelPresets;
        s.customModelIcons = keepCustomModelIcons;
        s.starredVaultFonts = keepStarredVaultFonts;
        s.fontVaultRepo = keepFontVaultRepo || DEFAULT_FONT_VAULT_REPO;
        s.typingPresets = keepTypingPresets;
        s.modelCustomName = keepModelName;
        s.modelIconId = keepModelIcon;
        s.configProfiles = Array.isArray(keepConfigProfiles) ? keepConfigProfiles : [];
        s.notifierVertinMigrated = keepVertinMigrated;
        if (keepStoryDriver && typeof keepStoryDriver === 'object') s.storyDriver = keepStoryDriver;
        s.activeConfigProfileId = '';
        s.featherUserLeft = !s.forceUserAvatarLeft;
        s.featherUserRight = !!s.forceUserAvatarLeft;
        setTypingPreviewForced(false);
        syncSettingsDrawerUI();
        saveSettings();
        notifySync();
    });

    $('#mlm-debug').on('change', function () {
        const s = getSettings();
        s.debugLogging = this.checked;
        saveSettings();
        if (typeof _callbacks.onDebugToggle === 'function') _callbacks.onDebugToggle(s.debugLogging);
    });
}

export function ensureSettingsPanel() {
    if (document.getElementById('mlm-settings')) {
        const bgMount = document.getElementById('mlm-media-bg-mount');
        if (bgMount) mountMediaBackgroundSettings(bgMount);
        syncSettingsDrawerUI();
        return true;
    }
    const container = document.getElementById('extensions_settings');
    if (!container) return false;

    injectSettingsPanelHtml();
    const bgMount = document.getElementById('mlm-media-bg-mount');
    if (bgMount) mountMediaBackgroundSettings(bgMount);
    bindSettingsPanelListeners();
    syncSettingsDrawerUI(false);
    return true;
}

export function initSettings(onToggle, onDebugToggle, onSync) {
    _callbacks = { onToggle, onDebugToggle, onSync };
    configureFontGallery({
        getSettings,
        saveSettings,
        onApplyFont: (slotKey, fontId) => {
            const s = getSettings();
            if (slotKey === '__ALL_HUD__') {
                s.fontName = fontId;
                s.fontTimestamp = fontId;
                s.fontMeta = fontId;
                s.fontModel = fontId;
            } else if (slotKey) {
                s[slotKey] = fontId;
            }
            saveSettings();
            syncSettingsDrawerUI();
            if (typeof _callbacks.onSync === 'function') _callbacks.onSync();
        },
    });
    getSettings();

    if (ensureSettingsPanel()) return;

    if (_panelObserver) {
        _panelObserver.disconnect();
        _panelObserver = null;
    }
    if (document.body) {
        _panelObserver = new MutationObserver(() => {
            if (ensureSettingsPanel()) {
                _panelObserver.disconnect();
                _panelObserver = null;
            }
        });
        _panelObserver.observe(document.body, { childList: true, subtree: true });
    }
}
