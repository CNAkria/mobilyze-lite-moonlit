/**
 * @file mobilyze-lite-moonlit/model-badge.js
 * @description Built-in SVG / high-res PNG model icon library + persistent IndexedDB custom
 *              icon uploader (.svg / .png / .gif / .webp / .jpg) for the optional 4th cell
 *              in the message metadata bar.
 */

'use strict';

import { log, warn } from './logger.js';
import { LOBEHUB_NPM_VERSION, LOBEHUB_SQUARE_ICONS } from './lobehub-catalog.js';
import {
    ICON_SOURCES,
    getIconSourceMeta,
    expandSearchTerms,
    sanitizeAndNormalizeSvg,
    svgMarkupToDataUri,
    resolveExternalIconSpec,
    searchRemoteIconSource,
    fetchExternalIconAsDataUrl,
    clearRemoteIconCatalogCache,
    sanitizeDomainInput,
    probeImageUrlLoadable,
    normalizeHex6,
} from './icon-hub.js';

export {
    ICON_SOURCES,
    getIconSourceMeta,
    searchRemoteIconSource,
    clearRemoteIconCatalogCache,
    sanitizeDomainInput,
    normalizeHex6,
};

const MODULE    = 'model-badge';
const IDB_NAME  = 'mlm_model_icons_v1';
const IDB_STORE = 'icons';
const LS_KEY    = 'mlm_model_icons_backup_v1';
const EXT_NAME  = 'mobilyze_moonlit';

function svgToDataUri(svgMarkup) {
    return 'data:image/svg+xml;utf8,' + encodeURIComponent(svgMarkup.trim());
}

// Pure vector 4-color Gemini 4-point star (Red top, Yellow left, Green bottom, Blue right)
export const GEMINI_4COLOR_SVG_URI = svgToDataUri(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <defs>
    <clipPath id="gStar">
      <path d="M50 3 C52.2 28.5 71.5 47.8 97 50 C71.5 52.2 52.2 71.5 50 97 C47.8 71.5 28.5 52.2 3 50 C28.5 47.8 47.8 28.5 50 3 Z"/>
    </clipPath>
    <radialGradient id="gBlue" cx="76%" cy="52%" r="64%">
      <stop offset="0%" stop-color="#3186FF"/>
      <stop offset="58%" stop-color="#3186FF" stop-opacity="0.92"/>
      <stop offset="100%" stop-color="#3186FF" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="gRed" cx="48%" cy="14%" r="54%">
      <stop offset="0%" stop-color="#FA4338"/>
      <stop offset="50%" stop-color="#EA4335" stop-opacity="0.86"/>
      <stop offset="100%" stop-color="#EA4335" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="gYellow" cx="14%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#FABC05"/>
      <stop offset="52%" stop-color="#FBBC04" stop-opacity="0.88"/>
      <stop offset="100%" stop-color="#FBBC04" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="gGreen" cx="48%" cy="88%" r="48%">
      <stop offset="0%" stop-color="#00C458"/>
      <stop offset="50%" stop-color="#34A853" stop-opacity="0.85"/>
      <stop offset="100%" stop-color="#34A853" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <g clip-path="url(#gStar)">
    <rect width="100" height="100" fill="#3B82F6"/>
    <rect width="100" height="100" fill="url(#gRed)"/>
    <rect width="100" height="100" fill="url(#gYellow)"/>
    <rect width="100" height="100" fill="url(#gGreen)"/>
    <rect width="100" height="100" fill="url(#gBlue)"/>
  </g>
</svg>`);

const CLAUDE_STAR_SVG_URI = svgToDataUri(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <g stroke="#D97757" stroke-width="8.5" stroke-linecap="round">
    <line x1="50" y1="10" x2="50" y2="90"/>
    <line x1="10" y1="50" x2="90" y2="50"/>
    <line x1="21.7" y1="21.7" x2="78.3" y2="78.3"/>
    <line x1="78.3" y1="21.7" x2="21.7" y2="78.3"/>
    <line x1="34.5" y1="13.2" x2="65.5" y2="86.8" stroke-width="6.5"/>
    <line x1="13.2" y1="65.5" x2="86.8" y2="34.5" stroke-width="6.5"/>
  </g>
</svg>`);

const OPENAI_HEX_SVG_URI = svgToDataUri(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none" stroke="#10A37F" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round">
  <circle cx="50" cy="50" r="35" stroke-opacity="0.28"/>
  <polygon points="50,16 79.4,33 79.4,67 50,84 20.6,67 20.6,33"/>
  <polygon points="50,31 66.5,40.5 66.5,59.5 50,69 33.5,59.5 33.5,40.5" stroke="#A7F3D0" stroke-width="5"/>
</svg>`);

const DEEPSEEK_ORBIT_SVG_URI = svgToDataUri(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <defs>
    <linearGradient id="dsG" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#60A5FA"/>
      <stop offset="100%" stop-color="#4F46E5"/>
    </linearGradient>
  </defs>
  <path d="M16 54 C16 30, 38 16, 62 20 C76 22, 86 32, 88 44 C78 40, 68 42, 62 49 C72 50, 80 57, 82 68 C70 82, 46 86, 28 74 C20 69, 16 62, 16 54 Z" fill="url(#dsG)"/>
  <circle cx="58" cy="35" r="4.5" fill="#FFFFFF"/>
</svg>`);

const XAI_SLASH_SVG_URI = svgToDataUri(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none">
  <path d="M22 78 L78 22" stroke="#F8FAFC" stroke-width="11" stroke-linecap="round"/>
  <path d="M24 24 L46 46 M58 58 L78 78" stroke="#94A3B8" stroke-width="9" stroke-linecap="round"/>
</svg>`);

const SIGEA_PRISM_SVG_URI = svgToDataUri(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <defs>
    <linearGradient id="spG" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#00FF7D"/>
      <stop offset="52%" stop-color="#38BDF8"/>
      <stop offset="100%" stop-color="#BE5AFF"/>
    </linearGradient>
  </defs>
  <polygon points="50,8 90,50 50,92 10,50" fill="none" stroke="url(#spG)" stroke-width="8" stroke-linejoin="round"/>
  <polygon points="50,26 74,50 50,74 26,50" fill="url(#spG)" fill-opacity="0.78"/>
</svg>`);

export const BUILTIN_MODEL_ICONS = Object.freeze([
    { id: 'builtin:gemini-4color', label: 'Gemini 四色星徽（640×640 原图 PNG）', relFile: 'icons/gemini-4color.png', fallbackUri: GEMINI_4COLOR_SVG_URI },
    { id: 'builtin:gemini-svg',    label: 'Gemini 四色星徽（纯矢量 SVG）',       dataUri: GEMINI_4COLOR_SVG_URI },
    { id: 'builtin:claude-svg',    label: 'Claude 暖橙星芒（SVG）',              relFile: 'icons/claude.svg',        fallbackUri: CLAUDE_STAR_SVG_URI, tintCss: 'brightness(0) saturate(100%) invert(57%) sepia(46%) saturate(695%) hue-rotate(331deg) brightness(93%) contrast(90%)' },
    { id: 'builtin:openai-svg',    label: 'OpenAI 翠绿花环（SVG）',              relFile: 'icons/openai.svg',        fallbackUri: OPENAI_HEX_SVG_URI,  tintCss: 'brightness(0) saturate(100%) invert(53%) sepia(74%) saturate(464%) hue-rotate(116deg) brightness(92%) contrast(91%)' },
    { id: 'builtin:deepseek-svg',  label: 'DeepSeek 蓝鲸（SVG）',                relFile: 'icons/deepseek.svg',      fallbackUri: DEEPSEEK_ORBIT_SVG_URI },
    { id: 'builtin:xai-svg',       label: 'xAI / Grok（SVG）',                   relFile: 'icons/xai.svg',           fallbackUri: XAI_SLASH_SVG_URI,   tintCss: 'brightness(0) invert(1)' },
    { id: 'builtin:sigea-prism',   label: '绿紫双辉棱晶（SVG · 契合头部卡）',    dataUri: SIGEA_PRISM_SVG_URI },
]);

export const DEFAULT_MODEL_PRESETS = Object.freeze([
    { id: 'preset-g4c',    name: 'Gemini 4 Carbon',   iconId: 'builtin:gemini-4color' },
    { id: 'preset-g4h',    name: 'Gemini 4 Hydrogen', iconId: 'builtin:gemini-svg' },
    { id: 'preset-claude', name: 'Claude 4.6 Opus',   iconId: 'builtin:claude-svg' },
    { id: 'preset-ds',     name: 'DeepSeek R1',       iconId: 'builtin:deepseek-svg' },
]);

let _dbPromise = null;
let _customIcons = [];
let _customIconById = new Map();
let _iconsHydrated = false;
let _lastHostIconsRef = null;
let _lastHostIconsLen = -1;
let _lastHostPresetsRef = null;
let _lastHostPresetsLen = -1;
let _lastRawLs = undefined;

function rebuildCustomIconIndex() {
    const map = new Map();
    for (const item of _customIcons) {
        if (item?.id && item?.dataUrl) map.set(item.id, item);
    }
    _customIconById = map;
}

function invalidateHydrationMemo() {
    _lastHostIconsRef = null;
    _lastHostIconsLen = -1;
    _lastHostPresetsRef = null;
    _lastHostPresetsLen = -1;
    _lastRawLs = undefined;
}

export function isModelIconStoreHydrated() {
    return _iconsHydrated;
}

export function getExtensionBaseUrl() {
    if (typeof globalThis.__MLM_EXT_BASE_URL__ === 'string' && globalThis.__MLM_EXT_BASE_URL__) {
        return globalThis.__MLM_EXT_BASE_URL__.replace(/\/+$/, '');
    }
    if (typeof document !== 'undefined') {
        const link = document.querySelector('link[href*="mobilyze-lite-moonlit/style.css"], link[href*="mobilyze_moonlit/style.css"]');
        if (link?.href) {
            return link.href.replace(/\/style\.css(?:\?.*)?$/i, '');
        }
    }
    return '/scripts/extensions/third-party/mobilyze-lite-moonlit';
}

function openIconDb(timeoutMs = 3500) {
    if (_dbPromise) return _dbPromise;
    _dbPromise = new Promise((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
            if (!settled) {
                settled = true;
                _dbPromise = null;
                reject(new Error('Icon IndexedDB timeout'));
            }
        }, timeoutMs);

        try {
            if (!globalThis.indexedDB) {
                clearTimeout(timer);
                settled = true;
                reject(new Error('IndexedDB unavailable'));
                return;
            }
            const req = globalThis.indexedDB.open(IDB_NAME, 1);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(IDB_STORE)) {
                    db.createObjectStore(IDB_STORE, { keyPath: 'id' });
                }
            };
            req.onsuccess = () => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                resolve(req.result);
            };
            req.onerror = () => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                _dbPromise = null;
                reject(req.error || new Error('Failed to open icon IndexedDB'));
            };
            req.onblocked = () => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                _dbPromise = null;
                reject(new Error('Icon IndexedDB blocked'));
            };
        } catch (err) {
            if (!settled) {
                settled = true;
                clearTimeout(timer);
                _dbPromise = null;
                reject(err);
            }
        }
    });
    return _dbPromise;
}

export async function initModelBadges() {
    // 1. Synchronous primary hydration from host settings.json (extensionSettings.mobilyze_moonlit.customModelIcons) + localStorage
    hydrateIconsSyncFromHostAndStorage();

    // 2. Secondary merge from IndexedDB (migrating any older session icons into settings.json automatically)
    let migratedFromIdb = false;
    try {
        const db = await openIconDb();
        const records = await new Promise((resolve, reject) => {
            const tx = db.transaction(IDB_STORE, 'readonly');
            const req = tx.objectStore(IDB_STORE).getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => reject(req.error);
        });
        const loaded = (records || [])
            .filter(r => r?.id && r?.dataUrl)
            .map(r => ({
                id: r.id,
                name: r.name || 'Custom Icon',
                fileName: r.fileName || '',
                mime: r.mime || '',
                dataUrl: r.dataUrl,
            }));
        const existingIds = new Set(_customIcons.map(x => x.id));
        for (const item of loaded) {
            if (!existingIds.has(item.id)) {
                _customIcons.push(item);
                existingIds.add(item.id);
                if (String(item.id).startsWith('ICO:') || String(item.id).startsWith('ext:')) {
                    migratedFromIdb = true;
                }
            }
        }
        rebuildCustomIconIndex();
        _iconsHydrated = true;
        if (migratedFromIdb) {
            persistIconsToHostAndLocal();
        }
        log(MODULE, 'Hydrated custom model icons (settings.json + IDB)', { count: _customIcons.length });
    } catch (err) {
        if (!/timeout/i.test(String(err?.message || ''))) {
            _iconsHydrated = true;
        }
    }
    return getCustomModelIcons();
}

function getHostExtensionBucket() {
    const ctx = globalThis.SillyTavern?.getContext?.();
    if (!ctx?.extensionSettings) return null;
    if (!ctx.extensionSettings[EXT_NAME] || typeof ctx.extensionSettings[EXT_NAME] !== 'object') {
        return null;
    }
    return { ctx, bucket: ctx.extensionSettings[EXT_NAME] };
}

function hydrateIconsSyncFromHostAndStorage(force = false) {
    const host = getHostExtensionBucket();
    const savedArr = Array.isArray(host?.bucket?.customModelIcons) ? host.bucket.customModelIcons : null;
    const presetsArr = Array.isArray(host?.bucket?.modelPresets) ? host.bucket.modelPresets : null;
    const savedLen = savedArr ? savedArr.length : 0;
    const presetsLen = presetsArr ? presetsArr.length : 0;

    let rawLs = null;
    try {
        rawLs = globalThis.localStorage?.getItem?.(LS_KEY) ?? null;
    } catch {
        rawLs = null;
    }

    if (
        !force
        && savedArr === _lastHostIconsRef
        && savedLen === _lastHostIconsLen
        && presetsArr === _lastHostPresetsRef
        && presetsLen === _lastHostPresetsLen
        && rawLs === _lastRawLs
    ) {
        return;
    }

    _lastHostIconsRef = savedArr;
    _lastHostIconsLen = savedLen;
    _lastHostPresetsRef = presetsArr;
    _lastHostPresetsLen = presetsLen;
    _lastRawLs = rawLs;

    const byId = new Map();
    for (const item of _customIcons) {
        if (item?.id && item?.dataUrl) byId.set(item.id, item);
    }

    if (savedArr) {
        for (const r of savedArr) {
            if (r?.id && typeof r.dataUrl === 'string' && r.dataUrl.startsWith('data:')) {
                byId.set(r.id, {
                    id: r.id,
                    name: r.name || 'Custom Icon',
                    fileName: r.fileName || '',
                    mime: r.mime || '',
                    dataUrl: r.dataUrl,
                });
            }
        }
    }
    if (presetsArr) {
        // Also recover any custom icon embedded inside legacy saved modelPresets
        for (const p of presetsArr) {
            if (p?.iconId && (String(p.iconId).startsWith('ICO:') || String(p.iconId).startsWith('ext:')) && typeof p.iconDataUrl === 'string' && p.iconDataUrl.startsWith('data:') && !byId.has(p.iconId)) {
                byId.set(p.iconId, {
                    id: p.iconId,
                    name: p.name || p.iconId.slice(4),
                    fileName: '',
                    mime: '',
                    dataUrl: p.iconDataUrl,
                });
            }
        }
    }

    if (rawLs) {
        try {
            const parsed = JSON.parse(rawLs);
            if (Array.isArray(parsed)) {
                for (const r of parsed) {
                    if (r?.id && typeof r.dataUrl === 'string' && r.dataUrl.startsWith('data:') && !byId.has(r.id)) {
                        byId.set(r.id, {
                            id: r.id,
                            name: r.name || 'Custom Icon',
                            fileName: r.fileName || '',
                            mime: r.mime || '',
                            dataUrl: r.dataUrl,
                        });
                    }
                }
            }
        } catch {
            // ignore corrupted localStorage backup
        }
    }

    _customIcons = Array.from(byId.values());
    _customIconById = byId;
}

function persistIconsToHostAndLocal() {
    const serializable = _customIcons
        .filter(x => x?.id && typeof x.dataUrl === 'string' && x.dataUrl.startsWith('data:'))
        .map(x => ({
            id: x.id,
            name: x.name || 'Custom Icon',
            fileName: x.fileName || '',
            mime: x.mime || '',
            dataUrl: x.dataUrl,
        }));

    rebuildCustomIconIndex();

    // Primary persistence: Luker / SillyTavern server-side settings.json (survives app restarts & dynamic ports)
    const host = getHostExtensionBucket();
    if (host?.bucket) {
        host.bucket.customModelIcons = serializable;
        host.ctx.saveSettingsDebounced?.();
    }

    // Secondary backup: localStorage
    let serializedLs = null;
    try {
        serializedLs = JSON.stringify(serializable);
        globalThis.localStorage?.setItem?.(LS_KEY, serializedLs);
    } catch {
        // ignore quota errors
        serializedLs = undefined;
    }

    invalidateHydrationMemo();
    if (host?.bucket) {
        _lastHostIconsRef = host.bucket.customModelIcons;
        _lastHostIconsLen = serializable.length;
        _lastHostPresetsRef = Array.isArray(host.bucket.modelPresets) ? host.bucket.modelPresets : null;
        _lastHostPresetsLen = _lastHostPresetsRef ? _lastHostPresetsRef.length : 0;
    }
    if (serializedLs !== undefined) {
        _lastRawLs = serializedLs;
    }
}

async function upsertCachedIconRecord(record) {
    try {
        const db = await openIconDb(1200);
        await new Promise((resolve, reject) => {
            const tx = db.transaction(IDB_STORE, 'readwrite');
            const req = tx.objectStore(IDB_STORE).put(record);
            req.onsuccess = () => resolve();
            req.onerror = () => reject(req.error);
        });
    } catch {
        // Primary persistence is settings.json below
    }
    _customIcons = _customIcons.filter(x => x.id !== record.id);
    _customIcons.push({
        id: record.id,
        name: record.name,
        fileName: record.fileName || '',
        mime: record.mime || '',
        dataUrl: record.dataUrl,
    });
    persistIconsToHostAndLocal();
}

export function getCustomModelIcons() {
    hydrateIconsSyncFromHostAndStorage();
    return [..._customIcons];
}

function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error || new Error('FileReader failed'));
        reader.readAsDataURL(file);
    });
}

function compactOversizedIconDataUrl(dataUrl, mime = '') {
    // Keep SVG, GIF (potentially animated), and reasonably compact images (<= 92KB base64) 100% lossless
    if (
        !dataUrl
        || dataUrl.length <= 92000
        || /svg|gif/i.test(mime)
        || /^data:image\/(svg|gif)/i.test(dataUrl)
        || typeof document === 'undefined'
    ) {
        return Promise.resolve(dataUrl);
    }

    return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
            try {
                const maxSide = 128;
                const w = img.naturalWidth || maxSide;
                const h = img.naturalHeight || maxSide;
                const scale = Math.min(1, maxSide / Math.max(w, h));
                const cw = Math.max(1, Math.round(w * scale));
                const ch = Math.max(1, Math.round(h * scale));
                const canvas = document.createElement('canvas');
                canvas.width = cw;
                canvas.height = ch;
                const g = canvas.getContext('2d');
                if (!g) {
                    resolve(dataUrl);
                    return;
                }
                g.clearRect(0, 0, cw, ch);
                g.drawImage(img, 0, 0, cw, ch);
                let out = canvas.toDataURL('image/webp', 0.92);
                if (!out || !out.startsWith('data:image/webp')) {
                    out = canvas.toDataURL('image/png');
                }
                resolve(out && out.length < dataUrl.length ? out : dataUrl);
            } catch {
                resolve(dataUrl);
            }
        };
        img.onerror = () => resolve(dataUrl);
        img.src = dataUrl;
    });
}

export async function importCustomModelIconFiles(fileList) {
    hydrateIconsSyncFromHostAndStorage();
    const files = Array.from(fileList || []).filter(f => /\.(svg|png|gif|webp|jpe?g|avif)$/i.test(f.name) || /^image\//i.test(f.type));
    if (!files.length) return { icons: getCustomModelIcons(), lastAddedId: '' };

    let db = null;
    try {
        db = await openIconDb(1500);
    } catch {
        db = null;
    }

    let lastAddedId = '';
    for (const file of files) {
        try {
            const rawBase = file.name.replace(/\.[A-Za-z0-9]+$/, '').trim() || 'ModelIcon';
            const safeId = 'ICO:' + rawBase.replace(/[^A-Za-z0-9_\u4e00-\u9fa5-]+/g, '_') + '_' + Date.now().toString(36).slice(-4);
            const rawDataUrl = await readFileAsDataUrl(file);
            if (!rawDataUrl.startsWith('data:')) continue;
            const dataUrl = await compactOversizedIconDataUrl(rawDataUrl, file.type || '');

            const record = {
                id: safeId,
                name: rawBase,
                fileName: file.name,
                mime: file.type || '',
                dataUrl,
                createdAt: Date.now(),
            };

            if (db) {
                try {
                    await new Promise((resolve, reject) => {
                        const tx = db.transaction(IDB_STORE, 'readwrite');
                        const req = tx.objectStore(IDB_STORE).put(record);
                        req.onsuccess = () => resolve();
                        req.onerror = () => reject(req.error);
                    });
                } catch {
                    // Primary persistence is settings.json below
                }
            }

            _customIcons = _customIcons.filter(x => x.id !== record.id);
            _customIcons.push({
                id: record.id,
                name: record.name,
                fileName: record.fileName,
                mime: record.mime,
                dataUrl: record.dataUrl,
            });
            lastAddedId = safeId;
        } catch (err) {
            warn(MODULE, 'Failed to import model icon', { file: file?.name, error: err?.message });
        }
    }

    persistIconsToHostAndLocal();
    return { icons: getCustomModelIcons(), lastAddedId };
}

export async function removeCustomModelIcon(id) {
    hydrateIconsSyncFromHostAndStorage();
    try {
        const db = await openIconDb(1200);
        await new Promise((resolve, reject) => {
            const tx = db.transaction(IDB_STORE, 'readwrite');
            const req = tx.objectStore(IDB_STORE).delete(id);
            req.onsuccess = () => resolve();
            req.onerror = () => reject(req.error);
        });
    } catch {
        // ignore
    }
    _customIcons = _customIcons.filter(x => x.id !== id);
    persistIconsToHostAndLocal();
    return getCustomModelIcons();
}

const _lobeMap = new Map();
for (const row of LOBEHUB_SQUARE_ICONS) {
    _lobeMap.set(row[0], {
        slug: row[0],
        brandTitle: row[1],
        isColor: row[2] === 1,
        bundled: row[3] === 1,
        zhAliases: row[4] || '',
    });
}

export function getBundledLobeIcons() {
    const out = [];
    for (const item of _lobeMap.values()) {
        if (item.bundled) {
            out.push({
                id: 'lobe:' + item.slug,
                slug: item.slug,
                label: `${item.brandTitle} (${item.isColor ? '彩色' : '单色'})`,
                isColor: item.isColor,
            });
        }
    }
    return out;
}

export function searchLobeIcons(query = '', filterMode = 'all', limit = 120) {
    return searchLobeIconsPaged(query, filterMode, 0, limit).items;
}

export function searchLobeIconsPaged(query = '', filterMode = 'all', offset = 0, limit = 60) {
    const terms = expandSearchTerms(query);
    const safeOffset = Math.max(0, Math.floor(Number(offset) || 0));
    const safeLimit = Math.max(12, Math.min(200, Math.floor(Number(limit) || 60)));
    const bundledMatches = [];
    const onlineMatches = [];
    for (const item of _lobeMap.values()) {
        if (filterMode === 'color' && !item.isColor) continue;
        if (filterMode === 'mono' && item.isColor) continue;
        if (filterMode === 'offline' && !item.bundled) continue;
        if (terms.length > 0) {
            const hay = `${item.brandTitle} ${item.slug} ${item.zhAliases}`.toLowerCase();
            if (!terms.some(t => hay.includes(t))) continue;
        }
        if (item.bundled) bundledMatches.push(item);
        else onlineMatches.push(item);
    }
    const all = bundledMatches.concat(onlineMatches);
    const items = all.slice(safeOffset, safeOffset + safeLimit);
    return {
        items,
        totalMatched: all.length,
        totalCount: _lobeMap.size,
        hasMore: safeOffset + items.length < all.length,
    };
}

function normalizeFetchedLobeSvg(rawSvg, isColor) {
    return sanitizeAndNormalizeSvg(rawSvg, { monochrome: !isColor, tintHex: isColor ? '' : 'f8fafc' });
}

export async function ensureLobeIconCached(slug) {
    const meta = _lobeMap.get(slug);
    if (!meta || meta.bundled) return 'lobe:' + slug;
    const id = 'lobe:' + slug;
    hydrateIconsSyncFromHostAndStorage();
    if (_customIconById.has(id)) return id;

    const cdnUrls = [
        `https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@${LOBEHUB_NPM_VERSION}/icons/${slug}.svg`,
        `https://unpkg.com/@lobehub/icons-static-svg@${LOBEHUB_NPM_VERSION}/icons/${slug}.svg`,
    ];
    for (const url of cdnUrls) {
        try {
            const resp = await fetch(url);
            if (!resp.ok) continue;
            const raw = await resp.text();
            const clean = normalizeFetchedLobeSvg(raw, meta.isColor);
            if (!clean) continue;
            await upsertCachedIconRecord({
                id,
                name: `${meta.brandTitle} (${meta.isColor ? '彩色' : '单色'})`,
                fileName: `${slug}.svg`,
                mime: 'image/svg+xml',
                dataUrl: svgMarkupToDataUri(clean),
                createdAt: Date.now(),
            });
            return id;
        } catch {}
    }
    return id;
}

export async function ensureExternalIconCached(iconId, displayLabel = '', itemMeta = {}) {
    const target = String(iconId || '').trim();
    if (!target.startsWith('ext:')) return target;
    hydrateIconsSyncFromHostAndStorage();
    if (_customIconById.has(target)) {
        return { id: target, cachedOffline: true };
    }
    const fetched = await fetchExternalIconAsDataUrl(target, itemMeta);
    if (fetched?.dataUrl) {
        const compacted = await compactOversizedIconDataUrl(fetched.dataUrl, fetched.mime || '');
        const spec = resolveExternalIconSpec(target, GEMINI_4COLOR_SVG_URI);
        const fileExt = fetched.mime === 'image/svg+xml'
            ? 'svg'
            : (fetched.mime === 'image/gif'
                ? 'gif'
                : (fetched.mime === 'image/webp' ? 'webp' : 'png'));
        await upsertCachedIconRecord({
            id: target,
            name: String(displayLabel || spec?.label || target.slice(4)).trim(),
            fileName: `${target.replace(/[^a-z0-9._-]+/gi, '_')}.${fileExt}`,
            mime: fetched.mime || '',
            dataUrl: compacted,
            createdAt: Date.now(),
        });
        return { id: target, cachedOffline: true };
    }
    return { id: target, cachedOffline: false };
}

export async function importWebsiteFavicon(rawInput) {
    const domain = sanitizeDomainInput(rawInput);
    if (!domain) {
        return { ok: false, error: '请输入有效的域名或网址（例如 bilibili.com）' };
    }
    const id = `ext:favicon:${domain}`;
    const res = await ensureExternalIconCached(id, domain, { monochrome: false });
    if (res.cachedOffline) {
        return { ok: true, id, domain, cachedOffline: true };
    }
    const spec = resolveExternalIconSpec(id, GEMINI_4COLOR_SVG_URI);
    const loadedPrimary = await probeImageUrlLoadable(spec.src, 5500);
    const loadedFallback = loadedPrimary ? true : await probeImageUrlLoadable(spec.fallbackSrc, 5500);
    if (!loadedFallback) {
        return { ok: false, error: `未能读取 ${domain} 的站点图标，请检查域名或网络` };
    }
    return { ok: true, id, domain, cachedOffline: false };
}

export function resolveModelIconSpec(iconId) {
    const target = String(iconId || 'builtin:gemini-4color').trim();
    if (target.startsWith('ICO:') || target.startsWith('lobe:') || target.startsWith('ext:')) {
        hydrateIconsSyncFromHostAndStorage();
        const cached = _customIconById.get(target);
        if (cached) {
            return {
                src: cached.dataUrl,
                fallbackSrc: GEMINI_4COLOR_SVG_URI,
                tintCss: '',
                fallbackTintCss: '',
                label: cached.name,
            };
        }
    }

    if (target.startsWith('ext:')) {
        const extSpec = resolveExternalIconSpec(target, GEMINI_4COLOR_SVG_URI);
        if (extSpec) {
            return {
                src: extSpec.src,
                fallbackSrc: extSpec.fallbackSrc || GEMINI_4COLOR_SVG_URI,
                tintCss: extSpec.tintCss || '',
                fallbackTintCss: extSpec.fallbackTintCss || '',
                label: extSpec.label || target.slice(4),
            };
        }
    }

    if (target.startsWith('lobe:')) {
        const slug = target.slice(5);
        const meta = _lobeMap.get(slug);
        const base = getExtensionBaseUrl();
        if (meta && meta.bundled) {
            return {
                src: `${base}/icons/lobehub/${slug}.svg`,
                fallbackSrc: GEMINI_4COLOR_SVG_URI,
                tintCss: '',
                fallbackTintCss: '',
                label: `${meta.brandTitle} (${meta.isColor ? '彩色' : '单色'})`,
            };
        }
        const cdnSrc = `https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@${LOBEHUB_NPM_VERSION}/icons/${slug}.svg`;
        const monoTint = meta && !meta.isColor ? 'brightness(0) invert(1)' : '';
        return {
            src: cdnSrc,
            fallbackSrc: `https://unpkg.com/@lobehub/icons-static-svg@${LOBEHUB_NPM_VERSION}/icons/${slug}.svg`,
            tintCss: monoTint,
            fallbackTintCss: monoTint,
            label: meta ? meta.brandTitle : slug,
        };
    }

    const builtin = BUILTIN_MODEL_ICONS.find(x => x.id === target) || BUILTIN_MODEL_ICONS[0];
    if (builtin.dataUri) {
        return {
            src: builtin.dataUri,
            fallbackSrc: builtin.dataUri,
            tintCss: builtin.tintCss || '',
            label: builtin.label,
        };
    }

    const base = getExtensionBaseUrl();
    return {
        src: `${base}/${builtin.relFile}`,
        fallbackSrc: builtin.fallbackUri || GEMINI_4COLOR_SVG_URI,
        tintCss: builtin.tintCss || '',
        label: builtin.label,
    };
}
