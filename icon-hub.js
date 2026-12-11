/**
 * @file mobilyze-lite-moonlit/icon-hub.js
 * @description Lazy-loaded multi-source open-source icon catalog hub (12 repositories + Favicon fallback)
 *              with isolated 7-day IndexedDB catalog caching, Chinese-to-English search expansion,
 *              dynamic monochrome HEX tinting, and SVG sanitization.
 */

'use strict';

import { warn } from './logger.js';

const MODULE         = 'icon-hub';
const CATALOG_DB     = 'mlm_icon_catalog_cache_v1';
const CATALOG_STORE  = 'catalogs';
const CATALOG_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SVG_BYTES  = 128 * 1024;

export const ICON_SOURCES = Object.freeze([
    { id: 'lobe',        label: 'LobeHub AI (127离线/597全库)',     kind: 'ai',      tintable: false, remoteSearch: false, hint: '搜 AI 品牌：Gemini / 双子座 / Claude / 反重力 / 豆包...' },
    { id: 'thesvg',      label: 'theSVG 品牌库 (8,000+ · 多样式)',   kind: 'brand',   tintable: false, remoteSearch: false, hint: '搜软件/App/品牌：discord / steam / 谷歌 / notion / figma...' },
    { id: 'dashboard',   label: 'Dashboard Icons (3,400+ · 全彩)',   kind: 'app',     tintable: false, remoteSearch: false, hint: '搜桌面软件/自托管/影音：plex / jellyfin / 哔哩 / vscode...' },
    { id: 'selfhst',     label: 'selfh.st Icons (1,000+ · 全彩)',    kind: 'app',     tintable: false, remoteSearch: false, hint: '搜自托管/工具/Web服务：docker / home-assistant / nextcloud...' },
    { id: 'logos_apps',  label: 'Logos Apps (15,000+ · 本地索引)',   kind: 'brand',   tintable: false, remoteSearch: false, hint: '搜互联网产品/App：spotify / telegram / openai / github...' },
    { id: 'svgl',        label: 'SVGL 精品现代库 (500+ · 全彩)',     kind: 'brand',   tintable: false, remoteSearch: false, hint: '搜现代 Web/AI/设计工具：cursor / linear / raycast / react...' },
    { id: 'simple',      label: 'Simple Icons (3,400+ · 动态染色)',  kind: 'brand',   tintable: true,  remoteSearch: false, hint: '搜主流网站/游戏平台（支持染色）：steam / epic / bilibili / nintendo...' },
    { id: 'papirus',     label: 'Papirus 桌面与游戏 (3,786 · 全彩)', kind: 'game',    tintable: false, remoteSearch: false, hint: '搜 PC 软件/Steam 游戏/模拟器：steam / minecraft / blender / obs...' },
    { id: 'arcticons',   label: 'Arcticons 手游与App (15,400+ 线条)',kind: 'mobile',  tintable: true,  remoteSearch: false, hint: '搜手机 App/手游线条标（支持染色）：genshin / arknights / wechat...' },
    { id: 'game_icons',  label: 'Game Icons 奇幻RPG (4,133 · 单色)', kind: 'fantasy', tintable: true,  remoteSearch: false, hint: '搜奇幻/跑团/技能徽章：dragon / 龙 / sword / 剑 / magic / dice...' },
    { id: 'mono_gaming', label: 'Gaming Logos 主机厂商 (631 · 单色)',kind: 'game',    tintable: true,  remoteSearch: false, hint: '搜主机/街机/游戏厂商：playstation / xbox / sega / capcom...' },
    { id: 'iconify',     label: 'Iconify 全网聚合 (25万+ · 实时搜)', kind: 'all',     tintable: true,  remoteSearch: true,  hint: '输入英文或常用中文跨 200+ 图标集实时搜索（如 dragon / steam / star）...' },
]);

const ICON_SOURCE_MAP = new Map(ICON_SOURCES.map(s => [s.id, s]));

// Lightweight Chinese -> English keyword alias map so English-only upstream catalogs match common queries
const ZH_TO_EN_TERMS = Object.freeze([
    ['双子座', 'gemini'], ['反重力', 'antigravity'], ['谷歌', 'google'], ['苹果', 'apple'],
    ['微软', 'microsoft'], ['克劳德', 'claude'], ['深度求索', 'deepseek'], ['通义', 'qwen'],
    ['阿里', 'alibaba'], ['腾讯', 'tencent'], ['百度', 'baidu'], ['字节', 'bytedance'],
    ['豆包', 'doubao'], ['华为', 'huawei'], ['小米', 'xiaomi'], ['网易云', 'netease'],
    ['网易', 'netease'], ['哔哩', 'bilibili'], ['b站', 'bilibili'], ['微信', 'wechat'],
    ['抖音', 'tiktok douyin'], ['小红书', 'xiaohongshu rednote'], ['知乎', 'zhihu'],
    ['微博', 'weibo'], ['淘宝', 'taobao'], ['京东', 'jd'], ['支付宝', 'alipay'],
    ['推特', 'twitter x'], ['油管', 'youtube'], ['电报', 'telegram'], ['脸书', 'facebook'],
    ['照片墙', 'instagram'], ['声破天', 'spotify'], ['网飞', 'netflix'], ['迪士尼', 'disney'],
    ['蒸汽', 'steam'], ['任天堂', 'nintendo switch'], ['索尼', 'sony playstation'],
    ['原神', 'genshin'], ['崩铁', 'honkai star-rail'], ['星铁', 'honkai star-rail'],
    ['崩坏', 'honkai'], ['绝区零', 'zenless'], ['明日方舟', 'arknights'], ['方舟', 'arknights'],
    ['鸣潮', 'wuthering'], ['蔚蓝档案', 'blue-archive'], ['碧蓝', 'azur'],
    ['我的世界', 'minecraft'], ['英雄联盟', 'league-of-legends lol'], ['赛博朋克', 'cyberpunk'],
    ['艾尔登', 'elden'], ['黑神话', 'wukong'], ['宝可梦', 'pokemon'], ['泰拉瑞亚', 'terraria'],
    ['星露谷', 'stardew'], ['幻兽帕鲁', 'palworld'], ['猛兽派对', 'party'], ['守望先锋', 'overwatch'],
    ['无畏契约', 'valorant'], ['反恐精英', 'counter-strike csgo'], ['酒馆', 'sillytavern tavern'],
    ['黑曜石', 'obsidian'], ['浏览器', 'chrome firefox edge browser'], ['音乐', 'music spotify'],
    ['视频', 'video youtube'], ['游戏', 'game gamepad controller'], ['手柄', 'gamepad controller'],
    ['巨龙', 'dragon'], ['龙', 'dragon'], ['剑', 'sword blade'], ['盾', 'shield'],
    ['弓', 'bow arrow'], ['法杖', 'staff wand'], ['魔法', 'magic spell rune'],
    ['法阵', 'pentacle circle rune magic'], ['火焰', 'fire flame'], ['火', 'fire flame'],
    ['冰', 'ice frost snowflake'], ['雷', 'lightning thunder bolt'], ['风', 'wind'],
    ['水', 'water wave drop'], ['暗', 'shadow dark skull'], ['光', 'sun light star'],
    ['月亮', 'moon crescent'], ['月', 'moon'], ['太阳', 'sun'], ['星', 'star sparkle'],
    ['王冠', 'crown'], ['皇冠', 'crown'], ['骷髅', 'skull'], ['恶魔', 'demon devil horn'],
    ['天使', 'angel wing feather'], ['羽翼', 'wing feather'], ['翅膀', 'wing'],
    ['狼', 'wolf'], ['猫', 'cat'], ['狐', 'fox'], ['蛇', 'snake serpent'],
    ['鸦', 'raven crow'], ['鹰', 'eagle hawk'], ['鹿', 'deer stag'], ['鲨', 'shark'],
    ['幽灵', 'ghost specter'], ['蝙蝠', 'bat vampire'], ['吸血鬼', 'vampire fang'],
    ['玫瑰', 'rose'], ['花', 'flower'], ['书', 'book tome grimoire'], ['骰子', 'dice d20'],
    ['齿轮', 'gear cog'], ['机械', 'gear cyber robot'], ['药水', 'potion vial'],
    ['心脏', 'heart'], ['心', 'heart'], ['眼', 'eye'], ['钥匙', 'key'],
    ['城堡', 'castle tower'], ['锚', 'anchor'], ['指南针', 'compass'], ['沙漏', 'hourglass'],
    ['面具', 'mask'], ['蝴蝶', 'butterfly'], ['蜘蛛', 'spider web'], ['水晶', 'crystal gem'],
]);

const FEATURED_DEFAULT_SLUGS = Object.freeze({
    thesvg:      ['discord', 'steam', 'github', 'spotify', 'youtube', 'x', 'bilibili', 'telegram', 'notion', 'figma', 'vscode', 'obsidian', 'openai', 'anthropic', 'google', 'apple', 'nintendo', 'playstation', 'xbox', 'twitch', 'reddit', 'netflix', 'cloudflare', 'docker'],
    dashboard:   ['discord', 'steam', 'github', 'spotify', 'youtube', 'bilibili', 'telegram', 'notion', 'figma', 'obsidian', 'plex', 'jellyfin', 'docker', 'home-assistant', 'nextcloud', 'cloudflare', 'nginx', 'grafana', 'open-webui', 'sillytavern', 'comfyui', 'vscode', 'tailscale', 'qbittorrent'],
    selfhst:     ['discord', 'steam', 'github', 'spotify', 'youtube', 'bilibili', 'telegram', 'notion', 'figma', 'obsidian', 'plex', 'jellyfin', 'docker', 'home-assistant', 'nextcloud', 'cloudflare', 'grafana', 'open-webui', 'tailscale', 'immich', 'vaultwarden', 'adguard-home', 'portainer', 'syncthing'],
    logos_apps:  ['discord', 'steam', 'github', 'spotify', 'youtube', 'telegram', 'notion', 'figma', 'obsidian', 'openai', 'claude', 'google', 'apple', 'microsoft', 'netflix', 'twitch', 'reddit', 'twitter', 'bilibili', 'wechat', 'tiktok', 'playstation', 'xbox', 'nintendo'],
    svgl:        [],
    simple:      ['steam', 'epicgames', 'playstation', 'nintendo', 'discord', 'bilibili', 'youtube', 'x', 'telegram', 'spotify', 'netflix', 'twitch', 'github', 'google', 'apple', 'openai', 'anthropic', 'googlegemini', 'obsidian', 'notion', 'figma', 'wechat', 'tiktok', 'cloudflare'],
    papirus:     ['steam', 'discord', 'minecraft', 'blender', 'obs', 'spotify', 'firefox', 'chromium', 'code', 'obsidian', 'telegram', 'vlc', 'gimp', 'krita', 'godot', 'unityhub', 'lutris', 'heroic', 'retroarch', 'dolphin-emu', 'ppsspp', 'pcsx2', 'terraria', 'stardew-valley'],
    arcticons:   ['steam', 'discord', 'bilibili', 'wechat', 'qq', 'telegram', 'youtube', 'spotify', 'x', 'github', 'obsidian', 'notion', 'genshin-impact', 'honkai-star-rail', 'arknights', 'wuthering-waves', 'minecraft', 'clash-meta', 'tiktok', 'netease-cloud-music', 'reddit', 'twitch', 'netflix', 'firefox'],
    game_icons:  ['dragon-head', 'crossed-swords', 'magic-swirl', 'crown', 'd20', 'wolf-head', 'angel-wings', 'demon-skull', 'flame', 'snowflake-2', 'lightning-trio', 'crescent-blade', 'spell-book', 'crystal-shine', 'raven', 'serpent', 'rose', 'castle', 'hourglass', 'potion-ball', 'shield', 'key', 'butterfly', 'vampire-dracula'],
    mono_gaming: [],
    iconify:     [],
});

let _catalogDbPromise = null;
const _memCatalog = new Map();
const _inflightCatalog = new Map();
const _iconifySearchCache = new Map();
let _lastMatchCache = { key: '', rows: [] };

export function getIconSourceMeta(sourceId) {
    return ICON_SOURCE_MAP.get(sourceId) || ICON_SOURCES[0];
}

export function normalizeHex6(raw) {
    const clean = String(raw || '').replace(/^#/, '').trim();
    if (/^[0-9a-fA-F]{3}$/.test(clean)) {
        return clean.split('').map(c => c + c).join('').toLowerCase();
    }
    if (/^[0-9a-fA-F]{6}$/.test(clean)) {
        return clean.toLowerCase();
    }
    return '';
}

export function expandSearchTerms(rawQuery) {
    const q = String(rawQuery || '').trim().toLowerCase();
    if (!q) return [];
    const tokens = q.split(/\s+/).filter(Boolean);
    const expanded = new Set(tokens);
    expanded.add(q);
    for (const [zh, en] of ZH_TO_EN_TERMS) {
        if (q.includes(zh)) {
            for (const part of en.split(/\s+/)) {
                if (part) expanded.add(part);
            }
        }
    }
    return Array.from(expanded);
}

function prettifySlug(slug) {
    return String(slug || '')
        .replace(/[-_]+/g, ' ')
        .replace(/\b[a-z]/g, c => c.toUpperCase())
        .trim() || String(slug || '');
}

export function sanitizeAndNormalizeSvg(rawSvg, options = {}) {
    const text = String(rawSvg || '').trim();
    const startIdx = text.search(/<svg\b/i);
    if (startIdx < 0 || text.length > MAX_SVG_BYTES) return '';
    let s = text.slice(startIdx);
    const endIdx = s.search(/<\/svg>/i);
    if (endIdx < 0) return '';
    s = s.slice(0, endIdx + 6);

    // Strip executable or embedded-HTML constructs from third-party vectors
    s = s
        .replace(/<script\b[\s\S]*?<\/script>/gi, '')
        .replace(/<foreignObject\b[\s\S]*?<\/foreignObject>/gi, '')
        .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
        .replace(/javascript\s*:/gi, '');

    if (!/^<svg[^>]*\bxmlns=/i.test(s)) {
        s = s.replace(/^<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
    }

    // Ensure fixed pixel icons (e.g. Papirus 64x64) have a viewBox before scaling down to badge size
    const openTagMatch = s.match(/^<svg\b[^>]*>/i);
    if (openTagMatch && !/\bviewBox\s*=/i.test(openTagMatch[0])) {
        const wm = openTagMatch[0].match(/\bwidth\s*=\s*["']\s*(\d+(?:\.\d+)?)(?:px)?\s*["']/i);
        const hm = openTagMatch[0].match(/\bheight\s*=\s*["']\s*(\d+(?:\.\d+)?)(?:px)?\s*["']/i);
        if (wm && hm) {
            s = s.replace(/^<svg\b/i, `<svg viewBox="0 0 ${wm[1]} ${hm[1]}"`);
        }
    }

    s = s
        .replace(/\s+height="1em"/g, '')
        .replace(/\s+width="1em"/g, '');

    const { monochrome = false, tintHex = '' } = options;
    const hex = normalizeHex6(tintHex);
    const targetColor = hex ? `#${hex}` : (monochrome ? '#F8FAFC' : '');

    if (targetColor) {
        s = s
            .replace(/currentColor/gi, targetColor)
            .replace(/fill\s*=\s*["'](?:#000(?:000)?|black)["']/gi, `fill="${targetColor}"`)
            .replace(/stroke\s*=\s*["'](?:#000(?:000)?|black)["']/gi, `stroke="${targetColor}"`)
            .replace(/fill\s*:\s*(?:#000(?:000)?|black)\b/gi, `fill:${targetColor}`)
            .replace(/stroke\s*:\s*(?:#000(?:000)?|black)\b/gi, `stroke:${targetColor}`);

        if (monochrome && hex) {
            // Also recolor white-only stroke/fill sets such as Arcticons when user chose an explicit color
            s = s
                .replace(/fill\s*=\s*["'](?:#fff(?:fff)?|white)["']/gi, `fill="${targetColor}"`)
                .replace(/stroke\s*=\s*["'](?:#fff(?:fff)?|white)["']/gi, `stroke="${targetColor}"`)
                .replace(/fill\s*:\s*(?:#fff(?:fff)?|white)\b/gi, `fill:${targetColor}`)
                .replace(/stroke\s*:\s*(?:#fff(?:fff)?|white)\b/gi, `stroke:${targetColor}`);
        }

        const head = s.match(/^<svg\b[^>]*>/i)?.[0] || '';
        if (monochrome && !/\b(?:fill|stroke)=/i.test(head)) {
            if (!/\b(?:fill|stroke)\s*[:=]/i.test(s) || /<path(?![^>]*(?:fill|stroke)\s*[:=])/i.test(s)) {
                s = s.replace(/^<svg\b/i, `<svg fill="${targetColor}"`);
            }
        }
    }

    return s;
}

export function svgMarkupToDataUri(svgMarkup) {
    return 'data:image/svg+xml;utf8,' + encodeURIComponent(String(svgMarkup || '').trim());
}

/* ─── Isolated 7-Day IndexedDB Catalog Cache ─────────────────────────────────── */

function openCatalogDb(timeoutMs = 2500) {
    if (_catalogDbPromise) return _catalogDbPromise;
    _catalogDbPromise = new Promise((resolve, reject) => {
        let done = false;
        const timer = setTimeout(() => {
            if (!done) {
                done = true;
                _catalogDbPromise = null;
                reject(new Error('Catalog IDB timeout'));
            }
        }, timeoutMs);
        try {
            if (!globalThis.indexedDB) {
                clearTimeout(timer);
                done = true;
                reject(new Error('IndexedDB unavailable'));
                return;
            }
            const req = globalThis.indexedDB.open(CATALOG_DB, 1);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(CATALOG_STORE)) {
                    db.createObjectStore(CATALOG_STORE, { keyPath: 'sourceId' });
                }
            };
            req.onsuccess = () => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                resolve(req.result);
            };
            req.onerror = () => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                _catalogDbPromise = null;
                reject(req.error || new Error('Catalog IDB open error'));
            };
        } catch (err) {
            if (!done) {
                done = true;
                clearTimeout(timer);
                _catalogDbPromise = null;
                reject(err);
            }
        }
    });
    return _catalogDbPromise;
}

async function readCachedCatalog(sourceId) {
    try {
        const db = await openCatalogDb();
        const rec = await new Promise((resolve, reject) => {
            const tx = db.transaction(CATALOG_STORE, 'readonly');
            const req = tx.objectStore(CATALOG_STORE).get(sourceId);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => reject(req.error);
        });
        if (rec && Array.isArray(rec.items) && (Date.now() - Number(rec.fetchedAt || 0)) < CATALOG_TTL_MS) {
            return rec.items;
        }
    } catch {
        // ignore cache read failures
    }
    return null;
}

async function writeCachedCatalog(sourceId, items) {
    try {
        const db = await openCatalogDb();
        await new Promise((resolve, reject) => {
            const tx = db.transaction(CATALOG_STORE, 'readwrite');
            const req = tx.objectStore(CATALOG_STORE).put({ sourceId, fetchedAt: Date.now(), items });
            req.onsuccess = () => resolve();
            req.onerror = () => reject(req.error);
        });
    } catch {
        // ignore quota errors
    }
}

export async function clearRemoteIconCatalogCache() {
    _memCatalog.clear();
    _iconifySearchCache.clear();
    _lastMatchCache = { key: '', rows: [] };
    try {
        const db = await openCatalogDb();
        await new Promise((resolve, reject) => {
            const tx = db.transaction(CATALOG_STORE, 'readwrite');
            const req = tx.objectStore(CATALOG_STORE).clear();
            req.onsuccess = () => resolve();
            req.onerror = () => reject(req.error);
        });
    } catch {
        // ignore
    }
}

async function fetchWithTimeout(url, timeoutMs = 15000) {
    const ac = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ac ? setTimeout(() => ac.abort(), timeoutMs) : null;
    try {
        const resp = await fetch(url, ac ? { signal: ac.signal } : undefined);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return resp;
    } finally {
        if (timer) clearTimeout(timer);
    }
}

async function fetchLinesWithFallback(urls, gitTreeFallback = '') {
    for (const url of urls) {
        try {
            const resp = await fetchWithTimeout(url, 12000);
            const text = await resp.text();
            const lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
            if (lines.length > 50) return lines;
        } catch { /* try next */ }
    }
    if (gitTreeFallback) {
        const resp = await fetchWithTimeout(gitTreeFallback, 15000);
        const data = await resp.json();
        return (data.tree || [])
            .filter(x => x.type === 'blob' && x.mode !== '120000' && x.path.endsWith('.svg'))
            .map(x => x.path.slice(0, -4));
    }
    throw new Error('Failed to load static icon catalog');
}

function extractIconifyCollectionNames(data) {
    const names = new Set();
    if (Array.isArray(data?.uncategorized)) {
        for (const n of data.uncategorized) names.add(n);
    }
    if (data?.categories && typeof data.categories === 'object') {
        for (const arr of Object.values(data.categories)) {
            if (Array.isArray(arr)) {
                for (const n of arr) names.add(n);
            }
        }
    }
    return Array.from(names);
}

/**
 * Load compact tuple arrays per source lazily:
 * - thesvg:      [slug, title, searchExtra, hex, defaultRel, monoRel, lightRel, darkRel]
 * - dashboard:   string[] (svg filenames without .svg)
 * - selfhst:     [ref, name, hasLight(1|0), hasDark(1|0), extra]
 * - logos_apps:  string[] (svg filenames without .svg)
 * - svgl:        [title, categoryStr, lightFile, darkFile]
 * - simple:      [slug, title, hex, aliasStr]
 * - papirus:     string[] (svg filenames without .svg)
 * - arcticons:   string[] (iconify icon names)
 * - game_icons:  string[] (iconify icon names)
 * - mono_gaming: string[] (svg filenames without .svg)
 */
async function fetchSourceCatalogFresh(sourceId, extBaseUrl) {
    switch (sourceId) {
        case 'thesvg': {
            const resp = await fetchWithTimeout('https://cdn.jsdelivr.net/gh/glincker/thesvg@main/src/data/icons.json', 22000);
            const raw = await resp.json();
            const strip = (p) => String(p || '').replace(/^\/?icons\//i, '').replace(/\.svg$/i, '');
            return (Array.isArray(raw) ? raw : []).map(item => {
                const v = item.variants || {};
                const def = strip(v.default || v.color || Object.values(v)[0] || '');
                const mono = strip(v.mono || '');
                const light = strip(v.light || '');
                const dark = strip(v.dark || '');
                const extra = [
                    ...(Array.isArray(item.aliases) ? item.aliases : []),
                    ...(Array.isArray(item.categories) ? item.categories : []),
                ].join(' ');
                return [item.slug, item.title || item.slug, extra, normalizeHex6(item.hex), def, mono, light, dark];
            }).filter(r => r[0] && r[4]);
        }
        case 'dashboard': {
            const resp = await fetchWithTimeout('https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons@main/tree.json', 15000);
            const data = await resp.json();
            const svgs = Array.isArray(data?.svg) ? data.svg : [];
            return svgs.map(f => String(f).replace(/\.svg$/i, '')).filter(Boolean);
        }
        case 'selfhst': {
            const resp = await fetchWithTimeout('https://cdn.jsdelivr.net/gh/selfhst/icons@main/index.json', 16000);
            const raw = await resp.json();
            return (Array.isArray(raw) ? raw : [])
                .filter(x => x?.Reference && String(x.SVG || '').toLowerCase() === 'yes')
                .map(x => [
                    String(x.Reference),
                    String(x.Name || x.Reference),
                    String(x.Light || '').toLowerCase() === 'yes' ? 1 : 0,
                    String(x.Dark || '').toLowerCase() === 'yes' ? 1 : 0,
                    `${x.Category || ''} ${x.Tags || ''}`.trim(),
                ]);
        }
        case 'logos_apps': {
            const base = String(extBaseUrl || '').replace(/\/+$/, '');
            return await fetchLinesWithFallback(
                base ? [`${base}/icons/catalog-logos-apps.txt`] : [],
                'https://api.github.com/repos/ln-dev7/logos-apps/git/trees/master:logos',
            );
        }
        case 'svgl': {
            const resp = await fetchWithTimeout('https://api.svgl.app', 15000);
            const raw = await resp.json();
            const strip = (u) => String(u || '').replace(/^https?:\/\/svgl\.app\/library\//i, '').trim();
            return (Array.isArray(raw) ? raw : []).map(x => {
                const cat = Array.isArray(x.category) ? x.category.join(' ') : String(x.category || '');
                const light = typeof x.route === 'string' ? strip(x.route) : strip(x.route?.light || x.route?.dark || '');
                const dark = typeof x.route === 'string' ? '' : strip(x.route?.dark || '');
                return [String(x.title || ''), cat, light, dark];
            }).filter(r => r[0] && r[2]);
        }
        case 'simple': {
            const resp = await fetchWithTimeout('https://cdn.jsdelivr.net/npm/simple-icons@latest/data/simple-icons.json', 16000);
            const raw = await resp.json();
            const list = Array.isArray(raw) ? raw : (Array.isArray(raw?.icons) ? raw.icons : []);
            return list.map(x => {
                const aka = Array.isArray(x.aliases?.aka) ? x.aliases.aka.join(' ') : '';
                const slug = String(x.slug || '');
                return [slug, String(x.title || slug), normalizeHex6(x.hex), aka];
            }).filter(r => r[0]);
        }
        case 'papirus': {
            const base = String(extBaseUrl || '').replace(/\/+$/, '');
            return await fetchLinesWithFallback(
                base ? [`${base}/icons/catalog-papirus.txt`] : [],
                'https://api.github.com/repos/PapirusDevelopmentTeam/papirus-icon-theme/git/trees/master:Papirus/64x64/apps',
            );
        }
        case 'arcticons': {
            const resp = await fetchWithTimeout('https://api.iconify.design/collection?prefix=arcticons', 18000);
            const data = await resp.json();
            return extractIconifyCollectionNames(data);
        }
        case 'game_icons': {
            const resp = await fetchWithTimeout('https://api.iconify.design/collection?prefix=game-icons', 15000);
            const data = await resp.json();
            return extractIconifyCollectionNames(data);
        }
        case 'mono_gaming': {
            const resp = await fetchWithTimeout('https://data.jsdelivr.com/v1/packages/gh/HVR88/Monochrome-Gaming-Logos@main?structure=flat', 15000);
            const data = await resp.json();
            return (data?.files || [])
                .map(f => String(f?.name || ''))
                .filter(n => n.startsWith('/svg/') && n.endsWith('.svg'))
                .map(n => n.slice(5, -4));
        }
        default:
            return [];
    }
}

export async function ensureRemoteCatalog(sourceId, extBaseUrl) {
    if (_memCatalog.has(sourceId)) return _memCatalog.get(sourceId);
    if (_inflightCatalog.has(sourceId)) return _inflightCatalog.get(sourceId);

    const isBundledTxt = sourceId === 'papirus' || sourceId === 'logos_apps';
    const promise = (async () => {
        if (!isBundledTxt) {
            const cached = await readCachedCatalog(sourceId);
            if (cached) {
                _memCatalog.set(sourceId, cached);
                return cached;
            }
        }
        const fresh = await fetchSourceCatalogFresh(sourceId, extBaseUrl);
        _memCatalog.set(sourceId, fresh);
        if (!isBundledTxt && fresh.length > 0) {
            void writeCachedCatalog(sourceId, fresh);
        }
        return fresh;
    })();

    _inflightCatalog.set(sourceId, promise);
    try {
        return await promise;
    } finally {
        _inflightCatalog.delete(sourceId);
    }
}

/* ─── External Icon ID Resolution (`ext:<source>:<key>[@hex]`) ───────────────── */

export function parseExternalIconId(iconId) {
    const raw = String(iconId || '').trim();
    if (!raw.startsWith('ext:')) return null;
    const secondColon = raw.indexOf(':', 4);
    if (secondColon <= 4) return null;
    const source = raw.slice(4, secondColon);
    const rest = raw.slice(secondColon + 1);
    if (!rest) return null;

    let key = rest;
    let hex = '';
    if (source !== 'favicon') {
        const atIdx = rest.lastIndexOf('@');
        if (atIdx > 0) {
            const maybeHex = normalizeHex6(rest.slice(atIdx + 1));
            if (maybeHex) {
                key = rest.slice(0, atIdx);
                hex = maybeHex;
            }
        }
    }
    return { source, key, hex };
}

export function resolveExternalIconSpec(iconId, fallbackUri) {
    const parsed = parseExternalIconId(iconId);
    if (!parsed) return null;
    const { source, key, hex } = parsed;
    const encPath = (p) => p.split('/').map(encodeURIComponent).join('/');

    switch (source) {
        case 'thesvg': {
            const rel = encPath(key);
            const isMono = /\/mono$/i.test(key);
            return {
                src: `https://cdn.jsdelivr.net/gh/glincker/thesvg@main/public/icons/${rel}.svg`,
                fallbackSrc: `https://raw.githubusercontent.com/glincker/thesvg/main/public/icons/${rel}.svg`,
                tintCss: isMono ? 'brightness(0) invert(1)' : '',
                fallbackTintCss: isMono ? 'brightness(0) invert(1)' : '',
                monochrome: isMono,
                tintHex: hex,
                label: prettifySlug(key.split('/')[0]),
            };
        }
        case 'dashboard': {
            const slug = encodeURIComponent(key);
            return {
                src: `https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons@main/svg/${slug}.svg`,
                fallbackSrc: `https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons@main/png/${slug}.png`,
                tintCss: '',
                fallbackTintCss: '',
                monochrome: false,
                tintHex: '',
                label: prettifySlug(key),
            };
        }
        case 'selfhst': {
            const ref = encodeURIComponent(key);
            return {
                src: `https://cdn.jsdelivr.net/gh/selfhst/icons@main/svg/${ref}.svg`,
                fallbackSrc: `https://cdn.jsdelivr.net/gh/selfhst/icons@main/webp/${ref}.webp`,
                tintCss: '',
                fallbackTintCss: '',
                monochrome: false,
                tintHex: '',
                label: prettifySlug(key),
            };
        }
        case 'logos_apps': {
            const slug = encodeURIComponent(key);
            return {
                src: `https://cdn.jsdelivr.net/gh/ln-dev7/logos-apps@master/logos/${slug}.svg`,
                fallbackSrc: `https://raw.githubusercontent.com/ln-dev7/logos-apps/master/logos/${slug}.svg`,
                tintCss: '',
                fallbackTintCss: '',
                monochrome: false,
                tintHex: '',
                label: prettifySlug(key),
            };
        }
        case 'svgl': {
            const isFull = /^https?:\/\//i.test(key);
            const rel = encPath(key.replace(/^\/+/, ''));
            return {
                src: isFull ? key : `https://cdn.jsdelivr.net/gh/pheralb/svgl@main/static/library/${rel}`,
                fallbackSrc: isFull ? fallbackUri : `https://svgl.app/library/${rel}`,
                tintCss: '',
                fallbackTintCss: '',
                monochrome: false,
                tintHex: '',
                label: prettifySlug(key.replace(/\.svg$/i, '')),
            };
        }
        case 'simple': {
            const slug = encodeURIComponent(key);
            const suffix = hex ? `/${hex}` : '';
            return {
                src: `https://cdn.simpleicons.org/${slug}${suffix}`,
                fallbackSrc: `https://cdn.jsdelivr.net/npm/simple-icons@latest/icons/${slug}.svg`,
                tintCss: '',
                fallbackTintCss: 'brightness(0) invert(1)',
                monochrome: true,
                tintHex: hex,
                label: prettifySlug(key),
            };
        }
        case 'papirus': {
            const slug = encodeURIComponent(key);
            return {
                src: `https://cdn.jsdelivr.net/gh/PapirusDevelopmentTeam/papirus-icon-theme@master/Papirus/64x64/apps/${slug}.svg`,
                fallbackSrc: `https://raw.githubusercontent.com/PapirusDevelopmentTeam/papirus-icon-theme/master/Papirus/64x64/apps/${slug}.svg`,
                tintCss: '',
                fallbackTintCss: '',
                monochrome: false,
                tintHex: '',
                label: prettifySlug(key),
            };
        }
        case 'arcticons': {
            const slug = encodeURIComponent(key);
            const colorHex = hex || 'f8fafc';
            const rawSlug = encodeURIComponent(key.replace(/-/g, '_'));
            return {
                src: `https://api.iconify.design/arcticons/${slug}.svg?color=%23${colorHex}`,
                fallbackSrc: `https://raw.githubusercontent.com/Arcticons-Team/Arcticons/main/icons/white/${rawSlug}.svg`,
                tintCss: '',
                fallbackTintCss: '',
                monochrome: true,
                tintHex: colorHex,
                label: prettifySlug(key),
            };
        }
        case 'game_icons': {
            const slug = encodeURIComponent(key);
            const colorHex = hex || 'f8fafc';
            return {
                src: `https://api.iconify.design/game-icons/${slug}.svg?color=%23${colorHex}`,
                fallbackSrc: fallbackUri,
                tintCss: '',
                fallbackTintCss: '',
                monochrome: true,
                tintHex: colorHex,
                label: prettifySlug(key),
            };
        }
        case 'mono_gaming': {
            const slug = encodeURIComponent(key);
            const colorHex = hex || 'f8fafc';
            return {
                src: `https://cdn.jsdelivr.net/gh/HVR88/Monochrome-Gaming-Logos@main/svg/${slug}.svg`,
                fallbackSrc: `https://raw.githubusercontent.com/HVR88/Monochrome-Gaming-Logos/main/svg/${slug}.svg`,
                tintCss: 'brightness(0) invert(1)',
                fallbackTintCss: 'brightness(0) invert(1)',
                monochrome: true,
                tintHex: colorHex,
                label: prettifySlug(key),
            };
        }
        case 'iconify': {
            const rel = encPath(key);
            const colorQ = hex ? `?color=%23${hex}` : '';
            const shortName = key.includes('/') ? key.split('/')[1] : key;
            return {
                src: `https://api.iconify.design/${rel}.svg${colorQ}`,
                fallbackSrc: fallbackUri,
                tintCss: '',
                fallbackTintCss: '',
                monochrome: Boolean(hex),
                tintHex: hex,
                label: prettifySlug(shortName),
            };
        }
        case 'favicon': {
            const domain = sanitizeDomainInput(key);
            if (!domain) return null;
            return {
                src: `https://icon.horse/icon/${encodeURIComponent(domain)}`,
                fallbackSrc: `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`,
                tintCss: '',
                fallbackTintCss: '',
                monochrome: false,
                tintHex: '',
                label: domain,
            };
        }
        default:
            return null;
    }
}

function scoreMatch(slugLower, hayLower, terms) {
    let best = 0;
    for (const term of terms) {
        if (slugLower === term) return 100;
        if (slugLower.startsWith(term)) best = Math.max(best, 80);
        else if (slugLower.includes(term)) best = Math.max(best, 60);
        else if (hayLower !== slugLower && hayLower.includes(term)) best = Math.max(best, 40);
    }
    return best;
}

function rankAllMatches(list, getFields) {
    const scored = [];
    for (let i = 0; i < list.length; i++) {
        const entry = getFields(list[i]);
        if (!entry) continue;
        scored.push(entry);
    }
    scored.sort((a, b) => (b.score - a.score) || (a.title.length - b.title.length) || a.title.localeCompare(b.title));
    return scored;
}

function getOrBuildMatchedRows(cacheKey, builder) {
    if (_lastMatchCache.key === cacheKey) {
        return _lastMatchCache.rows;
    }
    const rows = builder();
    _lastMatchCache = { key: cacheKey, rows };
    return rows;
}

function makeSimpleItemsPaged(sourceId, names, query, filterMode, tintHex, offset, limit) {
    const cacheKey = `${sourceId}|${query.trim().toLowerCase()}|${filterMode}|${names.length}`;
    const matched = getOrBuildMatchedRows(cacheKey, () => {
        const terms = expandSearchTerms(query);
        const matchesFilter = (slug) => {
            if (filterMode === 'light' && !slug.endsWith('-light')) return false;
            if (filterMode === 'dark' && !slug.endsWith('-dark')) return false;
            return true;
        };
        if (terms.length === 0) {
            const featured = FEATURED_DEFAULT_SLUGS[sourceId] || [];
            const nameSet = new Set(names);
            const ordered = [];
            const seen = new Set();
            for (const f of featured) {
                if (nameSet.has(f) && matchesFilter(f) && !seen.has(f)) {
                    ordered.push(f);
                    seen.add(f);
                }
            }
            for (const n of names) {
                if (!seen.has(n) && matchesFilter(n)) {
                    ordered.push(n);
                }
            }
            return ordered;
        }
        return rankAllMatches(names, (slug) => {
            if (!matchesFilter(slug)) return null;
            const low = slug.toLowerCase();
            const score = scoreMatch(low, low, terms);
            if (!score) return null;
            return { slug, title: slug, score };
        }).map(h => h.slug);
    });

    const slice = matched.slice(offset, offset + limit);
    const hexSuffix = tintHex && ICON_SOURCE_MAP.get(sourceId)?.tintable ? `@${tintHex}` : '';
    const items = slice.map(slug => {
        const id = `ext:${sourceId}:${slug}${hexSuffix}`;
        const spec = resolveExternalIconSpec(id, '');
        return {
            id,
            title: prettifySlug(slug),
            subtitle: slug,
            previewUrl: spec.src,
            fallbackUrl: spec.fallbackSrc,
            tintCss: spec.tintCss,
            monochrome: spec.monochrome,
            tintHex: spec.tintHex,
        };
    });
    return {
        items,
        totalMatched: matched.length,
        hasMore: offset + items.length < matched.length,
    };
}

export async function searchRemoteIconSource(sourceId, options = {}) {
    const { query = '', filterMode = 'all', tintHex = '', offset = 0, limit = 60, extBaseUrl = '' } = options;
    const cleanHex = normalizeHex6(tintHex);
    const safeOffset = Math.max(0, Math.floor(Number(offset) || 0));
    const safeLimit = Math.max(12, Math.min(200, Math.floor(Number(limit) || 60)));

    if (sourceId === 'iconify') {
        const terms = expandSearchTerms(query);
        const searchKey = (terms.find(t => /^[a-z0-9_-]+$/i.test(t)) || String(query || '').trim() || 'star');
        let cached = _iconifySearchCache.get(searchKey);
        if (!cached) {
            // Public api.iconify.design clamps limit to its server ceiling (128) and rejects start >= limit.
            // Fetch the full server-permitted result set once per query and paginate locally in slices.
            const url = `https://api.iconify.design/search?query=${encodeURIComponent(searchKey)}&limit=999`;
            const resp = await fetchWithTimeout(url, 12000);
            const data = await resp.json();
            const icons = Array.isArray(data?.icons) ? data.icons : [];
            cached = { icons, total: icons.length };
            if (_iconifySearchCache.size > 60) {
                const firstKey = _iconifySearchCache.keys().next().value;
                _iconifySearchCache.delete(firstKey);
            }
            _iconifySearchCache.set(searchKey, cached);
        }
        const pageSlice = cached.icons.slice(safeOffset, safeOffset + safeLimit);
        const items = pageSlice.map(full => {
            const pathKey = String(full).replace(':', '/');
            const colorPart = cleanHex ? `@${cleanHex}` : '';
            const id = `ext:iconify:${pathKey}${colorPart}`;
            const spec = resolveExternalIconSpec(id, '');
            const [prefix, name] = pathKey.split('/');
            return {
                id,
                title: prettifySlug(name || pathKey),
                subtitle: `${prefix}:${name || ''}`,
                previewUrl: spec.src,
                fallbackUrl: '',
                tintCss: '',
                monochrome: Boolean(cleanHex),
                tintHex: cleanHex,
            };
        });
        return {
            items,
            totalMatched: cached.total,
            totalCount: cached.total,
            hasMore: safeOffset + items.length < cached.total,
            queryUsed: searchKey,
        };
    }

    const catalog = await ensureRemoteCatalog(sourceId, extBaseUrl);
    const totalCount = catalog.length;

    if (sourceId === 'dashboard' || sourceId === 'logos_apps' || sourceId === 'papirus' || sourceId === 'arcticons' || sourceId === 'game_icons' || sourceId === 'mono_gaming') {
        const paged = makeSimpleItemsPaged(sourceId, catalog, query, filterMode, cleanHex, safeOffset, safeLimit);
        return { ...paged, totalCount };
    }

    const qNorm = String(query || '').trim().toLowerCase();
    const cacheKey = `${sourceId}|${qNorm}|${filterMode}|${totalCount}`;

    if (sourceId === 'thesvg') {
        const pickRel = (row) => {
            const [, , , , def, mono, light, dark] = row;
            if (filterMode === 'mono') return mono || '';
            if (filterMode === 'light') return light || '';
            if (filterMode === 'dark') return dark || '';
            return def;
        };
        const matched = getOrBuildMatchedRows(cacheKey, () => {
            const terms = expandSearchTerms(query);
            if (terms.length === 0) {
                const bySlug = new Map(catalog.map(r => [r[0], r]));
                const ordered = [];
                const seen = new Set();
                for (const slug of FEATURED_DEFAULT_SLUGS.thesvg) {
                    const hit = bySlug.get(slug);
                    if (hit && pickRel(hit) && !seen.has(hit)) {
                        ordered.push(hit);
                        seen.add(hit);
                    }
                }
                for (const r of catalog) {
                    if (!seen.has(r) && pickRel(r)) ordered.push(r);
                }
                return ordered;
            }
            return rankAllMatches(catalog, (r) => {
                if (!pickRel(r)) return null;
                const slugLow = r[0].toLowerCase();
                const hayLow = `${slugLow} ${r[1].toLowerCase()} ${r[2].toLowerCase()}`;
                const score = scoreMatch(slugLow, hayLow, terms);
                return score ? { row: r, title: r[1], score } : null;
            }).map(h => h.row);
        });
        const slice = matched.slice(safeOffset, safeOffset + safeLimit);
        const items = slice.map(r => {
            const rel = pickRel(r);
            const id = `ext:thesvg:${rel}`;
            const spec = resolveExternalIconSpec(id, '');
            return {
                id,
                title: r[1],
                subtitle: rel,
                previewUrl: spec.src,
                fallbackUrl: spec.fallbackSrc,
                tintCss: spec.tintCss,
                monochrome: spec.monochrome,
                tintHex: '',
            };
        });
        return { items, totalMatched: matched.length, totalCount, hasMore: safeOffset + items.length < matched.length };
    }

    if (sourceId === 'selfhst') {
        const pickRef = (r) => {
            const [ref, , hasLight, hasDark] = r;
            if (filterMode === 'light') return hasLight ? `${ref}-light` : '';
            if (filterMode === 'dark') return hasDark ? `${ref}-dark` : '';
            return ref;
        };
        const matched = getOrBuildMatchedRows(cacheKey, () => {
            const terms = expandSearchTerms(query);
            if (terms.length === 0) {
                const byRef = new Map(catalog.map(r => [r[0], r]));
                const ordered = [];
                const seen = new Set();
                for (const ref of FEATURED_DEFAULT_SLUGS.selfhst) {
                    const hit = byRef.get(ref);
                    if (hit && pickRef(hit) && !seen.has(hit)) {
                        ordered.push(hit);
                        seen.add(hit);
                    }
                }
                for (const r of catalog) {
                    if (!seen.has(r) && pickRef(r)) ordered.push(r);
                }
                return ordered;
            }
            return rankAllMatches(catalog, (r) => {
                if (!pickRef(r)) return null;
                const refLow = r[0].toLowerCase();
                const hayLow = `${refLow} ${r[1].toLowerCase()} ${r[4].toLowerCase()}`;
                const score = scoreMatch(refLow, hayLow, terms);
                return score ? { row: r, title: r[1], score } : null;
            }).map(h => h.row);
        });
        const slice = matched.slice(safeOffset, safeOffset + safeLimit);
        const items = slice.map(r => {
            const finalRef = pickRef(r);
            const id = `ext:selfhst:${finalRef}`;
            const spec = resolveExternalIconSpec(id, '');
            return {
                id,
                title: r[1],
                subtitle: finalRef,
                previewUrl: spec.src,
                fallbackUrl: spec.fallbackSrc,
                tintCss: '',
                monochrome: false,
                tintHex: '',
            };
        });
        return { items, totalMatched: matched.length, totalCount, hasMore: safeOffset + items.length < matched.length };
    }

    if (sourceId === 'svgl') {
        const pickFile = (r) => {
            const [, , light, dark] = r;
            if (filterMode === 'dark') return dark || light;
            return light;
        };
        const matched = getOrBuildMatchedRows(cacheKey, () => {
            const terms = expandSearchTerms(query);
            if (terms.length === 0) return catalog;
            return rankAllMatches(catalog, (r) => {
                const tLow = r[0].toLowerCase();
                const hayLow = `${tLow} ${r[1].toLowerCase()}`;
                const score = scoreMatch(tLow, hayLow, terms);
                return score ? { row: r, title: r[0], score } : null;
            }).map(h => h.row);
        });
        const slice = matched.slice(safeOffset, safeOffset + safeLimit);
        const items = slice.map(r => {
            const file = pickFile(r);
            const id = `ext:svgl:${file}`;
            const spec = resolveExternalIconSpec(id, '');
            return {
                id,
                title: r[0],
                subtitle: r[1] || file,
                previewUrl: spec.src,
                fallbackUrl: spec.fallbackSrc,
                tintCss: '',
                monochrome: false,
                tintHex: '',
            };
        });
        return { items, totalMatched: matched.length, totalCount, hasMore: safeOffset + items.length < matched.length };
    }

    if (sourceId === 'simple') {
        const matched = getOrBuildMatchedRows(cacheKey, () => {
            const terms = expandSearchTerms(query);
            if (terms.length === 0) {
                const bySlug = new Map(catalog.map(r => [r[0], r]));
                const ordered = [];
                const seen = new Set();
                for (const slug of FEATURED_DEFAULT_SLUGS.simple) {
                    const hit = bySlug.get(slug);
                    if (hit && !seen.has(hit)) {
                        ordered.push(hit);
                        seen.add(hit);
                    }
                }
                for (const r of catalog) {
                    if (!seen.has(r)) ordered.push(r);
                }
                return ordered;
            }
            return rankAllMatches(catalog, (r) => {
                const slugLow = r[0].toLowerCase();
                const hayLow = `${slugLow} ${r[1].toLowerCase()} ${r[3].toLowerCase()}`;
                const score = scoreMatch(slugLow, hayLow, terms);
                return score ? { row: r, title: r[1], score } : null;
            }).map(h => h.row);
        });
        const slice = matched.slice(safeOffset, safeOffset + safeLimit);
        const items = slice.map(r => {
            const useHex = cleanHex || (filterMode === 'mono' ? 'f8fafc' : r[2]);
            const id = `ext:simple:${r[0]}${useHex ? '@' + useHex : ''}`;
            const spec = resolveExternalIconSpec(id, '');
            return {
                id,
                title: r[1],
                subtitle: `#${useHex || r[2] || 'auto'}`,
                previewUrl: spec.src,
                fallbackUrl: spec.fallbackSrc,
                tintCss: spec.tintCss,
                monochrome: true,
                tintHex: useHex || 'f8fafc',
            };
        });
        return { items, totalMatched: matched.length, totalCount, hasMore: safeOffset + items.length < matched.length };
    }

    return { items: [], totalMatched: 0, totalCount: 0, hasMore: false };
}

export function sanitizeDomainInput(raw) {
    let val = String(raw || '').trim().toLowerCase();
    if (!val) return '';
    val = val.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
    val = val.split(/[/?#@]/)[0].split(':')[0].replace(/\.+$/, '');
    if (!val || val.length > 253 || !val.includes('.')) return '';
    if (!/^[a-z0-9\u00a1-\uffff.-]+$/i.test(val)) return '';
    return val;
}

export async function fetchExternalIconAsDataUrl(iconId, itemMeta = {}) {
    const spec = resolveExternalIconSpec(iconId, '');
    if (!spec) return null;
    const urls = [spec.src, spec.fallbackSrc].filter(Boolean);
    const monochrome = itemMeta.monochrome ?? spec.monochrome;
    const tintHex = itemMeta.tintHex ?? spec.tintHex;

    for (const url of urls) {
        try {
            const resp = await fetchWithTimeout(url, 12000);
            const ct = String(resp.headers.get('content-type') || '').toLowerCase();
            if (ct.includes('svg') || /\.svg(?:\?|$)/i.test(url) || url.startsWith('https://cdn.simpleicons.org/')) {
                const raw = await resp.text();
                const clean = sanitizeAndNormalizeSvg(raw, { monochrome, tintHex });
                if (!clean) continue;
                return { dataUrl: svgMarkupToDataUri(clean), mime: 'image/svg+xml' };
            }
            const blob = await resp.blob();
            if (!blob || blob.size < 48 || blob.size > 512 * 1024) continue;
            if (blob.type && !blob.type.startsWith('image/')) continue;
            const dataUrl = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result || ''));
                reader.onerror = () => reject(reader.error);
                reader.readAsDataURL(blob);
            });
            if (dataUrl.startsWith('data:image/')) {
                return { dataUrl, mime: blob.type || 'image/png' };
            }
        } catch (err) {
            warn(MODULE, 'Remote icon fetch fallback', { url, error: err?.message });
        }
    }
    return null;
}

export function probeImageUrlLoadable(url, timeoutMs = 6000) {
    if (typeof Image !== 'function' || !url) return Promise.resolve(false);
    return new Promise((resolve) => {
        const img = new Image();
        let settled = false;
        const finish = (ok) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(ok);
        };
        const timer = setTimeout(() => finish(false), timeoutMs);
        img.onload = () => finish((img.naturalWidth || 0) > 0);
        img.onerror = () => finish(false);
        img.src = url;
    });
}
