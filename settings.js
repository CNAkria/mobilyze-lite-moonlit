/**
 * @file mobilyze-lite-moonlit/settings.js
 * @description Isolated configuration state and settings drawer under extensionSettings.mobilyze_moonlit.
 */

'use strict';

import { log } from './logger.js';

const MODULE   = 'settings';
const EXT_NAME = 'mobilyze_moonlit';

export const DEFAULTS = Object.freeze({
    schemaVersion:             4,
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
});

let _panelObserver = null;
let _callbacks = { onToggle: null, onDebugToggle: null, onSync: null };

function getHostContext() {
    return globalThis.SillyTavern?.getContext?.() ?? null;
}

export function getSettings() {
    const ctx = getHostContext();
    if (!ctx) return { ...DEFAULTS };

    ctx.extensionSettings ??= {};
    if (!ctx.extensionSettings[EXT_NAME] || typeof ctx.extensionSettings[EXT_NAME] !== 'object') {
        ctx.extensionSettings[EXT_NAME] = { ...DEFAULTS };
    }

    const settings = ctx.extensionSettings[EXT_NAME];
    if ((settings.schemaVersion ?? 1) < 2) {
        settings.rippleFeatherEnabled = true;
        settings.relocateMesMeta = true;
        settings.schemaVersion = 2;
        saveSettings();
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
        saveSettings();
    }
    for (const [key, defaultVal] of Object.entries(DEFAULTS)) {
        if (settings[key] === undefined) {
            settings[key] = defaultVal;
        }
    }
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
            <label class="checkbox_label flexGap5" data-i18n="[title]mlm.settings.title_enabled" title="启用或停用本扩展的全部功能">
                <input type="checkbox" id="mlm-enabled">
                <span data-i18n="mlm.settings.label_enabled">启用 Mobilyze Lite · 头像渐隐</span>
            </label>
            <label class="checkbox_label flexGap5" data-i18n="[title]mlm.settings.title_disable_wide" title="视口宽度大于等于 1000px 时自动停用移动端文字环绕布局">
                <input type="checkbox" id="mlm-disable-wide">
                <span data-i18n="mlm.settings.label_disable_wide">桌面端自动禁用文字环绕</span>
            </label>
            <label class="checkbox_label flexGap5" data-i18n="[title]mlm.settings.title_wrap" title="让头像浮动，使消息正文紧邻并环绕到头像下方">
                <input type="checkbox" id="mlm-wrap">
                <span data-i18n="mlm.settings.label_wrap">启用头像旁文字环绕</span>
            </label>
            <label class="checkbox_label flexGap5" data-i18n="[title]mlm.settings.title_force_left" title="统一用户与角色消息框格式，将用户头像也居左对齐">
                <input type="checkbox" id="mlm-force-left">
                <span data-i18n="mlm.settings.label_force_left">统一用户与角色格式（头像均居左）</span>
            </label>
            <label class="checkbox_label flexGap5" data-i18n="[title]mlm.settings.title_relocate_meta" title="将楼层号、耗时、Token 移到消息操作图标行下方均分排布">
                <input type="checkbox" id="mlm-relocate-meta">
                <span data-i18n="mlm.settings.label_relocate_meta">将楼层/耗时/Token 移至操作栏下方均分</span>
            </label>

            <div class="mlm-range-row">
                <div class="mlm-range-header">
                    <span data-i18n="mlm.settings.label_text_padding_x">正文左右对称边距</span>
                    <span class="mlm-range-value" id="mlm-text-padding-x-val">12px</span>
                </div>
                <input type="range" class="mlm-slider" id="mlm-text-padding-x" min="0" max="32" step="1">
            </div>

            <div class="mlm-section-title" data-i18n="mlm.settings.section_ripple">头像渐隐样式（2:3 贴边立绘）</div>

            <label class="checkbox_label flexGap5" data-i18n="[title]mlm.settings.title_ripple_enabled" title="开启或关闭 2:3 贴边立绘与渐隐头像样式">
                <input type="checkbox" id="mlm-ripple-enabled">
                <span data-i18n="mlm.settings.label_ripple_enabled">启用头像渐隐样式（2:3 贴边立绘）</span>
            </label>
            <label class="checkbox_label flexGap5" data-i18n="[title]mlm.settings.title_ripple_original" title="优先加载原图（/characters/ 与 /User%20Avatars/），避免竖版放大糊图或裁剪">
                <input type="checkbox" id="mlm-ripple-original">
                <span data-i18n="mlm.settings.label_ripple_original">使用原图高清头像</span>
            </label>
            <label class="checkbox_label flexGap5" data-i18n="[title]mlm.settings.title_ripple_feather" title="控制边缘羽化渐隐效果总开关">
                <input type="checkbox" id="mlm-ripple-feather">
                <span data-i18n="mlm.settings.label_ripple_feather">启用边缘羽化渐隐</span>
            </label>

            <div class="mlm-range-row">
                <div class="mlm-range-header">
                    <span data-i18n="mlm.settings.label_feather_strength">羽化强度</span>
                    <span class="mlm-range-value" id="mlm-feather-strength-val">100%</span>
                </div>
                <input type="range" class="mlm-slider" id="mlm-feather-strength" min="0" max="100" step="1">
            </div>

            <div class="mlm-range-row">
                <div class="mlm-range-header">
                    <span data-i18n="mlm.settings.label_feather_range">羽化范围</span>
                    <span class="mlm-range-value" id="mlm-feather-range-val">35%</span>
                </div>
                <input type="range" class="mlm-slider" id="mlm-feather-range" min="5" max="80" step="1">
            </div>

            ${renderDirectionGrid('mlm-feather-bot', 'mlm.settings.label_feather_bot_dirs', '角色头像羽化方向（你）')}
            ${renderDirectionGrid('mlm-feather-user', 'mlm.settings.label_feather_user_dirs', '用户头像羽化方向（我）')}

            <label class="checkbox_label flexGap5" data-i18n="[title]mlm.settings.title_ripple_hide_user" title="隐藏聊天消息中的用户头像">
                <input type="checkbox" id="mlm-ripple-hide-user">
                <span data-i18n="mlm.settings.label_ripple_hide_user">隐藏用户消息头像</span>
            </label>

            <div class="mlm-range-row">
                <div class="mlm-range-header">
                    <span data-i18n="mlm.settings.label_ripple_width">桌面端头像宽度</span>
                    <span class="mlm-range-value" id="mlm-ripple-width-val">180px</span>
                </div>
                <input type="range" class="mlm-slider" id="mlm-ripple-width" min="80" max="300" step="5">
            </div>

            <div class="mlm-range-row">
                <div class="mlm-range-header">
                    <span data-i18n="mlm.settings.label_ripple_mobile_width">移动端头像宽度</span>
                    <span class="mlm-range-value" id="mlm-ripple-mobile-width-val">100px</span>
                </div>
                <input type="range" class="mlm-slider" id="mlm-ripple-mobile-width" min="60" max="200" step="5">
            </div>

            <div class="mlm-range-row">
                <div class="mlm-range-header">
                    <span data-i18n="mlm.settings.label_ripple_ratio">头像高宽比例</span>
                    <span class="mlm-range-value" id="mlm-ripple-ratio-val">1.50</span>
                </div>
                <input type="range" class="mlm-slider" id="mlm-ripple-ratio" min="1.0" max="2.0" step="0.05">
            </div>

            <div class="mlm-range-row">
                <div class="mlm-range-header">
                    <span data-i18n="mlm.settings.label_ripple_corner">头像圆角</span>
                    <span class="mlm-range-value" id="mlm-ripple-corner-val">10px</span>
                </div>
                <input type="range" class="mlm-slider" id="mlm-ripple-corner" min="0" max="20" step="1">
            </div>

            <div class="mlm-reset-row">
                <button type="button" class="menu_button menu_button_icon" id="mlm-ripple-reset">
                    <i class="fa-solid fa-rotate-left"></i>
                    <span data-i18n="mlm.settings.btn_reset_ripple">恢复默认参数</span>
                </button>
            </div>

            <div class="mlm-section-title" data-i18n="mlm.settings.section_zoom">头像点击放大与调试</div>

            <label class="checkbox_label flexGap5" data-i18n="[title]mlm.settings.title_avatarzoom_desktop" title="桌面端点击头像打开可拖拽、滚轮缩放的大图浮层">
                <input type="checkbox" id="mlm-avatarzoom-desktop">
                <span data-i18n="mlm.settings.label_avatarzoom_desktop">头像点击放大（电脑版）</span>
            </label>
            <label class="checkbox_label flexGap5" data-i18n="[title]mlm.settings.title_avatarzoom_mobile" title="手机端点击头像打开可拖拽、双指缩放的大图浮层">
                <input type="checkbox" id="mlm-avatarzoom-mobile">
                <span data-i18n="mlm.settings.label_avatarzoom_mobile">头像点击放大（手机版）</span>
            </label>
            <label class="checkbox_label flexGap5" data-i18n="[title]mlm.settings.title_debug" title="在浏览器控制台输出详细调试日志">
                <input type="checkbox" id="mlm-debug">
                <span data-i18n="mlm.settings.label_debug">启用调试日志</span>
            </label>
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

const DIRECTION_BINDINGS = [
    ['#mlm-feather-bot-top',     'featherBotTop'],
    ['#mlm-feather-bot-bottom',  'featherBotBottom'],
    ['#mlm-feather-bot-left',    'featherBotLeft'],
    ['#mlm-feather-bot-right',   'featherBotRight'],
    ['#mlm-feather-user-top',    'featherUserTop'],
    ['#mlm-feather-user-bottom', 'featherUserBottom'],
    ['#mlm-feather-user-left',   'featherUserLeft'],
    ['#mlm-feather-user-right',  'featherUserRight'],
];

export function syncSettingsDrawerUI() {
    if (!document.getElementById('mlm-settings')) return;
    const settings = getSettings();
    $('#mlm-enabled').prop('checked', !!settings.enabled);
    $('#mlm-disable-wide').prop('checked', !!settings.disableOnWideScreens);
    $('#mlm-wrap').prop('checked', !!settings.enableTextWrap);
    $('#mlm-force-left').prop('checked', !!settings.forceUserAvatarLeft);
    $('#mlm-relocate-meta').prop('checked', !!settings.relocateMesMeta);

    const padX = clampNumber(settings.textPaddingX, 0, 32, DEFAULTS.textPaddingX);
    $('#mlm-text-padding-x').val(padX);
    $('#mlm-text-padding-x-val').text(`${padX}px`);

    $('#mlm-ripple-enabled').prop('checked', !!settings.rippleAvatarEnabled);
    $('#mlm-ripple-original').prop('checked', !!settings.rippleUseOriginalAvatar);
    $('#mlm-ripple-feather').prop('checked', !!settings.rippleFeatherEnabled);

    const strength = clampNumber(settings.rippleFeatherStrength, 0, 100, DEFAULTS.rippleFeatherStrength);
    const range = clampNumber(settings.rippleFeatherRange, 5, 80, DEFAULTS.rippleFeatherRange);
    $('#mlm-feather-strength').val(strength);
    $('#mlm-feather-strength-val').text(`${strength}%`);
    $('#mlm-feather-range').val(range);
    $('#mlm-feather-range-val').text(`${range}%`);

    for (const [selector, key] of DIRECTION_BINDINGS) {
        $(selector).prop('checked', !!settings[key]);
    }

    $('#mlm-ripple-hide-user').prop('checked', !!settings.rippleHideUserAvatar);

    $('#mlm-ripple-width').val(settings.rippleAvatarWidth);
    $('#mlm-ripple-width-val').text(`${settings.rippleAvatarWidth}px`);
    $('#mlm-ripple-mobile-width').val(settings.rippleAvatarMobileWidth);
    $('#mlm-ripple-mobile-width-val').text(`${settings.rippleAvatarMobileWidth}px`);
    $('#mlm-ripple-ratio').val(settings.rippleAvatarRatio);
    $('#mlm-ripple-ratio-val').text(Number(settings.rippleAvatarRatio).toFixed(2));
    $('#mlm-ripple-corner').val(settings.rippleAvatarCorner);
    $('#mlm-ripple-corner-val').text(`${settings.rippleAvatarCorner}px`);

    $('#mlm-avatarzoom-desktop').prop('checked', !!settings.avatarZoomDesktop);
    $('#mlm-avatarzoom-mobile').prop('checked', !!settings.avatarZoomMobile);
    $('#mlm-debug').prop('checked', !!settings.debugLogging);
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

    $('#mlm-disable-wide').on('change', function () {
        const settings = getSettings();
        settings.disableOnWideScreens = this.checked;
        saveSettings();
        notifySync();
    });

    $('#mlm-wrap').on('change', function () {
        const settings = getSettings();
        settings.enableTextWrap = this.checked;
        saveSettings();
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

    $('#mlm-relocate-meta').on('change', function () {
        const settings = getSettings();
        settings.relocateMesMeta = this.checked;
        saveSettings();
        notifySync();
    });

    $('#mlm-text-padding-x').on('input', function () {
        const settings = getSettings();
        settings.textPaddingX = clampNumber(this.value, 0, 32, DEFAULTS.textPaddingX);
        $('#mlm-text-padding-x-val').text(`${settings.textPaddingX}px`);
        notifySync();
    }).on('change', saveSettings);

    $('#mlm-ripple-enabled').on('change', function () {
        const settings = getSettings();
        settings.rippleAvatarEnabled = this.checked;
        saveSettings();
        notifySync();
    });

    $('#mlm-ripple-original').on('change', function () {
        const settings = getSettings();
        settings.rippleUseOriginalAvatar = this.checked;
        saveSettings();
        notifySync();
    });

    $('#mlm-ripple-feather').on('change', function () {
        const settings = getSettings();
        settings.rippleFeatherEnabled = this.checked;
        saveSettings();
        notifySync();
    });

    $('#mlm-feather-strength').on('input', function () {
        const settings = getSettings();
        settings.rippleFeatherStrength = clampNumber(this.value, 0, 100, DEFAULTS.rippleFeatherStrength);
        $('#mlm-feather-strength-val').text(`${settings.rippleFeatherStrength}%`);
        notifySync();
    }).on('change', saveSettings);

    $('#mlm-feather-range').on('input', function () {
        const settings = getSettings();
        settings.rippleFeatherRange = clampNumber(this.value, 5, 80, DEFAULTS.rippleFeatherRange);
        $('#mlm-feather-range-val').text(`${settings.rippleFeatherRange}%`);
        notifySync();
    }).on('change', saveSettings);

    for (const [selector, key] of DIRECTION_BINDINGS) {
        $(selector).on('change', function () {
            const settings = getSettings();
            settings[key] = this.checked;
            saveSettings();
            notifySync();
        });
    }

    $('#mlm-ripple-hide-user').on('change', function () {
        const settings = getSettings();
        settings.rippleHideUserAvatar = this.checked;
        saveSettings();
        notifySync();
    });

    $('#mlm-ripple-width').on('input', function () {
        const settings = getSettings();
        settings.rippleAvatarWidth = clampNumber(this.value, 80, 300, DEFAULTS.rippleAvatarWidth);
        $('#mlm-ripple-width-val').text(`${settings.rippleAvatarWidth}px`);
        notifySync();
    }).on('change', saveSettings);

    $('#mlm-ripple-mobile-width').on('input', function () {
        const settings = getSettings();
        settings.rippleAvatarMobileWidth = clampNumber(this.value, 60, 200, DEFAULTS.rippleAvatarMobileWidth);
        $('#mlm-ripple-mobile-width-val').text(`${settings.rippleAvatarMobileWidth}px`);
        notifySync();
    }).on('change', saveSettings);

    $('#mlm-ripple-ratio').on('input', function () {
        const settings = getSettings();
        settings.rippleAvatarRatio = clampNumber(this.value, 1.0, 2.0, DEFAULTS.rippleAvatarRatio);
        $('#mlm-ripple-ratio-val').text(Number(settings.rippleAvatarRatio).toFixed(2));
        notifySync();
    }).on('change', saveSettings);

    $('#mlm-ripple-corner').on('input', function () {
        const settings = getSettings();
        settings.rippleAvatarCorner = clampNumber(this.value, 0, 20, DEFAULTS.rippleAvatarCorner);
        $('#mlm-ripple-corner-val').text(`${settings.rippleAvatarCorner}px`);
        notifySync();
    }).on('change', saveSettings);

    $('#mlm-ripple-reset').on('click', () => {
        const settings = getSettings();
        settings.textPaddingX = DEFAULTS.textPaddingX;
        settings.rippleFeatherStrength = DEFAULTS.rippleFeatherStrength;
        settings.rippleFeatherRange = DEFAULTS.rippleFeatherRange;
        settings.featherBotTop = DEFAULTS.featherBotTop;
        settings.featherBotBottom = DEFAULTS.featherBotBottom;
        settings.featherBotLeft = DEFAULTS.featherBotLeft;
        settings.featherBotRight = DEFAULTS.featherBotRight;
        settings.featherUserTop = DEFAULTS.featherUserTop;
        settings.featherUserBottom = DEFAULTS.featherUserBottom;
        settings.featherUserLeft = !settings.forceUserAvatarLeft;
        settings.featherUserRight = !!settings.forceUserAvatarLeft;
        settings.rippleAvatarCorner = DEFAULTS.rippleAvatarCorner;
        settings.rippleAvatarWidth = DEFAULTS.rippleAvatarWidth;
        settings.rippleAvatarMobileWidth = DEFAULTS.rippleAvatarMobileWidth;
        settings.rippleAvatarRatio = DEFAULTS.rippleAvatarRatio;
        syncSettingsDrawerUI();
        saveSettings();
        notifySync();
    });

    $('#mlm-avatarzoom-desktop').on('change', function () {
        const settings = getSettings();
        settings.avatarZoomDesktop = this.checked;
        saveSettings();
        notifySync();
    });

    $('#mlm-avatarzoom-mobile').on('change', function () {
        const settings = getSettings();
        settings.avatarZoomMobile = this.checked;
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
    settings.textPaddingX = clampNumber(settings.textPaddingX, 0, 32, DEFAULTS.textPaddingX);
    settings.rippleFeatherStrength = clampNumber(settings.rippleFeatherStrength, 0, 100, DEFAULTS.rippleFeatherStrength);
    settings.rippleFeatherRange = clampNumber(settings.rippleFeatherRange, 5, 80, DEFAULTS.rippleFeatherRange);
    settings.rippleAvatarCorner = clampNumber(settings.rippleAvatarCorner, 0, 20, DEFAULTS.rippleAvatarCorner);
    settings.rippleAvatarWidth = clampNumber(settings.rippleAvatarWidth, 80, 300, DEFAULTS.rippleAvatarWidth);
    settings.rippleAvatarMobileWidth = clampNumber(settings.rippleAvatarMobileWidth, 60, 200, DEFAULTS.rippleAvatarMobileWidth);
    settings.rippleAvatarRatio = clampNumber(settings.rippleAvatarRatio, 1.0, 2.0, DEFAULTS.rippleAvatarRatio);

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
