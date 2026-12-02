/**
 * @file mobilyze-lite-moonlit/font-manager.js
 * @description Built-in bundled font catalog, lazy webfont loader, and persistent IndexedDB
 *              local font importer (.ttf/.otf/.woff/.woff2) for per-field typography control.
 */

'use strict';

import { log, warn } from './logger.js';

const MODULE        = 'fonts';
const IDB_NAME      = 'mlm_custom_fonts_v1';
const IDB_STORE     = 'fonts';
const CJK_FALLBACK  = '"PingFang SC", "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif';
const MONO_FALLBACK = '"Noto Sans Mono", Consolas, "Courier New", monospace';

export const BUILTIN_FONTS = Object.freeze([
    { value: '',                         label: '跟随当前主题默认',                     group: 'default', family: '' },
    // Bundled offline HUD / Digital / Pixel / Display fonts
    { value: 'MLM DS-Digital',           label: 'DS-Digital（数码液晶钟 · 推荐时间/统计）', group: 'bundled', family: `'MLM DS-Digital', ${MONO_FALLBACK}` },
    { value: 'MLM Gobold',               label: 'Gobold（重装装甲宽黑 · 推荐名字/统计）',   group: 'bundled', family: `'MLM Gobold', ${CJK_FALLBACK}` },
    { value: 'MLM Silkscreen',           label: 'Silkscreen（清晰像素终端）',             group: 'bundled', family: `'MLM Silkscreen', ${MONO_FALLBACK}` },
    { value: 'MLM Press Start 2P',       label: 'Press Start 2P（8-Bit 街机像素）',       group: 'bundled', family: `'MLM Press Start 2P', ${MONO_FALLBACK}` },
    { value: 'MLM Enka Dot Mincho',      label: '演歌点阵明朝 24（支持汉字 · 日系点阵）',   group: 'bundled', family: `'MLM Enka Dot Mincho', "Noto Serif SC", serif` },
    { value: 'MLM Gothik Steel',         label: 'Gothik Steel（赛博锐角钢体）',           group: 'bundled', family: `'MLM Gothik Steel', ${CJK_FALLBACK}` },
    { value: 'MLM Cloister Black',       label: 'Cloister Black（古典修道院哥特）',       group: 'bundled', family: `'MLM Cloister Black', ${CJK_FALLBACK}` },
    { value: 'MLM UnifrakturMaguntia',   label: 'UnifrakturMaguntia（暗黑哥特手抄）',     group: 'bundled', family: `'MLM UnifrakturMaguntia', ${CJK_FALLBACK}` },
    { value: 'MLM Batman Forever',       label: 'Batman Forever（机甲锋刃宽体）',         group: 'bundled', family: `'MLM Batman Forever', ${CJK_FALLBACK}` },
    { value: 'MLM Chemical Machines',    label: 'Chemical Machines（工业机械体）',        group: 'bundled', family: `'MLM Chemical Machines', ${CJK_FALLBACK}` },
    { value: 'MLM Dusk Demon',           label: 'Dusk Demon（暗夜恶魔尖角）',             group: 'bundled', family: `'MLM Dusk Demon', ${CJK_FALLBACK}` },
    { value: 'MLM Daedra',               label: 'Daedra（魔族符文语 · 仅英文）',          group: 'bundled', family: `'MLM Daedra', ${CJK_FALLBACK}` },
    { value: 'MLM Dovahkiin',            label: 'Dovahkiin（龙语楔形符文 · 仅英文）',     group: 'bundled', family: `'MLM Dovahkiin', ${CJK_FALLBACK}` },
    // Lazy-loaded Chinese WebFonts (loaded only if selected)
    { value: 'WEB:Tiejili SC',           label: '铁蒺藜体（中文哥特锐刺 · 联网加载）',    group: 'webfont', family: `'Tiejili SC', ${CJK_FALLBACK}`, cssUrl: 'https://fontsapi.zeoseven.com/100/main/result.css' },
    { value: 'WEB:BoutiqueBitmap9x9',    label: '精品点阵体 9×9（中文像素 · 联网加载）',  group: 'webfont', family: `'BoutiqueBitmap9x9', ${CJK_FALLBACK}`, cssUrl: 'https://fontsapi.zeoseven.com/65/main/result.css' },
    { value: 'WEB:ZCOOL KuaiLe',         label: '站酷快乐体（中文圆润 · 联网加载）',      group: 'webfont', family: `'ZCOOL KuaiLe', ${CJK_FALLBACK}`, cssUrl: 'https://fonts.googleapis.com/css2?family=ZCOOL+KuaiLe&display=swap' },
    // System / Generic stacks
    { value: 'SYS:MinchoSerif',          label: '日系明朝衬线（Noto Serif / 思源宋体）',  group: 'system',  family: '"Noto Serif SC", "Source Han Serif SC", "STSong", Georgia, serif' },
    { value: 'SYS:MonoHud',              label: '终端等宽字体（Noto Sans Mono）',         group: 'system',  family: MONO_FALLBACK },
    { value: 'SYS:HeavySans',            label: '重装黑体（Arial Black / Impact）',       group: 'system',  family: `"Arial Black", Impact, ${CJK_FALLBACK}` },
]);

let _dbPromise = null;
let _customFonts = [];
let _fontsHydrated = false;
const _loadedWebUrls = new Set();

export function isFontStoreHydrated() {
    return _fontsHydrated;
}

function openFontDb(timeoutMs = 3500) {
    if (_dbPromise) return _dbPromise;
    _dbPromise = new Promise((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
            if (!settled) {
                settled = true;
                _dbPromise = null;
                reject(new Error('IndexedDB open timeout'));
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
                reject(req.error || new Error('Failed to open font IndexedDB'));
            };
            req.onblocked = () => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                _dbPromise = null;
                reject(new Error('Font IndexedDB blocked'));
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

async function registerFontFaceBuffer(family, buffer) {
    if (typeof globalThis.FontFace !== 'function' || !document.fonts) return false;
    try {
        const face = new FontFace(family, buffer, { display: 'swap' });
        await face.load();
        document.fonts.add(face);
        return true;
    } catch (err) {
        warn(MODULE, 'Failed to register FontFace', { family, error: err?.message });
        return false;
    }
}

export async function initFontManager() {
    try {
        const db = await openFontDb();
        const records = await new Promise((resolve, reject) => {
            const tx = db.transaction(IDB_STORE, 'readonly');
            const req = tx.objectStore(IDB_STORE).getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => reject(req.error);
        });
        const mergedMap = new Map();
        for (const rec of records) {
            if (rec?.family && rec?.buffer) {
                await registerFontFaceBuffer(rec.family, rec.buffer);
                mergedMap.set(rec.id, {
                    id: rec.id,
                    name: rec.name || rec.family,
                    family: rec.family,
                    fileName: rec.fileName || '',
                });
            }
        }
        for (const existing of _customFonts) {
            if (!mergedMap.has(existing.id)) mergedMap.set(existing.id, existing);
        }
        _customFonts = Array.from(mergedMap.values());
        _fontsHydrated = true;
        log(MODULE, 'Loaded custom fonts from IndexedDB', { count: _customFonts.length });
    } catch (err) {
        if (!/timeout/i.test(String(err?.message || ''))) {
            _fontsHydrated = true;
        }
    }
    return _customFonts;
}

export function getCustomFonts() {
    return [..._customFonts];
}

export async function importLocalFontFiles(fileList) {
    const files = Array.from(fileList || []).filter(f => /\.(ttf|otf|woff2?)$/i.test(f.name));
    if (!files.length) return _customFonts;

    let db = null;
    try {
        db = await openFontDb(1500);
    } catch {
        db = null;
    }

    for (const file of files) {
        const rawBase = file.name.replace(/\.(ttf|otf|woff2?)$/i, '').trim() || 'CustomFont';
        const safeId = 'USR:' + rawBase.replace(/[^A-Za-z0-9_\u4e00-\u9fa5-]+/g, '_');
        const family = 'MLMUser_' + rawBase.replace(/['"\\]/g, '').slice(0, 48);
        const buffer = await file.arrayBuffer();
        const ok = await registerFontFaceBuffer(family, buffer);
        if (!ok) continue;

        if (db) {
            const record = {
                id: safeId,
                name: rawBase,
                family,
                fileName: file.name,
                createdAt: Date.now(),
                buffer,
            };
            try {
                await new Promise((resolve, reject) => {
                    const tx = db.transaction(IDB_STORE, 'readwrite');
                    const req = tx.objectStore(IDB_STORE).put(record);
                    req.onsuccess = () => resolve();
                    req.onerror = () => reject(req.error);
                });
            } catch {
                // Keep in-memory session registration even if IDB write fails
            }
        }

        const existingIdx = _customFonts.findIndex(x => x.id === safeId);
        const meta = { id: safeId, name: rawBase, family, fileName: file.name };
        if (existingIdx >= 0) _customFonts[existingIdx] = meta;
        else _customFonts.push(meta);
    }
    return getCustomFonts();
}

export async function removeCustomFont(id) {
    try {
        const db = await openFontDb();
        await new Promise((resolve, reject) => {
            const tx = db.transaction(IDB_STORE, 'readwrite');
            const req = tx.objectStore(IDB_STORE).delete(id);
            req.onsuccess = () => resolve();
            req.onerror = () => reject(req.error);
        });
    } catch (err) {
        // ignore
    }
    _customFonts = _customFonts.filter(x => x.id !== id);
    return getCustomFonts();
}

function ensureWebFontLink(cssUrl) {
    if (!cssUrl || _loadedWebUrls.has(cssUrl) || !document.head) return;
    _loadedWebUrls.add(cssUrl);
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = cssUrl;
    link.setAttribute('data-mlm-webfont', '1');
    document.head.appendChild(link);
}

export function resolveFontValueToCss(fontValue) {
    const val = String(fontValue || '').trim();
    if (!val) return '';

    const builtin = BUILTIN_FONTS.find(f => f.value === val);
    if (builtin) {
        if (builtin.cssUrl) ensureWebFontLink(builtin.cssUrl);
        return builtin.family;
    }

    if (val.startsWith('USR:')) {
        const hit = _customFonts.find(f => f.id === val);
        if (hit) {
            return `'${hit.family}', ${CJK_FALLBACK}`;
        }
        return '';
    }

    return `'${val.replace(/['"\\]/g, '')}', ${CJK_FALLBACK}`;
}
