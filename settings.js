/**
 * @file mobilyze-lite-moonlit/settings.js
 * @description Isolated configuration state and settings drawer under extensionSettings.mobilyze_moonlit.
 */

'use strict';

import { log } from './logger.js';

const MODULE   = 'settings';
const EXT_NAME = 'mobilyze_moonlit';

export const DEFAULTS = Object.freeze({
    enabled:                   true,
    debugLogging:              false,
    enableTextWrap:            true,
    disableOnWideScreens:      false,
    avatarZoomDesktop:         true,
    avatarZoomMobile:          true,
    rippleAvatarEnabled:       true,
    rippleUseOriginalAvatar:   true,
    rippleFeatherEnabled:      true,
    rippleHideUserAvatar:      false,
    rippleAvatarWidth:         180,
    rippleAvatarMobileWidth:   100,
    rippleAvatarRatio:         1.5,
});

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
    for (const [key, defaultVal] of Object.entries(DEFAULTS)) {
        if (settings[key] === undefined) {
            settings[key] = defaultVal;
        }
    }
    return settings;
}

function saveSettings() {
    getHostContext()?.saveSettingsDebounced?.();
}

export function clampNumber(value, min, max, fallback) {
    const num = Number(value);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, num));
}

function injectSettingsPanel() {
    $('#mlm-settings').remove();

    const html = `
<div id="mlm-settings" class="extension_settings">
    <div class="inline-drawer">
        <div class="inline-drawer-toggle inline-drawer-header">
            <b data-i18n="mlm.settings.drawer_title">Mobilyze Lite · Moonlit 头像</b>
            <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
        </div>
        <div class="inline-drawer-content">
            <label class="checkbox_label flexGap5" data-i18n="[title]mlm.settings.title_enabled" title="启用或停用本扩展的全部功能">
                <input type="checkbox" id="mlm-enabled">
                <span data-i18n="mlm.settings.label_enabled">启用 Mobilyze Lite · Moonlit 头像</span>
            </label>
            <label class="checkbox_label flexGap5" data-i18n="[title]mlm.settings.title_disable_wide" title="视口宽度大于等于 1000px 时自动停用移动端文字环绕布局">
                <input type="checkbox" id="mlm-disable-wide">
                <span data-i18n="mlm.settings.label_disable_wide">桌面端自动禁用文字环绕</span>
            </label>
            <label class="checkbox_label flexGap5" data-i18n="[title]mlm.settings.title_wrap" title="让头像浮动，使消息正文紧邻并环绕到头像下方">
                <input type="checkbox" id="mlm-wrap">
                <span data-i18n="mlm.settings.label_wrap">启用头像旁文字环绕</span>
            </label>

            <div class="mlm-section-title" data-i18n="mlm.settings.section_ripple">Moonlit 涟漪头像样式</div>

            <label class="checkbox_label flexGap5" data-i18n="[title]mlm.settings.title_ripple_enabled" title="应用 Moonlit Echoes 涟漪风格的 2:3 竖版头像样式">
                <input type="checkbox" id="mlm-ripple-enabled">
                <span data-i18n="mlm.settings.label_ripple_enabled">启用 Moonlit 涟漪头像</span>
            </label>
            <label class="checkbox_label flexGap5" data-i18n="[title]mlm.settings.title_ripple_original" title="优先加载原图（/characters/ 与 /User Avatars/），避免竖版放大糊图或裁剪">
                <input type="checkbox" id="mlm-ripple-original">
                <span data-i18n="mlm.settings.label_ripple_original">使用原图高清头像</span>
            </label>
            <label class="checkbox_label flexGap5" data-i18n="[title]mlm.settings.title_ripple_feather" title="右侧 30% 与底部 40% 柔和羽化渐隐（涟漪核心效果）">
                <input type="checkbox" id="mlm-ripple-feather">
                <span data-i18n="mlm.settings.label_ripple_feather">启用边缘羽化渐隐</span>
            </label>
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

            <div class="mlm-reset-row">
                <button type="button" class="menu_button menu_button_icon" id="mlm-ripple-reset">
                    <i class="fa-solid fa-rotate-left"></i>
                    <span data-i18n="mlm.settings.btn_reset_ripple">恢复涟漪默认尺寸</span>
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
    $('#mlm-settings').remove();
}

export async function initSettings(onToggle, onDebugToggle, onSync) {
    const settings = getSettings();
    settings.rippleAvatarWidth = clampNumber(settings.rippleAvatarWidth, 80, 300, DEFAULTS.rippleAvatarWidth);
    settings.rippleAvatarMobileWidth = clampNumber(settings.rippleAvatarMobileWidth, 60, 200, DEFAULTS.rippleAvatarMobileWidth);
    settings.rippleAvatarRatio = clampNumber(settings.rippleAvatarRatio, 1.0, 2.0, DEFAULTS.rippleAvatarRatio);

    injectSettingsPanel();

    const $enabled          = $('#mlm-enabled');
    const $wideDisable      = $('#mlm-disable-wide');
    const $wrap             = $('#mlm-wrap');
    const $rippleEnabled    = $('#mlm-ripple-enabled');
    const $rippleOriginal   = $('#mlm-ripple-original');
    const $rippleFeather    = $('#mlm-ripple-feather');
    const $rippleHideUser   = $('#mlm-ripple-hide-user');
    const $rippleWidth      = $('#mlm-ripple-width');
    const $rippleWidthVal   = $('#mlm-ripple-width-val');
    const $rippleMobWidth   = $('#mlm-ripple-mobile-width');
    const $rippleMobVal     = $('#mlm-ripple-mobile-width-val');
    const $rippleRatio      = $('#mlm-ripple-ratio');
    const $rippleRatioVal   = $('#mlm-ripple-ratio-val');
    const $rippleReset      = $('#mlm-ripple-reset');
    const $zoomDesktop      = $('#mlm-avatarzoom-desktop');
    const $zoomMobile       = $('#mlm-avatarzoom-mobile');
    const $debug            = $('#mlm-debug');

    const syncUiFromSettings = () => {
        $enabled.prop('checked', !!settings.enabled);
        $wideDisable.prop('checked', !!settings.disableOnWideScreens);
        $wrap.prop('checked', !!settings.enableTextWrap);
        $rippleEnabled.prop('checked', !!settings.rippleAvatarEnabled);
        $rippleOriginal.prop('checked', !!settings.rippleUseOriginalAvatar);
        $rippleFeather.prop('checked', !!settings.rippleFeatherEnabled);
        $rippleHideUser.prop('checked', !!settings.rippleHideUserAvatar);

        $rippleWidth.val(settings.rippleAvatarWidth);
        $rippleWidthVal.text(`${settings.rippleAvatarWidth}px`);
        $rippleMobWidth.val(settings.rippleAvatarMobileWidth);
        $rippleMobVal.text(`${settings.rippleAvatarMobileWidth}px`);
        $rippleRatio.val(settings.rippleAvatarRatio);
        $rippleRatioVal.text(Number(settings.rippleAvatarRatio).toFixed(2));

        $zoomDesktop.prop('checked', !!settings.avatarZoomDesktop);
        $zoomMobile.prop('checked', !!settings.avatarZoomMobile);
        $debug.prop('checked', !!settings.debugLogging);
    };

    syncUiFromSettings();

    const notifySync = () => {
        if (typeof onSync === 'function') onSync();
    };

    $enabled.on('change', function () {
        settings.enabled = this.checked;
        saveSettings();
        if (typeof onToggle === 'function') onToggle(settings.enabled);
        notifySync();
    });

    $wideDisable.on('change', function () {
        settings.disableOnWideScreens = this.checked;
        saveSettings();
        notifySync();
    });

    $wrap.on('change', function () {
        settings.enableTextWrap = this.checked;
        saveSettings();
        notifySync();
    });

    $rippleEnabled.on('change', function () {
        settings.rippleAvatarEnabled = this.checked;
        saveSettings();
        notifySync();
    });

    $rippleOriginal.on('change', function () {
        settings.rippleUseOriginalAvatar = this.checked;
        saveSettings();
        notifySync();
    });

    $rippleFeather.on('change', function () {
        settings.rippleFeatherEnabled = this.checked;
        saveSettings();
        notifySync();
    });

    $rippleHideUser.on('change', function () {
        settings.rippleHideUserAvatar = this.checked;
        saveSettings();
        notifySync();
    });

    $rippleWidth.on('input', function () {
        settings.rippleAvatarWidth = clampNumber(this.value, 80, 300, DEFAULTS.rippleAvatarWidth);
        $rippleWidthVal.text(`${settings.rippleAvatarWidth}px`);
        notifySync();
    }).on('change', saveSettings);

    $rippleMobWidth.on('input', function () {
        settings.rippleAvatarMobileWidth = clampNumber(this.value, 60, 200, DEFAULTS.rippleAvatarMobileWidth);
        $rippleMobVal.text(`${settings.rippleAvatarMobileWidth}px`);
        notifySync();
    }).on('change', saveSettings);

    $rippleRatio.on('input', function () {
        settings.rippleAvatarRatio = clampNumber(this.value, 1.0, 2.0, DEFAULTS.rippleAvatarRatio);
        $rippleRatioVal.text(Number(settings.rippleAvatarRatio).toFixed(2));
        notifySync();
    }).on('change', saveSettings);

    $rippleReset.on('click', () => {
        settings.rippleAvatarWidth = DEFAULTS.rippleAvatarWidth;
        settings.rippleAvatarMobileWidth = DEFAULTS.rippleAvatarMobileWidth;
        settings.rippleAvatarRatio = DEFAULTS.rippleAvatarRatio;
        syncUiFromSettings();
        saveSettings();
        notifySync();
    });

    $zoomDesktop.on('change', function () {
        settings.avatarZoomDesktop = this.checked;
        saveSettings();
        notifySync();
    });

    $zoomMobile.on('change', function () {
        settings.avatarZoomMobile = this.checked;
        saveSettings();
        notifySync();
    });

    $debug.on('change', function () {
        settings.debugLogging = this.checked;
        saveSettings();
        if (typeof onDebugToggle === 'function') onDebugToggle(settings.debugLogging);
    });
}
