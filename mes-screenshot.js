/**
 * @file mobilyze-lite-moonlit/mes-screenshot.js
 * @description One-tap WYSIWYG Full-Message Bubble Screenshot Engine for SillyTavern & Android Luker:
 *              - Injects a camera button (.mlm-mes-shot-btn) into each message's 2nd-row action bar
 *              - Clones the live rendered .mes DOM verbatim (preserves regex-hidden blocks, collapsed
 *                <details>, feathered avatars, glass header card, colored prose, and inline illustrations)
 *              - Uses offline vendored SnapDOM (zero CDN) + image pre-inlining + dynamic scale guard
 *                against Android WebView Canvas max-dimension blackouts
 *              - Always opens an inspectable full-size Preview Modal before manual Save (LukerAndroid
 *                native saveFileFromDataUrl bridge + desktop download fallback)
 */

'use strict';

import { log, warn } from './logger.js';

const MODULE           = 'mes-shot';
const MODAL_ID         = 'mlm-shot-preview-modal';
const BTN_CLASS        = 'mlm-mes-shot-btn';
const STAGE_ATTR       = 'data-mlm-shot-stage';
const MAX_CANVAS_H     = 12000;
const MAX_CANVAS_W     = 4096;

let _active            = false;
let _opts = {
    hideActionsRow: false,      // Default OFF: keep 2nd-row icons visible just as seen on screen
    format: 'png',              // 'png' | 'jpeg'
    bgMode: 'theme_dark',       // 'theme_dark' | 'wallpaper' | 'transparent'
};
let _snapdomMod        = null;
let _clickBound        = null;
let _escBound          = null;
let _boundHostEvents   = [];
let _capturing         = false;
let _previewState      = null;

function applyLukerSafeOverlayBox(el) {
    if (!el || !document.body) return;
    const bodyPos = globalThis.getComputedStyle(document.body).position;
    const htmlZero = document.documentElement.getBoundingClientRect().height < 50;
    if (bodyPos !== 'static' || htmlZero) {
        if (bodyPos === 'static') document.body.style.position = 'relative';
        el.style.position = 'absolute';
    } else {
        el.style.position = 'fixed';
    }
    el.style.top = '0';
    el.style.left = '0';
    el.style.right = '0';
    el.style.bottom = '0';
}

async function loadSnapdom() {
    if (_snapdomMod) return _snapdomMod;
    const mod = await import('./vendor/snapdom.mjs');
    const fn = mod?.snapdom || mod?.default;
    if (typeof fn !== 'function') {
        throw new Error('SnapDOM 渲染引擎加载失败');
    }
    _snapdomMod = fn;
    return _snapdomMod;
}

export function computeSafeCaptureScale(width, height, preferredScale = 2) {
    const w = Math.max(1, Number(width) || 394);
    const h = Math.max(1, Number(height) || 200);
    const pref = Math.max(1, Math.min(2.5, Number(preferredScale) || 2));
    const maxByH = MAX_CANVAS_H / h;
    const maxByW = MAX_CANVAS_W / w;
    const raw = Math.min(pref, maxByH, maxByW);
    return Math.max(0.75, Math.floor(raw * 20) / 20);
}

export function buildScreenshotFilename(mesEl, format = 'png', now = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    const rawName = (mesEl?.querySelector?.('.name_text')?.textContent || 'chat').trim();
    const safeName = rawName.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').slice(0, 28) || 'chat';
    const mesId = mesEl?.getAttribute?.('mesid') ?? '0';
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const ext = format === 'jpeg' ? 'jpg' : 'png';
    return `${safeName}-楼层${mesId}-${stamp}.${ext}`;
}

function formatByteSize(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function resolveThemeBackdropColor() {
    try {
        const bodyStyle = getComputedStyle(document.body);
        const candidates = [
            bodyStyle.getPropertyValue('--SmartThemeBlurTintColor').trim(),
            bodyStyle.getPropertyValue('--SmartThemeChatTintColor').trim(),
            bodyStyle.backgroundColor,
        ];
        for (const c of candidates) {
            if (!c || c === 'transparent') continue;
            const m = c.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
            if (m) {
                const r = Number(m[1]);
                const g = Number(m[2]);
                const b = Number(m[3]);
                // Keep backdrop rich dark opaque so translucent glass & glowing text remain sharp
                return `rgb(${Math.min(48, r)}, ${Math.min(54, g)}, ${Math.min(68, b)})`;
            }
            if (/^#[0-9a-f]{3,6}$/i.test(c)) return c;
        }
    } catch {}
    return '#0d111a';
}

function extractActiveWallpaperUrl() {
    try {
        // 1. Dynamic Media Background plugin (#st-umb-root)
        const umbImg = document.querySelector('#st-umb-root img');
        if (umbImg instanceof HTMLImageElement && umbImg.complete && umbImg.naturalWidth > 0) {
            return { type: 'img', el: umbImg };
        }
        const umbVideo = document.querySelector('#st-umb-root video');
        if (umbVideo instanceof HTMLVideoElement && umbVideo.videoWidth > 0) {
            return { type: 'video', el: umbVideo };
        }
        // 2. Native SillyTavern #bg1 / #bg_custom background-image
        for (const sel of ['#bg1', '#bg_custom', 'body']) {
            const el = document.querySelector(sel);
            if (!el) continue;
            const bg = getComputedStyle(el).backgroundImage || '';
            const m = bg.match(/url\(["']?([^"')]+)["']?\)/i);
            if (m && m[1] && !m[1].startsWith('none')) {
                return { type: 'url', url: m[1] };
            }
        }
    } catch {}
    return null;
}

async function imageUrlToDataUrl(url) {
    if (!url || url.startsWith('data:')) return url;
    try {
        const resp = await fetch(url, { credentials: 'same-origin' });
        if (!resp.ok) return null;
        const blob = await resp.blob();
        return await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(blob);
        });
    } catch {
        return null;
    }
}

async function elementImageToDataUrl(imgEl) {
    const src = imgEl.currentSrc || imgEl.getAttribute('src') || '';
    if (!src || src.startsWith('data:')) return src;
    try {
        if (imgEl.complete && imgEl.naturalWidth > 0) {
            const c = document.createElement('canvas');
            c.width = imgEl.naturalWidth;
            c.height = imgEl.naturalHeight;
            const ctx = c.getContext('2d');
            if (ctx) {
                ctx.drawImage(imgEl, 0, 0);
                return c.toDataURL('image/png');
            }
        }
    } catch {
        // Canvas tainted by CORS -> try fetch fallback
    }
    return await imageUrlToDataUrl(src);
}

async function inlineVisibleImages(liveRoot, cloneRoot) {
    const liveImgs = Array.from(liveRoot.querySelectorAll('img'));
    const cloneImgs = Array.from(cloneRoot.querySelectorAll('img'));
    const tasks = [];

    for (let i = 0; i < cloneImgs.length; i++) {
        const cImg = cloneImgs[i];
        const lImg = liveImgs[i];
        const src = cImg.getAttribute('src') || lImg?.currentSrc || '';
        if (!src || src.startsWith('data:')) continue;
        cImg.loading = 'eager';
        cImg.decoding = 'sync';
        tasks.push((async () => {
            const dataUrl = lImg
                ? await elementImageToDataUrl(lImg)
                : await imageUrlToDataUrl(src);
            if (dataUrl) {
                cImg.setAttribute('src', dataUrl);
                cImg.removeAttribute('srcset');
            }
        })());
    }

    await Promise.allSettled(tasks);
}

const NON_VISUAL_METADATA_TAGS = new Set([
    'STYLE',
    'SCRIPT',
    'LINK',
    'META',
    'TEMPLATE',
    'DEFS',
    'LINEARGRADIENT',
    'RADIALGRADIENT',
    'CLIPPATH',
    'MASK',
    'SYMBOL',
    'STOP',
    'SOURCE',
    'TRACK',
]);

/**
 * Sanitizes a cloned .mes node strictly preserving WYSIWYG visibility:
 * - Regex-hidden & CSS-hidden elements (live computed display === 'none') are stripped verbatim
 * - Collapsed <details:not([open])> drop non-summary children so they stay collapsed
 * - Transient UI overlays (swipe arrows, jump flash, edit textarea) are stripped
 * - 2nd-row action buttons are KEPT by default (hidden only when hideActionsRow === true)
 */
export function prepareMessageCloneForCapture(cloneEl, { hideActionsRow = false, liveMesEl = null } = {}) {
    if (!cloneEl) return cloneEl;

    // 1. Lockstep-prune elements hidden in live DOM (regex-hidden blocks, hidden action icons, display:none cards)
    if (liveMesEl && typeof globalThis.getComputedStyle === 'function') {
        const liveNodes = liveMesEl.querySelectorAll('*');
        const cloneNodes = cloneEl.querySelectorAll('*');
        if (liveNodes.length === cloneNodes.length) {
            const toRemove = [];
            for (let i = 0; i < liveNodes.length; i++) {
                const liveNode = liveNodes[i];
                const tag = String(liveNode.tagName || '').toUpperCase();
                if (NON_VISUAL_METADATA_TAGS.has(tag)) continue;
                try {
                    const cs = globalThis.getComputedStyle(liveNode);
                    if (cs && cs.display === 'none') {
                        toRemove.push(cloneNodes[i]);
                    }
                } catch {}
            }
            for (const dead of toRemove) {
                if (dead.parentNode) dead.remove();
            }
        }
    }

    // 2. Uncontain any virtualized/content-visibility attributes from 3rd-party optimizers
    const contained = [cloneEl, ...cloneEl.querySelectorAll('.bai-bai-toolkit-long-chat-contained')];
    for (const node of contained) {
        node.classList?.remove('bai-bai-toolkit-long-chat-contained');
        node.style?.removeProperty?.('--bai-bai-toolkit-long-chat-mes-height');
    }
    cloneEl.classList?.remove('mlm-floor-jump-flash');

    // Remove transient navigation controls & non-content UI clutter
    const stripSelectors = [
        '.swipe_left',
        '.swipeRightBlock',
        '.edit_textarea',
        '.mes_edit_buttons',
        '.extraMesButtonsHint',
    ];
    for (const sel of stripSelectors) {
        cloneEl.querySelectorAll(sel).forEach(n => n.remove());
    }

    // Optional toggle (default OFF): hide 2nd-row action bar when requested
    if (hideActionsRow) {
        cloneEl.querySelectorAll('.ch_name .mes_buttons, .ch_name .lacommon--quickActions').forEach(n => n.remove());
    } else {
        // Restore spinning camera icon to clean static camera icon if currently capturing
        cloneEl.querySelectorAll(`.${BTN_CLASS}`).forEach((btn) => {
            btn.classList.remove('is-capturing', 'fa-spinner', 'fa-spin');
            btn.classList.add('fa-camera');
        });
    }

    // Preserve collapsed <details> state strictly (remove hidden body nodes inside closed details)
    for (const det of cloneEl.querySelectorAll('details:not([open])')) {
        const summary = det.querySelector(':scope > summary');
        for (const child of Array.from(det.childNodes)) {
            if (child !== summary) child.remove();
        }
    }

    // Strip empty reasoning disclosure if it has no visible text
    const reasoningDet = cloneEl.querySelector('.mes_reasoning_details');
    if (reasoningDet && !reasoningDet.querySelector('.mes_reasoning')?.textContent?.trim()) {
        reasoningDet.remove();
    }

    return cloneEl;
}

async function resolveWallpaperCssBackground() {
    const wp = extractActiveWallpaperUrl();
    if (!wp) return '';
    try {
        if (wp.type === 'video') {
            const v = wp.el;
            const c = document.createElement('canvas');
            c.width = Math.min(1280, v.videoWidth || 720);
            c.height = Math.round(c.width * ((v.videoHeight || 1280) / Math.max(1, v.videoWidth || 720)));
            const ctx = c.getContext('2d');
            if (ctx) {
                ctx.drawImage(v, 0, 0, c.width, c.height);
                return `linear-gradient(rgba(8, 11, 20, 0.36), rgba(8, 11, 20, 0.44)), url("${c.toDataURL('image/jpeg', 0.85)}") center / cover no-repeat`;
            }
        } else if (wp.type === 'img') {
            const dataUrl = await elementImageToDataUrl(wp.el);
            if (dataUrl) {
                return `linear-gradient(rgba(8, 11, 20, 0.36), rgba(8, 11, 20, 0.44)), url("${dataUrl}") center / cover no-repeat`;
            }
        } else if (wp.type === 'url') {
            const dataUrl = await imageUrlToDataUrl(wp.url);
            if (dataUrl) {
                return `linear-gradient(rgba(8, 11, 20, 0.36), rgba(8, 11, 20, 0.44)), url("${dataUrl}") center / cover no-repeat`;
            }
        }
    } catch {}
    return '';
}

export async function captureMessageBubble(mesEl, captureOpts = {}) {
    if (!mesEl) throw new Error('未找到目标消息气泡');
    const hideActionsRow = captureOpts.hideActionsRow ?? _opts.hideActionsRow;
    const format = (captureOpts.format ?? _opts.format) === 'jpeg' ? 'jpeg' : 'png';
    const bgMode = captureOpts.bgMode ?? _opts.bgMode ?? 'theme_dark';

    const snapdom = await loadSnapdom();
    const chatEl = document.getElementById('chat');
    const liveWidth = Math.max(280, Math.round(mesEl.getBoundingClientRect().width || chatEl?.clientWidth || 394));

    const clone = mesEl.cloneNode(true);
    prepareMessageCloneForCapture(clone, { hideActionsRow, liveMesEl: mesEl });

    // Pre-inline images from the live DOM into the clone
    await inlineVisibleImages(mesEl, clone);

    // Mount into offscreen wrapper -> capture frame -> #chat > .mes so even direct-child #chat > .mes CSS matches 1:1
    const stageHost = document.createElement('div');
    stageHost.setAttribute(STAGE_ATTR, '1');
    stageHost.style.cssText = [
        'position: fixed',
        'left: -100000px',
        'top: 0',
        `width: ${liveWidth + 20}px`,
        'height: auto',
        'max-height: none',
        'overflow: visible',
        'pointer-events: none',
        'contain: layout',
        'z-index: -1',
    ].join(';');

    const freezeStyle = document.createElement('style');
    freezeStyle.textContent = `
        [${STAGE_ATTR}="1"], [${STAGE_ATTR}="1"] * {
            content-visibility: visible !important;
            contain-intrinsic-size: none !important;
        }
        [${STAGE_ATTR}="1"] *,
        [${STAGE_ATTR}="1"] *::before,
        [${STAGE_ATTR}="1"] *::after {
            animation-play-state: paused !important;
            transition: none !important;
        }
    `;
    stageHost.appendChild(freezeStyle);

    const frame = document.createElement('div');
    frame.className = 'mlm-shot-capture-frame';
    const baseBgColor = bgMode === 'transparent' ? 'transparent' : resolveThemeBackdropColor();
    let frameBgStyle = bgMode === 'transparent' ? 'transparent' : baseBgColor;
    if (bgMode === 'wallpaper') {
        const wpBg = await resolveWallpaperCssBackground();
        if (wpBg) frameBgStyle = wpBg;
    }

    frame.style.cssText = [
        `width: ${liveWidth + 20}px`,
        'padding: 10px',
        'box-sizing: border-box',
        `background: ${frameBgStyle}`,
        'overflow: visible',
    ].join(';');

    const stageChat = document.createElement('div');
    stageChat.id = 'chat';
    if (chatEl?.className) {
        stageChat.className = Array.from(chatEl.classList)
            .filter(c => c !== 'bai-bai-toolkit-long-chat-render-optimized' && c !== 'bai-bai-toolkit-long-chat-bottom-anchored')
            .join(' ');
    }
    stageChat.style.cssText = [
        'display: block',
        `width: ${liveWidth}px`,
        'height: auto',
        'max-height: none',
        'min-height: 0',
        'margin: 0',
        'padding: 0',
        'background: transparent',
        'overflow: visible',
    ].join(';');

    clone.style.width = `${liveWidth}px`;
    clone.style.maxWidth = `${liveWidth}px`;
    clone.style.margin = '0';
    stageChat.appendChild(clone);
    frame.appendChild(stageChat);
    stageHost.appendChild(frame);
    document.body.appendChild(stageHost);

    try {
        // Wait for layout & fonts to settle
        const stagedImgs = Array.from(frame.querySelectorAll('img'));
        await Promise.allSettled([
            ...stagedImgs.map(im => im.decode?.().catch(() => {})),
            document.fonts?.ready?.catch?.(() => {}),
        ]);
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

        const rect = frame.getBoundingClientRect();
        const scale = computeSafeCaptureScale(rect.width, rect.height, 2);
        const snapOptions = {
            embedFonts: true,
            scale,
            backgroundColor: bgMode === 'transparent' ? null : baseBgColor,
            type: format,
            format,
            quality: format === 'jpeg' ? 0.92 : 1,
        };

        const blob = await snapdom.toBlob(frame, snapOptions);
        if (!blob || blob.size === 0) {
            throw new Error('生成截图数据为空');
        }

        const mimeType = format === 'jpeg' ? 'image/jpeg' : 'image/png';
        const fileName = buildScreenshotFilename(mesEl, format);
        const outW = Math.round(rect.width * scale);
        const outH = Math.round(rect.height * scale);

        return {
            blob,
            mimeType,
            fileName,
            width: outW,
            height: outH,
            scale,
            format,
            bgMode,
            hideActionsRow,
        };
    } finally {
        stageHost.remove();
    }
}

function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('图片编码失败'));
        reader.readAsDataURL(blob);
    });
}

async function saveCapturedBlob(blob, fileName, mimeType) {
    if (typeof globalThis.LukerAndroid?.saveFileFromDataUrl === 'function') {
        try {
            const dataUrl = await blobToDataUrl(blob);
            globalThis.LukerAndroid.saveFileFromDataUrl(dataUrl, fileName, mimeType);
            return 'luker';
        } catch (err) {
            warn(MODULE, 'LukerAndroid saveFileFromDataUrl failed, falling back to anchor download', { error: err?.message });
        }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return 'browser';
}

/* ─── Full-Size Preview Modal (Manual Save After Inspect) ────────────────────── */

export function closeScreenshotPreview() {
    const modal = document.getElementById(MODAL_ID);
    if (modal) {
        modal.classList.remove('open');
    }
    if (_previewState?.objectUrl) {
        try { URL.revokeObjectURL(_previewState.objectUrl); } catch {}
    }
    _previewState = null;
}

function ensurePreviewModalDom() {
    let modal = document.getElementById(MODAL_ID);
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = MODAL_ID;
    modal.innerHTML = `
        <div class="mlm-shot-sheet" role="dialog" aria-label="消息整条截图预览">
            <div class="mlm-shot-head">
                <div class="mlm-shot-head-left">
                    <span class="mlm-shot-title" id="mlm-shot-title">📷 整条消息截图预览</span>
                    <span class="mlm-shot-meta" id="mlm-shot-meta"></span>
                </div>
                <button type="button" class="mlm-shot-close" id="mlm-shot-close" title="关闭预览">✕</button>
            </div>

            <div class="mlm-shot-opts-bar">
                <label class="mlm-shot-opt-toggle">
                    <input type="checkbox" id="mlm-shot-opt-hide-act">
                    <span>隐藏第二排图标</span>
                </label>
                <div class="mlm-shot-opt-pills">
                    <select id="mlm-shot-opt-bg" class="mlm-shot-opt-select" title="截图底衬模式">
                        <option value="theme_dark">主题深底</option>
                        <option value="wallpaper">当前壁纸底</option>
                        <option value="transparent">透明底</option>
                    </select>
                    <select id="mlm-shot-opt-fmt" class="mlm-shot-opt-select" title="输出图片格式">
                        <option value="png">PNG 高清</option>
                        <option value="jpeg">JPG 轻量</option>
                    </select>
                    <button type="button" class="mlm-shot-opt-btn" id="mlm-shot-zoom-btn" title="切换适配宽度 / 原始缩放">1:1</button>
                </div>
            </div>

            <div class="mlm-shot-viewport" id="mlm-shot-viewport">
                <div class="mlm-shot-loading" id="mlm-shot-loading">
                    <i class="fa-solid fa-spinner fa-spin"></i>
                    <span>正在渲染整条消息长图...</span>
                </div>
                <img class="mlm-shot-img" id="mlm-shot-img" alt="消息截图预览" />
            </div>

            <div class="mlm-shot-foot">
                <button type="button" class="mlm-shot-btn" id="mlm-shot-cancel-btn">关闭</button>
                <button type="button" class="mlm-shot-btn" id="mlm-shot-copy-btn" style="display:none;">
                    <i class="fa-solid fa-copy"></i> 复制图片
                </button>
                <button type="button" class="mlm-shot-btn is-primary" id="mlm-shot-save-btn">
                    <i class="fa-solid fa-download"></i> 保存图片
                </button>
            </div>
        </div>
    `;
    document.body.appendChild(modal);

    modal.addEventListener('click', (ev) => {
        if (ev.target === modal) closeScreenshotPreview();
    });
    modal.querySelector('#mlm-shot-close')?.addEventListener('click', closeScreenshotPreview);
    modal.querySelector('#mlm-shot-cancel-btn')?.addEventListener('click', closeScreenshotPreview);

    const imgEl = modal.querySelector('#mlm-shot-img');
    const zoomBtn = modal.querySelector('#mlm-shot-zoom-btn');
    const toggleZoom = () => {
        if (!imgEl) return;
        const nextZoom = !imgEl.classList.contains('is-zoomed');
        imgEl.classList.toggle('is-zoomed', nextZoom);
        if (zoomBtn) zoomBtn.textContent = nextZoom ? '适应' : '1:1';
    };
    zoomBtn?.addEventListener('click', toggleZoom);
    imgEl?.addEventListener('click', toggleZoom);

    const reshootWithPreviewControls = async () => {
        if (!_previewState?.mesEl || _capturing) return;
        const hideAct = Boolean(modal.querySelector('#mlm-shot-opt-hide-act')?.checked);
        const bgMode = modal.querySelector('#mlm-shot-opt-bg')?.value || 'theme_dark';
        const format = modal.querySelector('#mlm-shot-opt-fmt')?.value === 'jpeg' ? 'jpeg' : 'png';
        await openScreenshotPreviewForMessage(_previewState.mesEl, {
            hideActionsRow: hideAct,
            bgMode,
            format,
        });
    };

    modal.querySelector('#mlm-shot-opt-hide-act')?.addEventListener('change', reshootWithPreviewControls);
    modal.querySelector('#mlm-shot-opt-bg')?.addEventListener('change', reshootWithPreviewControls);
    modal.querySelector('#mlm-shot-opt-fmt')?.addEventListener('change', reshootWithPreviewControls);

    modal.querySelector('#mlm-shot-save-btn')?.addEventListener('click', async () => {
        if (!_previewState?.blob) return;
        const btn = modal.querySelector('#mlm-shot-save-btn');
        if (btn) btn.disabled = true;
        try {
            await saveCapturedBlob(_previewState.blob, _previewState.fileName, _previewState.mimeType);
            globalThis.toastr?.success?.(`已保存截图：${_previewState.fileName}`, 'CN的模块化视觉中心');
        } catch (err) {
            globalThis.toastr?.error?.(`保存失败：${err?.message || err}`, 'CN的模块化视觉中心');
        } finally {
            if (btn) btn.disabled = false;
        }
    });

    modal.querySelector('#mlm-shot-copy-btn')?.addEventListener('click', async () => {
        if (!_previewState?.blob) return;
        try {
            let pngBlob = _previewState.blob;
            if (pngBlob.type !== 'image/png') {
                // Clipboard API requires image/png; re-encode via canvas if JPG
                const bmp = await createImageBitmap(pngBlob);
                const c = document.createElement('canvas');
                c.width = bmp.width;
                c.height = bmp.height;
                c.getContext('2d')?.drawImage(bmp, 0, 0);
                pngBlob = await new Promise(r => c.toBlob(r, 'image/png'));
            }
            if (pngBlob && typeof globalThis.ClipboardItem === 'function' && navigator.clipboard?.write) {
                await navigator.clipboard.write([new globalThis.ClipboardItem({ 'image/png': pngBlob })]);
                globalThis.toastr?.success?.('已复制整条截图到剪贴板', 'CN的模块化视觉中心');
            }
        } catch (err) {
            globalThis.toastr?.warning?.(`当前环境不支持直接复制图片，请点「保存图片」`, 'CN的模块化视觉中心');
        }
    });

    return modal;
}

export async function openScreenshotPreviewForMessage(mesEl, overrideOpts = null) {
    if (!mesEl || _capturing) return;
    _capturing = true;

    const modal = ensurePreviewModalDom();
    applyLukerSafeOverlayBox(modal);

    const hideActionsRow = overrideOpts?.hideActionsRow ?? _opts.hideActionsRow;
    const bgMode = overrideOpts?.bgMode ?? _opts.bgMode;
    const format = overrideOpts?.format ?? _opts.format;

    const mesId = mesEl.getAttribute('mesid') ?? '?';
    const titleEl = modal.querySelector('#mlm-shot-title');
    const metaEl = modal.querySelector('#mlm-shot-meta');
    const loadingEl = modal.querySelector('#mlm-shot-loading');
    const imgEl = modal.querySelector('#mlm-shot-img');
    const saveBtn = modal.querySelector('#mlm-shot-save-btn');
    const copyBtn = modal.querySelector('#mlm-shot-copy-btn');
    const zoomBtn = modal.querySelector('#mlm-shot-zoom-btn');

    const hideChk = modal.querySelector('#mlm-shot-opt-hide-act');
    if (hideChk) hideChk.checked = Boolean(hideActionsRow);
    const bgSel = modal.querySelector('#mlm-shot-opt-bg');
    if (bgSel) bgSel.value = bgMode;
    const fmtSel = modal.querySelector('#mlm-shot-opt-fmt');
    if (fmtSel) fmtSel.value = format;

    if (titleEl) titleEl.textContent = `📷 楼层 #${mesId} 整条消息截图`;
    if (metaEl) metaEl.textContent = '渲染中...';
    if (loadingEl) loadingEl.style.display = 'flex';
    if (imgEl) {
        imgEl.style.display = 'none';
        imgEl.classList.remove('is-zoomed');
    }
    if (zoomBtn) zoomBtn.textContent = '1:1';
    if (saveBtn) saveBtn.disabled = true;

    if (_previewState?.objectUrl) {
        try { URL.revokeObjectURL(_previewState.objectUrl); } catch {}
    }
    _previewState = { mesEl, blob: null, objectUrl: '', fileName: '', mimeType: '' };
    modal.classList.add('open');

    const triggerBtn = mesEl.querySelector(`.${BTN_CLASS}`);
    if (triggerBtn) {
        triggerBtn.classList.add('is-capturing', 'fa-spinner', 'fa-spin');
        triggerBtn.classList.remove('fa-camera');
    }

    try {
        const res = await captureMessageBubble(mesEl, { hideActionsRow, bgMode, format });
        const objectUrl = URL.createObjectURL(res.blob);
        _previewState = { ...res, mesEl, objectUrl };

        if (imgEl) {
            imgEl.src = objectUrl;
            imgEl.style.display = 'block';
        }
        if (loadingEl) loadingEl.style.display = 'none';
        if (metaEl) {
            metaEl.textContent = `${res.width}×${res.height} · ${formatByteSize(res.blob.size)}`;
        }
        if (saveBtn) saveBtn.disabled = false;
        if (copyBtn) {
            const canCopy = typeof globalThis.ClipboardItem === 'function' && typeof navigator.clipboard?.write === 'function';
            copyBtn.style.display = canCopy ? 'inline-flex' : 'none';
        }
        log(MODULE, 'Captured message screenshot', { mesId, width: res.width, height: res.height, bytes: res.blob.size });
    } catch (err) {
        warn(MODULE, 'Failed to capture message screenshot', { mesId, error: err?.message });
        if (loadingEl) {
            loadingEl.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i><span>截图渲染失败：${String(err?.message || err)}</span>`;
        }
        if (metaEl) metaEl.textContent = '渲染失败';
        globalThis.toastr?.error?.(`截图失败：${err?.message || err}`, 'CN的模块化视觉中心');
    } finally {
        _capturing = false;
        if (triggerBtn) {
            triggerBtn.classList.remove('is-capturing', 'fa-spinner', 'fa-spin');
            triggerBtn.classList.add('fa-camera');
        }
    }
}

/* ─── Action Bar Injection & Lifecycle ───────────────────────────────────────── */

export function ensureScreenshotButtonOnMessage(mesEl) {
    if (!_active || !mesEl || mesEl.classList?.contains('smallSysMes')) return null;
    const existing = mesEl.querySelector(`.${BTN_CLASS}`);
    if (existing) return existing;

    const host = mesEl.querySelector('.ch_name .mes_buttons')
        || mesEl.querySelector('.ch_name .extraMesButtons');
    if (!host) return null;

    const btn = document.createElement('div');
    btn.className = `mes_button ${BTN_CLASS} fa-solid fa-camera interactable`;
    btn.title = '快速截图整条消息';
    btn.setAttribute('role', 'button');
    btn.setAttribute('tabindex', '0');

    const editBtn = host.querySelector(':scope > .mes_edit');
    const hintBtn = host.querySelector(':scope > .extraMesButtonsHint');
    const copyBtn = host.querySelector(':scope > .mes_copy');
    const anchor = editBtn || copyBtn || hintBtn;
    if (anchor && anchor.parentElement === host) {
        host.insertBefore(btn, anchor);
    } else {
        host.appendChild(btn);
    }
    return btn;
}

export function injectScreenshotButtonsAll() {
    if (!_active || typeof document === 'undefined') return;
    document.querySelectorAll('#chat .mes:not(.smallSysMes)').forEach((mes) => {
        ensureScreenshotButtonOnMessage(mes);
    });
}

export function removeScreenshotButtonsAll() {
    if (typeof document === 'undefined') return;
    document.querySelectorAll(`#chat .${BTN_CLASS}`).forEach(el => el.remove());
}

export function isMessageScreenshotActive() {
    return _active;
}

function bindHostRenderEvents() {
    if (_boundHostEvents.length > 0) return;
    const ctx = globalThis.SillyTavern?.getContext?.();
    const es = ctx?.eventSource;
    const et = ctx?.event_types || ctx?.eventTypes;
    if (!es || !et) return;

    const onSingle = (id) => {
        if (!_active) return;
        const num = Number(id);
        if (Number.isFinite(num)) {
            const target = document.querySelector(`#chat .mes[mesid="${num}"]`);
            if (target) {
                ensureScreenshotButtonOnMessage(target);
                return;
            }
        }
        injectScreenshotButtonsAll();
    };
    const onAll = () => {
        if (!_active) return;
        setTimeout(() => injectScreenshotButtonsAll(), 40);
    };

    const pairs = [
        [et.CHAT_CHANGED, onAll],
        [et.CHARACTER_MESSAGE_RENDERED, onSingle],
        [et.USER_MESSAGE_RENDERED, onSingle],
        [et.MESSAGE_UPDATED, onSingle],
    ];
    for (const [name, fn] of pairs) {
        if (!name) continue;
        es.on(name, fn);
        _boundHostEvents.push({ es, name, fn });
    }
}

function unbindHostRenderEvents() {
    for (const { es, name, fn } of _boundHostEvents) {
        try {
            es.removeListener?.(name, fn);
            es.off?.(name, fn);
        } catch {}
    }
    _boundHostEvents = [];
}

export function activateMessageScreenshot(options = {}) {
    _opts = {
        hideActionsRow: Boolean(options.hideActionsRow),
        format: options.format === 'jpeg' ? 'jpeg' : 'png',
        bgMode: ['theme_dark', 'wallpaper', 'transparent'].includes(options.bgMode) ? options.bgMode : 'theme_dark',
    };

    const wasActive = _active;
    _active = true;

    if (!_clickBound) {
        _clickBound = (ev) => {
            if (!_active) return;
            const target = ev.target;
            if (!(target instanceof Element)) return;
            const btn = target.closest(`.${BTN_CLASS}`);
            if (!btn) return;
            ev.preventDefault();
            ev.stopImmediatePropagation();
            ev.stopPropagation();
            const mesEl = btn.closest('.mes');
            if (mesEl) {
                void openScreenshotPreviewForMessage(mesEl);
            }
        };
        document.addEventListener('click', _clickBound, true);
    }

    if (!_escBound) {
        _escBound = (ev) => {
            if (ev.key === 'Escape' && document.getElementById(MODAL_ID)?.classList.contains('open')) {
                closeScreenshotPreview();
            }
        };
        document.addEventListener('keydown', _escBound, true);
    }

    bindHostRenderEvents();
    injectScreenshotButtonsAll();
    if (!wasActive) {
        log(MODULE, 'Activated WYSIWYG full-message screenshot engine', _opts);
    }
}

export function deactivateMessageScreenshot() {
    _active = false;
    closeScreenshotPreview();
    unbindHostRenderEvents();
    if (_clickBound) {
        document.removeEventListener('click', _clickBound, true);
        _clickBound = null;
    }
    if (_escBound) {
        document.removeEventListener('keydown', _escBound, true);
        _escBound = null;
    }
    removeScreenshotButtonsAll();
}
