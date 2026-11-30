/**
 * @file mobilyze-lite-moonlit/settings.js
 * @description Isolated configuration state and settings drawer under extensionSettings.mobilyze_moonlit.
 */

'use strict';

import { log } from './logger.js';

const MODULE   = 'settings';
const EXT_NAME = 'mobilyze_moonlit';

export const DEFAULTS = Object.freeze({
    schemaVersion:             2,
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
    forceUserAvatarLeft:       false,
    relocateMesMeta:           true,
    textPaddingX:              12,
    rippleAvatarCorner:        10,
    rippleAvatarWidth:         180,
    rippleAvatarMobileWidth:   100,
    rippleAvatarRatio:         1.5,
    prevNativeAvatarStyle:     '1',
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
    // One-time migration from v0.3.x so Avatar Fade updates immediately activate bidirectional feathering
    if ((settings.schemaVersion ?? 1) < 2) {
        settings.rippleFeatherEnabled = true;
        settings.relocateMesMeta = true;
        settings.schemaVersion = 2;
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

function injectSettingsPanel() {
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
            <label class="checkbox_label flexGap5" data-i18n="[title]mlm.settings.title_force_left" title="强制将用户消息头像也固定到左侧显示">
                <input type="checkbox" id="mlm-force-left">
                <span data-i18n="mlm.settings.label_force_left">强制所有头像居左</span>
            </label>
            <label class="checkbox_label flexGap5" data-i18n="[title]mlm.settings.title_relocate_meta" title="将楼层号、耗时、Token 移到消息操作图标行下方横向排列，避免撑高头像区">
                <input type="checkbox" id="mlm-relocate-meta">
                <span data-i18n="mlm.settings.label_relocate_meta">将楼层/耗时/Token 移至操作栏下方</span>
            </label>

            <div class="mlm-range-row">
                <div class="mlm-range-header">
                    <span data-i18n="mlm.settings.label_text_padding_x">正文左右对称边距</span>
                    <span class="mlm-range-value" id="mlm-text-padding-x-val">12px</span>
                </div>
                <input type="range" class="mlm-slider" id="mlm-text-padding-x" min="0" max="32" step="1">
            </div>

            <div class="mlm-section-title" data-i18n="mlm.settings.section_ripple">头像渐隐样式（已联动原生「头像样式」）</div>

            <label class="checkbox_label flexGap5" data-i18n="[title]mlm.settings.title_ripple_enabled" title="与用户设置 -> UI主题 -> 头像样式中的「头像渐隐」联动">
                <input type="checkbox" id="mlm-ripple-enabled">
                <span data-i18n="mlm.settings.label_ripple_enabled">启用头像渐隐样式（2:3 贴边立绘）</span>
            </label>
            <label class="checkbox_label flexGap5" data-i18n="[title]mlm.settings.title_ripple_original" title="优先加载原图（/characters/ 与 /User%20Avatars/），避免竖版放大糊图或裁剪">
                <input type="checkbox" id="mlm-ripple-original">
                <span data-i18n="mlm.settings.label_ripple_original">使用原图高清头像</span>
            </label>
            <label class="checkbox_label flexGap5" data-i18n="[title]mlm.settings.title_ripple_feather" title="头像内侧 30% 与底部 40% 柔和羽化渐隐">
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

            <div class="mlm-range-row">
                <div class="mlm-range-header">
                    <span data-i18n="mlm.settings.label_ripple_corner">贴边外侧圆角</span>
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
    $('#mlm-settings').remove();
}

export function syncSettingsDrawerUI() {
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

export async function initSettings(onToggle, onDebugToggle, onSync) {
    const settings = getSettings();
    settings.textPaddingX = clampNumber(settings.textPaddingX, 0, 32, DEFAULTS.textPaddingX);
    settings.rippleAvatarCorner = clampNumber(settings.rippleAvatarCorner, 0, 20, DEFAULTS.rippleAvatarCorner);
    settings.rippleAvatarWidth = clampNumber(settings.rippleAvatarWidth, 80, 300, DEFAULTS.rippleAvatarWidth);
    settings.rippleAvatarMobileWidth = clampNumber(settings.rippleAvatarMobileWidth, 60, 200, DEFAULTS.rippleAvatarMobileWidth);
    settings.rippleAvatarRatio = clampNumber(settings.rippleAvatarRatio, 1.0, 2.0, DEFAULTS.rippleAvatarRatio);

    injectSettingsPanel();
    syncSettingsDrawerUI();

    const notifySync = () => {
        if (typeof onSync === 'function') onSync();
    };

    $('#mlm-enabled').on('change', function () {
        settings.enabled = this.checked;
        saveSettings();
        if (typeof onToggle === 'function') onToggle(settings.enabled);
        notifySync();
    });

    $('#mlm-disable-wide').on('change', function () {
        settings.disableOnWideScreens = this.checked;
        saveSettings();
        notifySync();
    });

    $('#mlm-wrap').on('change', function () {
        settings.enableTextWrap = this.checked;
        saveSettings();
        notifySync();
    });

    $('#mlm-force-left').on('change', function () {
        settings.forceUserAvatarLeft = this.checked;
        saveSettings();
        notifySync();
    });

    $('#mlm-relocate-meta').on('change', function () {
        settings.relocateMesMeta = this.checked;
        saveSettings();
        notifySync();
    });

    $('#mlm-text-padding-x').on('input', function () {
        settings.textPaddingX = clampNumber(this.value, 0, 32, DEFAULTS.textPaddingX);
        $('#mlm-text-padding-x-val').text(`${settings.textPaddingX}px`);
        notifySync();
    }).on('change', saveSettings);

    $('#mlm-ripple-enabled').on('change', function () {
        settings.rippleAvatarEnabled = this.checked;
        saveSettings();
        notifySync();
    });

    $('#mlm-ripple-original').on('change', function () {
        settings.rippleUseOriginalAvatar = this.checked;
        saveSettings();
        notifySync();
    });

    $('#mlm-ripple-feather').on('change', function () {
        settings.rippleFeatherEnabled = this.checked;
        saveSettings();
        notifySync();
    });

    $('#mlm-ripple-hide-user').on('change', function () {
        settings.rippleHideUserAvatar = this.checked;
        saveSettings();
        notifySync();
    });

    $('#mlm-ripple-width').on('input', function () {
        settings.rippleAvatarWidth = clampNumber(this.value, 80, 300, DEFAULTS.rippleAvatarWidth);
        $('#mlm-ripple-width-val').text(`${settings.rippleAvatarWidth}px`);
        notifySync();
    }).on('change', saveSettings);

    $('#mlm-ripple-mobile-width').on('input', function () {
        settings.rippleAvatarMobileWidth = clampNumber(this.value, 60, 200, DEFAULTS.rippleAvatarMobileWidth);
        $('#mlm-ripple-mobile-width-val').text(`${settings.rippleAvatarMobileWidth}px`);
        notifySync();
    }).on('change', saveSettings);

    $('#mlm-ripple-ratio').on('input', function () {
        settings.rippleAvatarRatio = clampNumber(this.value, 1.0, 2.0, DEFAULTS.rippleAvatarRatio);
        $('#mlm-ripple-ratio-val').text(Number(settings.rippleAvatarRatio).toFixed(2));
        notifySync();
    }).on('change', saveSettings);

    $('#mlm-ripple-corner').on('input', function () {
        settings.rippleAvatarCorner = clampNumber(this.value, 0, 20, DEFAULTS.rippleAvatarCorner);
        $('#mlm-ripple-corner-val').text(`${settings.rippleAvatarCorner}px`);
        notifySync();
    }).on('change', saveSettings);

    $('#mlm-ripple-reset').on('click', () => {
        settings.textPaddingX = DEFAULTS.textPaddingX;
        settings.rippleAvatarCorner = DEFAULTS.rippleAvatarCorner;
        settings.rippleAvatarWidth = DEFAULTS.rippleAvatarWidth;
        settings.rippleAvatarMobileWidth = DEFAULTS.rippleAvatarMobileWidth;
        settings.rippleAvatarRatio = DEFAULTS.rippleAvatarRatio;
        syncSettingsDrawerUI();
        saveSettings();
        notifySync();
    });

    $('#mlm-avatarzoom-desktop').on('change', function () {
        settings.avatarZoomDesktop = this.checked;
        saveSettings();
        notifySync();
    });

    $('#mlm-avatarzoom-mobile').on('change', function () {
        settings.avatarZoomMobile = this.checked;
        saveSettings();
        notifySync();
    });

    $('#mlm-debug').on('change', function () {
        settings.debugLogging = this.checked;
        saveSettings();
        if (typeof onDebugToggle === 'function') onDebugToggle(settings.debugLogging);
    });
}
