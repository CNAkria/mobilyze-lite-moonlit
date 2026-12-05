/**
 * @file mobilyze-lite-moonlit/model-badge.js
 * @description Built-in SVG / high-res PNG model icon library + persistent IndexedDB custom
 *              icon uploader (.svg / .png / .gif / .webp / .jpg) for the optional 4th cell
 *              in the message metadata bar.
 */

'use strict';

import { log, warn } from './logger.js';
import { LOBEHUB_NPM_VERSION, LOBEHUB_SQUARE_ICONS } from './lobehub-catalog.js';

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
let _iconsHydrated = false;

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
                if (String(item.id).startsWith('ICO:')) {
                    migratedFromIdb = true;
                }
            }
        }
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

function hydrateIconsSyncFromHostAndStorage() {
    const byId = new Map();
    for (const item of _customIcons) {
        if (item?.id && item?.dataUrl) byId.set(item.id, item);
    }

    const host = getHostExtensionBucket();
    if (host?.bucket) {
        const savedArr = Array.isArray(host.bucket.customModelIcons) ? host.bucket.customModelIcons : [];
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
        // Also recover any custom icon embedded inside saved modelPresets
        const presets = Array.isArray(host.bucket.modelPresets) ? host.bucket.modelPresets : [];
        for (const p of presets) {
            if (p?.iconId && String(p.iconId).startsWith('ICO:') && typeof p.iconDataUrl === 'string' && p.iconDataUrl.startsWith('data:') && !byId.has(p.iconId)) {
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

    try {
        const rawLs = globalThis.localStorage?.getItem?.(LS_KEY);
        if (rawLs) {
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
        }
    } catch {
        // ignore localStorage restrictions
    }

    _customIcons = Array.from(byId.values());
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

    // Primary persistence: Luker / SillyTavern server-side settings.json (survives app restarts & dynamic ports)
    const host = getHostExtensionBucket();
    if (host?.bucket) {
        host.bucket.customModelIcons = serializable;
        host.ctx.saveSettingsDebounced?.();
    }

    // Secondary backup: localStorage
    try {
        globalThis.localStorage?.setItem?.(LS_KEY, JSON.stringify(serializable));
    } catch {
        // ignore quota errors
    }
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
    const q = String(query || '').trim().toLowerCase();
    const out = [];
    for (const item of _lobeMap.values()) {
        if (filterMode === 'color' && !item.isColor) continue;
        if (filterMode === 'mono' && item.isColor) continue;
        if (filterMode === 'offline' && !item.bundled) continue;
        if (q) {
            const hay = `${item.brandTitle} ${item.slug} ${item.zhAliases}`.toLowerCase();
            if (!hay.includes(q)) continue;
        } else if (!item.bundled && filterMode === 'all') {
            // When search box is empty, show the 127 bundled mainstream icons first for instant offline rendering
            continue;
        }
        out.push(item);
        if (out.length >= limit) break;
    }
    return out;
}

function normalizeFetchedLobeSvg(rawSvg, isColor) {
    let s = String(rawSvg || '').trim()
        .replace(/\s+height="1em"/g, '')
        .replace(/\s+width="1em"/g, '');
    if (!isColor) {
        s = s
            .replace(/currentColor/g, '#F8FAFC')
            .replace(/fill="#000(?:000)?"/gi, 'fill="#F8FAFC"')
            .replace(/stroke="#000(?:000)?"/gi, 'stroke="#F8FAFC"');
        if (!/\bfill=/i.test(s)) {
            s = s.replace(/^<svg\b/i, '<svg fill="#F8FAFC"');
        } else if (!/^<svg[^>]*\bfill=/i.test(s) && /<path(?![^>]*\bfill=)/i.test(s)) {
            s = s.replace(/^<svg\b/i, '<svg fill="#F8FAFC"');
        }
    }
    return s;
}

export async function ensureLobeIconCached(slug) {
    const meta = _lobeMap.get(slug);
    if (!meta || meta.bundled) return 'lobe:' + slug;
    const id = 'lobe:' + slug;
    if (_customIcons.some(x => x.id === id)) return id;

    const cdnUrls = [
        `https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@${LOBEHUB_NPM_VERSION}/icons/${slug}.svg`,
        `https://unpkg.com/@lobehub/icons-static-svg@${LOBEHUB_NPM_VERSION}/icons/${slug}.svg`,
    ];
    for (const url of cdnUrls) {
        try {
            const resp = await fetch(url);
            if (!resp.ok) continue;
            const raw = await resp.text();
            if (!raw.includes('<svg')) continue;
            const clean = normalizeFetchedLobeSvg(raw, meta.isColor);
            const dataUrl = svgToDataUri(clean);
            const record = {
                id,
                name: `${meta.brandTitle} (${meta.isColor ? '彩色' : '单色'})`,
                fileName: `${slug}.svg`,
                mime: 'image/svg+xml',
                dataUrl,
                createdAt: Date.now(),
            };
            try {
                const db = await openIconDb(1200);
                await new Promise((resolve, reject) => {
                    const tx = db.transaction(IDB_STORE, 'readwrite');
                    const req = tx.objectStore(IDB_STORE).put(record);
                    req.onsuccess = () => resolve();
                    req.onerror = () => reject(req.error);
                });
            } catch {}
            _customIcons = _customIcons.filter(x => x.id !== record.id);
            _customIcons.push({
                id: record.id,
                name: record.name,
                fileName: record.fileName,
                mime: record.mime,
                dataUrl: record.dataUrl,
            });
            persistIconsToHostAndLocal();
            return id;
        } catch {}
    }
    return id;
}

export function resolveModelIconSpec(iconId) {
    const target = String(iconId || 'builtin:gemini-4color').trim();
    if (target.startsWith('ICO:') || target.startsWith('lobe:')) {
        if (!_customIcons.some(x => x.id === target)) {
            hydrateIconsSyncFromHostAndStorage();
        }
        const cached = _customIcons.find(x => x.id === target);
        if (cached) {
            return {
                src: cached.dataUrl,
                fallbackSrc: GEMINI_4COLOR_SVG_URI,
                tintCss: '',
                label: cached.name,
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
                label: `${meta.brandTitle} (${meta.isColor ? '彩色' : '单色'})`,
            };
        }
        const cdnSrc = `https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@${LOBEHUB_NPM_VERSION}/icons/${slug}.svg`;
        return {
            src: cdnSrc,
            fallbackSrc: `https://unpkg.com/@lobehub/icons-static-svg@${LOBEHUB_NPM_VERSION}/icons/${slug}.svg`,
            tintCss: meta && !meta.isColor ? 'brightness(0) invert(1)' : '',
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
