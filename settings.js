/**
 * @file mobilyze-lite-moonlit/settings.js
 * @description Isolated configuration state (schema v7) and modular settings drawer under
 *              extensionSettings.mobilyze_moonlit. Every visual module (Header Card, Hazard Bar,
 *              Character/User Name, Timestamp, Action Icons, 3/4-Cell Stats, Custom Model Badge,
 *              Morphing Diamond & Typing Indicator, Message Body) supports Color, Size, Glow, & Font.
 */

'use strict';

import { log } from './logger.js';
import { BUILTIN_FONTS, getCustomFonts, importLocalFontFiles, removeCustomFont } from './font-manager.js';
import {
    BUILTIN_MODEL_ICONS,
    DEFAULT_MODEL_PRESETS,
    getCustomModelIcons,
    importCustomModelIconFiles,
    removeCustomModelIcon,
    resolveModelIconSpec,
} from './model-badge.js';

const MODULE   = 'settings';
const EXT_NAME = 'mobilyze_moonlit';

export const DEFAULTS = Object.freeze({
    schemaVersion:             7,
    enabled:                   true,
    debugLogging:              false,
    enableTextWrap:            true,
    disableOnWideScreens:      false,
    avatarZoomDesktop:         true,
    avatarZoomMobile:          true,

    // Portrait & 8-way Feathering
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
    textPaddingX:              12,
    rippleAvatarCorner:        10,
    rippleAvatarWidth:         180,
    rippleAvatarMobileWidth:   100,
    rippleAvatarRatio:         1.5,

    // Module 1: Header Card & Hazard Bar
    relocateMesMeta:           true,
    headerCardEnabled:         true,
    headerHoverEnabled:        true,
    cardLeftColor:             '#00ff7d',
    cardRightColor:            '#be5aff',
    cardBgColor:               '#080b14',
    cardBgAlpha:               46,
    cardBorderWidth:           2,
    cardRadius:                3,
    cardBlur:                  5,
    cardGlowSize:              10,
    hazardBarEnabled:          true,
    hazardColor1:              '#ffd700',
    hazardColor2:              '#000000',
    hazardHeight:              6,
    hazardGlowSize:            10,

    // Module 2: Character / User Name
    fontName:                  '',
    nameFontSize:              0,       // 0 = auto theme default
    nameColor:                 '#ffffff',
    nameGlowColor:             '#c3e1ff',
    nameGlowSize:              7,

    // Module 3: Timestamp (Aurora Glitch)
    fontTimestamp:             '',
    tsFontSize:                20,
    tsColor:                   '#ffffff',
    tsGlowLeftColor:           '#00ffff',
    tsGlowRightColor:          '#ff00ff',
    tsGlowSize:                1.5,
    tsGlitchOffset:            2,

    // Module 4: Action Icons Row
    actionsStyleEnabled:       false,
    actionsSize:               13,
    actionsColor:              '#94a3b8',
    actionsHoverColor:         '#ffffff',
    actionsGlowColor:          '#a5f3fc',
    actionsGlowSize:           5,

    // Module 5: Bottom Stats (#ID / Timer / Token)
    fontMeta:                  '',
    metaSize3Col:              20,
    metaSize4Col:              13.5,
    metaGlowSize:              5,
    metaIdColor:               '#00e5ff',
    metaIdGlowColor:           '#00e5ff',
    metaTimerColor:            '#ff003c',
    metaTimerGlowColor:        '#ff003c',
    metaTokenColor:            '#62ff00',
    metaTokenGlowColor:        '#9d00ff',

    // Module 6: 4th-Cell Custom Model Badge
    modelBadgeEnabled:         true,
    hideNativeQuestionIcon:    true,
    modelCustomName:           'Gemini 4 Carbon',
    modelIconId:               'builtin:gemini-4color',
    modelBadgeDisplay:         'icon_and_name',
    modelGridMode:             'smart',
    modelPreferNativeExtra:    false,
    modelPresets:              DEFAULT_MODEL_PRESETS,
    fontModel:                 '',
    modelIconSize:             15,
    modelFontSize:             11,
    modelTextColor:            '#f1f5f9',
    modelGlowColor:            '#b978ff',
    modelGlowSize:             4,

    // Module 7: Scheme B Morphing Diamond & Typing Indicator
    liveMetaMotionEnabled:     true,
    enhanceTypingIndicator:    true,
    fontTyping:                '',
    diamondSize:               12,
    typingFontSize:            15,
    diamondColor:              '#e2e8f0',
    diamondGlowColor:          '#00ff91',
    diamondGlowSize:           10,
    scanColor1:                '#00ff87',
    scanColor2:                '#be5aff',

    // Module 8: Message Body Optional Global Override
    fontBody:                  '',
    bodyStyleEnabled:          false,
    bodyFontSize:              16,
    bodyColor:                 '#fafffc',
    bodyGlowColor:             '#a5f3fc',
    bodyGlowSize:              0,
});

let _panelObserver = null;
let _callbacks = { onToggle: null, onDebugToggle: null, onSync: null };

function getHostContext() {
    return globalThis.SillyTavern?.getContext?.() ?? null;
}

export function getSettings() {
    const ctx = getHostContext();
    if (!ctx) {
        return {
            ...DEFAULTS,
            modelPresets: DEFAULT_MODEL_PRESETS.map(p => ({ ...p })),
        };
    }

    ctx.extensionSettings ??= {};
    if (!ctx.extensionSettings[EXT_NAME] || typeof ctx.extensionSettings[EXT_NAME] !== 'object') {
        ctx.extensionSettings[EXT_NAME] = {
            ...DEFAULTS,
            modelPresets: DEFAULT_MODEL_PRESETS.map(p => ({ ...p })),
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
    if ((settings.schemaVersion ?? 1) < 7) {
        if ('prevNativeAvatarStyle' in settings) {
            delete settings.prevNativeAvatarStyle;
        }
        settings.schemaVersion = 7;
        dirty = true;
    }

    for (const [key, defaultVal] of Object.entries(DEFAULTS)) {
        if (settings[key] === undefined) {
            settings[key] = Array.isArray(defaultVal)
                ? defaultVal.map(item => ({ ...item }))
                : defaultVal;
        }
    }
    if (!Array.isArray(settings.modelPresets)) {
        settings.modelPresets = DEFAULT_MODEL_PRESETS.map(p => ({ ...p }));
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

function buildFontOptionsHtml() {
    const custom = getCustomFonts();
    const groups = [
        { key: 'default', title: '默认' },
        { key: 'custom',  title: '本地导入字库' },
        { key: 'bundled', title: '插件内置离线字库 (13款)' },
        { key: 'webfont', title: '在线中文字库（按需加载）' },
        { key: 'system',  title: '系统通用字体栈' },
    ];

    const parts = [];
    for (const g of groups) {
        if (g.key === 'default') {
            const def = BUILTIN_FONTS.find(x => x.group === 'default');
            if (def) parts.push(`<option value="">${def.label}</option>`);
            continue;
        }
        if (g.key === 'custom') {
            if (!custom.length) continue;
            const opts = custom.map(c => `<option value="${c.id}">[自导入] ${c.name}</option>`).join('');
            parts.push(`<optgroup label="${g.title}">${opts}</optgroup>`);
            continue;
        }
        const list = BUILTIN_FONTS.filter(x => x.group === g.key);
        if (!list.length) continue;
        const opts = list.map(f => `<option value="${f.value}">${f.label}</option>`).join('');
        parts.push(`<optgroup label="${g.title}">${opts}</optgroup>`);
    }
    return parts.join('');
}

function buildModelIconOptionsHtml() {
    const custom = getCustomModelIcons();
    const parts = [];
    if (custom.length) {
        const cOpts = custom.map(c => `<option value="${c.id}">[自上传] ${c.name}</option>`).join('');
        parts.push(`<optgroup label="本地上传图标 (SVG / PNG / GIF / WebP)">${cOpts}</optgroup>`);
    }
    const bOpts = BUILTIN_MODEL_ICONS.map(b => `<option value="${b.id}">${b.label}</option>`).join('');
    parts.push(`<optgroup label="内置模型图标">${bOpts}</optgroup>`);
    return parts.join('');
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
                <select class="mlm-font-select" id="${selectId}"></select>
            </div>`;
}

function injectSettingsPanelHtml() {
    $('#mlm-settings').remove();

    const html = `
<div id="mlm-settings" class="extension_settings">
    <div class="inline-drawer">
        <div class="inline-drawer-toggle inline-drawer-header">
            <b data-i18n="mlm.settings.drawer_title">Mobilyze Lite · 头像渐隐与模块化视觉中心</b>
            <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
        </div>
        <div class="inline-drawer-content">
            <label class="checkbox_label flexGap5">
                <input type="checkbox" id="mlm-enabled">
                <span>启用 Mobilyze Lite · 头像渐隐</span>
            </label>
            <label class="checkbox_label flexGap5">
                <input type="checkbox" id="mlm-disable-wide">
                <span>桌面端自动禁用文字环绕</span>
            </label>
            <label class="checkbox_label flexGap5">
                <input type="checkbox" id="mlm-wrap">
                <span>启用头像旁文字环绕</span>
            </label>
            <label class="checkbox_label flexGap5">
                <input type="checkbox" id="mlm-force-left">
                <span>统一用户与角色格式（头像均居左）</span>
            </label>
            <label class="checkbox_label flexGap5">
                <input type="checkbox" id="mlm-relocate-meta">
                <span>将楼层/耗时/Token 移至操作栏下方排布</span>
            </label>

            ${renderSlider('mlm-text-padding-x', '正文左右对称边距', 0, 32, 1, 'px')}

            <div class="mlm-section-title">全模块精调中心（调色 · 大小 · 发光 · 字体）</div>

            <!-- 模块 1：头部卡片框与警戒条 -->
            <details class="mlm-mod-card">
                <summary>① 头部毛玻璃卡片框 &amp; 底部警戒条</summary>
                <div class="mlm-mod-body">
                    <label class="checkbox_label"><input type="checkbox" id="mlm-header-card-enabled"><span>启用头部毛玻璃卡片与横竖细分割线（与左立绘平齐）</span></label>
                    <label class="checkbox_label"><input type="checkbox" id="mlm-header-hover-enabled"><span>启用卡片与单元格悬停/点按流光交互</span></label>
                    <div class="mlm-color-grid">
                        ${renderColorCell('mlm-card-left-color', '左边缘发光色')}
                        ${renderColorCell('mlm-card-right-color', '右边缘发光色')}
                        ${renderColorCell('mlm-card-bg-color', '卡片毛玻璃底色')}
                        ${renderColorCell('mlm-hazard-color-1', '警戒条主色')}
                    </div>
                    ${renderSlider('mlm-card-bg-alpha', '卡片背景不透明度', 0, 95, 1, '%')}
                    ${renderSlider('mlm-card-blur', '卡片毛玻璃模糊度', 0, 20, 1, 'px')}
                    ${renderSlider('mlm-card-border-w', '左右发光边线粗细', 1, 6, 0.5, 'px')}
                    ${renderSlider('mlm-card-radius', '卡片圆角大小', 0, 16, 1, 'px')}
                    ${renderSlider('mlm-card-glow-size', '卡片边缘发光半径', 0, 28, 1, 'px')}
                    <label class="checkbox_label"><input type="checkbox" id="mlm-hazard-bar-enabled"><span>启用全宽滚动警戒条</span></label>
                    <div class="mlm-color-grid">
                        ${renderColorCell('mlm-hazard-color-2', '警戒条间隔色')}
                    </div>
                    ${renderSlider('mlm-hazard-height', '警戒条粗细高度', 2, 14, 1, 'px')}
                    ${renderSlider('mlm-hazard-glow-size', '警戒条发光半径', 0, 24, 1, 'px')}
                </div>
            </details>

            <!-- 模块 2：角色/用户名字 & 发送时间戳 -->
            <details class="mlm-mod-card">
                <summary>② 角色/用户名字 &amp; 极光故障时间戳</summary>
                <div class="mlm-mod-body">
                    ${renderFontRow('mlm-font-name', '名字字体')}
                    <div class="mlm-color-grid">
                        ${renderColorCell('mlm-name-color', '名字文字颜色')}
                        ${renderColorCell('mlm-name-glow-color', '名字发光颜色')}
                    </div>
                    ${renderSlider('mlm-name-font-size', '名字字号 (0=默认)', 0, 30, 1, 'px')}
                    ${renderSlider('mlm-name-glow-size', '名字发光半径', 0, 24, 1, 'px')}

                    <div class="mlm-section-title" style="margin:4px 0 2px;">发送时间戳（双色错位故障光）</div>
                    ${renderFontRow('mlm-font-timestamp', '时间戳字体')}
                    <div class="mlm-color-grid">
                        ${renderColorCell('mlm-ts-color', '时间戳文字主色')}
                        ${renderColorCell('mlm-ts-glow-left', '左侧错位故障色')}
                        ${renderColorCell('mlm-ts-glow-right', '右侧错位故障色')}
                    </div>
                    ${renderSlider('mlm-ts-font-size', '时间戳字号大小', 10, 28, 0.5, 'px')}
                    ${renderSlider('mlm-ts-offset', '双色故障错位距离', 0, 6, 0.5, 'px')}
                    ${renderSlider('mlm-ts-glow-size', '时间戳发光半径', 0, 12, 0.5, 'px')}
                </div>
            </details>

            <!-- 模块 3：操作图标栏 & 底部统计三格 -->
            <details class="mlm-mod-card">
                <summary>③ 操作图标栏 &amp; 底部统计三格 (#楼层/耗时/Token)</summary>
                <div class="mlm-mod-body">
                    ${renderFontRow('mlm-font-meta', '统计数字字体')}
                    <div class="mlm-color-grid">
                        ${renderColorCell('mlm-meta-id-color', '#楼层文字色')}
                        ${renderColorCell('mlm-meta-id-glow', '#楼层发光色')}
                        ${renderColorCell('mlm-meta-timer-color', '耗时文字色')}
                        ${renderColorCell('mlm-meta-timer-glow', '耗时发光色')}
                        ${renderColorCell('mlm-meta-token-color', 'Token文字色')}
                        ${renderColorCell('mlm-meta-token-glow', 'Token发光色')}
                    </div>
                    ${renderSlider('mlm-meta-size-3col', '三等分时数字字号', 10, 26, 0.5, 'px')}
                    ${renderSlider('mlm-meta-size-4col', '四宫格时数字字号', 9, 22, 0.5, 'px')}
                    ${renderSlider('mlm-meta-glow-size', '统计数字发光半径', 0, 20, 0.5, 'px')}

                    <div class="mlm-section-title" style="margin:4px 0 2px;">操作图标行</div>
                    <label class="checkbox_label"><input type="checkbox" id="mlm-actions-style-enabled"><span>自定义操作栏常态字号与颜色</span></label>
                    <div class="mlm-color-grid">
                        ${renderColorCell('mlm-actions-color', '图标常态色')}
                        ${renderColorCell('mlm-actions-hover-color', '悬停高亮色')}
                        ${renderColorCell('mlm-actions-glow-color', '悬停发光色')}
                    </div>
                    ${renderSlider('mlm-actions-size', '操作图标大小', 10, 22, 0.5, 'px')}
                    ${renderSlider('mlm-actions-glow-size', '图标悬停发光半径', 0, 18, 0.5, 'px')}
                </div>
            </details>

            <!-- 模块 4：第四格自定义模型徽章 -->
            <details class="mlm-mod-card" open>
                <summary>④ 第四格自定义模型徽章（SVG/GIF 上传 · 关闭即三等分）</summary>
                <div class="mlm-mod-body">
                    <label class="checkbox_label">
                        <input type="checkbox" id="mlm-model-badge-enabled">
                        <span>启用第四格自定义模型徽章（取消勾选立即恢复三等分）</span>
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
                        <div class="mlm-font-chips" id="mlm-custom-icon-chips" style="margin:0;"></div>

                        <div class="mlm-font-row" style="margin:2px 0;">
                            <span class="mlm-font-label">展示样式</span>
                            <select class="mlm-font-select" id="mlm-model-badge-display">
                                <option value="icon_and_name">图标 + 模型名称</option>
                                <option value="icon_only">仅显示图标（极简四等分）</option>
                                <option value="name_only">仅显示模型名称</option>
                            </select>
                        </div>

                        <div class="mlm-font-row" style="margin:2px 0;">
                            <span class="mlm-font-label">四格列宽</span>
                            <select class="mlm-font-select" id="mlm-model-grid-mode">
                                <option value="smart">智能自适应比例（防长名挤爆）</option>
                                <option value="equal">严格四等分 (1:1:1:1)</option>
                            </select>
                        </div>

                        ${renderFontRow('mlm-font-model', '模型名称字体')}
                        <div class="mlm-color-grid">
                            ${renderColorCell('mlm-model-text-color', '模型文字色')}
                            ${renderColorCell('mlm-model-glow-color', '徽章发光色')}
                        </div>
                        ${renderSlider('mlm-model-icon-size', '模型图标尺寸', 10, 28, 1, 'px')}
                        ${renderSlider('mlm-model-font-size', '模型名称字号', 8, 20, 0.5, 'px')}
                        ${renderSlider('mlm-model-glow-size', '徽章发光半径', 0, 18, 0.5, 'px')}
                    </div>
                </div>
            </details>

            <!-- 模块 5：生成期菱形动效与输入提示器 -->
            <details class="mlm-mod-card">
                <summary>⑤ 思考旋转菱形 (方案 B) &amp; 输入提示器</summary>
                <div class="mlm-mod-body">
                    <label class="checkbox_label"><input type="checkbox" id="mlm-live-meta-motion"><span>启用思考/输出期旋转变形菱形与扫描游标</span></label>
                    <label class="checkbox_label"><input type="checkbox" id="mlm-typing-diamond-enabled"><span>美化输入提示器（去框去三点，替换为旋转菱形）</span></label>
                    ${renderFontRow('mlm-font-typing', '输入提示器字体')}
                    <div class="mlm-color-grid">
                        ${renderColorCell('mlm-diamond-color', '菱形与提示字色')}
                        ${renderColorCell('mlm-diamond-glow-color', '菱形脉动发光色')}
                        ${renderColorCell('mlm-scan-color-1', '扫描游标左色')}
                        ${renderColorCell('mlm-scan-color-2', '扫描游标右色')}
                    </div>
                    ${renderSlider('mlm-diamond-size', '旋转几何菱形大小', 7, 22, 1, 'px')}
                    ${renderSlider('mlm-typing-font-size', '输入提示器字号', 11, 24, 0.5, 'px')}
                    ${renderSlider('mlm-diamond-glow-size', '菱形脉动发光半径', 0, 22, 1, 'px')}
                </div>
            </details>

            <!-- 模块 6：消息正文与本地字库导入 -->
            <details class="mlm-mod-card">
                <summary>⑥ 消息正文样式 &amp; 本地字体文件导入</summary>
                <div class="mlm-mod-body">
                    ${renderFontRow('mlm-font-body', '消息正文字体')}
                    <label class="checkbox_label"><input type="checkbox" id="mlm-body-style-enabled"><span>强制覆写正文全局字号、颜色与发光</span></label>
                    <div class="mlm-color-grid">
                        ${renderColorCell('mlm-body-color', '正文文字颜色')}
                        ${renderColorCell('mlm-body-glow-color', '正文微光颜色')}
                    </div>
                    ${renderSlider('mlm-body-font-size', '正文字号大小', 12, 24, 0.5, 'px')}
                    ${renderSlider('mlm-body-glow-size', '正文发光半径', 0, 14, 0.5, 'px')}

                    <div class="mlm-reset-row" style="justify-content:space-between;align-items:center;margin-top:4px;">
                        <input type="file" id="mlm-font-file-input" accept=".ttf,.otf,.woff,.woff2" multiple style="display:none;">
                        <button type="button" class="menu_button menu_button_icon" id="mlm-font-import-btn">
                            <i class="fa-solid fa-file-import"></i>
                            <span>导入本地字体 (.ttf/.otf/.woff2)</span>
                        </button>
                    </div>
                    <div class="mlm-font-chips" id="mlm-custom-font-chips"></div>
                </div>
            </details>

            <div class="mlm-section-title">头像渐隐样式（2:3 贴边立绘）</div>

            <label class="checkbox_label flexGap5"><input type="checkbox" id="mlm-ripple-enabled"><span>启用头像渐隐样式（2:3 贴边立绘）</span></label>
            <label class="checkbox_label flexGap5"><input type="checkbox" id="mlm-ripple-original"><span>使用原图高清头像</span></label>
            <label class="checkbox_label flexGap5"><input type="checkbox" id="mlm-ripple-feather"><span>启用边缘羽化渐隐</span></label>

            ${renderSlider('mlm-feather-strength', '羽化强度', 0, 100, 1, '%')}
            ${renderSlider('mlm-feather-range', '羽化范围', 5, 80, 1, '%')}

            ${renderDirectionGrid('mlm-feather-bot', 'mlm.settings.label_feather_bot_dirs', '角色头像羽化方向（你）')}
            ${renderDirectionGrid('mlm-feather-user', 'mlm.settings.label_feather_user_dirs', '用户头像羽化方向（我）')}

            <label class="checkbox_label flexGap5"><input type="checkbox" id="mlm-ripple-hide-user"><span>隐藏用户消息头像</span></label>

            ${renderSlider('mlm-ripple-width', '桌面端头像宽度', 80, 300, 5, 'px')}
            ${renderSlider('mlm-ripple-mobile-width', '移动端头像宽度', 60, 200, 5, 'px')}
            ${renderSlider('mlm-ripple-ratio', '头像高宽比例', 1.0, 2.0, 0.05, '')}
            ${renderSlider('mlm-ripple-corner', '头像圆角', 0, 20, 1, 'px')}

            <div class="mlm-reset-row">
                <button type="button" class="menu_button menu_button_icon" id="mlm-ripple-reset">
                    <i class="fa-solid fa-rotate-left"></i>
                    <span>恢复全部视觉与布局默认参数</span>
                </button>
            </div>

            <div class="mlm-section-title">头像点击放大与调试</div>
            <label class="checkbox_label flexGap5"><input type="checkbox" id="mlm-avatarzoom-desktop"><span>头像点击放大（电脑版）</span></label>
            <label class="checkbox_label flexGap5"><input type="checkbox" id="mlm-avatarzoom-mobile"><span>头像点击放大（手机版）</span></label>
            <label class="checkbox_label flexGap5"><input type="checkbox" id="mlm-debug"><span>启用调试日志</span></label>
        </div>
    </div>
</div>`;
    $('#extensions_settings').append(html);
    log(MODULE, 'Modular settings panel v7 injected');
}

export function removeSettingsPanel() {
    if (_panelObserver) {
        _panelObserver.disconnect();
        _panelObserver = null;
    }
    $('#mlm-settings').remove();
}

const BOOL_BINDINGS = [
    ['#mlm-disable-wide',           'disableOnWideScreens'],
    ['#mlm-wrap',                   'enableTextWrap'],
    ['#mlm-relocate-meta',          'relocateMesMeta'],
    ['#mlm-header-card-enabled',    'headerCardEnabled'],
    ['#mlm-header-hover-enabled',   'headerHoverEnabled'],
    ['#mlm-hazard-bar-enabled',     'hazardBarEnabled'],
    ['#mlm-actions-style-enabled',  'actionsStyleEnabled'],
    ['#mlm-live-meta-motion',       'liveMetaMotionEnabled'],
    ['#mlm-typing-diamond-enabled', 'enhanceTypingIndicator'],
    ['#mlm-hide-native-q',          'hideNativeQuestionIcon'],
    ['#mlm-body-style-enabled',     'bodyStyleEnabled'],
    ['#mlm-ripple-enabled',         'rippleAvatarEnabled'],
    ['#mlm-ripple-original',        'rippleUseOriginalAvatar'],
    ['#mlm-ripple-feather',         'rippleFeatherEnabled'],
    ['#mlm-ripple-hide-user',       'rippleHideUserAvatar'],
    ['#mlm-avatarzoom-desktop',     'avatarZoomDesktop'],
    ['#mlm-avatarzoom-mobile',      'avatarZoomMobile'],
    ['#mlm-feather-bot-top',        'featherBotTop'],
    ['#mlm-feather-bot-bottom',     'featherBotBottom'],
    ['#mlm-feather-bot-left',       'featherBotLeft'],
    ['#mlm-feather-bot-right',      'featherBotRight'],
    ['#mlm-feather-user-top',       'featherUserTop'],
    ['#mlm-feather-user-bottom',    'featherUserBottom'],
    ['#mlm-feather-user-left',      'featherUserLeft'],
    ['#mlm-feather-user-right',     'featherUserRight'],
];

const RANGE_BINDINGS = [
    ['#mlm-text-padding-x',      'textPaddingX',            0,   32,   'px', 0],
    ['#mlm-card-bg-alpha',       'cardBgAlpha',             0,   95,   '%',  0],
    ['#mlm-card-blur',           'cardBlur',                0,   20,   'px', 0],
    ['#mlm-card-border-w',       'cardBorderWidth',         1,   6,    'px', 1],
    ['#mlm-card-radius',         'cardRadius',              0,   16,   'px', 0],
    ['#mlm-card-glow-size',      'cardGlowSize',            0,   28,   'px', 0],
    ['#mlm-hazard-height',       'hazardHeight',            2,   14,   'px', 0],
    ['#mlm-hazard-glow-size',    'hazardGlowSize',          0,   24,   'px', 0],
    ['#mlm-name-font-size',      'nameFontSize',            0,   30,   'px', 0],
    ['#mlm-name-glow-size',      'nameGlowSize',            0,   24,   'px', 0],
    ['#mlm-ts-font-size',        'tsFontSize',              10,  28,   'px', 1],
    ['#mlm-ts-offset',           'tsGlitchOffset',          0,   6,    'px', 1],
    ['#mlm-ts-glow-size',        'tsGlowSize',              0,   12,   'px', 1],
    ['#mlm-meta-size-3col',      'metaSize3Col',            10,  26,   'px', 1],
    ['#mlm-meta-size-4col',      'metaSize4Col',            9,   22,   'px', 1],
    ['#mlm-meta-glow-size',      'metaGlowSize',            0,   20,   'px', 1],
    ['#mlm-actions-size',        'actionsSize',             10,  22,   'px', 1],
    ['#mlm-actions-glow-size',   'actionsGlowSize',         0,   18,   'px', 1],
    ['#mlm-model-icon-size',     'modelIconSize',           10,  28,   'px', 0],
    ['#mlm-model-font-size',     'modelFontSize',           8,   20,   'px', 1],
    ['#mlm-model-glow-size',     'modelGlowSize',           0,   18,   'px', 1],
    ['#mlm-diamond-size',        'diamondSize',             7,   22,   'px', 0],
    ['#mlm-typing-font-size',    'typingFontSize',          11,  24,   'px', 1],
    ['#mlm-diamond-glow-size',   'diamondGlowSize',         0,   22,   'px', 0],
    ['#mlm-body-font-size',      'bodyFontSize',            12,  24,   'px', 1],
    ['#mlm-body-glow-size',      'bodyGlowSize',            0,   14,   'px', 1],
    ['#mlm-feather-strength',    'rippleFeatherStrength',   0,   100,  '%',  0],
    ['#mlm-feather-range',       'rippleFeatherRange',      5,   80,   '%',  0],
    ['#mlm-ripple-width',        'rippleAvatarWidth',       80,  300,  'px', 0],
    ['#mlm-ripple-mobile-width', 'rippleAvatarMobileWidth', 60,  200,  'px', 0],
    ['#mlm-ripple-ratio',        'rippleAvatarRatio',       1.0, 2.0,  '',   2],
    ['#mlm-ripple-corner',       'rippleAvatarCorner',      0,   20,   'px', 0],
];

const COLOR_BINDINGS = [
    ['#mlm-card-left-color',     'cardLeftColor'],
    ['#mlm-card-right-color',    'cardRightColor'],
    ['#mlm-card-bg-color',       'cardBgColor'],
    ['#mlm-hazard-color-1',      'hazardColor1'],
    ['#mlm-hazard-color-2',      'hazardColor2'],
    ['#mlm-name-color',          'nameColor'],
    ['#mlm-name-glow-color',     'nameGlowColor'],
    ['#mlm-ts-color',            'tsColor'],
    ['#mlm-ts-glow-left',        'tsGlowLeftColor'],
    ['#mlm-ts-glow-right',       'tsGlowRightColor'],
    ['#mlm-meta-id-color',       'metaIdColor'],
    ['#mlm-meta-id-glow',        'metaIdGlowColor'],
    ['#mlm-meta-timer-color',    'metaTimerColor'],
    ['#mlm-meta-timer-glow',     'metaTimerGlowColor'],
    ['#mlm-meta-token-color',    'metaTokenColor'],
    ['#mlm-meta-token-glow',     'metaTokenGlowColor'],
    ['#mlm-actions-color',       'actionsColor'],
    ['#mlm-actions-hover-color', 'actionsHoverColor'],
    ['#mlm-actions-glow-color',  'actionsGlowColor'],
    ['#mlm-model-text-color',    'modelTextColor'],
    ['#mlm-model-glow-color',    'modelGlowColor'],
    ['#mlm-diamond-color',       'diamondColor'],
    ['#mlm-diamond-glow-color',  'diamondGlowColor'],
    ['#mlm-scan-color-1',        'scanColor1'],
    ['#mlm-scan-color-2',        'scanColor2'],
    ['#mlm-body-color',          'bodyColor'],
    ['#mlm-body-glow-color',     'bodyGlowColor'],
];

const FONT_BINDINGS = [
    ['#mlm-font-name',      'fontName'],
    ['#mlm-font-timestamp', 'fontTimestamp'],
    ['#mlm-font-meta',      'fontMeta'],
    ['#mlm-font-model',     'fontModel'],
    ['#mlm-font-typing',    'fontTyping'],
    ['#mlm-font-body',      'fontBody'],
];

function formatRangeVal(num, unit, decimals) {
    if (num === 0 && unit === 'px' && decimals === 0) return '0' + unit;
    const str = decimals > 0 ? Number(num).toFixed(decimals).replace(/\.0$/, '') : String(Math.round(num));
    return str + unit;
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
        iconSelect.innerHTML = buildModelIconOptionsHtml();
        const desiredIcon = settings.modelIconId || 'builtin:gemini-4color';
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
        const customIcons = getCustomModelIcons();
        for (const ico of customIcons) {
            const chip = document.createElement('span');
            chip.className = 'mlm-font-chip';
            chip.innerHTML = `<img src="${ico.dataUrl}" alt="" style="width:13px;height:13px;object-fit:contain;"><span></span><button type="button" title="移除图标">✕</button>`;
            chip.querySelector('span').textContent = ico.name;
            chip.querySelector('button').addEventListener('click', async () => {
                await removeCustomModelIcon(ico.id);
                const s = getSettings();
                if (s.modelIconId === ico.id) s.modelIconId = 'builtin:gemini-4color';
                saveSettings();
                syncSettingsDrawerUI();
                if (typeof _callbacks.onSync === 'function') _callbacks.onSync();
            });
            iconChips.appendChild(chip);
        }
    }
}

function refreshFontSelectsAndChips(settings) {
    const optionsHtml = buildFontOptionsHtml();
    for (const [selector, key] of FONT_BINDINGS) {
        const el = document.querySelector(selector);
        if (!el) continue;
        el.innerHTML = optionsHtml;
        el.value = settings[key] || '';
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

export function syncSettingsDrawerUI() {
    if (!document.getElementById('mlm-settings')) return;
    const settings = getSettings();

    $('#mlm-enabled').prop('checked', !!settings.enabled);
    $('#mlm-force-left').prop('checked', !!settings.forceUserAvatarLeft);
    $('#mlm-model-badge-enabled').prop('checked', !!settings.modelBadgeEnabled);
    $('#mlm-debug').prop('checked', !!settings.debugLogging);

    for (const [sel, key] of BOOL_BINDINGS) {
        $(sel).prop('checked', !!settings[key]);
    }

    for (const [sel, key, min, max, unit, dec] of RANGE_BINDINGS) {
        const val = clampNumber(settings[key], min, max, DEFAULTS[key]);
        $(sel).val(val);
        const labelVal = (key === 'nameFontSize' && val === 0) ? '默认' : formatRangeVal(val, unit, dec);
        $(`${sel}-val`).text(labelVal);
    }

    for (const [sel, key] of COLOR_BINDINGS) {
        const el = document.querySelector(sel);
        if (el && settings[key]) el.value = settings[key];
    }

    refreshModelBadgeControls(settings);
    refreshFontSelectsAndChips(settings);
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
            notifySync();
        });
    }

    for (const [sel, key, min, max, unit, dec] of RANGE_BINDINGS) {
        $(sel).on('input', function () {
            const s = getSettings();
            const val = clampNumber(this.value, min, max, DEFAULTS[key]);
            s[key] = val;
            const labelVal = (key === 'nameFontSize' && val === 0) ? '默认' : formatRangeVal(val, unit, dec);
            $(`${sel}-val`).text(labelVal);
            notifySync();
        }).on('change', saveSettings);
    }

    for (const [sel, key] of COLOR_BINDINGS) {
        $(sel).on('input', function () {
            const s = getSettings();
            s[key] = this.value;
            notifySync();
        }).on('change', saveSettings);
    }

    for (const [sel, key] of FONT_BINDINGS) {
        $(sel).on('change', function () {
            const s = getSettings();
            s[key] = this.value || '';
            saveSettings();
            notifySync();
        });
    }

    $('#mlm-model-custom-name').on('input', function () {
        const s = getSettings();
        s.modelCustomName = this.value;
        refreshModelBadgeControls(s);
        notifySync();
    }).on('change', saveSettings);

    $('#mlm-model-icon-select').on('change', function () {
        const s = getSettings();
        s.modelIconId = this.value || 'builtin:gemini-4color';
        saveSettings();
        refreshModelBadgeControls(s);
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
        notifySync();
    });

    $('#mlm-model-save-preset-btn').on('click', () => {
        const s = getSettings();
        const label = String(s.modelCustomName ?? '').trim();
        s.modelPresets = Array.isArray(s.modelPresets) ? s.modelPresets : [];
        const existing = s.modelPresets.find(p => p.name === label && p.iconId === s.modelIconId);
        if (!existing) {
            s.modelPresets.push({
                id: 'preset-' + Date.now().toString(36),
                name: label,
                iconId: s.modelIconId || 'builtin:gemini-4color',
            });
        }
        saveSettings();
        syncSettingsDrawerUI();
        globalThis.toastr?.success?.(`已保存快捷预设：${label || '仅图标'}`, 'Mobilyze Lite');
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
            globalThis.toastr?.success?.('已导入并应用自定义模型图标', 'Mobilyze Lite');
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
            globalThis.toastr?.success?.(`已导入本地字体（共 ${updated.length} 款）`, 'Mobilyze Lite');
        });
    }

    $('#mlm-ripple-reset').on('click', () => {
        const s = getSettings();
        const keepPresets = s.modelPresets;
        for (const [k, defVal] of Object.entries(DEFAULTS)) {
            if (k === 'enabled' || k === 'modelPresets' || k === 'schemaVersion') continue;
            s[k] = defVal;
        }
        s.modelPresets = keepPresets;
        s.featherUserLeft = !s.forceUserAvatarLeft;
        s.featherUserRight = !!s.forceUserAvatarLeft;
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

export function initSettings(onToggle, onDebugToggle, onSync) {
    _callbacks = { onToggle, onDebugToggle, onSync };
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
