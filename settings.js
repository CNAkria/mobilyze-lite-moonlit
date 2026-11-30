/**
 * @file mobilyze-lite-moonlit/settings.js
 * @description Isolated configuration state and settings drawer under extensionSettings.mobilyze_moonlit.
 */

'use strict';

import { log } from './logger.js';

const MODULE   = 'settings';
const EXT_NAME = 'mobilyze_moonlit';

export const DEFAULTS = Object.freeze({
    schemaVersion:             5,
    enabled:                   true,
    debugLogging:              false,
    enableTextWrap:            true,
    disableOnWideScreens:      false,
    avatarZoomDesktop:         true,
    avatarZoomMobile:          true,
    rippleAvatarEnabled:       true,
    rippleUseOriginalAvatar:   true,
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
    relocateMesMeta:           true,
    textPaddingX:              12,
    rippleAvatarCorner:        10,
    rippleAvatarWidth:         180,
    rippleAvatarMobileWidth:   100,
    rippleAvatarRatio:         1.5,

    // [10] Typography & message tint
    themeTypographyEnabled:    true,
    themeMesBgColor:           '#000000',
    themeMesBgOpacity:         10,
    themeLineHeight:           1.62,
    themeParaSpacing:          1.35,

    // [16] 4-color neon stats
    themeStatsEnabled:         true,
    themeStatsOpacity:         85,
    themeStatsGlowStrength:    95,
    themeStatsGlowBlur:        5,
    themeStatsIdColor:         '#00e5ff',
    themeStatsTokenColor:      '#9d00ff',
    themeStatsTimerColor:      '#ff003c',
    themeStatsOtherColor:      '#ffaa00',

    // [18] Last message beam border
    themeLastMesEnabled:       true,
    themeLastMesColor:         '#ffffff',
    themeLastMesBeamStrength:  95,
    themeLastMesGlowStrength:  100,
    themeLastMesSpeed:         3.0,
    themeLastMesBorderWidth:   1,
    themeLastMesRadius:        10,

    // [22] Aurora glitch timestamp
    themeTimestampEnabled:     true,
    themeTsTextColor:          '#ffffff',
    themeTsGlitchColorA:       '#00ffff',
    themeTsGlitchColorB:       '#ff00ff',
    themeTsGlitchStrength:     75,
    themeTsGlitchOffset:       2.0,
    themeTsFontSize:           12,

    // [23] Hazard caution divider
    themeHazardEnabled:        true,
    themeHazardColor1:         '#FFD700',
    themeHazardColor2:         '#000000',
    themeHazardHeight:         6,
    themeHazardStripeWidth:    14,
    themeHazardGlowStrength:   60,
    themeHazardSpeed:          1.5,

    // [26] Hide chat scrollbar
    themeHideScrollbar:        true,
});

const RANGE_FIELDS = [
    { id: '#mlm-text-padding-x',          valId: '#mlm-text-padding-x-val',          key: 'textPaddingX',             min: 0,    max: 32,  step: 1,    fmt: v => `${v}px`,              group: 'ripple' },
    { id: '#mlm-feather-strength',        valId: '#mlm-feather-strength-val',        key: 'rippleFeatherStrength',    min: 0,    max: 100, step: 1,    fmt: v => `${v}%`,               group: 'ripple' },
    { id: '#mlm-feather-range',           valId: '#mlm-feather-range-val',           key: 'rippleFeatherRange',       min: 5,    max: 80,  step: 1,    fmt: v => `${v}%`,               group: 'ripple' },
    { id: '#mlm-ripple-width',            valId: '#mlm-ripple-width-val',            key: 'rippleAvatarWidth',        min: 80,   max: 300, step: 5,    fmt: v => `${v}px`,              group: 'ripple' },
    { id: '#mlm-ripple-mobile-width',     valId: '#mlm-ripple-mobile-width-val',     key: 'rippleAvatarMobileWidth',  min: 60,   max: 200, step: 5,    fmt: v => `${v}px`,              group: 'ripple' },
    { id: '#mlm-ripple-ratio',            valId: '#mlm-ripple-ratio-val',            key: 'rippleAvatarRatio',        min: 1.0,  max: 2.0, step: 0.05, fmt: v => Number(v).toFixed(2),  group: 'ripple' },
    { id: '#mlm-ripple-corner',           valId: '#mlm-ripple-corner-val',           key: 'rippleAvatarCorner',       min: 0,    max: 20,  step: 1,    fmt: v => `${v}px`,              group: 'ripple' },

    { id: '#mlm-theme-bg-opacity',        valId: '#mlm-theme-bg-opacity-val',        key: 'themeMesBgOpacity',        min: 0,    max: 60,  step: 1,    fmt: v => `${v}%`,               group: 'theme' },
    { id: '#mlm-theme-line-height',       valId: '#mlm-theme-line-height-val',       key: 'themeLineHeight',          min: 1.2,  max: 2.2, step: 0.02, fmt: v => Number(v).toFixed(2),  group: 'theme' },
    { id: '#mlm-theme-para-spacing',      valId: '#mlm-theme-para-spacing-val',      key: 'themeParaSpacing',         min: 0,    max: 2.5, step: 0.05, fmt: v => `${Number(v).toFixed(2)}em`, group: 'theme' },

    { id: '#mlm-theme-stats-opacity',     valId: '#mlm-theme-stats-opacity-val',     key: 'themeStatsOpacity',        min: 30,   max: 100, step: 1,    fmt: v => `${v}%`,               group: 'theme' },
    { id: '#mlm-theme-stats-glow',        valId: '#mlm-theme-stats-glow-val',        key: 'themeStatsGlowStrength',   min: 0,    max: 100, step: 1,    fmt: v => `${v}%`,               group: 'theme' },
    { id: '#mlm-theme-stats-blur',        valId: '#mlm-theme-stats-blur-val',        key: 'themeStatsGlowBlur',       min: 0,    max: 15,  step: 1,    fmt: v => `${v}px`,              group: 'theme' },

    { id: '#mlm-theme-lastmes-beam',      valId: '#mlm-theme-lastmes-beam-val',      key: 'themeLastMesBeamStrength', min: 0,    max: 100, step: 1,    fmt: v => `${v}%`,               group: 'theme' },
    { id: '#mlm-theme-lastmes-glow',      valId: '#mlm-theme-lastmes-glow-val',      key: 'themeLastMesGlowStrength', min: 0,    max: 250, step: 5,    fmt: v => `${v}%`,               group: 'theme' },
    { id: '#mlm-theme-lastmes-speed',     valId: '#mlm-theme-lastmes-speed-val',     key: 'themeLastMesSpeed',        min: 0,    max: 8,   step: 0.5,  fmt: v => Number(v) === 0 ? '0s (OFF)' : `${Number(v).toFixed(1)}s`, group: 'theme' },
    { id: '#mlm-theme-lastmes-width',     valId: '#mlm-theme-lastmes-width-val',     key: 'themeLastMesBorderWidth',  min: 1,    max: 4,   step: 0.5,  fmt: v => `${v}px`,              group: 'theme' },
    { id: '#mlm-theme-lastmes-radius',    valId: '#mlm-theme-lastmes-radius-val',    key: 'themeLastMesRadius',       min: 0,    max: 24,  step: 1,    fmt: v => `${v}px`,              group: 'theme' },

    { id: '#mlm-theme-ts-strength',       valId: '#mlm-theme-ts-strength-val',       key: 'themeTsGlitchStrength',    min: 0,    max: 100, step: 1,    fmt: v => `${v}%`,               group: 'theme' },
    { id: '#mlm-theme-ts-offset',         valId: '#mlm-theme-ts-offset-val',         key: 'themeTsGlitchOffset',      min: 0,    max: 5,   step: 0.5,  fmt: v => `${Number(v).toFixed(1)}px`, group: 'theme' },
    { id: '#mlm-theme-ts-size',           valId: '#mlm-theme-ts-size-val',           key: 'themeTsFontSize',          min: 10,   max: 18,  step: 1,    fmt: v => `${v}px`,              group: 'theme' },

    { id: '#mlm-theme-hazard-height',     valId: '#mlm-theme-hazard-height-val',     key: 'themeHazardHeight',        min: 2,    max: 14,  step: 1,    fmt: v => `${v}px`,              group: 'theme' },
    { id: '#mlm-theme-hazard-stripe',     valId: '#mlm-theme-hazard-stripe-val',     key: 'themeHazardStripeWidth',   min: 6,    max: 28,  step: 1,    fmt: v => `${v}px`,              group: 'theme' },
    { id: '#mlm-theme-hazard-glow',       valId: '#mlm-theme-hazard-glow-val',       key: 'themeHazardGlowStrength',  min: 0,    max: 100, step: 1,    fmt: v => `${v}%`,               group: 'theme' },
    { id: '#mlm-theme-hazard-speed',      valId: '#mlm-theme-hazard-speed-val',      key: 'themeHazardSpeed',         min: 0,    max: 5,   step: 0.1,  fmt: v => Number(v) === 0 ? '0s (OFF)' : `${Number(v).toFixed(1)}s`, group: 'theme' },
];

const COLOR_FIELDS = [
    { id: '#mlm-theme-bg-color',          hexId: '#mlm-theme-bg-color-hex',          key: 'themeMesBgColor',          group: 'theme' },
    { id: '#mlm-theme-stats-id-color',    hexId: '#mlm-theme-stats-id-color-hex',    key: 'themeStatsIdColor',        group: 'theme' },
    { id: '#mlm-theme-stats-token-color', hexId: '#mlm-theme-stats-token-color-hex', key: 'themeStatsTokenColor',     group: 'theme' },
    { id: '#mlm-theme-stats-timer-color', hexId: '#mlm-theme-stats-timer-color-hex', key: 'themeStatsTimerColor',     group: 'theme' },
    { id: '#mlm-theme-stats-other-color', hexId: '#mlm-theme-stats-other-color-hex', key: 'themeStatsOtherColor',     group: 'theme' },
    { id: '#mlm-theme-lastmes-color',     hexId: '#mlm-theme-lastmes-color-hex',     key: 'themeLastMesColor',        group: 'theme' },
    { id: '#mlm-theme-ts-text-color',     hexId: '#mlm-theme-ts-text-color-hex',     key: 'themeTsTextColor',         group: 'theme' },
    { id: '#mlm-theme-ts-glitch-a',       hexId: '#mlm-theme-ts-glitch-a-hex',       key: 'themeTsGlitchColorA',      group: 'theme' },
    { id: '#mlm-theme-ts-glitch-b',       hexId: '#mlm-theme-ts-glitch-b-hex',       key: 'themeTsGlitchColorB',      group: 'theme' },
    { id: '#mlm-theme-hazard-c1',         hexId: '#mlm-theme-hazard-c1-hex',         key: 'themeHazardColor1',        group: 'theme' },
    { id: '#mlm-theme-hazard-c2',         hexId: '#mlm-theme-hazard-c2-hex',         key: 'themeHazardColor2',        group: 'theme' },
];

const CHECKBOX_BINDINGS = [
    ['#mlm-disable-wide',         'disableOnWideScreens'],
    ['#mlm-wrap',                 'enableTextWrap'],
    ['#mlm-relocate-meta',        'relocateMesMeta'],
    ['#mlm-ripple-enabled',       'rippleAvatarEnabled'],
    ['#mlm-ripple-original',      'rippleUseOriginalAvatar'],
    ['#mlm-ripple-feather',       'rippleFeatherEnabled'],
    ['#mlm-feather-bot-top',      'featherBotTop'],
    ['#mlm-feather-bot-bottom',   'featherBotBottom'],
    ['#mlm-feather-bot-left',     'featherBotLeft'],
    ['#mlm-feather-bot-right',    'featherBotRight'],
    ['#mlm-feather-user-top',     'featherUserTop'],
    ['#mlm-feather-user-bottom',  'featherUserBottom'],
    ['#mlm-feather-user-left',    'featherUserLeft'],
    ['#mlm-feather-user-right',   'featherUserRight'],
    ['#mlm-ripple-hide-user',     'rippleHideUserAvatar'],
    ['#mlm-avatarzoom-desktop',   'avatarZoomDesktop'],
    ['#mlm-avatarzoom-mobile',    'avatarZoomMobile'],
    ['#mlm-theme-typography',     'themeTypographyEnabled'],
    ['#mlm-theme-stats',          'themeStatsEnabled'],
    ['#mlm-theme-lastmes',        'themeLastMesEnabled'],
    ['#mlm-theme-timestamp',      'themeTimestampEnabled'],
    ['#mlm-theme-hazard',         'themeHazardEnabled'],
    ['#mlm-theme-hide-scrollbar', 'themeHideScrollbar'],
];

let _panelObserver = null;
let _callbacks = { onToggle: null, onDebugToggle: null, onSync: null };

function getHostContext() {
    return globalThis.SillyTavern?.getContext?.() ?? null;
}

export function clampNumber(value, min, max, fallback) {
    const num = Number(value);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, num));
}

export function normalizeHexColor(value, fallback) {
    if (typeof value !== 'string') return fallback;
    const trimmed = value.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toLowerCase();
    if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
        const r = trimmed[1];
        const g = trimmed[2];
        const b = trimmed[3];
        return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
    }
    return fallback;
}

export function getSettings() {
    const ctx = getHostContext();
    if (!ctx) return { ...DEFAULTS };

    ctx.extensionSettings ??= {};
    if (!ctx.extensionSettings[EXT_NAME] || typeof ctx.extensionSettings[EXT_NAME] !== 'object') {
        ctx.extensionSettings[EXT_NAME] = { ...DEFAULTS };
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
    if ((settings.schemaVersion ?? 1) < 5) {
        settings.schemaVersion = 5;
        dirty = true;
    }
    for (const [key, defaultVal] of Object.entries(DEFAULTS)) {
        if (settings[key] === undefined) {
            settings[key] = defaultVal;
            dirty = true;
        }
    }
    if (dirty) saveSettings();
    return settings;
}

export function saveSettings() {
    getHostContext()?.saveSettingsDebounced?.();
}

function renderCheckboxRow(id, labelKey, labelFallback, titleKey, titleFallback) {
    const titleAttr = titleKey
        ? ` data-i18n="[title]${titleKey}" title="${titleFallback}"`
        : '';
    return `
            <label class="checkbox_label flexGap5"${titleAttr}>
                <input type="checkbox" id="${id}">
                <span data-i18n="${labelKey}">${labelFallback}</span>
            </label>`;
}

function renderRangeRow(id, labelKey, labelFallback, min, max, step, valId, initVal) {
    return `
            <div class="mlm-range-row">
                <div class="mlm-range-header">
                    <span data-i18n="${labelKey}">${labelFallback}</span>
                    <span class="mlm-range-value" id="${valId}">${initVal}</span>
                </div>
                <input type="range" class="mlm-slider" id="${id}" min="${min}" max="${max}" step="${step}">
            </div>`;
}

function renderColorRow(id, labelKey, labelFallback, hexId, initHex) {
    return `
            <div class="mlm-color-row">
                <span data-i18n="${labelKey}">${labelFallback}</span>
                <div class="mlm-color-control">
                    <span class="mlm-color-hex" id="${hexId}">${initHex}</span>
                    <input type="color" class="mlm-color-input" id="${id}">
                </div>
            </div>`;
}

function renderDirectionGrid(prefix, titleKey, titleFallback) {
    return `
            <div class="mlm-feather-group">
                <div class="mlm-feather-label" data-i18n="${titleKey}">${titleFallback}</div>
                <div class="mlm-dir-grid">
                    <label class="mlm-dir-cell"><input type="checkbox" id="${prefix}-top"><span data-i18n="mlm.settings.dir_top">上</span></label>
                    <label class="mlm-dir-cell"><input type="checkbox" id="${prefix}-bottom"><span data-i18n="mlm.settings.dir_bottom">下</span></label>
                    <label class="mlm-dir-cell"><input type="checkbox" id="${prefix}-left"><span data-i18n="mlm.settings.dir_left">左</span></label>
                    <label class="mlm-dir-cell"><input type="checkbox" id="${prefix}-right"><span data-i18n="mlm.settings.dir_right">右</span></label>
                </div>
            </div>`;
}

function renderSubpanel(summaryKey, summaryFallback, bodyHtml) {
    return `
            <details class="mlm-subpanel">
                <summary class="mlm-subpanel-summary" data-i18n="${summaryKey}">${summaryFallback}</summary>
                <div class="mlm-subpanel-body">${bodyHtml}</div>
            </details>`;
}

function injectSettingsPanelHtml() {
    $('#mlm-settings').remove();

    const html = `
<div id="mlm-settings" class="extension_settings">
    <div class="inline-drawer">
        <div class="inline-drawer-toggle inline-drawer-header">
            <b data-i18n="mlm.settings.drawer_title">Mobilyze Lite · 头像渐隐</b>
            <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
        </div>
        <div class="inline-drawer-content">
            ${renderCheckboxRow('mlm-enabled', 'mlm.settings.label_enabled', '启用 Mobilyze Lite · 头像渐隐', 'mlm.settings.title_enabled', '启用或停用本扩展的全部功能')}
            ${renderCheckboxRow('mlm-disable-wide', 'mlm.settings.label_disable_wide', '桌面端自动禁用文字环绕', 'mlm.settings.title_disable_wide', '视口宽度大于等于 1000px 时自动停用移动端文字环绕布局')}
            ${renderCheckboxRow('mlm-wrap', 'mlm.settings.label_wrap', '启用头像旁文字环绕', 'mlm.settings.title_wrap', '让头像浮动，使消息正文紧邻并环绕到头像下方')}
            ${renderCheckboxRow('mlm-force-left', 'mlm.settings.label_force_left', '统一用户与角色格式（头像均居左）', 'mlm.settings.title_force_left', '统一用户与角色消息框格式，将用户头像也居左对齐')}
            ${renderCheckboxRow('mlm-relocate-meta', 'mlm.settings.label_relocate_meta', '将楼层/耗时/Token 移至操作栏下方均分', 'mlm.settings.title_relocate_meta', '将楼层号、耗时、Token 移到消息操作图标行下方均分排布')}
            ${renderRangeRow('mlm-text-padding-x', 'mlm.settings.label_text_padding_x', '正文左右对称边距', 0, 32, 1, 'mlm-text-padding-x-val', '12px')}

            <div class="mlm-section-title" data-i18n="mlm.settings.section_ripple">头像渐隐样式（2:3 贴边立绘）</div>
            ${renderCheckboxRow('mlm-ripple-enabled', 'mlm.settings.label_ripple_enabled', '启用头像渐隐样式（2:3 贴边立绘）', 'mlm.settings.title_ripple_enabled', '开启或关闭 2:3 贴边立绘与渐隐头像样式')}
            ${renderCheckboxRow('mlm-ripple-original', 'mlm.settings.label_ripple_original', '使用原图高清头像', 'mlm.settings.title_ripple_original', '优先加载原图（/characters/ 与 /User%20Avatars/），避免竖版放大糊图或裁剪')}
            ${renderCheckboxRow('mlm-ripple-feather', 'mlm.settings.label_ripple_feather', '启用边缘羽化渐隐', 'mlm.settings.title_ripple_feather', '控制边缘羽化渐隐效果总开关')}
            ${renderRangeRow('mlm-feather-strength', 'mlm.settings.label_feather_strength', '羽化强度', 0, 100, 1, 'mlm-feather-strength-val', '100%')}
            ${renderRangeRow('mlm-feather-range', 'mlm.settings.label_feather_range', '羽化范围', 5, 80, 1, 'mlm-feather-range-val', '35%')}
            ${renderDirectionGrid('mlm-feather-bot', 'mlm.settings.label_feather_bot_dirs', '角色头像羽化方向（你）')}
            ${renderDirectionGrid('mlm-feather-user', 'mlm.settings.label_feather_user_dirs', '用户头像羽化方向（我）')}
            ${renderCheckboxRow('mlm-ripple-hide-user', 'mlm.settings.label_ripple_hide_user', '隐藏用户消息头像', 'mlm.settings.title_ripple_hide_user', '隐藏聊天消息中的用户头像')}
            ${renderRangeRow('mlm-ripple-width', 'mlm.settings.label_ripple_width', '桌面端头像宽度', 80, 300, 5, 'mlm-ripple-width-val', '180px')}
            ${renderRangeRow('mlm-ripple-mobile-width', 'mlm.settings.label_ripple_mobile_width', '移动端头像宽度', 60, 200, 5, 'mlm-ripple-mobile-width-val', '100px')}
            ${renderRangeRow('mlm-ripple-ratio', 'mlm.settings.label_ripple_ratio', '头像高宽比例', 1.0, 2.0, 0.05, 'mlm-ripple-ratio-val', '1.50')}
            ${renderRangeRow('mlm-ripple-corner', 'mlm.settings.label_ripple_corner', '头像圆角', 0, 20, 1, 'mlm-ripple-corner-val', '10px')}

            <div class="mlm-reset-row">
                <button type="button" class="menu_button menu_button_icon" id="mlm-ripple-reset">
                    <i class="fa-solid fa-rotate-left"></i>
                    <span data-i18n="mlm.settings.btn_reset_ripple">恢复默认参数</span>
                </button>
            </div>

            <div class="mlm-section-title" data-i18n="mlm.settings.section_theme">聊天样式与美化（原样默认 · 可调参数）</div>

            ${renderCheckboxRow('mlm-theme-typography', 'mlm.settings.label_theme_typography', '启用消息底色与段距排版', 'mlm.settings.title_theme_typography', '消息底色半透明、1.62 行高与 1.35em 段距（原样默认）')}
            ${renderSubpanel('mlm.settings.subpanel_typography', '调整底色与排版参数', `
                ${renderColorRow('mlm-theme-bg-color', 'mlm.settings.label_theme_bg_color', '消息底色', 'mlm-theme-bg-color-hex', '#000000')}
                ${renderRangeRow('mlm-theme-bg-opacity', 'mlm.settings.label_theme_bg_opacity', '消息底色不透明度', 0, 60, 1, 'mlm-theme-bg-opacity-val', '10%')}
                ${renderRangeRow('mlm-theme-line-height', 'mlm.settings.label_theme_line_height', '正文行高', 1.2, 2.2, 0.02, 'mlm-theme-line-height-val', '1.62')}
                ${renderRangeRow('mlm-theme-para-spacing', 'mlm.settings.label_theme_para_spacing', '段落间距', 0, 2.5, 0.05, 'mlm-theme-para-spacing-val', '1.35em')}
            `)}

            ${renderCheckboxRow('mlm-theme-stats', 'mlm.settings.label_theme_stats', '启用四色发光统计数字', 'mlm.settings.title_theme_stats', '楼层/Token/耗时采用等宽字体与独立颜色外发光')}
            ${renderSubpanel('mlm.settings.subpanel_stats', '调整统计数字颜色与发光', `
                ${renderColorRow('mlm-theme-stats-id-color', 'mlm.settings.label_theme_stats_id_color', '楼层颜色', 'mlm-theme-stats-id-color-hex', '#00e5ff')}
                ${renderColorRow('mlm-theme-stats-token-color', 'mlm.settings.label_theme_stats_token_color', 'Token 颜色', 'mlm-theme-stats-token-color-hex', '#9d00ff')}
                ${renderColorRow('mlm-theme-stats-timer-color', 'mlm.settings.label_theme_stats_timer_color', '耗时颜色', 'mlm-theme-stats-timer-color-hex', '#ff003c')}
                ${renderColorRow('mlm-theme-stats-other-color', 'mlm.settings.label_theme_stats_other_color', '其余统计颜色', 'mlm-theme-stats-other-color-hex', '#ffaa00')}
                ${renderRangeRow('mlm-theme-stats-glow', 'mlm.settings.label_theme_stats_glow', '发光强度', 0, 100, 1, 'mlm-theme-stats-glow-val', '95%')}
                ${renderRangeRow('mlm-theme-stats-blur', 'mlm.settings.label_theme_stats_blur', '发光半径', 0, 15, 1, 'mlm-theme-stats-blur-val', '5px')}
                ${renderRangeRow('mlm-theme-stats-opacity', 'mlm.settings.label_theme_stats_opacity', '整体不透明度', 30, 100, 1, 'mlm-theme-stats-opacity-val', '85%')}
            `)}

            ${renderCheckboxRow('mlm-theme-lastmes', 'mlm.settings.label_theme_lastmes', '启用末条消息流光边框', 'mlm.settings.title_theme_lastmes', '仅作用于最后一条消息的流光边框与内外辉光')}
            ${renderSubpanel('mlm.settings.subpanel_lastmes', '调整末条流光灯带参数', `
                ${renderColorRow('mlm-theme-lastmes-color', 'mlm.settings.label_theme_lastmes_color', '灯带颜色', 'mlm-theme-lastmes-color-hex', '#ffffff')}
                ${renderRangeRow('mlm-theme-lastmes-beam', 'mlm.settings.label_theme_lastmes_beam', '灯带亮度', 0, 100, 1, 'mlm-theme-lastmes-beam-val', '95%')}
                ${renderRangeRow('mlm-theme-lastmes-glow', 'mlm.settings.label_theme_lastmes_glow', '外辉光强度', 0, 250, 5, 'mlm-theme-lastmes-glow-val', '100%')}
                ${renderRangeRow('mlm-theme-lastmes-speed', 'mlm.settings.label_theme_lastmes_speed', '扫光周期（0=静止）', 0, 8, 0.5, 'mlm-theme-lastmes-speed-val', '3.0s')}
                ${renderRangeRow('mlm-theme-lastmes-width', 'mlm.settings.label_theme_lastmes_width', '边框粗细', 1, 4, 0.5, 'mlm-theme-lastmes-width-val', '1px')}
                ${renderRangeRow('mlm-theme-lastmes-radius', 'mlm.settings.label_theme_lastmes_radius', '消息圆角', 0, 24, 1, 'mlm-theme-lastmes-radius-val', '10px')}
            `)}

            ${renderCheckboxRow('mlm-theme-timestamp', 'mlm.settings.label_theme_timestamp', '启用极光故障风时间戳', 'mlm.settings.title_theme_timestamp', '青紫双色偏移重影的时间戳效果')}
            ${renderSubpanel('mlm.settings.subpanel_timestamp', '调整时间戳颜色与重影', `
                ${renderColorRow('mlm-theme-ts-text-color', 'mlm.settings.label_theme_ts_text_color', '主体文字颜色', 'mlm-theme-ts-text-color-hex', '#ffffff')}
                ${renderColorRow('mlm-theme-ts-glitch-a', 'mlm.settings.label_theme_ts_glitch_a', '左上重影颜色', 'mlm-theme-ts-glitch-a-hex', '#00ffff')}
                ${renderColorRow('mlm-theme-ts-glitch-b', 'mlm.settings.label_theme_ts_glitch_b', '右下重影颜色', 'mlm-theme-ts-glitch-b-hex', '#ff00ff')}
                ${renderRangeRow('mlm-theme-ts-strength', 'mlm.settings.label_theme_ts_strength', '故障发光强度', 0, 100, 1, 'mlm-theme-ts-strength-val', '75%')}
                ${renderRangeRow('mlm-theme-ts-offset', 'mlm.settings.label_theme_ts_offset', '色差偏移量', 0, 5, 0.5, 'mlm-theme-ts-offset-val', '2.0px')}
                ${renderRangeRow('mlm-theme-ts-size', 'mlm.settings.label_theme_ts_size', '文字大小', 10, 18, 1, 'mlm-theme-ts-size-val', '12px')}
            `)}

            ${renderCheckboxRow('mlm-theme-hazard', 'mlm.settings.label_theme_hazard', '启用黄黑警戒分隔线', 'mlm.settings.title_theme_hazard', '在消息头部下方绘制滚动斜纹警戒线，自动贴合头像下方')}
            ${renderSubpanel('mlm.settings.subpanel_hazard', '调整警戒线配色与动态参数', `
                ${renderColorRow('mlm-theme-hazard-c1', 'mlm.settings.label_theme_hazard_c1', '亮色条纹', 'mlm-theme-hazard-c1-hex', '#ffd700')}
                ${renderColorRow('mlm-theme-hazard-c2', 'mlm.settings.label_theme_hazard_c2', '暗色条纹', 'mlm-theme-hazard-c2-hex', '#000000')}
                ${renderRangeRow('mlm-theme-hazard-height', 'mlm.settings.label_theme_hazard_height', '线条高度', 2, 14, 1, 'mlm-theme-hazard-height-val', '6px')}
                ${renderRangeRow('mlm-theme-hazard-stripe', 'mlm.settings.label_theme_hazard_stripe', '单条斜纹宽度', 6, 28, 1, 'mlm-theme-hazard-stripe-val', '14px')}
                ${renderRangeRow('mlm-theme-hazard-glow', 'mlm.settings.label_theme_hazard_glow', '发光强度', 0, 100, 1, 'mlm-theme-hazard-glow-val', '60%')}
                ${renderRangeRow('mlm-theme-hazard-speed', 'mlm.settings.label_theme_hazard_speed', '滚动周期（0=静止）', 0, 5, 0.1, 'mlm-theme-hazard-speed-val', '1.5s')}
            `)}

            ${renderCheckboxRow('mlm-theme-hide-scrollbar', 'mlm.settings.label_theme_hide_scrollbar', '隐藏聊天区滚动条', 'mlm.settings.title_theme_hide_scrollbar', '隐藏 #chat 滚动条，保留触摸与滚轮滚动')}

            <div class="mlm-reset-row">
                <button type="button" class="menu_button menu_button_icon" id="mlm-theme-reset">
                    <i class="fa-solid fa-rotate-left"></i>
                    <span data-i18n="mlm.settings.btn_reset_theme">恢复视觉样式默认</span>
                </button>
            </div>

            <div class="mlm-section-title" data-i18n="mlm.settings.section_zoom">头像点击放大与调试</div>
            ${renderCheckboxRow('mlm-avatarzoom-desktop', 'mlm.settings.label_avatarzoom_desktop', '头像点击放大（电脑版）', 'mlm.settings.title_avatarzoom_desktop', '桌面端点击头像打开可拖拽、滚轮缩放的大图浮层')}
            ${renderCheckboxRow('mlm-avatarzoom-mobile', 'mlm.settings.label_avatarzoom_mobile', '头像点击放大（手机版）', 'mlm.settings.title_avatarzoom_mobile', '手机端点击头像打开可拖拽、双指缩放的大图浮层')}
            ${renderCheckboxRow('mlm-debug', 'mlm.settings.label_debug', '启用调试日志', 'mlm.settings.title_debug', '在浏览器控制台输出详细调试日志')}
        </div>
    </div>
</div>`;
    $('#extensions_settings').append(html);
    log(MODULE, 'Settings panel injected');
}

export function removeSettingsPanel() {
    if (_panelObserver) {
        _panelObserver.disconnect();
        _panelObserver = null;
    }
    $('#mlm-settings').remove();
}

export function syncSettingsDrawerUI() {
    if (!document.getElementById('mlm-settings')) return;
    const settings = getSettings();

    $('#mlm-enabled').prop('checked', !!settings.enabled);
    $('#mlm-force-left').prop('checked', !!settings.forceUserAvatarLeft);
    $('#mlm-debug').prop('checked', !!settings.debugLogging);

    for (const [selector, key] of CHECKBOX_BINDINGS) {
        $(selector).prop('checked', !!settings[key]);
    }

    for (const field of RANGE_FIELDS) {
        const val = clampNumber(settings[field.key], field.min, field.max, DEFAULTS[field.key]);
        $(field.id).val(val);
        $(field.valId).text(field.fmt(val));
    }

    for (const field of COLOR_FIELDS) {
        const hex = normalizeHexColor(settings[field.key], DEFAULTS[field.key]);
        $(field.id).val(hex);
        $(field.hexId).text(hex);
    }
}

function bindSettingsPanelListeners() {
    const notifySync = () => {
        if (typeof _callbacks.onSync === 'function') _callbacks.onSync();
    };

    $('#mlm-enabled').on('change', function () {
        const settings = getSettings();
        settings.enabled = this.checked;
        saveSettings();
        if (typeof _callbacks.onToggle === 'function') _callbacks.onToggle(settings.enabled);
        notifySync();
    });

    $('#mlm-force-left').on('change', function () {
        const settings = getSettings();
        settings.forceUserAvatarLeft = this.checked;
        settings.featherUserLeft = !this.checked;
        settings.featherUserRight = this.checked;
        syncSettingsDrawerUI();
        saveSettings();
        notifySync();
    });

    for (const [selector, key] of CHECKBOX_BINDINGS) {
        $(selector).on('change', function () {
            const settings = getSettings();
            settings[key] = this.checked;
            saveSettings();
            notifySync();
        });
    }

    for (const field of RANGE_FIELDS) {
        $(field.id).on('input', function () {
            const settings = getSettings();
            const val = clampNumber(this.value, field.min, field.max, DEFAULTS[field.key]);
            settings[field.key] = val;
            $(field.valId).text(field.fmt(val));
            notifySync();
        }).on('change', saveSettings);
    }

    for (const field of COLOR_FIELDS) {
        $(field.id).on('input change', function () {
            const settings = getSettings();
            const hex = normalizeHexColor(this.value, DEFAULTS[field.key]);
            settings[field.key] = hex;
            $(field.hexId).text(hex);
            notifySync();
            saveSettings();
        });
    }

    $('#mlm-ripple-reset').on('click', () => {
        const settings = getSettings();
        for (const field of RANGE_FIELDS) {
            if (field.group === 'ripple') settings[field.key] = DEFAULTS[field.key];
        }
        settings.featherBotTop = DEFAULTS.featherBotTop;
        settings.featherBotBottom = DEFAULTS.featherBotBottom;
        settings.featherBotLeft = DEFAULTS.featherBotLeft;
        settings.featherBotRight = DEFAULTS.featherBotRight;
        settings.featherUserTop = DEFAULTS.featherUserTop;
        settings.featherUserBottom = DEFAULTS.featherUserBottom;
        settings.featherUserLeft = !settings.forceUserAvatarLeft;
        settings.featherUserRight = !!settings.forceUserAvatarLeft;
        syncSettingsDrawerUI();
        saveSettings();
        notifySync();
    });

    $('#mlm-theme-reset').on('click', () => {
        const settings = getSettings();
        for (const field of RANGE_FIELDS) {
            if (field.group === 'theme') settings[field.key] = DEFAULTS[field.key];
        }
        for (const field of COLOR_FIELDS) {
            if (field.group === 'theme') settings[field.key] = DEFAULTS[field.key];
        }
        settings.themeTypographyEnabled = DEFAULTS.themeTypographyEnabled;
        settings.themeStatsEnabled = DEFAULTS.themeStatsEnabled;
        settings.themeLastMesEnabled = DEFAULTS.themeLastMesEnabled;
        settings.themeTimestampEnabled = DEFAULTS.themeTimestampEnabled;
        settings.themeHazardEnabled = DEFAULTS.themeHazardEnabled;
        settings.themeHideScrollbar = DEFAULTS.themeHideScrollbar;
        syncSettingsDrawerUI();
        saveSettings();
        notifySync();
    });

    $('#mlm-debug').on('change', function () {
        const settings = getSettings();
        settings.debugLogging = this.checked;
        saveSettings();
        if (typeof _callbacks.onDebugToggle === 'function') _callbacks.onDebugToggle(settings.debugLogging);
    });
}

export function ensureSettingsPanel() {
    if (document.getElementById('mlm-settings')) {
        syncSettingsDrawerUI();
        return true;
    }
    const container = document.getElementById('extensions_settings');
    if (!container) return false;

    injectSettingsPanelHtml();
    bindSettingsPanelListeners();
    syncSettingsDrawerUI();
    return true;
}

export async function initSettings(onToggle, onDebugToggle, onSync) {
    _callbacks = { onToggle, onDebugToggle, onSync };

    const settings = getSettings();
    for (const field of RANGE_FIELDS) {
        settings[field.key] = clampNumber(settings[field.key], field.min, field.max, DEFAULTS[field.key]);
    }
    for (const field of COLOR_FIELDS) {
        settings[field.key] = normalizeHexColor(settings[field.key], DEFAULTS[field.key]);
    }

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
