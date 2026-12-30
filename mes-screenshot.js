/**
 * @file mobilyze-lite-moonlit/mes-screenshot.js
 * @description One-tap WYSIWYG Full-Message Bubble Screenshot Engine for SillyTavern & Android Luker:
 *              - Injects a camera button (.mlm-mes-shot-btn) into each message's 2nd-row action bar
 *              - Clones the live rendered .mes DOM verbatim (preserves regex-hidden blocks, collapsed
 *                <details>, feathered avatars, glass header card, colored prose, and inline illustrations)
 *              - Immune to Luker mobile-styles.css `body.luker-immersive-mode #chat { max-height: ... !important }`
 *                viewport clamping via inline !important + high-specificity offscreen stage isolation
 *              - Explicit `dpr: 1` prevents 3.25x Android DPR canvas explosion
 *              - Automatic Crisp Tiled Streaming PNG Stitcher for ultra-long messages (>10,000 CSS px):
 *                keeps every intermediate canvas <= 6,000px (zero Android WebView 16,384px GPU blackout),
 *                renders seamless stacked tiles in preview, and supports BOTH single full-length PNG
 *                export AND multi-part high-DPI export
 */

'use strict';

import { log, warn } from './logger.js';

const MODULE                 = 'mes-shot';
const MODAL_ID               = 'mlm-shot-preview-modal';
const BTN_CLASS              = 'mlm-mes-shot-btn';
const STAGE_ATTR             = 'data-mlm-shot-stage';
const MAX_SINGLE_CANVAS_H    = 12000;
const MAX_CANVAS_W           = 4096;
const ULTRA_LONG_CSS_H       = 10000;
const TILE_MAX_OUT_H         = 6000;

let _active                  = false;
let _opts = {
    hideActionsRow: false,      // Default OFF: keep 2nd-row icons visible just as seen on screen
    format: 'png',              // 'png' | 'jpeg'
    bgMode: 'theme_dark',       // 'theme_dark' | 'wallpaper' | 'transparent'
};
let _snapdomMod              = null;
let _clickBound              = null;
let _escBound                = null;
let _boundHostEvents         = [];
let _capturing               = false;
let _previewState            = null;

function setImportantStyles(el, entries) {
    if (!el?.style) return;
    for (const [prop, value] of entries) {
        if (typeof el.style.setProperty === 'function') {
            el.style.setProperty(prop, String(value), 'important');
        } else {
            el.style[prop] = String(value);
        }
    }
}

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
    const maxByH = MAX_SINGLE_CANVAS_H / h;
    const maxByW = MAX_CANVAS_W / w;
    const raw = Math.min(pref, maxByH, maxByW);
    return Math.max(0.75, Math.floor(raw * 20) / 20);
}

export function computeTiledCapturePlan(width, height, preferredScale = 2) {
    const w = Math.max(1, Math.ceil(Number(width) || 394));
    const h = Math.max(1, Math.ceil(Number(height) || 200));

    if (h <= ULTRA_LONG_CSS_H) {
        const scale = computeSafeCaptureScale(w, h, preferredScale);
        return {
            tiled: false,
            scale,
            sliceCount: 1,
            slices: [{ index: 0, y: 0, height: h }],
        };
    }

    // Ultra-long message (>10,000 CSS px): preserve crisp readable typography (1.25x-1.5x)
    // and split into safe <= 6,000px vertical canvas tiles to avoid Android GPU 16,384px limits.
    const desiredScale = h > 22000 ? 1.25 : 1.5;
    const scale = Math.min(desiredScale, Math.floor((MAX_CANVAS_W / w) * 20) / 20);
    const maxSliceCssH = Math.max(800, Math.floor(TILE_MAX_OUT_H / scale));
    const slices = [];
    for (let y = 0; y < h; y += maxSliceCssH) {
        slices.push({
            index: slices.length,
            y,
            height: Math.min(maxSliceCssH, h - y),
        });
    }
    return {
        tiled: slices.length > 1,
        scale,
        sliceCount: slices.length,
        slices,
    };
}

export function buildScreenshotFilename(mesEl, format = 'png', now = new Date(), partSuffix = '') {
    const pad = (n) => String(n).padStart(2, '0');
    const rawName = (mesEl?.querySelector?.('.name_text')?.textContent || 'chat').trim();
    const safeName = rawName.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').slice(0, 28) || 'chat';
    const mesId = mesEl?.getAttribute?.('mesid') ?? '0';
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const ext = format === 'jpeg' ? 'jpg' : 'png';
    return `${safeName}-楼层${mesId}-${stamp}${partSuffix}.${ext}`;
}

function formatByteSize(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

/* ─── Pure-JS Streaming PNG Stitcher (Zero Giant Canvas / Zero Dependencies) ─── */

let _crcTable = null;
function getCrc32Table() {
    if (_crcTable) return _crcTable;
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) {
            c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        }
        table[n] = c >>> 0;
    }
    _crcTable = table;
    return table;
}

function computeCrc32(bytes, seed = 0xffffffff) {
    const table = getCrc32Table();
    let c = seed >>> 0;
    for (let i = 0; i < bytes.length; i++) {
        c = table[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
}

function writeU32BE(buf, offset, val) {
    buf[offset]     = (val >>> 24) & 0xff;
    buf[offset + 1] = (val >>> 16) & 0xff;
    buf[offset + 2] = (val >>> 8) & 0xff;
    buf[offset + 3] = val & 0xff;
}

function buildPngChunk(typeAscii, payload) {
    const len = payload.byteLength;
    const out = new Uint8Array(12 + len);
    writeU32BE(out, 0, len);
    out[4] = typeAscii.charCodeAt(0);
    out[5] = typeAscii.charCodeAt(1);
    out[6] = typeAscii.charCodeAt(2);
    out[7] = typeAscii.charCodeAt(3);
    out.set(payload, 8);
    const crc = computeCrc32(out.subarray(4, 8 + len));
    writeU32BE(out, 8 + len, crc);
    return out;
}

/**
 * Streams RGBA strip buffers into a single valid RFC-2083 lossless PNG Blob
 * using native CompressionStream('deflate') (ZLIB stream), keeping peak RAM low.
 * @param {number} width
 * @param {number} totalHeight
 * @param {AsyncIterable<{rgba: Uint8Array|Uint8ClampedArray, height: number}>|Iterable<{rgba: Uint8Array|Uint8ClampedArray, height: number}>} strips
 * @returns {Promise<Blob>}
 */
export async function encodeRgbaStripsToPng(width, totalHeight, strips) {
    if (typeof CompressionStream !== 'function') {
        throw new Error('当前 WebView 不支持流式 PNG 拼接');
    }
    let w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(totalHeight));

    const cs = new CompressionStream('deflate');
    const writer = cs.writable.getWriter();
    const reader = cs.readable.getReader();

    const idatChunks = [];
    const readLoop = (async () => {
        for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            if (value && value.byteLength > 0) {
                idatChunks.push(buildPngChunk('IDAT', value));
            }
        }
    })();

    let writtenRows = 0;
    let lockedWidth = 0;
    try {
        for await (const strip of strips) {
            if (!strip || !strip.rgba || strip.height <= 0) continue;
            if (!lockedWidth) {
                lockedWidth = Number.isFinite(strip.width) && strip.width > 0
                    ? Math.floor(strip.width)
                    : w;
                w = lockedWidth;
            }
            const rowBytes = w * 4;
            const stride = rowBytes + 1;
            const sh = Math.min(strip.height, h - writtenRows);
            if (sh <= 0) break;
            // Feed in 256-row sub-batches to keep peak intermediate scanline allocation tiny (~1MB)
            const batchRows = 256;
            for (let y0 = 0; y0 < sh; y0 += batchRows) {
                const rows = Math.min(batchRows, sh - y0);
                const scanBuf = new Uint8Array(rows * stride);
                for (let r = 0; r < rows; r++) {
                    const srcOff = (y0 + r) * rowBytes;
                    const dstOff = r * stride;
                    scanBuf[dstOff] = 0; // PNG filter type 0 (None)
                    scanBuf.set(strip.rgba.subarray(srcOff, srcOff + rowBytes), dstOff + 1);
                }
                await writer.write(scanBuf);
            }
            writtenRows += sh;
        }
        await writer.close();
    } catch (err) {
        try { await writer.abort(err); } catch {}
        throw err;
    }

    await readLoop;

    const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const ihdrPayload = new Uint8Array(13);
    writeU32BE(ihdrPayload, 0, lockedWidth || w);
    writeU32BE(ihdrPayload, 4, writtenRows || h);
    ihdrPayload[8] = 8;  // 8-bit depth
    ihdrPayload[9] = 6;  // RGBA
    ihdrPayload[10] = 0; // Deflate
    ihdrPayload[11] = 0; // Standard filter
    ihdrPayload[12] = 0; // Non-interlaced

    const parts = [
        signature,
        buildPngChunk('IHDR', ihdrPayload),
        ...idatChunks,
        buildPngChunk('IEND', new Uint8Array(0)),
    ];
    return new Blob(parts, { type: 'image/png' });
}

function canvasToBlobAsync(canvas, mimeType, quality) {
    return new Promise((resolve, reject) => {
        canvas.toBlob((b) => {
            if (b && b.size > 0) resolve(b);
            else reject(new Error('画布导出图片为空'));
        }, mimeType, quality);
    });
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
                return `rgb(${Math.min(48, r)}, ${Math.min(54, g)}, ${Math.min(68, b)})`;
            }
            if (/^#[0-9a-f]{3,6}$/i.test(c)) return c;
        }
    } catch {}
    return '#0d111a';
}

function extractActiveWallpaperUrl() {
    try {
        const umbImg = document.querySelector('#st-umb-root img');
        if (umbImg instanceof HTMLImageElement && umbImg.complete && umbImg.naturalWidth > 0) {
            return { type: 'img', el: umbImg };
        }
        const umbVideo = document.querySelector('#st-umb-root video');
        if (umbVideo instanceof HTMLVideoElement && umbVideo.videoWidth > 0) {
            return { type: 'video', el: umbVideo };
        }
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

    const contained = [cloneEl, ...cloneEl.querySelectorAll('.bai-bai-toolkit-long-chat-contained')];
    for (const node of contained) {
        node.classList?.remove('bai-bai-toolkit-long-chat-contained');
        node.style?.removeProperty?.('--bai-bai-toolkit-long-chat-mes-height');
    }
    cloneEl.classList?.remove('mlm-floor-jump-flash');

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

    if (hideActionsRow) {
        cloneEl.querySelectorAll('.ch_name .mes_buttons, .ch_name .lacommon--quickActions').forEach(n => n.remove());
    } else {
        cloneEl.querySelectorAll(`.${BTN_CLASS}`).forEach((btn) => {
            btn.classList.remove('is-capturing', 'fa-spinner', 'fa-spin');
            btn.classList.add('fa-camera');
        });
    }

    for (const det of cloneEl.querySelectorAll('details:not([open])')) {
        const summary = det.querySelector(':scope > summary');
        for (const child of Array.from(det.childNodes)) {
            if (child !== summary) child.remove();
        }
    }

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

async function measureBlobDimensions(blob, fallbackW, fallbackH) {
    if (typeof globalThis.createImageBitmap === 'function') {
        try {
            const bmp = await globalThis.createImageBitmap(blob);
            const w = bmp.width || fallbackW;
            const h = bmp.height || fallbackH;
            bmp.close?.();
            return { width: w, height: h };
        } catch {}
    }
    return { width: fallbackW, height: fallbackH };
}

export async function captureMessageBubble(mesEl, captureOpts = {}) {
    if (!mesEl) throw new Error('未找到目标消息气泡');
    const hideActionsRow = captureOpts.hideActionsRow ?? _opts.hideActionsRow;
    const format = (captureOpts.format ?? _opts.format) === 'jpeg' ? 'jpeg' : 'png';
    const bgMode = captureOpts.bgMode ?? _opts.bgMode ?? 'theme_dark';
    const onProgress = typeof captureOpts.onProgress === 'function' ? captureOpts.onProgress : null;

    const snapdom = await loadSnapdom();
    const chatEl = document.getElementById('chat');
    const liveWidth = Math.max(280, Math.round(mesEl.getBoundingClientRect().width || chatEl?.clientWidth || 394));

    const clone = mesEl.cloneNode(true);
    prepareMessageCloneForCapture(clone, { hideActionsRow, liveMesEl: mesEl });

    await inlineVisibleImages(mesEl, clone);

    // Mount into offscreen wrapper -> capture frame -> #chat > .mes so every #chat .mes CSS rule
    // matches 1:1 while ALL #chat height/max-height/overflow viewport clamps (including Luker
    // mobile-styles.css `body.luker-immersive-mode #chat { max-height: ... !important }`) are defeated.
    const stageHost = document.createElement('div');
    stageHost.setAttribute(STAGE_ATTR, '1');
    setImportantStyles(stageHost, [
        ['position', 'absolute'],
        ['left', '-100000px'],
        ['top', '0'],
        ['width', `${liveWidth + 20}px`],
        ['height', 'auto'],
        ['max-height', 'none'],
        ['min-height', '0'],
        ['overflow', 'visible'],
        ['overflow-x', 'visible'],
        ['overflow-y', 'visible'],
        ['pointer-events', 'none'],
        ['contain', 'none'],
        ['z-index', '-1'],
    ]);

    const freezeStyle = document.createElement('style');
    freezeStyle.textContent = `
        [${STAGE_ATTR}="1"], [${STAGE_ATTR}="1"] * {
            content-visibility: visible !important;
            contain-intrinsic-size: none !important;
            contain-intrinsic-block-size: none !important;
        }
        body [${STAGE_ATTR}="1"] > .mlm-shot-capture-frame,
        body.luker-immersive-mode [${STAGE_ATTR}="1"] > .mlm-shot-capture-frame,
        body.mlm-active [${STAGE_ATTR}="1"] > .mlm-shot-capture-frame {
            display: block !important;
            height: auto !important;
            max-height: none !important;
            min-height: 0 !important;
            overflow: visible !important;
        }
        body [${STAGE_ATTR}="1"] #chat,
        body.luker-immersive-mode [${STAGE_ATTR}="1"] #chat,
        body.mlm-active [${STAGE_ATTR}="1"] #chat,
        body.mlm-active.mlm-topbar-enabled.mlm-topbar-push.mlm-topbar-open [${STAGE_ATTR}="1"] #chat {
            display: block !important;
            position: static !important;
            top: auto !important;
            right: auto !important;
            bottom: auto !important;
            left: auto !important;
            width: ${liveWidth}px !important;
            max-width: ${liveWidth}px !important;
            height: auto !important;
            max-height: none !important;
            min-height: 0 !important;
            flex: none !important;
            margin: 0 !important;
            padding: 0 !important;
            border: none !important;
            background: transparent !important;
            backdrop-filter: none !important;
            -webkit-backdrop-filter: none !important;
            overflow: visible !important;
            overflow-x: visible !important;
            overflow-y: visible !important;
        }
        [${STAGE_ATTR}="1"] #chat > .mes {
            height: auto !important;
            max-height: none !important;
            min-height: 0 !important;
            overflow: visible !important;
            contain: none !important;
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

    setImportantStyles(frame, [
        ['display', 'block'],
        ['width', `${liveWidth + 20}px`],
        ['height', 'auto'],
        ['max-height', 'none'],
        ['min-height', '0'],
        ['padding', '10px'],
        ['margin', '0'],
        ['box-sizing', 'border-box'],
        ['background', frameBgStyle],
        ['overflow', 'visible'],
        ['overflow-x', 'visible'],
        ['overflow-y', 'visible'],
    ]);

    const stageChat = document.createElement('div');
    stageChat.id = 'chat';
    if (chatEl?.className) {
        stageChat.className = Array.from(chatEl.classList)
            .filter(c => c !== 'bai-bai-toolkit-long-chat-render-optimized' && c !== 'bai-bai-toolkit-long-chat-bottom-anchored')
            .join(' ');
    }
    setImportantStyles(stageChat, [
        ['display', 'block'],
        ['position', 'static'],
        ['top', 'auto'],
        ['right', 'auto'],
        ['bottom', 'auto'],
        ['left', 'auto'],
        ['width', `${liveWidth}px`],
        ['max-width', `${liveWidth}px`],
        ['height', 'auto'],
        ['max-height', 'none'],
        ['min-height', '0'],
        ['flex', 'none'],
        ['margin', '0'],
        ['padding', '0'],
        ['border', 'none'],
        ['background', 'transparent'],
        ['backdrop-filter', 'none'],
        ['-webkit-backdrop-filter', 'none'],
        ['overflow', 'visible'],
        ['overflow-x', 'visible'],
        ['overflow-y', 'visible'],
    ]);

    setImportantStyles(clone, [
        ['width', `${liveWidth}px`],
        ['max-width', `${liveWidth}px`],
        ['height', 'auto'],
        ['max-height', 'none'],
        ['margin', '0'],
        ['overflow', 'visible'],
        ['content-visibility', 'visible'],
        ['contain', 'none'],
    ]);

    stageChat.appendChild(clone);
    frame.appendChild(stageChat);
    stageHost.appendChild(frame);
    document.body.appendChild(stageHost);

    try {
        const stagedImgs = Array.from(frame.querySelectorAll('img'));
        await Promise.allSettled([
            ...stagedImgs.map(im => im.decode?.().catch(() => {})),
            document.fonts?.ready?.catch?.(() => {}),
        ]);
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

        // Defensive full-height verification: defeat any unexpected 3rd-party height clamp
        let rect = frame.getBoundingClientRect();
        const cloneRect = clone.getBoundingClientRect();
        const trueContentH = Math.max(cloneRect.height || 0, clone.scrollHeight || 0);
        const trueFrameH = Math.max(rect.height || 0, frame.scrollHeight || 0, trueContentH + 20);
        if (trueFrameH > (rect.height || 0) + 2) {
            setImportantStyles(stageChat, [['height', `${Math.ceil(trueContentH)}px`]]);
            setImportantStyles(frame, [['height', `${Math.ceil(trueFrameH)}px`]]);
            await new Promise(r => requestAnimationFrame(r));
            rect = frame.getBoundingClientRect();
        }

        const cssW = Math.max(1, Math.ceil(rect.width || liveWidth + 20));
        const cssH = Math.max(1, Math.ceil(Math.max(rect.height || 0, trueFrameH)));
        const plan = computeTiledCapturePlan(cssW, cssH, 2);
        const snapBg = bgMode === 'transparent' ? null : baseBgColor;
        const captureTime = new Date();

        if (!plan.tiled) {
            const snapOptions = {
                embedFonts: true,
                dpr: 1,
                scale: plan.scale,
                backgroundColor: snapBg,
                type: format,
                format,
                quality: format === 'jpeg' ? 0.92 : 1,
            };

            const blob = await snapdom.toBlob(frame, snapOptions);
            if (!blob || blob.size === 0) {
                throw new Error('生成截图数据为空');
            }

            const mimeType = format === 'jpeg' ? 'image/jpeg' : 'image/png';
            const fileName = buildScreenshotFilename(mesEl, format, captureTime);
            const fallbackW = Math.round(cssW * plan.scale);
            const fallbackH = Math.round(cssH * plan.scale);
            const dims = await measureBlobDimensions(blob, fallbackW, fallbackH);

            return {
                blob,
                mimeType,
                fileName,
                width: dims.width,
                height: dims.height,
                scale: plan.scale,
                format,
                bgMode,
                hideActionsRow,
                tiled: false,
                tiles: [],
            };
        }

        // Ultra-long message (>10,000 CSS px): capture SVG once, rasterize crisp <= 6,000px tiles,
        // stream-stitch into ONE complete lossless PNG, and retain per-tile blobs for lag-free preview & split save.
        onProgress?.(`正在构建超长消息画布（共 ${plan.sliceCount} 段）...`);
        const snap = await snapdom(frame, {
            embedFonts: true,
            dpr: 1,
            scale: 1,
            backgroundColor: snapBg,
        });

        const vbW = Number.isFinite(snap?.meta?.vbW) && snap.meta.vbW > 0 ? snap.meta.vbW : cssW;
        const vbH = Number.isFinite(snap?.meta?.vbH) && snap.meta.vbH > 0 ? snap.meta.vbH : cssH;
        const vbPlan = computeTiledCapturePlan(vbW, vbH, 2);

        const tileMime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
        const tileQuality = format === 'jpeg' ? 0.92 : 1;
        const tiles = [];
        let stitchedW = Math.max(1, Math.round(vbW * vbPlan.scale));
        let stitchedH = 0;

        // First rasterize tiles sequentially, collecting per-tile preview blobs & streaming scanlines into PNG.
        // We compute exact total pixel height first from the scale so IHDR height matches 1:1.
        const plannedTileHeights = [];
        for (const sl of vbPlan.slices) {
            plannedTileHeights.push(Math.max(1, Math.round(sl.height * vbPlan.scale)));
        }
        const expectedTotalH = plannedTileHeights.reduce((a, b) => a + b, 0);

        const stripGenerator = (async function* generateStrips() {
            for (let i = 0; i < vbPlan.slices.length; i++) {
                const sl = vbPlan.slices[i];
                onProgress?.(`正在分段渲染超长消息（${i + 1} / ${vbPlan.slices.length}）...`);
                const tileCanvas = await snap.toCanvas({
                    crop: { x: 0, y: sl.y, width: vbW, height: sl.height },
                    dpr: 1,
                    scale: vbPlan.scale,
                    backgroundColor: snapBg,
                });

                const targetW = i === 0 ? tileCanvas.width : stitchedW;
                if (i === 0) stitchedW = targetW;
                const targetH = tileCanvas.height;

                // Normalize width strictly to stitchedW in case of subpixel rounding on any strip
                let srcCanvas = tileCanvas;
                let normalizedCanvas = null;
                if (tileCanvas.width !== stitchedW) {
                    normalizedCanvas = document.createElement('canvas');
                    normalizedCanvas.width = stitchedW;
                    normalizedCanvas.height = targetH;
                    const nCtx = normalizedCanvas.getContext('2d');
                    if (nCtx) {
                        if (snapBg) {
                            nCtx.fillStyle = snapBg;
                            nCtx.fillRect(0, 0, stitchedW, targetH);
                        }
                        nCtx.drawImage(tileCanvas, 0, 0, stitchedW, targetH);
                        srcCanvas = normalizedCanvas;
                    }
                }

                const ctx2d = srcCanvas.getContext('2d', { willReadFrequently: true });
                const imgData = ctx2d.getImageData(0, 0, stitchedW, targetH);
                const tileBlob = await canvasToBlobAsync(srcCanvas, tileMime, tileQuality);
                tiles.push({
                    index: i,
                    total: vbPlan.slices.length,
                    blob: tileBlob,
                    mimeType: tileMime,
                    width: stitchedW,
                    height: targetH,
                    fileName: buildScreenshotFilename(mesEl, format, captureTime, `-第${i + 1}段`),
                });
                stitchedH += targetH;

                tileCanvas.width = 0;
                tileCanvas.height = 0;
                if (normalizedCanvas) {
                    normalizedCanvas.width = 0;
                    normalizedCanvas.height = 0;
                }

                yield { rgba: imgData.data, width: stitchedW, height: targetH };
            }
        })();

        const fullPngBlob = await encodeRgbaStripsToPng(stitchedW, expectedTotalH + vbPlan.slices.length * 4, stripGenerator);
        const finalBlob = await patchPngHeightIfNeeded(fullPngBlob, stitchedW, stitchedH);
        const fullFileName = buildScreenshotFilename(mesEl, 'png', captureTime);

        return {
            blob: finalBlob,
            mimeType: 'image/png',
            fileName: fullFileName,
            width: stitchedW,
            height: stitchedH,
            scale: vbPlan.scale,
            format: 'png',
            requestedFormat: format,
            bgMode,
            hideActionsRow,
            tiled: true,
            tiles,
        };
    } finally {
        stageHost.remove();
    }
}

async function patchPngHeightIfNeeded(blob, width, actualHeight) {
    // IHDR sits at bytes 8..32 (payload bytes 16..28, height at 20..23, CRC at 29..32)
    const headBytes = new Uint8Array(await blob.slice(0, 33).arrayBuffer());
    const dv = new DataView(headBytes.buffer, headBytes.byteOffset, headBytes.byteLength);
    const curH = dv.getUint32(20, false);
    if (curH === actualHeight) return blob;
    writeU32BE(headBytes, 16, width);
    writeU32BE(headBytes, 20, actualHeight);
    const crc = computeCrc32(headBytes.subarray(12, 29));
    writeU32BE(headBytes, 29, crc);
    return new Blob([headBytes, blob.slice(33)], { type: 'image/png' });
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

function revokePreviewUrls(state) {
    if (!state) return;
    if (state.objectUrl) {
        try { URL.revokeObjectURL(state.objectUrl); } catch {}
    }
    if (Array.isArray(state.tileUrls)) {
        for (const u of state.tileUrls) {
            try { URL.revokeObjectURL(u); } catch {}
        }
    }
}

export function closeScreenshotPreview() {
    const modal = document.getElementById(MODAL_ID);
    if (modal) {
        modal.classList.remove('open');
        const stackEl = modal.querySelector('#mlm-shot-stack');
        if (stackEl) {
            stackEl.querySelectorAll('.mlm-shot-img.is-tile').forEach(el => el.remove());
            stackEl.classList.remove('is-open', 'is-zoomed');
        }
    }
    revokePreviewUrls(_previewState);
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
                    <span id="mlm-shot-loading-text">正在渲染整条消息长图...</span>
                </div>
                <div class="mlm-shot-stack" id="mlm-shot-stack">
                    <img class="mlm-shot-img" id="mlm-shot-img" alt="消息截图预览" />
                </div>
            </div>

            <div class="mlm-shot-foot">
                <button type="button" class="mlm-shot-btn" id="mlm-shot-cancel-btn">关闭</button>
                <button type="button" class="mlm-shot-btn" id="mlm-shot-copy-btn" style="display:none;">
                    <i class="fa-solid fa-copy"></i> 复制图片
                </button>
                <button type="button" class="mlm-shot-btn" id="mlm-shot-save-tiles-btn" style="display:none;">
                    <i class="fa-solid fa-layer-group"></i> 分段保存
                </button>
                <button type="button" class="mlm-shot-btn is-primary" id="mlm-shot-save-btn">
                    <i class="fa-solid fa-download"></i> 保存长图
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

    const viewportEl = modal.querySelector('#mlm-shot-viewport');
    const stackEl = modal.querySelector('#mlm-shot-stack');
    const imgEl = modal.querySelector('#mlm-shot-img');
    const zoomBtn = modal.querySelector('#mlm-shot-zoom-btn');
    const toggleZoom = () => {
        if (!stackEl) return;
        const nextZoom = !stackEl.classList.contains('is-zoomed');
        stackEl.classList.toggle('is-zoomed', nextZoom);
        imgEl?.classList.toggle('is-zoomed', nextZoom);
        viewportEl?.classList.toggle('is-zoomed-view', nextZoom);
        if (zoomBtn) zoomBtn.textContent = nextZoom ? '适应' : '1:1';
    };
    zoomBtn?.addEventListener('click', toggleZoom);
    stackEl?.addEventListener('click', toggleZoom);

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
            globalThis.toastr?.success?.(`已保存整条长图：${_previewState.fileName}`, 'CN的模块化视觉中心');
        } catch (err) {
            globalThis.toastr?.error?.(`保存失败：${err?.message || err}`, 'CN的模块化视觉中心');
        } finally {
            if (btn) btn.disabled = false;
        }
    });

    modal.querySelector('#mlm-shot-save-tiles-btn')?.addEventListener('click', async () => {
        const tiles = _previewState?.tiles;
        if (!Array.isArray(tiles) || tiles.length === 0) return;
        const btn = modal.querySelector('#mlm-shot-save-tiles-btn');
        if (btn) btn.disabled = true;
        try {
            for (let i = 0; i < tiles.length; i++) {
                const t = tiles[i];
                await saveCapturedBlob(t.blob, t.fileName, t.mimeType);
                if (i < tiles.length - 1) {
                    await new Promise(r => setTimeout(r, 220));
                }
            }
            globalThis.toastr?.success?.(`已分段保存全部 ${tiles.length} 张高清截图`, 'CN的模块化视觉中心');
        } catch (err) {
            globalThis.toastr?.error?.(`分段保存失败：${err?.message || err}`, 'CN的模块化视觉中心');
        } finally {
            if (btn) btn.disabled = false;
        }
    });

    modal.querySelector('#mlm-shot-copy-btn')?.addEventListener('click', async () => {
        if (!_previewState?.blob) return;
        try {
            let pngBlob = _previewState.blob;
            if (pngBlob.type !== 'image/png') {
                const bmp = await createImageBitmap(pngBlob);
                const c = document.createElement('canvas');
                c.width = bmp.width;
                c.height = bmp.height;
                c.getContext('2d')?.drawImage(bmp, 0, 0);
                bmp.close?.();
                pngBlob = await new Promise(r => c.toBlob(r, 'image/png'));
            }
            if (pngBlob && typeof globalThis.ClipboardItem === 'function' && navigator.clipboard?.write) {
                await navigator.clipboard.write([new globalThis.ClipboardItem({ 'image/png': pngBlob })]);
                globalThis.toastr?.success?.('已复制整条截图到剪贴板', 'CN的模块化视觉中心');
            }
        } catch {
            globalThis.toastr?.warning?.('当前环境不支持直接复制图片，请点「保存长图」', 'CN的模块化视觉中心');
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
    const loadingTextEl = modal.querySelector('#mlm-shot-loading-text');
    const viewportEl = modal.querySelector('#mlm-shot-viewport');
    const stackEl = modal.querySelector('#mlm-shot-stack');
    const imgEl = modal.querySelector('#mlm-shot-img');
    const saveBtn = modal.querySelector('#mlm-shot-save-btn');
    const saveTilesBtn = modal.querySelector('#mlm-shot-save-tiles-btn');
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
    if (loadingEl) {
        loadingEl.style.display = 'flex';
        if (loadingTextEl) loadingTextEl.textContent = '正在渲染整条消息长图...';
    }
    if (viewportEl) {
        viewportEl.scrollTop = 0;
        viewportEl.scrollLeft = 0;
        viewportEl.classList.remove('is-zoomed-view');
    }
    if (stackEl) {
        stackEl.classList.remove('is-open', 'is-zoomed');
        stackEl.querySelectorAll('.mlm-shot-img.is-tile').forEach(el => el.remove());
    }
    if (imgEl) {
        imgEl.style.display = 'none';
        imgEl.classList.remove('is-zoomed');
    }
    if (zoomBtn) zoomBtn.textContent = '1:1';
    if (saveBtn) saveBtn.disabled = true;
    if (saveTilesBtn) {
        saveTilesBtn.style.display = 'none';
        saveTilesBtn.disabled = true;
    }

    revokePreviewUrls(_previewState);
    _previewState = { mesEl, blob: null, objectUrl: '', tileUrls: [], tiles: [], fileName: '', mimeType: '' };
    modal.classList.add('open');

    const triggerBtn = mesEl.querySelector(`.${BTN_CLASS}`);
    if (triggerBtn) {
        triggerBtn.classList.add('is-capturing', 'fa-spinner', 'fa-spin');
        triggerBtn.classList.remove('fa-camera');
    }

    try {
        const res = await captureMessageBubble(mesEl, {
            hideActionsRow,
            bgMode,
            format,
            onProgress: (msg) => {
                if (loadingTextEl) loadingTextEl.textContent = msg;
                if (metaEl) metaEl.textContent = msg;
            },
        });

        const objectUrl = URL.createObjectURL(res.blob);
        const tileUrls = [];

        if (res.tiled && Array.isArray(res.tiles) && res.tiles.length > 1 && stackEl) {
            if (imgEl) imgEl.style.display = 'none';
            for (const tile of res.tiles) {
                const tu = URL.createObjectURL(tile.blob);
                tileUrls.push(tu);
                const tImg = document.createElement('img');
                tImg.className = 'mlm-shot-img is-tile';
                tImg.alt = `消息截图第 ${tile.index + 1}/${tile.total} 段`;
                tImg.src = tu;
                stackEl.appendChild(tImg);
            }
            stackEl.classList.add('is-open');
        } else if (imgEl && stackEl) {
            imgEl.src = objectUrl;
            imgEl.style.display = 'block';
            stackEl.classList.add('is-open');
        }

        _previewState = { ...res, mesEl, objectUrl, tileUrls };

        if (loadingEl) loadingEl.style.display = 'none';
        if (metaEl) {
            const tileNote = res.tiled && res.tiles?.length > 1 ? ` · ${res.tiles.length}段无损拼接` : '';
            metaEl.textContent = `${res.width}×${res.height}${tileNote} · ${formatByteSize(res.blob.size)}`;
        }
        if (saveBtn) saveBtn.disabled = false;
        if (saveTilesBtn) {
            if (res.tiled && res.tiles?.length > 1) {
                saveTilesBtn.style.display = 'inline-flex';
                saveTilesBtn.disabled = false;
                saveTilesBtn.innerHTML = `<i class="fa-solid fa-layer-group"></i> 分段保存 (${res.tiles.length}张)`;
            } else {
                saveTilesBtn.style.display = 'none';
            }
        }
        if (copyBtn) {
            const canCopy = !res.tiled
                && typeof globalThis.ClipboardItem === 'function'
                && typeof navigator.clipboard?.write === 'function';
            copyBtn.style.display = canCopy ? 'inline-flex' : 'none';
        }
        log(MODULE, 'Captured message screenshot', {
            mesId,
            width: res.width,
            height: res.height,
            bytes: res.blob.size,
            tiled: res.tiled,
            tiles: res.tiles?.length || 1,
        });
    } catch (err) {
        warn(MODULE, 'Failed to capture message screenshot', { mesId, error: err?.message });
        if (loadingEl) {
            loadingEl.style.display = 'flex';
            if (loadingTextEl) {
                loadingTextEl.textContent = `截图渲染失败：${String(err?.message || err)}`;
            }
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
        _boundHostEvents.push({ es, name, fn });
        es.on(name, fn);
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
