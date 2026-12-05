/**
 * @file mobilyze-lite-moonlit/media-background.js
 * @description Fused Universal Media Background (Module 12) ported from st-universal-media-background.
 *              - 100% data compatible with extensionSettings.st_universal_media_background,
 *                IndexedDB ST_UMB_MediaStore, chatMetadata.st_umb_binding, and Antigravity bridge.
 *              - Zero-transcode playback for all image / GIF / APNG / WebP / AVIF / MP4 / WebM / MOV / MKV files.
 *              - Luker-safe full-viewport positioning for #st-umb-root (immune to mobile html 0px clip trap).
 *              - Automatic conflict guard if standalone st-universal-media-background is still installed.
 */

'use strict';

import { log } from './logger.js';

const MODULE           = 'media-bg';
const MODULE_NAME      = 'st_universal_media_background';
const ROOT_ID          = 'st-umb-root';
const CHAT_META_KEY    = 'st_umb_binding';
const BRIDGE_SYNC_URL  = '/user/files/umb_bridge_sync.json';
const DEFAULT_AGY_HOST = 'http://192.168.10.20:17965';
const MAX_CACHE_BYTES  = 45 * 1024 * 1024;

const VIDEO_EXTS = new Set([
    'mp4', 'm4v', 'webm', 'ogv', 'ogg', 'mov', 'qt', 'mkv', 'avi', '3gp', '3g2', 'ts', 'm2ts', 'mts', 'flv', 'wmv',
]);

const IMAGE_EXTS = new Set([
    'png', 'apng', 'jpg', 'jpeg', 'jfif', 'pjpeg', 'pjp', 'gif', 'webp', 'avif', 'avifs',
    'bmp', 'dib', 'ico', 'cur', 'svg', 'svgz', 'tif', 'tiff', 'heic', 'heif', 'jxl',
]);

const DEFAULT_VISUALS = Object.freeze({
    opacity:      1.0,
    blurPx:       0,
    dimOverlay:   0.18,
    brightness:   100,
    contrast:     100,
    saturate:     100,
    fit:          'cover',
    posX:         50,
    posY:         50,
    playbackRate: 1.0,
    muted:        true,
    volume:       0.5,
    pauseOnBlur:  true,
    chatGlass:    false,
    chatAlpha:    0.55,
});

const DEFAULT_UMB_SETTINGS = Object.freeze({
    version:          1,
    enabled:          true,
    activeItemId:     '',
    uploadToServer:   false,
    autoAgySync:      true,
    agyBridgeUrl:     DEFAULT_AGY_HOST,
    lastAgyBridgeRev: 0,
    visuals:          { ...DEFAULT_VISUALS },
    items:            [],
    charBindings:     {},
});

const SLIDER_SPECS = [
    { key: 'opacity',      label: '媒体不透明度',   min: 0.05, max: 1.0,  step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
    { key: 'blurPx',       label: '高斯模糊',       min: 0,    max: 32,   step: 1,    fmt: (v) => `${Math.round(v)} px` },
    { key: 'dimOverlay',   label: '暗化护眼遮罩',   min: 0,    max: 0.85, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
    { key: 'chatAlpha',    label: '聊天框底色浓度', min: 0.05, max: 0.95, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
    { key: 'brightness',   label: '亮度',           min: 40,   max: 160,  step: 1,    fmt: (v) => `${Math.round(v)}%` },
    { key: 'contrast',     label: '对比度',         min: 40,   max: 160,  step: 1,    fmt: (v) => `${Math.round(v)}%` },
    { key: 'saturate',     label: '饱和度',         min: 0,    max: 200,  step: 1,    fmt: (v) => `${Math.round(v)}%` },
    { key: 'posX',         label: '水平焦点 X',     min: 0,    max: 100,  step: 1,    fmt: (v) => `${Math.round(v)}%` },
    { key: 'posY',         label: '垂直焦点 Y',     min: 0,    max: 100,  step: 1,    fmt: (v) => `${Math.round(v)}%` },
    { key: 'playbackRate', label: '视频倍速',       min: 0.25, max: 2.0,  step: 0.05, fmt: (v) => `${Number(v).toFixed(2)}x` },
    { key: 'volume',       label: '视频音量',       min: 0,    max: 1.0,  step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
];

let _blobStore         = null;
let _mounted           = false;
let _slashRegistered   = false;
let _rootEl            = null;
let _dimEl             = null;
let _mediaEl           = null;
let _mediaTag          = '';
let _activeObjectUrl   = '';
let _activeResolvedKey = '';
let _winBlurred        = false;
let _renderToken       = 0;
let _uiContainer       = null;
let _boundEvents       = [];
let _agyPollTimer      = null;
let _agyPollFails      = 0;
let _agySyncInflight   = false;

function getCtx() {
    return globalThis.SillyTavern?.getContext?.() || null;
}

export function hasLegacyUmbConflict() {
    return Boolean(document.querySelector('.st-umb-extension-drawer'));
}

function getBlobStore() {
    if (_blobStore) return _blobStore;
    const lf = globalThis.SillyTavern?.libs?.localforage;
    if (lf && typeof lf.createInstance === 'function') {
        _blobStore = lf.createInstance({ name: 'ST_UMB_MediaStore' });
        return _blobStore;
    }
    return null;
}

function clamp(v, min, max, fb) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fb;
}

function cloneDefaultSettings() {
    return {
        ...DEFAULT_UMB_SETTINGS,
        visuals: { ...DEFAULT_VISUALS },
        items: [],
        charBindings: {},
    };
}

function getUmbSettings() {
    const ctx = getCtx();
    if (!ctx) return cloneDefaultSettings();
    const extensionSettings = ctx.extensionSettings;
    if (!extensionSettings) return cloneDefaultSettings();
    if (!extensionSettings[MODULE_NAME] || typeof extensionSettings[MODULE_NAME] !== 'object') {
        extensionSettings[MODULE_NAME] = cloneDefaultSettings();
    }
    const s = extensionSettings[MODULE_NAME];
    for (const [k, v] of Object.entries(DEFAULT_UMB_SETTINGS)) {
        if (!Object.hasOwn(s, k)) {
            if (k === 'visuals') s[k] = { ...DEFAULT_VISUALS };
            else if (k === 'items') s[k] = [];
            else if (k === 'charBindings') s[k] = {};
            else s[k] = v;
        }
    }
    if (!s.visuals || typeof s.visuals !== 'object') {
        s.visuals = { ...DEFAULT_VISUALS };
    } else {
        for (const [vk, vv] of Object.entries(DEFAULT_VISUALS)) {
            if (!Object.hasOwn(s.visuals, vk)) s.visuals[vk] = vv;
        }
    }
    if (!Array.isArray(s.items)) s.items = [];
    if (!s.charBindings || typeof s.charBindings !== 'object') s.charBindings = {};
    return s;
}

function saveUmbSettings() {
    getCtx()?.saveSettingsDebounced?.();
}

function setStatus(msg) {
    const el = document.getElementById('mlm_umb_status');
    if (el) el.textContent = msg;
}

function extractExt(nameOrUrl) {
    try {
        const clean = String(nameOrUrl || '').split('?')[0].split('#')[0];
        const dot = clean.lastIndexOf('.');
        if (dot < 0) return '';
        return clean.slice(dot + 1).toLowerCase().trim();
    } catch {
        return '';
    }
}

async function detectFileMediaKind(file, forcedKind = 'auto') {
    const ext = extractExt(file.name);
    const mime = String(file.type || '').toLowerCase();

    if (forcedKind === 'video') {
        return { mediaType: 'video', subType: 'video', mimeType: mime.startsWith('video/') ? mime : 'video/mp4', ext };
    }
    if (forcedKind === 'image') {
        return {
            mediaType: 'image',
            subType: ext === 'gif' ? 'gif' : 'image',
            mimeType: mime.startsWith('image/') ? mime : ext === 'gif' ? 'image/gif' : 'image/png',
            ext,
        };
    }

    if (mime.startsWith('video/') || VIDEO_EXTS.has(ext)) {
        return {
            mediaType: 'video',
            subType: 'video',
            mimeType: mime || `video/${ext === 'mov' ? 'quicktime' : ext === 'mkv' ? 'x-matroska' : ext === 'ogv' ? 'ogg' : ext || 'mp4'}`,
            ext,
        };
    }
    if (mime.startsWith('image/') || IMAGE_EXTS.has(ext)) {
        return {
            mediaType: 'image',
            subType: ext === 'gif' || mime === 'image/gif' ? 'gif' : ext === 'apng' ? 'apng' : 'image',
            mimeType: mime || (ext === 'svg' ? 'image/svg+xml' : `image/${ext === 'jpg' ? 'jpeg' : ext || 'png'}`),
            ext,
        };
    }

    try {
        const buf = new Uint8Array(await file.slice(0, 64).arrayBuffer());
        if (buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
            return { mediaType: 'video', subType: 'video', mimeType: 'video/webm', ext: ext || 'webm' };
        }
        if (buf.length >= 12 && buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70) {
            const brand = String.fromCharCode(buf[8], buf[9], buf[10], buf[11]).trim().toLowerCase();
            if (brand === 'avif' || brand === 'avis') {
                return { mediaType: 'image', subType: 'image', mimeType: 'image/avif', ext: ext || 'avif' };
            }
            return { mediaType: 'video', subType: 'video', mimeType: 'video/mp4', ext: ext || 'mp4' };
        }
        if (buf.length >= 4 && String.fromCharCode(buf[0], buf[1], buf[2], buf[3]) === 'OggS') {
            return { mediaType: 'video', subType: 'video', mimeType: 'video/ogg', ext: ext || 'ogv' };
        }
    } catch {}

    return { mediaType: 'image', subType: 'image', mimeType: mime || 'application/octet-stream', ext };
}

function detectUrlMediaKind(url, forcedKind = 'auto') {
    const ext = extractExt(url);
    if (forcedKind === 'video' || (forcedKind === 'auto' && VIDEO_EXTS.has(ext))) {
        return { mediaType: 'video', subType: 'video', ext };
    }
    if (/^data:video\//i.test(url)) {
        return { mediaType: 'video', subType: 'video', ext: 'mp4' };
    }
    return { mediaType: 'image', subType: ext === 'gif' ? 'gif' : 'image', ext };
}

function getCurrentCharacterKey() {
    const ctx = getCtx();
    if (!ctx) return '';
    if (ctx.groupId) return `group:${ctx.groupId}`;
    if (ctx.characterId !== undefined && ctx.characters?.[ctx.characterId]) {
        const ch = ctx.characters[ctx.characterId];
        return ch.avatar || ch.name || '';
    }
    return '';
}

function resolveEffectiveItemId() {
    const s = getUmbSettings();
    const ctx = getCtx();
    const chatBound = ctx?.chatMetadata?.[CHAT_META_KEY];
    if (chatBound && s.items.some((x) => x.id === chatBound)) {
        return { itemId: chatBound, scope: 'chat' };
    }
    const charKey = getCurrentCharacterKey();
    const charBound = charKey ? s.charBindings?.[charKey] : '';
    if (charBound && s.items.some((x) => x.id === charBound)) {
        return { itemId: charBound, scope: 'character', charKey };
    }
    return { itemId: s.activeItemId || '', scope: 'global' };
}

function revokeActiveUrl() {
    if (!_activeObjectUrl) return;
    const old = _activeObjectUrl;
    _activeObjectUrl = '';
    try { URL.revokeObjectURL(old); } catch {}
}

function releaseVideo(el) {
    if (!el) return;
    try { el.pause(); } catch {}
    try { el.removeAttribute('src'); } catch {}
    try { el.src = ''; } catch {}
    try { el.load(); } catch {}
}

function unmountMedia() {
    if (_mediaEl) {
        if (_mediaTag === 'VIDEO') releaseVideo(_mediaEl);
        try { _mediaEl.remove(); } catch {}
    }
    _mediaEl = null;
    _mediaTag = '';
    _activeResolvedKey = '';
    revokeActiveUrl();
}

function unmountRoot() {
    unmountMedia();
    if (_rootEl) {
        try { _rootEl.remove(); } catch {}
    }
    _rootEl = null;
    _dimEl = null;
    document.body?.removeAttribute('data-st-umb-active');
    document.body?.removeAttribute('data-st-umb-glass');
}

function applyLukerSafeRootPosition(el) {
    if (!el || !document.body) return;
    const bodyPos = globalThis.getComputedStyle(document.body).position;
    const htmlZero = document.documentElement.getBoundingClientRect().height < 50;
    if (bodyPos !== 'static' || htmlZero) {
        el.style.position = 'absolute';
        el.style.inset = '0';
        el.style.width = '100%';
        el.style.height = '100%';
    } else {
        el.style.position = 'fixed';
        el.style.inset = '0';
        el.style.width = '100vw';
        el.style.height = '100vh';
    }
}

function ensureRoot() {
    if (!document.body) return null;
    if (_rootEl && _rootEl.parentElement === document.body) {
        applyLukerSafeRootPosition(_rootEl);
        return _rootEl;
    }
    document.getElementById(ROOT_ID)?.remove();
    const el = document.createElement('div');
    el.id = ROOT_ID;
    el.setAttribute('aria-hidden', 'true');
    applyLukerSafeRootPosition(el);

    const dim = document.createElement('div');
    dim.className = 'st-umb-dim';
    el.appendChild(dim);

    const bg1 = document.getElementById('bg1');
    if (bg1 && bg1.parentElement === document.body) {
        bg1.insertAdjacentElement('afterend', el);
    } else if (document.body.firstChild) {
        document.body.insertBefore(el, document.body.firstChild);
    } else {
        document.body.appendChild(el);
    }
    _rootEl = el;
    _dimEl = dim;
    return _rootEl;
}

function applyVisualCssVars() {
    const s = getUmbSettings();
    const v = s.visuals || DEFAULT_VISUALS;
    const html = document.documentElement;
    if (!html) return;

    const opacity   = clamp(v.opacity, 0.05, 1.0, 1.0);
    const blurPx    = clamp(v.blurPx, 0, 32, 0);
    const dim       = clamp(v.dimOverlay, 0, 0.85, 0.18);
    const br        = clamp(v.brightness, 40, 160, 100);
    const ct        = clamp(v.contrast, 40, 160, 100);
    const sat       = clamp(v.saturate, 0, 200, 100);
    const fit       = ['cover', 'contain', 'fill', 'none'].includes(v.fit) ? v.fit : 'cover';
    const posX      = clamp(v.posX, 0, 100, 50);
    const posY      = clamp(v.posY, 0, 100, 50);
    const chatAlpha = clamp(v.chatAlpha, 0.05, 0.95, 0.55);
    const pad       = blurPx > 0 ? Math.min(72, Math.ceil(blurPx * 2)) : 0;

    const filters = [];
    if (blurPx > 0) filters.push(`blur(${blurPx}px)`);
    if (br !== 100) filters.push(`brightness(${br}%)`);
    if (ct !== 100) filters.push(`contrast(${ct}%)`);
    if (sat !== 100) filters.push(`saturate(${sat}%)`);

    html.style.setProperty('--st-umb-opacity', String(opacity));
    html.style.setProperty('--st-umb-blur-pad', `${pad}px`);
    html.style.setProperty('--st-umb-dim', String(dim));
    html.style.setProperty('--st-umb-filter', filters.length ? filters.join(' ') : 'none');
    html.style.setProperty('--st-umb-fit', fit);
    html.style.setProperty('--st-umb-pos', `${posX}% ${posY}%`);
    html.style.setProperty('--st-umb-chat-alpha', String(chatAlpha));

    if (document.body) {
        if (s.enabled && v.chatGlass) document.body.setAttribute('data-st-umb-glass', '1');
        else document.body.removeAttribute('data-st-umb-glass');
    }

    if (_mediaEl && _mediaTag === 'VIDEO') {
        try {
            _mediaEl.playbackRate = clamp(v.playbackRate, 0.25, 2.0, 1.0);
            _mediaEl.muted = Boolean(v.muted);
            _mediaEl.volume = clamp(v.volume, 0, 1.0, 0.5);
        } catch {}
    }
}

function syncVideoPlayback() {
    if (!_mediaEl || _mediaTag !== 'VIDEO') return;
    const s = getUmbSettings();
    const shouldPause =
        !s.enabled ||
        document.hidden === true ||
        (s.visuals?.pauseOnBlur !== false && _winBlurred);
    if (shouldPause) {
        try { _mediaEl.pause(); } catch {}
    } else {
        try {
            const p = _mediaEl.play();
            if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch {}
    }
}

async function resolveItemPlaybackUrl(item) {
    if (!item) return null;
    if (item.blobKey) {
        const store = getBlobStore();
        if (store) {
            try {
                const blob = await store.getItem(item.blobKey);
                if (blob instanceof Blob) {
                    return { src: URL.createObjectURL(blob), isObjectUrl: true };
                }
            } catch {}
        }
    }
    if (item.url) {
        return { src: item.url, isObjectUrl: false };
    }
    return null;
}

function updateScopeInfoUi(scope) {
    const info = document.getElementById('mlm_umb_scope_info');
    if (!info) return;
    if (scope === 'chat') info.textContent = '当前生效层级：当前聊天专属绑定（优先于角色与全局）';
    else if (scope === 'character') info.textContent = '当前生效层级：当前角色专属绑定（优先于全局）';
    else info.textContent = '当前生效层级：全局默认背景';
}

function highlightGallerySelection(activeId) {
    document.querySelectorAll('#mlm_umb_gallery .mlm-umb-item').forEach((node) => {
        node.classList.toggle('is-active', node.getAttribute('data-item-id') === activeId);
    });
}

async function renderActiveBackground() {
    if (hasLegacyUmbConflict()) return;
    const myToken = ++_renderToken;
    const s = getUmbSettings();
    const { itemId, scope } = resolveEffectiveItemId();
    updateScopeInfoUi(scope);

    if (!_mounted || !s.enabled || !itemId) {
        unmountRoot();
        highlightGallerySelection(itemId);
        return;
    }

    const item = s.items.find((x) => x.id === itemId);
    if (!item) {
        unmountRoot();
        highlightGallerySelection('');
        return;
    }

    const key = `${item.id}:${item.mediaType}:${item.url || ''}:${item.blobKey || ''}`;
    if (_mediaEl && _activeResolvedKey === key) {
        document.body?.setAttribute('data-st-umb-active', '1');
        applyLukerSafeRootPosition(_rootEl);
        applyVisualCssVars();
        syncVideoPlayback();
        highlightGallerySelection(item.id);
        return;
    }

    const resolved = await resolveItemPlaybackUrl(item);
    if (myToken !== _renderToken) {
        if (resolved?.isObjectUrl) URL.revokeObjectURL(resolved.src);
        return;
    }
    if (!resolved || !resolved.src) {
        unmountRoot();
        setStatus(`媒体资源不可读：${item.name}`);
        return;
    }

    const layer = ensureRoot();
    if (!layer) return;

    unmountMedia();
    if (resolved.isObjectUrl) _activeObjectUrl = resolved.src;

    const wantTag = item.mediaType === 'video' ? 'VIDEO' : 'IMG';
    const el = document.createElement(wantTag.toLowerCase());
    el.className = 'st-umb-media';
    el.setAttribute('aria-hidden', 'true');
    el.setAttribute('draggable', 'false');

    if (wantTag === 'VIDEO') {
        el.loop = true;
        el.playsInline = true;
        el.muted = Boolean(s.visuals.muted);
        el.volume = clamp(s.visuals.volume, 0, 1.0, 0.5);
        el.playbackRate = clamp(s.visuals.playbackRate, 0.25, 2.0, 1.0);
        el.setAttribute('playsinline', '');
        el.setAttribute('loop', '');
        if (s.visuals.muted) el.setAttribute('muted', '');
        el.setAttribute('preload', 'auto');
        el.src = resolved.src;
    } else {
        el.setAttribute('alt', '');
        el.setAttribute('decoding', 'async');
        el.addEventListener('error', () => {
            if (el !== _mediaEl || item.autoRetriedVideo) return;
            item.autoRetriedVideo = true;
            item.mediaType = 'video';
            saveUmbSettings();
            _activeResolvedKey = '';
            void renderActiveBackground();
        });
        el.src = resolved.src;
    }

    if (_dimEl) layer.insertBefore(el, _dimEl);
    else layer.appendChild(el);
    _mediaEl = el;
    _mediaTag = wantTag;
    _activeResolvedKey = key;

    document.body?.setAttribute('data-st-umb-active', '1');
    applyVisualCssVars();
    syncVideoPlayback();
    highlightGallerySelection(item.id);
    renderGallery();
}

async function getStRequestHeaders() {
    const ctx = getCtx();
    if (typeof ctx?.getRequestHeaders === 'function') {
        return ctx.getRequestHeaders();
    }
    try {
        const r = await fetch('/csrf-token');
        if (r.ok) {
            const { token } = await r.json();
            return { 'Content-Type': 'application/json', 'X-CSRF-Token': token };
        }
    } catch {}
    return { 'Content-Type': 'application/json' };
}

async function tryUploadSmallFileToServer(file, safeExt) {
    if (file.size > 45 * 1024 * 1024) return '';
    try {
        const buf = await file.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let binary = '';
        const chunk = 0x8000;
        for (let i = 0; i < bytes.length; i += chunk) {
            binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
        }
        const base64 = btoa(binary);
        const safeName = `umb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${safeExt || 'bin'}`;
        const headers = await getStRequestHeaders();
        const res = await fetch('/api/files/upload', {
            method: 'POST',
            headers,
            body: JSON.stringify({ name: safeName, data: base64 }),
        });
        if (res.ok) {
            const data = await res.json();
            if (data?.path) return data.path.startsWith('/') ? data.path : `/${data.path}`;
        }
    } catch {}
    return '';
}

async function handleFilesSelected(fileList) {
    const files = Array.from(fileList || []).filter((f) => f && f.size > 0);
    if (!files.length) return;
    const s = getUmbSettings();
    const forcedKind = document.getElementById('mlm_umb_kind_select')?.value || 'auto';
    const store = getBlobStore();
    let lastAdded = null;

    for (const file of files) {
        setStatus(`正在导入：${file.name} (${(file.size / 1048576).toFixed(2)} MB)...`);
        const kind = await detectFileMediaKind(file, forcedKind);
        const id = `umb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const blobKey = `blob_${id}`;

        if (store) {
            const typedBlob = new Blob([file], { type: kind.mimeType || file.type || 'application/octet-stream' });
            await store.setItem(blobKey, typedBlob);
        }

        let serverUrl = '';
        if (s.uploadToServer) {
            serverUrl = await tryUploadSmallFileToServer(file, kind.ext || 'bin');
        }

        const item = {
            id,
            name: file.name,
            mediaType: kind.mediaType,
            subType: kind.subType,
            mimeType: kind.mimeType,
            ext: kind.ext || '',
            storage: serverUrl ? 'server+idb' : 'idb',
            url: serverUrl,
            blobKey: store ? blobKey : '',
            addedAt: new Date().toISOString(),
        };
        s.items.unshift(item);
        lastAdded = item;
    }

    if (lastAdded) {
        s.enabled = true;
        s.activeItemId = lastAdded.id;
        saveUmbSettings();
        renderGallery();
        syncMediaBackgroundControls();
        await renderActiveBackground();
        setStatus(`已导入并启用：${lastAdded.name}`);
    }
}

export async function addUrlBackground(rawUrl, forcedKind = 'auto') {
    const url = String(rawUrl || '').trim();
    if (!url) {
        setStatus('请输入有效的图片、GIF 或视频 URL / 路径。');
        return;
    }
    const s = getUmbSettings();
    const existing = s.items.find((x) => x.url === url && !x.blobKey);
    if (existing) {
        if (forcedKind !== 'auto') existing.mediaType = forcedKind === 'video' ? 'video' : 'image';
        s.enabled = true;
        s.activeItemId = existing.id;
        saveUmbSettings();
        renderGallery();
        syncMediaBackgroundControls();
        await renderActiveBackground();
        setStatus(`已切换至已有链接：${existing.name}`);
        return;
    }

    const kind = detectUrlMediaKind(url, forcedKind);
    let rawName = '外部媒体链接';
    try {
        rawName = decodeURIComponent(url.split('/').pop()?.split('?')[0] || '外部媒体链接');
    } catch {
        rawName = url.split('/').pop()?.split('?')[0] || '外部媒体链接';
    }
    const item = {
        id: `umb_url_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: rawName,
        mediaType: kind.mediaType,
        subType: kind.subType,
        mimeType: '',
        ext: kind.ext || '',
        storage: 'url',
        url,
        blobKey: '',
        addedAt: new Date().toISOString(),
    };
    s.items.unshift(item);
    s.enabled = true;
    s.activeItemId = item.id;
    saveUmbSettings();
    renderGallery();
    syncMediaBackgroundControls();
    await renderActiveBackground();
    setStatus(`已添加并应用：${item.name}`);
}

function normalizeAgyBridgeBase(raw) {
    const cleaned = String(raw || '').trim().replace(/\/+$/, '');
    if (!cleaned) return '';
    if (/^https?:\/\//i.test(cleaned)) return cleaned.replace(/\/bridge\/sync\.json$/i, '');
    return `http://${cleaned}`.replace(/\/bridge\/sync\.json$/i, '');
}

async function fetchJsonWithTimeout(url, timeoutMs = 3500) {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
        const res = await fetch(url, { cache: 'no-store', mode: 'cors', signal: ctrl?.signal });
        if (!res.ok) return null;
        return await res.json();
    } catch {
        return null;
    } finally {
        if (timer) clearTimeout(timer);
    }
}

async function cacheRemoteMediaToIdb(mediaUrl, fallbackMime, itemId) {
    const store = getBlobStore();
    if (!store || !/^https?:\/\//i.test(String(mediaUrl || ''))) return '';
    try {
        const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), 30000) : null;
        let res;
        try {
            res = await fetch(mediaUrl, { cache: 'no-store', mode: 'cors', signal: ctrl?.signal });
        } finally {
            if (timer) clearTimeout(timer);
        }
        if (!res || !res.ok) return '';
        const cl = Number(res.headers.get('content-length') || 0);
        if (cl > MAX_CACHE_BYTES) return '';
        const rawBlob = await res.blob();
        if (!rawBlob || rawBlob.size === 0 || rawBlob.size > MAX_CACHE_BYTES) return '';
        const mime = rawBlob.type || fallbackMime || 'application/octet-stream';
        const typedBlob = new Blob([rawBlob], { type: mime });
        const blobKey = `blob_${itemId}`;
        await store.setItem(blobKey, typedBlob);
        return blobKey;
    } catch {
        return '';
    }
}

export async function syncFromAntigravityBridge(silent = false) {
    if (hasLegacyUmbConflict() || _agySyncInflight) return false;
    _agySyncInflight = true;
    try {
        const s = getUmbSettings();
        const lanBase = normalizeAgyBridgeBase(s.agyBridgeUrl || DEFAULT_AGY_HOST);
        let data = null;
        let sourceKind = '';

        // 1. Try PC Antigravity LAN Bridge first (works directly on phone Luker over Wi-Fi)
        if (lanBase) {
            data = await fetchJsonWithTimeout(`${lanBase}/bridge/sync.json?t=${Date.now()}`, silent ? 2800 : 4500);
            if (data && data.schema === 'st-umb-bridge-v1') {
                sourceKind = 'lan';
            } else {
                data = null;
            }
        }

        // 2. Fallback to local SillyTavern /user/files/umb_bridge_sync.json (PC localhost mode)
        if (!data) {
            const localData = await fetchJsonWithTimeout(`${BRIDGE_SYNC_URL}?t=${Date.now()}`, 2200);
            if (localData && localData.schema === 'st-umb-bridge-v1') {
                data = localData;
                sourceKind = 'local';
            }
        }

        if (!data) {
            _agyPollFails++;
            if (!silent) {
                setStatus(
                    lanBase
                        ? `未连接到电脑反重力 (${lanBase})，请确认电脑与手机在同一 Wi-Fi 且电脑已打开反重力。`
                        : '尚未检测到反重力推送记录（请填写电脑反重力局域网地址并在工作台点同步）。',
                );
            }
            return false;
        }

        _agyPollFails = 0;
        const incomingRev = Number(data.rev || 0);
        if (silent && incomingRev > 0 && incomingRev <= Number(s.lastAgyBridgeRev || 0)) {
            return false;
        }
        s.lastAgyBridgeRev = incomingRev || Date.now();

        if (!data.enabled || !data.mediaUrl) {
            s.enabled = false;
            saveUmbSettings();
            syncMediaBackgroundControls();
            await renderActiveBackground();
            if (!silent) setStatus('已同步反重力清除指令，恢复默认背景。');
            return true;
        }

        if (data.visuals && typeof data.visuals === 'object') {
            for (const [k, v] of Object.entries(data.visuals)) {
                if (Object.hasOwn(DEFAULT_VISUALS, k) && v !== undefined) {
                    s.visuals[k] = v;
                }
            }
        }

        const displayName = `[反重力] ${data.originalName || data.mediaUrl.split('/').pop()}`;
        const existing = s.items.find((x) =>
            (x.agyOriginalName && data.originalName && x.agyOriginalName === data.originalName)
            || x.url === data.mediaUrl,
        );

        let item = existing;
        const needDownload = !item || item.agyRev !== incomingRev || (!item.blobKey && sourceKind === 'lan');

        if (needDownload) {
            const itemId = item?.id || `umb_agy_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            let cachedBlobKey = item?.blobKey || '';
            if (sourceKind === 'lan') {
                if (!silent) setStatus(`正在从电脑反重力下载并离线缓存：${data.originalName || '壁纸'}...`);
                const downloadedKey = await cacheRemoteMediaToIdb(data.mediaUrl, data.mimeType, itemId);
                if (downloadedKey) cachedBlobKey = downloadedKey;
            }
            if (!item) {
                item = {
                    id: itemId,
                    name: displayName,
                    mediaType: data.mediaType === 'video' ? 'video' : 'image',
                    subType: data.subType || '',
                    mimeType: data.mimeType || '',
                    ext: extractExt(data.originalName || data.mediaUrl),
                    storage: cachedBlobKey ? 'idb+agy' : 'server',
                    url: data.mediaUrl,
                    blobKey: cachedBlobKey,
                    agyOriginalName: data.originalName || '',
                    agyRev: incomingRev,
                    addedAt: new Date().toISOString(),
                };
                s.items.unshift(item);
            } else {
                item.name = displayName;
                item.mediaType = data.mediaType === 'video' ? 'video' : 'image';
                item.subType = data.subType || item.subType;
                item.mimeType = data.mimeType || item.mimeType;
                item.url = data.mediaUrl;
                if (cachedBlobKey) {
                    item.blobKey = cachedBlobKey;
                    item.storage = 'idb+agy';
                }
                item.agyOriginalName = data.originalName || item.agyOriginalName || '';
                item.agyRev = incomingRev;
            }
            // Force re-mount when blob/rev updated
            _activeResolvedKey = '';
        }

        s.enabled = true;
        s.activeItemId = item.id;
        saveUmbSettings();
        syncMediaBackgroundControls();
        renderGallery();
        await renderActiveBackground();
        setStatus(
            item.blobKey
                ? `已从电脑反重力同步并离线缓存至本机：${data.originalName || item.name}`
                : `已从反重力同步背景：${data.originalName || item.name}`,
        );
        return true;
    } catch {
        if (!silent) setStatus('读取反重力同步源失败。');
        return false;
    } finally {
        _agySyncInflight = false;
    }
}

function stopAgyBridgePoll() {
    if (_agyPollTimer !== null) {
        clearTimeout(_agyPollTimer);
        _agyPollTimer = null;
    }
}

function scheduleAgyBridgePoll() {
    stopAgyBridgePoll();
    if (!_mounted || hasLegacyUmbConflict()) return;
    const s = getUmbSettings();
    if (!s.autoAgySync) return;
    // Fast 6s poll while PC LAN bridge is online & app foreground; back off to 60s when away from home Wi-Fi
    const delayMs = (document.hidden || _winBlurred)
        ? 45000
        : (_agyPollFails >= 2 ? 60000 : 6000);
    _agyPollTimer = setTimeout(async () => {
        _agyPollTimer = null;
        if (!_mounted || hasLegacyUmbConflict()) return;
        if (getUmbSettings().autoAgySync && !document.hidden) {
            await syncFromAntigravityBridge(true);
        }
        scheduleAgyBridgePoll();
    }, delayMs);
}

function renderGallery() {
    const wrap = document.getElementById('mlm_umb_gallery');
    const countEl = document.getElementById('mlm_umb_count');
    if (!wrap) return;
    const s = getUmbSettings();
    const { itemId: currentId } = resolveEffectiveItemId();
    if (countEl) countEl.textContent = `${s.items.length} 项`;
    wrap.replaceChildren();

    if (!s.items.length) {
        const empty = document.createElement('div');
        empty.style.opacity = '0.72';
        empty.style.fontSize = '0.78rem';
        empty.style.gridColumn = '1 / -1';
        empty.textContent = '暂无已添加背景。点击上方虚线框导入本地任意图片/GIF/视频，或粘贴 URL 直链。';
        wrap.appendChild(empty);
        return;
    }

    for (const item of s.items) {
        const card = document.createElement('div');
        card.className = `mlm-umb-item${item.id === currentId ? ' is-active' : ''}`;
        card.setAttribute('data-item-id', item.id);

        const head = document.createElement('div');
        head.className = 'mlm-umb-item-head';
        const tag = document.createElement('span');
        tag.className = `mlm-umb-tag${item.mediaType === 'video' ? ' is-video' : ''}`;
        tag.textContent = item.ext ? `${item.mediaType === 'video' ? 'VID' : 'IMG'} · ${item.ext}` : item.mediaType;

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'menu_button mlm-umb-mini-btn';
        delBtn.title = '删除此项';
        delBtn.innerHTML = '<i class="fa-solid fa-trash-can"></i>';
        delBtn.addEventListener('click', async (ev) => {
            ev.stopPropagation();
            if (item.blobKey) {
                try { await getBlobStore()?.removeItem(item.blobKey); } catch {}
            }
            s.items = s.items.filter((x) => x.id !== item.id);
            if (s.activeItemId === item.id) s.activeItemId = s.items[0]?.id || '';
            for (const [ck, cid] of Object.entries(s.charBindings)) {
                if (cid === item.id) delete s.charBindings[ck];
            }
            saveUmbSettings();
            renderGallery();
            await renderActiveBackground();
            setStatus(`已删除：${item.name}`);
        });

        head.append(tag, delBtn);

        const name = document.createElement('div');
        name.className = 'mlm-umb-item-name';
        name.textContent = item.name;
        name.title = item.name;

        card.append(head, name);
        card.addEventListener('click', async () => {
            s.enabled = true;
            s.activeItemId = item.id;
            saveUmbSettings();
            syncMediaBackgroundControls();
            await renderActiveBackground();
            setStatus(`已切换背景：${item.name}`);
        });
        wrap.appendChild(card);
    }
}

export function syncMediaBackgroundControls() {
    if (!_uiContainer || !_uiContainer.isConnected) return;
    const conflictEl = document.getElementById('mlm_umb_conflict_banner');
    if (conflictEl) {
        conflictEl.style.display = hasLegacyUmbConflict() ? '' : 'none';
    }
    const s = getUmbSettings();
    const v = s.visuals || DEFAULT_VISUALS;

    const setChk = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.checked = Boolean(val);
    };
    setChk('mlm_umb_enabled', s.enabled);
    setChk('mlm_umb_upload_server', s.uploadToServer);
    setChk('mlm_umb_auto_agy_sync', s.autoAgySync);
    setChk('mlm_umb_muted', v.muted);
    setChk('mlm_umb_pause_blur', v.pauseOnBlur !== false);
    setChk('mlm_umb_chat_glass', v.chatGlass);

    const fitSel = document.getElementById('mlm_umb_fit_select');
    if (fitSel) fitSel.value = v.fit || 'cover';

    const agyUrlInp = document.getElementById('mlm_umb_agy_url');
    if (agyUrlInp && document.activeElement !== agyUrlInp) {
        agyUrlInp.value = s.agyBridgeUrl ?? DEFAULT_AGY_HOST;
    }

    for (const spec of SLIDER_SPECS) {
        const inp = document.getElementById(`mlm_umb_sl_${spec.key}`);
        const lbl = document.getElementById(`mlm_umb_val_${spec.key}`);
        const cur = v[spec.key] ?? DEFAULT_VISUALS[spec.key];
        if (inp) inp.value = String(cur);
        if (lbl) lbl.textContent = spec.fmt(cur);
    }
    renderGallery();
    updateScopeInfoUi(resolveEffectiveItemId().scope);
}

export function mountMediaBackgroundSettings(containerEl) {
    if (!containerEl) return;
    if (containerEl.dataset.mlmUmbMounted === '1') {
        _uiContainer = containerEl;
        syncMediaBackgroundControls();
        return;
    }
    _uiContainer = containerEl;
    containerEl.dataset.mlmUmbMounted = '1';

    containerEl.innerHTML = `
        <div class="mlm-umb-wrap">
            <div id="mlm_umb_conflict_banner" class="mlm-umb-conflict" style="display:none;">
                检测到独立的 <b>st-universal-media-background</b> 插件仍在运行，为避免双层重复解码已自动让位。由于数据与本地库 100% 互通，您可以随时卸载旧的独立壁纸插件，由 MLM 统一接管。
            </div>

            <div class="mlm-umb-card">
                <div class="mlm-umb-row">
                    <label class="checkbox_label" for="mlm_umb_enabled">
                        <input id="mlm_umb_enabled" type="checkbox" />
                        <span>启用全格式动态壁纸（免转码直放视频 / GIF / 全后缀图片）</span>
                    </label>
                    <div style="display:flex;gap:5px;">
                        <button id="mlm_umb_sync_agy" class="menu_button mlm-umb-mini-btn" type="button" title="读取反重力插件推送的同步背景">
                            <i class="fa-solid fa-rotate"></i> 反重力同步
                        </button>
                        <button id="mlm_umb_clear_active" class="menu_button mlm-umb-mini-btn" type="button" title="暂停并恢复酒馆原背景">
                            <i class="fa-solid fa-eraser"></i> 清除当前
                        </button>
                    </div>
                </div>

                <div id="mlm_umb_dropzone" class="mlm-umb-dropzone">
                    <div class="mlm-umb-dropzone-title"><i class="fa-solid fa-cloud-arrow-up"></i> 点击选择或拖拽本地动态壁纸 / 图片 / 视频</div>
                    <div class="mlm-umb-dropzone-sub">支持 PNG / JPG / WebP / AVIF / GIF / APNG / SVG 及 MP4 / WebM / MOV / MKV / OGV 等任意后缀</div>
                    <input id="mlm_umb_file_input" type="file" multiple hidden accept="image/*,video/*,.gif,.apng,.webp,.avif,.bmp,.ico,.svg,.tif,.tiff,.jxl,.heic,.mp4,.m4v,.webm,.mov,.mkv,.ogv,.ogg,.avi,.3gp,.ts" />
                </div>

                <div class="mlm-umb-row">
                    <label class="checkbox_label" for="mlm_umb_upload_server" title="小于 45MB 的文件同时写入酒馆 user/files 目录，便于多端共享">
                        <input id="mlm_umb_upload_server" type="checkbox" />
                        <span>小文件同步存至酒馆服务端</span>
                    </label>
                    <label class="checkbox_label" for="mlm_umb_auto_agy_sync">
                        <input id="mlm_umb_auto_agy_sync" type="checkbox" />
                        <span>同 Wi-Fi 自动接收电脑反重力推送并离线缓存</span>
                    </label>
                </div>

                <div class="mlm-umb-row">
                    <input id="mlm_umb_agy_url" class="text_pole" style="flex:1 1 170px;" type="text" placeholder="电脑反重力局域网地址，如 http://192.168.10.20:17965" />
                    <button id="mlm_umb_agy_sync_now" class="menu_button mlm-umb-mini-btn" type="button" style="border-color:rgba(56,189,248,0.5);">同步电脑壁纸</button>
                </div>

                <div class="mlm-umb-row">
                    <input id="mlm_umb_url_input" class="text_pole" style="flex:1 1 160px;" type="text" placeholder="输入图片 / GIF / 视频直链 URL 或 /user/files/... 路径" />
                    <select id="mlm_umb_kind_select" class="text_pole" style="width:auto;">
                        <option value="auto">自动识别</option>
                        <option value="image">图片 / GIF</option>
                        <option value="video">动态视频</option>
                    </select>
                    <button id="mlm_umb_add_url_btn" class="menu_button mlm-umb-mini-btn" type="button">添加应用</button>
                </div>
            </div>

            <div class="mlm-umb-card">
                <div class="mlm-umb-row">
                    <strong>作用域绑定</strong>
                    <div style="display:flex;gap:5px;flex-wrap:wrap;">
                        <button id="mlm_umb_bind_char" class="menu_button mlm-umb-mini-btn" type="button">绑定当前角色</button>
                        <button id="mlm_umb_unbind_char" class="menu_button mlm-umb-mini-btn" type="button">解除角色</button>
                        <button id="mlm_umb_bind_chat" class="menu_button mlm-umb-mini-btn" type="button">绑定当前聊天</button>
                        <button id="mlm_umb_unbind_chat" class="menu_button mlm-umb-mini-btn" type="button">解除聊天</button>
                    </div>
                </div>
                <div id="mlm_umb_scope_info" style="font-size:0.76rem;opacity:0.8;">当前生效层级：全局默认背景</div>
            </div>

            <div class="mlm-umb-card">
                <div class="mlm-umb-row">
                    <strong>画面与播放调节</strong>
                    <div style="display:flex;gap:7px;align-items:center;flex-wrap:wrap;">
                        <select id="mlm_umb_fit_select" class="text_pole" style="width:auto;">
                            <option value="cover">铺满裁切 (Cover)</option>
                            <option value="contain">完整居中 (Contain)</option>
                            <option value="fill">拉伸铺满 (Fill)</option>
                            <option value="none">原始尺寸 (None)</option>
                        </select>
                        <label class="checkbox_label" for="mlm_umb_muted">
                            <input id="mlm_umb_muted" type="checkbox" />
                            <span>视频静音</span>
                        </label>
                        <label class="checkbox_label" for="mlm_umb_pause_blur">
                            <input id="mlm_umb_pause_blur" type="checkbox" />
                            <span>切出暂停</span>
                        </label>
                        <label class="checkbox_label" for="mlm_umb_chat_glass">
                            <input id="mlm_umb_chat_glass" type="checkbox" />
                            <span>聊天框半透明联动</span>
                        </label>
                    </div>
                </div>
                <div id="mlm_umb_sliders_grid" class="mlm-umb-grid"></div>
            </div>

            <div class="mlm-umb-card">
                <div class="mlm-umb-row">
                    <span><strong>媒体背景库</strong> <small id="mlm_umb_count" style="opacity:0.7;margin-left:4px;">0 项</small></span>
                    <button id="mlm_umb_reset_visuals" class="menu_button mlm-umb-mini-btn" type="button">重置画面参数</button>
                </div>
                <div id="mlm_umb_gallery" class="mlm-umb-gallery"></div>
                <div id="mlm_umb_status" class="mlm-umb-status">就绪（兼容旧版 ST_UMB_MediaStore 本地库）。</div>
            </div>
        </div>
    `;

    const grid = document.getElementById('mlm_umb_sliders_grid');
    if (grid) {
        for (const spec of SLIDER_SPECS) {
            const wrap = document.createElement('div');
            wrap.className = 'mlm-umb-slider-item';
            const hd = document.createElement('div');
            hd.className = 'mlm-umb-slider-hd';
            const title = document.createElement('span');
            title.textContent = spec.label;
            const val = document.createElement('span');
            val.id = `mlm_umb_val_${spec.key}`;
            val.className = 'mlm-umb-slider-val';
            hd.append(title, val);

            const inp = document.createElement('input');
            inp.type = 'range';
            inp.id = `mlm_umb_sl_${spec.key}`;
            inp.min = String(spec.min);
            inp.max = String(spec.max);
            inp.step = String(spec.step);
            inp.addEventListener('input', () => {
                const s = getUmbSettings();
                const num = Number(inp.value);
                s.visuals[spec.key] = num;
                val.textContent = spec.fmt(num);
                applyVisualCssVars();
            });
            inp.addEventListener('change', () => saveUmbSettings());
            wrap.append(hd, inp);
            grid.appendChild(wrap);
        }
    }

    document.getElementById('mlm_umb_enabled')?.addEventListener('change', async (e) => {
        const s = getUmbSettings();
        s.enabled = e.target.checked;
        saveUmbSettings();
        await renderActiveBackground();
    });
    document.getElementById('mlm_umb_upload_server')?.addEventListener('change', (e) => {
        getUmbSettings().uploadToServer = e.target.checked;
        saveUmbSettings();
    });
    document.getElementById('mlm_umb_auto_agy_sync')?.addEventListener('change', (e) => {
        getUmbSettings().autoAgySync = e.target.checked;
        saveUmbSettings();
        if (e.target.checked) {
            _agyPollFails = 0;
            scheduleAgyBridgePoll();
        } else {
            stopAgyBridgePoll();
        }
    });
    document.getElementById('mlm_umb_agy_url')?.addEventListener('change', (e) => {
        const s = getUmbSettings();
        s.agyBridgeUrl = normalizeAgyBridgeBase(e.target.value);
        e.target.value = s.agyBridgeUrl;
        _agyPollFails = 0;
        saveUmbSettings();
    });
    document.getElementById('mlm_umb_agy_sync_now')?.addEventListener('click', () => {
        const inp = document.getElementById('mlm_umb_agy_url');
        if (inp) {
            const s = getUmbSettings();
            s.agyBridgeUrl = normalizeAgyBridgeBase(inp.value);
            inp.value = s.agyBridgeUrl;
            saveUmbSettings();
        }
        _agyPollFails = 0;
        void syncFromAntigravityBridge(false);
    });
    document.getElementById('mlm_umb_fit_select')?.addEventListener('change', (e) => {
        getUmbSettings().visuals.fit = e.target.value;
        applyVisualCssVars();
        saveUmbSettings();
    });
    document.getElementById('mlm_umb_muted')?.addEventListener('change', (e) => {
        getUmbSettings().visuals.muted = e.target.checked;
        applyVisualCssVars();
        saveUmbSettings();
    });
    document.getElementById('mlm_umb_pause_blur')?.addEventListener('change', (e) => {
        getUmbSettings().visuals.pauseOnBlur = e.target.checked;
        syncVideoPlayback();
        saveUmbSettings();
    });
    document.getElementById('mlm_umb_chat_glass')?.addEventListener('change', (e) => {
        getUmbSettings().visuals.chatGlass = e.target.checked;
        applyVisualCssVars();
        saveUmbSettings();
    });

    const dropzone = document.getElementById('mlm_umb_dropzone');
    const fileInput = document.getElementById('mlm_umb_file_input');
    dropzone?.addEventListener('click', () => fileInput?.click());
    dropzone?.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropzone.classList.add('dragover');
    });
    dropzone?.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
    dropzone?.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.classList.remove('dragover');
        if (e.dataTransfer?.files?.length) void handleFilesSelected(e.dataTransfer.files);
    });
    fileInput?.addEventListener('change', () => {
        if (fileInput.files?.length) void handleFilesSelected(fileInput.files);
        fileInput.value = '';
    });

    document.getElementById('mlm_umb_add_url_btn')?.addEventListener('click', () => {
        const urlInp = document.getElementById('mlm_umb_url_input');
        const kindSel = document.getElementById('mlm_umb_kind_select');
        void addUrlBackground(urlInp?.value || '', kindSel?.value || 'auto');
        if (urlInp) urlInp.value = '';
    });
    document.getElementById('mlm_umb_sync_agy')?.addEventListener('click', () => {
        void syncFromAntigravityBridge(false);
    });
    document.getElementById('mlm_umb_clear_active')?.addEventListener('click', async () => {
        const s = getUmbSettings();
        s.enabled = false;
        saveUmbSettings();
        syncMediaBackgroundControls();
        await renderActiveBackground();
        setStatus('已关闭自定义媒体背景并恢复酒馆原背景。');
    });
    document.getElementById('mlm_umb_reset_visuals')?.addEventListener('click', () => {
        const s = getUmbSettings();
        s.visuals = { ...DEFAULT_VISUALS };
        saveUmbSettings();
        syncMediaBackgroundControls();
        applyVisualCssVars();
        setStatus('已重置画面与播放参数。');
    });
    document.getElementById('mlm_umb_bind_char')?.addEventListener('click', () => {
        const charKey = getCurrentCharacterKey();
        const s = getUmbSettings();
        if (!charKey) { setStatus('请先打开一个角色或群组聊天。'); return; }
        if (!s.activeItemId) { setStatus('请先选择一个媒体背景。'); return; }
        s.charBindings[charKey] = s.activeItemId;
        saveUmbSettings();
        void renderActiveBackground();
        setStatus(`已将当前背景绑定给角色：${charKey}`);
    });
    document.getElementById('mlm_umb_unbind_char')?.addEventListener('click', () => {
        const charKey = getCurrentCharacterKey();
        const s = getUmbSettings();
        if (charKey && s.charBindings[charKey]) {
            delete s.charBindings[charKey];
            saveUmbSettings();
            void renderActiveBackground();
            setStatus(`已解除角色背景绑定：${charKey}`);
        }
    });
    document.getElementById('mlm_umb_bind_chat')?.addEventListener('click', async () => {
        const ctx = getCtx();
        const s = getUmbSettings();
        if (!ctx?.chatId) { setStatus('请先打开一个具体聊天记录。'); return; }
        if (!s.activeItemId) { setStatus('请先选择一个媒体背景。'); return; }
        ctx.chatMetadata[CHAT_META_KEY] = s.activeItemId;
        await ctx.saveMetadata?.();
        await renderActiveBackground();
        setStatus('已将当前背景锁定到此聊天记录。');
    });
    document.getElementById('mlm_umb_unbind_chat')?.addEventListener('click', async () => {
        const ctx = getCtx();
        if (ctx?.chatMetadata && CHAT_META_KEY in ctx.chatMetadata) {
            delete ctx.chatMetadata[CHAT_META_KEY];
            await ctx.saveMetadata?.();
            await renderActiveBackground();
            setStatus('已解除当前聊天的专属背景绑定。');
        }
    });

    syncMediaBackgroundControls();
}

function registerSlashCommandsOnce() {
    if (_slashRegistered || hasLegacyUmbConflict()) return;
    const ctx = getCtx();
    const Parser = ctx?.SlashCommandParser;
    const Cmd = ctx?.SlashCommand;
    const Arg = ctx?.SlashCommandArgument;
    const AT = ctx?.ARGUMENT_TYPE;
    if (!Parser?.addCommandObject || !Cmd?.fromProps) return;
    if (Parser.commands?.['umb-url']) {
        _slashRegistered = true;
        return;
    }

    _slashRegistered = true;
    try {
        Parser.addCommandObject(
            Cmd.fromProps({
                name: 'umb-url',
                callback: async (_named, unnamed) => {
                    const url = String(unnamed || '').trim();
                    if (url) await addUrlBackground(url, 'auto');
                    return '';
                },
                unnamedArgumentList: Arg && AT
                    ? [Arg.fromProps({ description: 'Image, GIF, or video URL', typeList: [AT.STRING], isRequired: true })]
                    : [],
                helpString: 'Sets a custom image, GIF, or video URL as the SillyTavern background.',
            }),
        );
        Parser.addCommandObject(
            Cmd.fromProps({
                name: 'umb-clear',
                callback: async () => {
                    const s = getUmbSettings();
                    s.enabled = false;
                    saveUmbSettings();
                    syncMediaBackgroundControls();
                    await renderActiveBackground();
                    return '';
                },
                helpString: 'Disables Universal Media Background and restores native SillyTavern background.',
            }),
        );
        Parser.addCommandObject(
            Cmd.fromProps({
                name: 'umb-sync',
                callback: async () => {
                    await syncFromAntigravityBridge(false);
                    return '';
                },
                helpString: 'Syncs background pushed from the Antigravity Media Background plugin.',
            }),
        );
    } catch {}
}

function onChatChanged() {
    if (!_mounted || hasLegacyUmbConflict()) return;
    if (getUmbSettings().autoAgySync) {
        void syncFromAntigravityBridge(true);
    }
    void renderActiveBackground();
}

function onVisibilityChange() {
    syncVideoPlayback();
}

function onWindowBlur() {
    _winBlurred = true;
    syncVideoPlayback();
}

function onWindowFocus() {
    _winBlurred = false;
    syncVideoPlayback();
    if (_mounted && !hasLegacyUmbConflict() && getUmbSettings().autoAgySync) {
        _agyPollFails = 0;
        void syncFromAntigravityBridge(true);
        scheduleAgyBridgePoll();
    }
}

function onWindowResize() {
    if (_rootEl) applyLukerSafeRootPosition(_rootEl);
}

export function exportMediaBackgroundConfigSnapshot() {
    const s = getUmbSettings();
    const activeItem = s.activeItemId ? s.items.find((x) => x.id === s.activeItemId) : null;
    const activeUrlMeta = activeItem && activeItem.url && !activeItem.blobKey
        ? {
            id: activeItem.id,
            name: activeItem.name || '已保存壁纸',
            mediaType: activeItem.mediaType || 'image',
            subType: activeItem.subType || 'image',
            mimeType: activeItem.mimeType || '',
            url: activeItem.url,
            source: activeItem.source || 'url',
        }
        : null;
    return {
        enabled: Boolean(s.enabled),
        activeItemId: String(s.activeItemId || ''),
        activeUrlMeta,
        uploadToServer: Boolean(s.uploadToServer),
        autoAgySync: Boolean(s.autoAgySync),
        agyBridgeUrl: String(s.agyBridgeUrl || DEFAULT_AGY_HOST),
        visuals: { ...DEFAULT_VISUALS, ...(s.visuals || {}) },
        charBindings: { ...(s.charBindings || {}) },
    };
}

export function importMediaBackgroundConfigSnapshot(snap) {
    if (!snap || typeof snap !== 'object') return false;
    const s = getUmbSettings();
    if (typeof snap.enabled === 'boolean') s.enabled = snap.enabled;
    if (typeof snap.uploadToServer === 'boolean') s.uploadToServer = snap.uploadToServer;
    if (typeof snap.autoAgySync === 'boolean') s.autoAgySync = snap.autoAgySync;
    if (typeof snap.agyBridgeUrl === 'string' && snap.agyBridgeUrl.trim()) {
        s.agyBridgeUrl = snap.agyBridgeUrl.trim();
    }
    if (snap.visuals && typeof snap.visuals === 'object') {
        const nextVis = { ...DEFAULT_VISUALS, ...(s.visuals || {}) };
        for (const [k, defVal] of Object.entries(DEFAULT_VISUALS)) {
            if (!Object.hasOwn(snap.visuals, k)) continue;
            const raw = snap.visuals[k];
            if (typeof defVal === 'boolean') nextVis[k] = Boolean(raw);
            else if (typeof defVal === 'string') nextVis[k] = String(raw || defVal);
            else {
                const n = Number(raw);
                if (Number.isFinite(n)) nextVis[k] = n;
            }
        }
        s.visuals = nextVis;
    }
    if (snap.charBindings && typeof snap.charBindings === 'object') {
        s.charBindings = { ...snap.charBindings };
    }
    if (typeof snap.activeItemId === 'string') {
        const targetId = snap.activeItemId;
        if (!targetId) {
            s.activeItemId = '';
        } else if (s.items.some((x) => x.id === targetId)) {
            s.activeItemId = targetId;
        } else if (snap.activeUrlMeta && snap.activeUrlMeta.url) {
            s.items.unshift({
                id: targetId,
                name: snap.activeUrlMeta.name || '已恢复壁纸',
                mediaType: snap.activeUrlMeta.mediaType || 'image',
                subType: snap.activeUrlMeta.subType || 'image',
                mimeType: snap.activeUrlMeta.mimeType || '',
                url: snap.activeUrlMeta.url,
                blobKey: '',
                source: snap.activeUrlMeta.source || 'url',
                addedAt: Date.now(),
            });
            s.activeItemId = targetId;
        }
    }
    saveUmbSettings();
    syncMediaBackgroundControls();
    if (_mounted && !hasLegacyUmbConflict()) {
        _activeResolvedKey = '';
        void renderActiveBackground();
        if (s.autoAgySync) scheduleAgyBridgePoll();
        else stopAgyBridgePoll();
    }
    return true;
}

export function activateMediaBackground() {
    if (hasLegacyUmbConflict()) {
        syncMediaBackgroundControls();
        return;
    }
    if (_mounted) {
        void renderActiveBackground();
        scheduleAgyBridgePoll();
        return;
    }
    _mounted = true;
    registerSlashCommandsOnce();

    const ctx = getCtx();
    const chatEv = ctx?.event_types?.CHAT_CHANGED || ctx?.eventTypes?.CHAT_CHANGED;
    if (ctx?.eventSource && chatEv) {
        ctx.eventSource.on(chatEv, onChatChanged);
        _boundEvents.push({ eventSource: ctx.eventSource, evName: chatEv, fn: onChatChanged });
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('focus', onWindowFocus);
    window.addEventListener('resize', onWindowResize);

    if (getUmbSettings().autoAgySync) {
        void syncFromAntigravityBridge(true);
        scheduleAgyBridgePoll();
    }
    void renderActiveBackground();
    log(MODULE, 'Fused Universal Media Background runtime activated');
}

export function deactivateMediaBackground() {
    if (!_mounted) return;
    _mounted = false;
    stopAgyBridgePoll();
    for (const { eventSource, evName, fn } of _boundEvents) {
        try {
            eventSource.removeListener?.(evName, fn);
            eventSource.off?.(evName, fn);
        } catch {}
    }
    _boundEvents = [];
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('blur', onWindowBlur);
    window.removeEventListener('focus', onWindowFocus);
    window.removeEventListener('resize', onWindowResize);
    if (!hasLegacyUmbConflict()) {
        unmountRoot();
    }
    log(MODULE, 'Fused Universal Media Background runtime deactivated');
}
