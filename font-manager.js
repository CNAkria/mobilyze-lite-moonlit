/**
 * @file mobilyze-lite-moonlit/font-manager.js
 * @description Unified typography manager:
 *              - 13 bundled offline HUD/Pixel/Gothic fonts
 *              - 10 curated full-Simplified-Chinese sliced WebFonts (CDN CSS)
 *              - 231 Cloud Git Font Vault fonts (CNAkria/moonlit-font-vault) with multi-mirror
 *                fallback (jsDelivr -> GitHub Pages -> GitHub Raw) & persistent IndexedDB binary cache
 *              - Local user-imported font files (.ttf/.otf/.woff/.woff2)
 */

'use strict';

import { log, warn } from './logger.js';
import { DEFAULT_FONT_VAULT_REPO, CURATED_CJK_WEBFONTS, FONT_VAULT_ITEMS } from './font-vault-catalog.js';

const MODULE          = 'fonts';
const IDB_NAME        = 'mlm_custom_fonts_v1';
const IDB_STORE       = 'fonts';
const VAULT_IDB_NAME  = 'mlm_vault_font_cache_v1';
const VAULT_IDB_STORE = 'vault_fonts';

const CJK_FALLBACK  = '"PingFang SC", "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif';
const MONO_FALLBACK = '"Noto Sans Mono", Consolas, "Courier New", monospace';

export const FONT_VAULT_CATEGORIES = Object.freeze([
    { id: 'all',           label: '全部字库' },
    { id: 'starred',       label: '★ 收藏' },
    { id: 'cjk_all',       label: '支持中文' },
    { id: 'scifi',         label: '科幻机甲 HUD' },
    { id: 'gothic_dark',   label: '暗黑哥特' },
    { id: 'pixel',         label: '像素终端' },
    { id: 'comic_display', label: '漫画波普' },
    { id: 'display',       label: '西文艺术标题' },
    { id: 'bundled',       label: '内置离线' },
    { id: 'custom',        label: '本地自传' },
]);

export const BUILTIN_FONTS = Object.freeze([
    { value: '',                         label: '跟随当前主题默认',                     group: 'default', family: '', hasCjk: true },
    // Bundled offline HUD / Digital / Pixel / Display fonts
    { value: 'MLM DS-Digital',           label: 'DS-Digital（数码液晶钟 · 推荐时间/统计）', group: 'bundled', cat: 'scifi',       hasCjk: false, family: `'MLM DS-Digital', ${MONO_FALLBACK}` },
    { value: 'MLM Gobold',               label: 'Gobold（重装装甲宽黑 · 推荐名字/统计）',   group: 'bundled', cat: 'scifi',       hasCjk: false, family: `'MLM Gobold', ${CJK_FALLBACK}` },
    { value: 'MLM Silkscreen',           label: 'Silkscreen（清晰像素终端）',             group: 'bundled', cat: 'pixel',       hasCjk: false, family: `'MLM Silkscreen', ${MONO_FALLBACK}` },
    { value: 'MLM Press Start 2P',       label: 'Press Start 2P（8-Bit 街机像素）',       group: 'bundled', cat: 'pixel',       hasCjk: false, family: `'MLM Press Start 2P', ${MONO_FALLBACK}` },
    { value: 'MLM Enka Dot Mincho',      label: '演歌点阵明朝 24（支持汉字 · 日系点阵）',   group: 'bundled', cat: 'cjk',         hasCjk: true,  family: `'MLM Enka Dot Mincho', "Noto Serif SC", serif` },
    { value: 'MLM Gothik Steel',         label: 'Gothik Steel（赛博锐角钢体）',           group: 'bundled', cat: 'gothic_dark', hasCjk: false, family: `'MLM Gothik Steel', ${CJK_FALLBACK}` },
    { value: 'MLM Cloister Black',       label: 'Cloister Black（古典修道院哥特）',       group: 'bundled', cat: 'gothic_dark', hasCjk: false, family: `'MLM Cloister Black', ${CJK_FALLBACK}` },
    { value: 'MLM UnifrakturMaguntia',   label: 'UnifrakturMaguntia（暗黑哥特手抄）',     group: 'bundled', cat: 'gothic_dark', hasCjk: false, family: `'MLM UnifrakturMaguntia', ${CJK_FALLBACK}` },
    { value: 'MLM Batman Forever',       label: 'Batman Forever（机甲锋刃宽体）',         group: 'bundled', cat: 'scifi',       hasCjk: false, family: `'MLM Batman Forever', ${CJK_FALLBACK}` },
    { value: 'MLM Chemical Machines',    label: 'Chemical Machines（工业机械体）',        group: 'bundled', cat: 'scifi',       hasCjk: false, family: `'MLM Chemical Machines', ${CJK_FALLBACK}` },
    { value: 'MLM Dusk Demon',           label: 'Dusk Demon（暗夜恶魔尖角）',             group: 'bundled', cat: 'gothic_dark', hasCjk: false, family: `'MLM Dusk Demon', ${CJK_FALLBACK}` },
    { value: 'MLM Daedra',               label: 'Daedra（魔族符文语 · 仅英文）',          group: 'bundled', cat: 'gothic_dark', hasCjk: false, family: `'MLM Daedra', ${CJK_FALLBACK}` },
    { value: 'MLM Dovahkiin',            label: 'Dovahkiin（龙语楔形符文 · 仅英文）',     group: 'bundled', cat: 'gothic_dark', hasCjk: false, family: `'MLM Dovahkiin', ${CJK_FALLBACK}` },
    // System / Generic stacks
    { value: 'SYS:MinchoSerif',          label: '日系明朝衬线（Noto Serif / 思源宋体）',  group: 'system',  cat: 'cjk',         hasCjk: true,  family: '"Noto Serif SC", "Source Han Serif SC", "STSong", Georgia, serif' },
    { value: 'SYS:MonoHud',              label: '终端等宽字体（Noto Sans Mono）',         group: 'system',  cat: 'pixel',       hasCjk: true,  family: MONO_FALLBACK },
    { value: 'SYS:HeavySans',            label: '重装黑体（Arial Black / Impact）',       group: 'system',  cat: 'scifi',       hasCjk: true,  family: `"Arial Black", Impact, ${CJK_FALLBACK}` },
]);

// Build fast lookup maps for Curated WebFonts & Git Font Vault (231 items)
const _webFontMap = new Map();
for (const wf of CURATED_CJK_WEBFONTS) {
    _webFontMap.set(wf.id, wf);
}

const _vaultMap = new Map();
const _vaultList = FONT_VAULT_ITEMS.map((tuple) => {
    const [rawId, file, name, category, hasCjkNum, sizeKB] = tuple;
    const id = `GIT:${rawId}`;
    const entry = Object.freeze({
        id,
        rawId,
        file,
        name,
        category,
        hasCjk: hasCjkNum === 1,
        sizeKB: Number(sizeKB) || 0,
        cssFamily: `MLMVault_${rawId}`,
    });
    _vaultMap.set(id, entry);
    _vaultMap.set(rawId, entry);
    return entry;
});

let _dbPromise = null;
let _vaultDbPromise = null;
let _customFonts = [];
let _fontsHydrated = false;
let _activeRepoSlug = DEFAULT_FONT_VAULT_REPO;

const _loadedWebUrls = new Set();
const _loadedVaultIds = new Set();
const _inflightVaultLoads = new Map();

export function normalizeFontVaultRepo(rawSlug) {
    const cleaned = String(rawSlug || '')
        .trim()
        .replace(/^https?:\/\/github\.com\//i, '')
        .replace(/\.git$/i, '')
        .replace(/^\/+|\/+$/g, '');
    if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(cleaned)) {
        return cleaned;
    }
    return DEFAULT_FONT_VAULT_REPO;
}

export function setActiveFontVaultRepo(repoSlug) {
    _activeRepoSlug = normalizeFontVaultRepo(repoSlug);
}

export function getVaultFonts() {
    return _vaultList;
}

export function getVaultFontById(fontValue) {
    const key = String(fontValue || '').trim();
    if (!key) return null;
    return _vaultMap.get(key) || null;
}

export function isVaultFontLoaded(fontValue) {
    const entry = getVaultFontById(fontValue);
    return entry ? _loadedVaultIds.has(entry.id) : false;
}

export function isFontStoreHydrated() {
    return _fontsHydrated;
}

function openIdbGeneric(dbName, storeName, timeoutMs = 3500) {
    return new Promise((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
            if (!settled) {
                settled = true;
                reject(new Error(`IndexedDB open timeout: ${dbName}`));
            }
        }, timeoutMs);

        try {
            if (!globalThis.indexedDB) {
                clearTimeout(timer);
                settled = true;
                reject(new Error('IndexedDB unavailable'));
                return;
            }
            const req = globalThis.indexedDB.open(dbName, 1);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(storeName)) {
                    db.createObjectStore(storeName, { keyPath: 'id' });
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
                reject(req.error || new Error(`Failed to open ${dbName}`));
            };
            req.onblocked = () => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                reject(new Error(`Blocked opening ${dbName}`));
            };
        } catch (err) {
            if (!settled) {
                settled = true;
                clearTimeout(timer);
                reject(err);
            }
        }
    });
}

function openFontDb(timeoutMs = 3500) {
    if (_dbPromise) return _dbPromise;
    _dbPromise = openIdbGeneric(IDB_NAME, IDB_STORE, timeoutMs).catch((err) => {
        _dbPromise = null;
        throw err;
    });
    return _dbPromise;
}

function openVaultCacheDb(timeoutMs = 2500) {
    if (_vaultDbPromise) return _vaultDbPromise;
    _vaultDbPromise = openIdbGeneric(VAULT_IDB_NAME, VAULT_IDB_STORE, timeoutMs).catch((err) => {
        _vaultDbPromise = null;
        throw err;
    });
    return _vaultDbPromise;
}

async function readCachedVaultBuffer(entryId) {
    try {
        const db = await openVaultCacheDb(1800);
        return await new Promise((resolve) => {
            const tx = db.transaction(VAULT_IDB_STORE, 'readonly');
            const req = tx.objectStore(VAULT_IDB_STORE).get(entryId);
            req.onsuccess = () => resolve(req.result?.buffer || null);
            req.onerror = () => resolve(null);
        });
    } catch {
        return null;
    }
}

async function writeCachedVaultBuffer(entryId, buffer) {
    try {
        const db = await openVaultCacheDb(1800);
        await new Promise((resolve) => {
            const tx = db.transaction(VAULT_IDB_STORE, 'readwrite');
            const req = tx.objectStore(VAULT_IDB_STORE).put({
                id: entryId,
                cachedAt: Date.now(),
                buffer,
            });
            req.onsuccess = () => resolve();
            req.onerror = () => resolve();
        });
    } catch {
        // Non-fatal if browser storage quota is tight
    }
}

export async function getVaultCacheStats() {
    try {
        const db = await openVaultCacheDb(2000);
        const records = await new Promise((resolve) => {
            const tx = db.transaction(VAULT_IDB_STORE, 'readonly');
            const req = tx.objectStore(VAULT_IDB_STORE).getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => resolve([]);
        });
        let totalBytes = 0;
        for (const rec of records) {
            const b = rec?.buffer;
            if (b && Number.isFinite(b.byteLength)) totalBytes += b.byteLength;
        }
        return { count: records.length, totalBytes };
    } catch {
        return { count: 0, totalBytes: 0 };
    }
}

export async function clearUnusedVaultFontCache(keepFontValues = []) {
    const keepIds = new Set();
    for (const val of (Array.isArray(keepFontValues) ? keepFontValues : [])) {
        const entry = getVaultFontById(val);
        if (entry) keepIds.add(entry.id);
    }
    try {
        const db = await openVaultCacheDb(2000);
        const allKeys = await new Promise((resolve) => {
            const tx = db.transaction(VAULT_IDB_STORE, 'readonly');
            const req = tx.objectStore(VAULT_IDB_STORE).getAllKeys();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => resolve([]);
        });
        let removed = 0;
        for (const key of allKeys) {
            if (keepIds.has(key)) continue;
            await new Promise((resolve) => {
                const tx = db.transaction(VAULT_IDB_STORE, 'readwrite');
                const req = tx.objectStore(VAULT_IDB_STORE).delete(key);
                req.onsuccess = () => { removed++; resolve(); };
                req.onerror = () => resolve();
            });
        }
        const stats = await getVaultCacheStats();
        return { removed, remaining: stats.count, totalBytes: stats.totalBytes };
    } catch {
        return { removed: 0, remaining: 0, totalBytes: 0 };
    }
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

function buildVaultCandidateUrls(fileName, repoSlug) {
    const slug = normalizeFontVaultRepo(repoSlug || _activeRepoSlug);
    const [owner, repo] = slug.split('/');
    const enc = encodeURIComponent(fileName);
    const urls = [];

    // Fast local sandbox shortcut when running inside Antigravity ST Sandbox Workbench
    if (globalThis.location?.port === '17935') {
        urls.push(`/font-vault/${enc}`);
    }

    // 1. jsDelivr CDN (fast global + China edge cache)
    urls.push(`https://cdn.jsdelivr.net/gh/${slug}@main/fonts/${enc}`);
    // 2. GitHub Pages mirror
    if (owner && repo) {
        urls.push(`https://${owner.toLowerCase()}.github.io/${repo}/fonts/${enc}`);
    }
    // 3. GitHub Raw fallback
    urls.push(`https://raw.githubusercontent.com/${slug}/main/fonts/${enc}`);

    return urls;
}

async function fetchArrayBufferWithTimeout(url, timeoutMs) {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
        const res = await fetch(url, {
            method: 'GET',
            mode: 'cors',
            cache: 'force-cache',
            signal: ctrl?.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = await res.arrayBuffer();
        if (!buf || buf.byteLength < 64) throw new Error('Empty font buffer');
        return buf;
    } finally {
        if (timer) clearTimeout(timer);
    }
}

export async function ensureVaultFontLoaded(fontValue, customRepoSlug = '') {
    const entry = getVaultFontById(fontValue);
    if (!entry) return false;
    if (_loadedVaultIds.has(entry.id)) return true;
    if (_inflightVaultLoads.has(entry.id)) {
        return _inflightVaultLoads.get(entry.id);
    }

    const job = (async () => {
        // 1. Try IndexedDB binary cache first (instant offline hydration across Luker restarts)
        const cachedBuf = await readCachedVaultBuffer(entry.id);
        if (cachedBuf && cachedBuf.byteLength > 64) {
            const ok = await registerFontFaceBuffer(entry.cssFamily, cachedBuf);
            if (ok) {
                _loadedVaultIds.add(entry.id);
                globalThis.dispatchEvent?.(new CustomEvent('mlm:vault-font-loaded', { detail: { id: entry.id } }));
                return true;
            }
        }

        // 2. Fetch from multi-mirror Git Font Vault endpoints
        const urls = buildVaultCandidateUrls(entry.file, customRepoSlug || _activeRepoSlug);
        const perMirrorTimeout = entry.sizeKB > 1800 ? 22000 : 12000;

        for (const url of urls) {
            try {
                const buf = await fetchArrayBufferWithTimeout(url, perMirrorTimeout);
                const ok = await registerFontFaceBuffer(entry.cssFamily, buf);
                if (ok) {
                    _loadedVaultIds.add(entry.id);
                    writeCachedVaultBuffer(entry.id, buf);
                    globalThis.dispatchEvent?.(new CustomEvent('mlm:vault-font-loaded', { detail: { id: entry.id } }));
                    return true;
                }
            } catch {
                // Try next mirror
            }
        }

        warn(MODULE, 'All mirrors failed for Git Vault font', { id: entry.id, file: entry.file });
        return false;
    })().finally(() => {
        _inflightVaultLoads.delete(entry.id);
    });

    _inflightVaultLoads.set(entry.id, job);
    return job;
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
    } catch {
        // ignore
    }
    _customFonts = _customFonts.filter(x => x.id !== id);
    return getCustomFonts();
}

export function ensureWebFontLink(cssUrl) {
    if (!cssUrl || _loadedWebUrls.has(cssUrl) || !document.head) return;
    _loadedWebUrls.add(cssUrl);
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = cssUrl;
    link.setAttribute('data-mlm-webfont', '1');
    document.head.appendChild(link);
}

export function getFontDisplayLabel(fontValue) {
    const val = String(fontValue || '').trim();
    if (!val) return '跟随当前主题默认';

    const builtin = BUILTIN_FONTS.find(f => f.value === val);
    if (builtin) return builtin.label;

    const wf = _webFontMap.get(val);
    if (wf) return `[中文精选] ${wf.name}`;

    const vault = getVaultFontById(val);
    if (vault) return `[Git字库] ${vault.name}`;

    if (val.startsWith('USR:')) {
        const hit = _customFonts.find(f => f.id === val);
        return `[自导入] ${hit ? hit.name : val.slice(4)}`;
    }
    return val;
}

export function resolveFontValueToCss(fontValue, customRepoSlug = '') {
    const val = String(fontValue || '').trim();
    if (!val) return '';

    const builtin = BUILTIN_FONTS.find(f => f.value === val);
    if (builtin) {
        if (builtin.cssUrl) ensureWebFontLink(builtin.cssUrl);
        return builtin.family;
    }

    const wf = _webFontMap.get(val);
    if (wf) {
        ensureWebFontLink(wf.cssUrl);
        return wf.family;
    }

    const vault = getVaultFontById(val);
    if (vault) {
        // Trigger async load from IndexedDB or CDN mirror; browser auto-repaints once FontFace registers
        ensureVaultFontLoaded(vault.id, customRepoSlug || _activeRepoSlug);
        return `'${vault.cssFamily}', ${CJK_FALLBACK}`;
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

export async function ensureGalleryFontPreviewReady(item, customRepoSlug = '') {
    if (!item) return false;
    if (item.source === 'bundled' || item.source === 'system' || item.source === 'custom') {
        return true;
    }
    if (item.source === 'webfont') {
        ensureWebFontLink(item.cssUrl);
        return true;
    }
    if (item.source === 'vault') {
        return ensureVaultFontLoaded(item.id, customRepoSlug || _activeRepoSlug);
    }
    return false;
}

export function getUnifiedGalleryFonts({ query = '', category = 'all', starredSet = new Set() } = {}) {
    const q = String(query || '').trim().toLowerCase();
    const out = [];

    // 1. Custom uploaded local fonts
    for (const c of _customFonts) {
        out.push({
            id: c.id,
            name: c.name,
            subLabel: c.fileName || '本地导入',
            category: 'custom',
            source: 'custom',
            badge: '自传离线',
            hasCjk: true,
            sizeKB: 0,
            previewFamily: `'${c.family}', ${CJK_FALLBACK}`,
            ready: true,
        });
    }

    // 2. Curated Full-CJK Sliced WebFonts (10)
    for (const wf of CURATED_CJK_WEBFONTS) {
        out.push({
            id: wf.id,
            name: wf.name.replace(/（.*$/, ''),
            subLabel: wf.name.includes('（') ? wf.name.replace(/^[^（]*（|）$/g, '') : '中文在线分片字库',
            category: 'cjk_web',
            source: 'webfont',
            badge: '中文全字库',
            hasCjk: true,
            sizeKB: 0,
            cssUrl: wf.cssUrl,
            previewFamily: wf.family,
            ready: _loadedWebUrls.has(wf.cssUrl),
        });
    }

    // 3. Bundled Offline Fonts (13) + System Stacks (3)
    for (const b of BUILTIN_FONTS) {
        if (!b.value) continue;
        const isSys = b.group === 'system';
        out.push({
            id: b.value,
            name: b.label.replace(/（.*$/, ''),
            subLabel: b.label.includes('（') ? b.label.replace(/^[^（]*（|）$/g, '') : (isSys ? '系统通用栈' : '内置离线秒开'),
            category: b.cat || 'bundled',
            source: isSys ? 'system' : 'bundled',
            badge: isSys ? '系统栈' : '内置离线',
            hasCjk: !!b.hasCjk,
            sizeKB: 0,
            previewFamily: b.family,
            ready: true,
        });
    }

    // 4. Git Font Vault (231 cloud fonts)
    const catNameMap = {
        cjk: 'Git 汉字字库',
        scifi: 'Git 科幻/HUD',
        gothic_dark: 'Git 暗黑哥特',
        pixel: 'Git 像素点阵',
        comic_display: 'Git 漫画波普',
        display: 'Git 艺术标题',
    };
    for (const v of _vaultList) {
        out.push({
            id: v.id,
            name: v.name,
            subLabel: v.file,
            category: v.category,
            source: 'vault',
            badge: catNameMap[v.category] || 'Git 字库',
            hasCjk: v.hasCjk,
            sizeKB: v.sizeKB,
            previewFamily: `'${v.cssFamily}', ${CJK_FALLBACK}`,
            ready: _loadedVaultIds.has(v.id),
        });
    }

    return out.filter((item) => {
        if (category === 'starred' && !starredSet.has(item.id)) return false;
        if (category === 'cjk_all' && !item.hasCjk) return false;
        if (category === 'bundled' && item.source !== 'bundled' && item.source !== 'system') return false;
        if (category === 'custom' && item.source !== 'custom') return false;
        if (
            category !== 'all'
            && category !== 'starred'
            && category !== 'cjk_all'
            && category !== 'bundled'
            && category !== 'custom'
            && item.category !== category
        ) {
            return false;
        }
        if (!q) return true;
        return (
            item.name.toLowerCase().includes(q)
            || item.subLabel.toLowerCase().includes(q)
            || item.badge.toLowerCase().includes(q)
            || item.id.toLowerCase().includes(q)
        );
    });
}
