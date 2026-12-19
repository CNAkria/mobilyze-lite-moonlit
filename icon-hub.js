/**
 * @file mobilyze-lite-moonlit/icon-hub.js
 * @description Lazy-loaded multi-source open-source icon catalog hub (17 repositories + all_mix cross-library
 *              hybrid search + Favicon fallback) with isolated 7-day IndexedDB catalog caching,
 *              Chinese-to-English & native Emoji search expansion, dynamic monochrome HEX tinting,
 *              game-icons black-plate stripping, and SVG sanitization.
 */

'use strict';

import { warn } from './logger.js';
import { LOBEHUB_NPM_VERSION, LOBEHUB_SQUARE_ICONS } from './lobehub-catalog.js';

const MODULE             = 'icon-hub';
const CATALOG_DB         = 'mlm_icon_catalog_cache_v2';
const CATALOG_STORE      = 'catalogs';
const CATALOG_TTL_MS     = 7 * 24 * 60 * 60 * 1000;
const MAX_SVG_BYTES      = 128 * 1024;
const MIX_SOURCE_TIMEOUT = 8500;
const MIX_PER_SOURCE_CAP = 120;

export const ICON_SOURCES = Object.freeze([
    { id: 'all_mix',       label: '✦ 全库混合搜索 (一次搜遍全部 17 大图标库)',      shortTag: '全库',     kind: 'mix',           tintable: false, remoteSearch: false, hint: '一次搜索全部 17 个图标库：输入服务器名 / 品牌 / 游戏 / AI / 奇幻词 / Emoji（支持中文）...' },
    { id: 'lobe',          label: 'LobeHub AI (127离线/597全库)',                   shortTag: 'Lobe',     kind: 'ai',            tintable: false, remoteSearch: false, hint: '搜 AI 品牌：Gemini / 双子座 / Claude / 反重力 / 豆包...' },
    { id: 'discord_emoji', label: 'Discord 社区表情库 (5,041 · 类脑等37服与收藏 · GIF)', shortTag: 'DC表情',   kind: 'discord_emoji', tintable: false, remoteSearch: false, hint: '搜服务器名（类脑 / ΟΔΥΣΣΕΙΑ / ΙΛΙΑΣ / SillyTavern）或表情名 / 收藏 / gif / 静态...' },
    { id: 'fluent_3d',     label: 'Fluent Emoji 3D 立体全彩 (1,850+ · 微软高精)',   shortTag: '3D',       kind: 'emoji',         tintable: false, remoteSearch: false, hint: '搜 3D 立体全彩表情/食物/动物/奇幻词或直接输 Emoji（如 🐲 / 🔥 / 肯德基 / 咖啡）...' },
    { id: 'fluent_modern', label: 'Fluent Emoji 现代渐变矢量 (1,810+ · 全彩SVG)',   shortTag: 'Fluent',   kind: 'emoji',         tintable: false, remoteSearch: false, hint: '搜现代全彩矢量 Emoji 或直接输 Emoji（如 dragon / 火焰 / 皇冠 / 奶茶）...' },
    { id: 'thesvg',        label: 'theSVG 品牌库 (8,000+ · 多样式)',                 shortTag: 'theSVG',   kind: 'brand',         tintable: false, remoteSearch: false, hint: '搜软件/App/品牌：discord / steam / 谷歌 / notion / figma...' },
    { id: 'dashboard',     label: 'Dashboard Icons (3,400+ · 全彩)',                 shortTag: 'Dash',     kind: 'app',           tintable: false, remoteSearch: false, hint: '搜桌面软件/自托管/影音：plex / jellyfin / 哔哩 / vscode...' },
    { id: 'selfhst',       label: 'selfh.st Icons (1,000+ · 全彩)',                  shortTag: 'selfh',    kind: 'app',           tintable: false, remoteSearch: false, hint: '搜自托管/工具/Web服务：docker / home-assistant / nextcloud...' },
    { id: 'gilbarbara',    label: 'SVG Logos 国际品牌与技术 (1,529 · 全彩矢量)',     shortTag: 'SVGLogos', kind: 'brand',         tintable: false, remoteSearch: false, hint: '搜国际品牌/开发技术矢量标：react / vue / docker / aws / stripe...' },
    { id: 'svgl',          label: 'SVGL 精品现代库 (500+ · 全彩)',                   shortTag: 'SVGL',     kind: 'brand',         tintable: false, remoteSearch: false, hint: '搜现代 Web/AI/设计工具：cursor / linear / raycast / react...' },
    { id: 'tela_circle',   label: 'Tela Circle 圆章应用与游戏 (1,322 · 全彩圆标)',   shortTag: 'Tela',     kind: 'app',           tintable: false, remoteSearch: false, hint: '搜圆形全彩应用与游戏图标：steam / discord / firefox / blender...' },
    { id: 'papirus',       label: 'Papirus 桌面与游戏 (3,786 · 全彩)',               shortTag: 'Papirus',  kind: 'game',          tintable: false, remoteSearch: false, hint: '搜 PC 软件/Steam 游戏/模拟器：steam / minecraft / blender / obs...' },
    { id: 'devicon',       label: 'Devicon 开发引擎与平台 (657 · 全彩原画)',         shortTag: 'Devicon',  kind: 'brand',         tintable: false, remoteSearch: false, hint: '搜编程语言/引擎/平台原画：python / rust / unity / unreal / godot...' },
    { id: 'skill_icons',   label: 'Skill Icons 圆角方章 (399 · 全彩徽章)',           shortTag: 'Skill',    kind: 'app',           tintable: false, remoteSearch: false, hint: '搜圆角方形徽章（支持浅/深色变体）：react / python / discord / github...' },
    { id: 'logos_apps',    label: 'Logos Apps (15,000+ · 本地索引)',                 shortTag: 'Apps',     kind: 'brand',         tintable: false, remoteSearch: false, hint: '搜互联网产品/App：spotify / telegram / openai / github...' },
    { id: 'simple',        label: 'Simple Icons (3,400+ · 动态染色)',                shortTag: 'Simple',   kind: 'brand',         tintable: true,  remoteSearch: false, hint: '搜主流网站/游戏平台（支持染色）：steam / epic / bilibili / nintendo...' },
    { id: 'game_icons',    label: 'Game Icons 奇幻RPG (4,235 · 免限流染色)',         shortTag: 'RPG',      kind: 'fantasy',       tintable: true,  remoteSearch: false, hint: '搜奇幻/跑团/技能徽章：dragon / 龙 / sword / 剑 / magic / dice...' },
    { id: 'mono_gaming',   label: 'Gaming Logos 主机厂商 (631 · 单色)',              shortTag: 'Gaming',   kind: 'game',          tintable: true,  remoteSearch: false, hint: '搜主机/街机/游戏厂商：playstation / xbox / sega / capcom...' },
]);

const MIX_SOURCE_PRIORITY = Object.freeze([
    'lobe',
    'discord_emoji',
    'fluent_3d',
    'fluent_modern',
    'thesvg',
    'dashboard',
    'selfhst',
    'gilbarbara',
    'svgl',
    'tela_circle',
    'papirus',
    'devicon',
    'skill_icons',
    'logos_apps',
    'simple',
    'game_icons',
    'mono_gaming',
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
    ['黑曜石', 'obsidian'], ['浏览器', 'chrome firefox edge browser'], ['音乐', 'music note spotify'],
    ['视频', 'video youtube'], ['游戏', 'game gamepad controller'], ['手柄', 'gamepad controller'],
    // Food, drinks & dining brands
    ['肯德基', 'kfc chicken poultry'], ['炸鸡', 'chicken poultry kfc drumstick'],
    ['麦当劳', 'mcdonalds burger hamburger'], ['汉堡', 'burger hamburger mcdonalds'],
    ['星巴克', 'starbucks coffee'], ['咖啡', 'coffee cafe starbucks'],
    ['奶茶', 'bubble tea boba milk'], ['披萨', 'pizza'], ['寿司', 'sushi'],
    ['拉面', 'ramen noodle'], ['蛋糕', 'cake dessert'], ['冰淇淋', 'ice cream'],
    ['草莓', 'strawberry'], ['樱桃', 'cherry'], ['蜜桃', 'peach'], ['西瓜', 'watermelon'],
    ['糖果', 'candy sweet'], ['巧克力', 'chocolate'], ['啤酒', 'beer'],
    ['酒', 'wine beer cocktail drink'], ['茶', 'tea'],
    // Fantasy, animals, nature, weapons, tech & common symbols
    ['巨龙', 'dragon'], ['龙', 'dragon'], ['独角兽', 'unicorn'], ['凤凰', 'phoenix bird'],
    ['剑', 'sword blade'], ['匕首', 'dagger knife'], ['斧', 'axe'], ['枪', 'gun pistol'],
    ['盾', 'shield'], ['弓', 'bow arrow'], ['法杖', 'staff wand'], ['魔法棒', 'wand magic'],
    ['魔法', 'magic spell rune'], ['法阵', 'pentacle circle rune magic'], ['水晶球', 'crystal ball'],
    ['火焰', 'fire flame'], ['火', 'fire flame'], ['冰', 'ice frost snowflake'],
    ['雪', 'snow snowflake'], ['雨', 'rain umbrella'], ['云', 'cloud'], ['彩虹', 'rainbow'],
    ['闪电', 'lightning thunder bolt zap'], ['雷', 'lightning thunder bolt'], ['风', 'wind'],
    ['水', 'water wave drop'], ['暗', 'shadow dark skull'], ['光', 'sun light star'],
    ['月亮', 'moon crescent'], ['月', 'moon'], ['太阳', 'sun'], ['星', 'star sparkle'],
    ['地球', 'earth globe world'], ['宇宙', 'galaxy space planet milky'],
    ['火箭', 'rocket space'], ['外星', 'alien ufo'], ['机器人', 'robot bot'],
    ['王冠', 'crown'], ['皇冠', 'crown'], ['骷髅', 'skull'], ['恶魔', 'demon devil horn'],
    ['天使', 'angel wing feather'], ['羽翼', 'wing feather'], ['翅膀', 'wing'],
    ['狼', 'wolf'], ['猫', 'cat'], ['狗', 'dog puppy'], ['狐', 'fox'],
    ['熊猫', 'panda'], ['熊', 'bear'], ['兔', 'rabbit bunny'], ['虎', 'tiger'],
    ['狮', 'lion'], ['蛇', 'snake serpent'], ['鸦', 'raven crow'], ['鹰', 'eagle hawk'],
    ['鹿', 'deer stag'], ['鲸', 'whale'], ['海豚', 'dolphin'], ['鲨', 'shark'],
    ['鱼', 'fish'], ['鸟', 'bird'], ['恐龙', 'dinosaur t-rex'],
    ['幽灵', 'ghost specter'], ['鬼', 'ghost'], ['蝙蝠', 'bat vampire'], ['吸血鬼', 'vampire fang'],
    ['樱花', 'cherry blossom sakura'], ['玫瑰', 'rose'], ['花', 'flower'],
    ['书', 'book tome grimoire'], ['骰子', 'dice d20'], ['齿轮', 'gear cog'],
    ['机械', 'gear cyber robot'], ['药水', 'potion vial'], ['炸弹', 'bomb'],
    ['爱心', 'heart love'], ['心脏', 'heart'], ['心', 'heart'], ['吻', 'kiss'],
    ['眼', 'eye'], ['钥匙', 'key'], ['城堡', 'castle tower'], ['锚', 'anchor'],
    ['指南针', 'compass'], ['沙漏', 'hourglass'], ['面具', 'mask'],
    ['蝴蝶', 'butterfly'], ['蜘蛛', 'spider web'], ['钻石', 'diamond gem crystal'],
    ['宝石', 'gem crystal diamond'], ['水晶', 'crystal gem'], ['金币', 'coin gold money'],
    ['奖杯', 'trophy medal'], ['礼物', 'gift present'], ['气球', 'balloon party'],
    ['南瓜', 'pumpkin halloween'], ['圣诞', 'christmas santa'], ['笑脸', 'smile grin happy'],
    ['哭', 'cry sob tears'], ['电脑', 'computer laptop pc'], ['手机', 'phone mobile smartphone'],
    ['相机', 'camera photo'], ['耳机', 'headphone audio'], ['代码', 'code dev programming'],
    ['终端', 'terminal console shell'], ['数据库', 'database sql'],
]);

const FEATURED_EMOJI_CHARS = Object.freeze([
    '🐉', '🔥', '👑', '✨', '💎', '🚀', '👾', '🔮',
    '🦄', '🐱', '🦊', '🐺', '💀', '👻', '🌟', '🌙',
    '⚡', '❄️', '🌹', '🌸', '🎮', '🎲', '🏆', '🍗',
    '🍔', '☕', '🧋', '🍕', '🦋', '⚔️', '🪄', '❤️‍🔥',
]);

const FEATURED_DEFAULT_SLUGS = Object.freeze({
    thesvg:      ['discord', 'steam', 'github', 'spotify', 'youtube', 'x', 'bilibili', 'telegram', 'notion', 'figma', 'vscode', 'obsidian', 'openai', 'anthropic', 'google', 'apple', 'nintendo', 'playstation', 'xbox', 'twitch', 'reddit', 'netflix', 'cloudflare', 'docker'],
    dashboard:   ['discord', 'steam', 'github', 'spotify', 'youtube', 'bilibili', 'telegram', 'notion', 'figma', 'obsidian', 'plex', 'jellyfin', 'docker', 'home-assistant', 'nextcloud', 'cloudflare', 'nginx', 'grafana', 'open-webui', 'sillytavern', 'comfyui', 'vscode', 'tailscale', 'qbittorrent'],
    selfhst:     ['discord', 'steam', 'github', 'spotify', 'youtube', 'bilibili', 'telegram', 'notion', 'figma', 'obsidian', 'plex', 'jellyfin', 'docker', 'home-assistant', 'nextcloud', 'cloudflare', 'grafana', 'open-webui', 'tailscale', 'immich', 'vaultwarden', 'adguard-home', 'portainer', 'syncthing'],
    gilbarbara:  ['react', 'vue', 'svelte', 'typescript-icon', 'python', 'rust', 'go', 'docker-icon', 'github-icon', 'discord-icon', 'figma', 'notion-icon', 'openai-icon', 'google-icon', 'apple', 'microsoft-icon', 'steam', 'spotify-icon', 'youtube-icon', 'telegram', 'cloudflare-icon', 'aws', 'firebase', 'stripe'],
    svgl:        [],
    tela_circle: ['steam', 'discord', 'firefox', 'chromium', 'blender', 'obs', 'spotify', 'telegram', 'vscode', 'obsidian', 'minecraft', 'vlc', 'gimp', 'krita', 'godot', 'unity', 'retroarch', 'lutris', 'github', 'notion', 'kdenlive', 'qbittorrent', 'thunderbird', 'audacity'],
    papirus:     ['steam', 'discord', 'minecraft', 'blender', 'obs', 'spotify', 'firefox', 'chromium', 'code', 'obsidian', 'telegram', 'vlc', 'gimp', 'krita', 'godot', 'unityhub', 'lutris', 'heroic', 'retroarch', 'dolphin-emu', 'ppsspp', 'pcsx2', 'terraria', 'stardew-valley'],
    devicon:     ['python', 'typescript', 'javascript', 'rust', 'go', 'cplusplus', 'csharp', 'java', 'react', 'vuejs', 'svelte', 'nextjs', 'nodejs', 'docker', 'kubernetes', 'unity', 'unrealengine', 'godot', 'blender', 'figma', 'git', 'linux', 'android', 'apple'],
    skill_icons: ['React-Dark', 'Python-Dark', 'TypeScript', 'Rust', 'Docker', 'Discord', 'Github-Dark', 'VSCode-Dark', 'Obsidian-Dark', 'Figma-Dark', 'Unity-Dark', 'UnrealEngine', 'Godot-Dark', 'Blender-Dark', 'Linux-Dark', 'AndroidStudio-Dark', 'Cloudflare-Dark', 'TailwindCSS-Dark', 'NodeJS-Dark', 'Vite-Dark', 'VueJS-Dark', 'NextJS-Dark', 'GoLang', 'Java-Dark'],
    logos_apps:  ['discord', 'steam', 'github', 'spotify', 'youtube', 'telegram', 'notion', 'figma', 'obsidian', 'openai', 'claude', 'google', 'apple', 'microsoft', 'netflix', 'twitch', 'reddit', 'twitter', 'bilibili', 'wechat', 'tiktok', 'playstation', 'xbox', 'nintendo'],
    simple:      ['steam', 'epicgames', 'playstation', 'nintendo', 'discord', 'bilibili', 'youtube', 'x', 'telegram', 'spotify', 'netflix', 'twitch', 'github', 'google', 'apple', 'openai', 'anthropic', 'googlegemini', 'obsidian', 'notion', 'figma', 'wechat', 'tiktok', 'cloudflare'],
    game_icons:  ['dragon-head', 'crossed-swords', 'magic-swirl', 'crown', 'd20', 'wolf-head', 'angel-wings', 'demon-skull', 'flame', 'snowflake-2', 'lightning-trio', 'crescent-blade', 'spell-book', 'crystal-shine', 'raven', 'serpent', 'rose', 'castle', 'hourglass', 'potion-ball', 'shield', 'key', 'butterfly', 'vampire-dracula'],
    mono_gaming: [],
});

let _catalogDbPromise = null;
let _emojiMetaPromise = null;
const _memCatalog = new Map();
const _inflightCatalog = new Map();
let _lastMatchCache = { key: '', rows: [], meta: null };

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

const GAME_ICONS_BLACK_BG_RE = /<path\b[^>]*\bd\s*=\s*["']\s*M0[\s,]+0\s*[hH]\s*512\s*[vV]\s*512\s*[hH]\s*0\s*[zZ]?\s*["'][^>]*?(?:\/>|><\/path>)/gi;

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

    const { monochrome = false, tintHex = '', stripBlackBg = false } = options;
    const hadGameIconsBlackBg = GAME_ICONS_BLACK_BG_RE.test(s);
    GAME_ICONS_BLACK_BG_RE.lastIndex = 0;
    if (hadGameIconsBlackBg || stripBlackBg) {
        s = s.replace(GAME_ICONS_BLACK_BG_RE, '');
    }

    const hex = normalizeHex6(tintHex);
    const isGameIconsNormalized = hadGameIconsBlackBg || stripBlackBg;
    const targetColor = hex ? `#${hex}` : ((monochrome || isGameIconsNormalized) ? '#f8fafc' : '');

    if (targetColor) {
        s = s
            .replace(/currentColor/gi, targetColor)
            .replace(/fill\s*=\s*["'](?:#000(?:000)?|black)["']/gi, `fill="${targetColor}"`)
            .replace(/stroke\s*=\s*["'](?:#000(?:000)?|black)["']/gi, `stroke="${targetColor}"`)
            .replace(/fill\s*:\s*(?:#000(?:000)?|black)\b/gi, `fill:${targetColor}`)
            .replace(/stroke\s*:\s*(?:#000(?:000)?|black)\b/gi, `stroke:${targetColor}`);

        if ((monochrome && hex) || isGameIconsNormalized) {
            // Recolor white-only foreground paths (e.g. game-icons/icons #fff paths or white stroke packs)
            s = s
                .replace(/fill\s*=\s*["'](?:#fff(?:fff)?|white)["']/gi, `fill="${targetColor}"`)
                .replace(/stroke\s*=\s*["'](?:#fff(?:fff)?|white)["']/gi, `stroke="${targetColor}"`)
                .replace(/fill\s*:\s*(?:#fff(?:fff)?|white)\b/gi, `fill:${targetColor}`)
                .replace(/stroke\s*:\s*(?:#fff(?:fff)?|white)\b/gi, `stroke:${targetColor}`);
        }

        const head = s.match(/^<svg\b[^>]*>/i)?.[0] || '';
        if ((monochrome || isGameIconsNormalized) && !/\b(?:fill|stroke)=/i.test(head)) {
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

function isCachedCatalogShapeValid(sourceId, items) {
    if (!Array.isArray(items) || items.length === 0) return false;
    if (sourceId === 'game_icons') {
        return typeof items[0] === 'string' && items[0].includes('/');
    }
    if (sourceId === 'discord_emoji') {
        return Array.isArray(items[0]) && items[0].length >= 5;
    }
    if (sourceId === 'fluent_3d' || sourceId === 'fluent_modern') {
        return Array.isArray(items[0]) && items[0].length >= 4;
    }
    if (sourceId === 'gilbarbara' || sourceId === 'devicon') {
        return Array.isArray(items[0]) && items[0].length >= 3;
    }
    return true;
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
        if (
            rec
            && isCachedCatalogShapeValid(sourceId, rec.items)
            && (Date.now() - Number(rec.fetchedAt || 0)) < CATALOG_TTL_MS
        ) {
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
    _emojiMetaPromise = null;
    _lastMatchCache = { key: '', rows: [], meta: null };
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

function withSoftTimeout(promise, ms = MIX_SOURCE_TIMEOUT) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`Source timeout (${ms}ms)`)), ms);
        promise.then(
            (val) => { clearTimeout(timer); resolve(val); },
            (err) => { clearTimeout(timer); reject(err); },
        );
    });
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

/* ─── Shared Emoji Metadata Loader (Reused by fluent_3d & fluent_modern) ────── */

function ensureSharedEmojiMetadata() {
    if (_emojiMetaPromise) return _emojiMetaPromise;
    _emojiMetaPromise = Promise.all([
        fetchWithTimeout('https://cdn.jsdelivr.net/npm/unicode-emoji-json@0.6.0/data-by-emoji.json', 16000).then(r => r.json()),
        fetchWithTimeout('https://cdn.jsdelivr.net/npm/emojilib@4.0.1/dist/emoji-en-US.json', 16000).then(r => r.json()).catch(() => ({})),
    ]).then(([byEmoji, libMap]) => ({
        byEmoji: (byEmoji && typeof byEmoji === 'object') ? byEmoji : {},
        libMap: (libMap && typeof libMap === 'object') ? libMap : {},
    })).catch((err) => {
        _emojiMetaPromise = null;
        throw err;
    });
    return _emojiMetaPromise;
}

function emojiToCandidateCodes(emojiChar) {
    const paddedFull = [];
    const paddedNoFe0f = [];
    const rawFull = [];
    const rawNoFe0f = [];
    for (const ch of String(emojiChar || '')) {
        const cp = ch.codePointAt(0);
        if (cp === undefined) continue;
        const hexRaw = cp.toString(16);
        const hexPad = hexRaw.padStart(4, '0');
        paddedFull.push(hexPad);
        rawFull.push(hexRaw);
        if (cp !== 0xfe0f) {
            paddedNoFe0f.push(hexPad);
            rawNoFe0f.push(hexRaw);
        }
    }
    const out = [
        paddedFull.join('-'),
        paddedNoFe0f.join('-'),
        rawFull.join('-'),
        rawNoFe0f.join('-'),
    ];
    return Array.from(new Set(out.filter(Boolean)));
}

async function buildFluentEmojiCatalog(manifestUrl, extSuffix) {
    const [manifestData, emojiMeta] = await Promise.all([
        fetchWithTimeout(manifestUrl, 18000).then(r => r.json()),
        ensureSharedEmojiMetadata(),
    ]);
    const suffixLen = extSuffix.length;
    const assetSet = new Set();
    for (const f of (manifestData?.files || [])) {
        const n = String(f?.name || '');
        if (n.startsWith('/assets/') && n.endsWith(extSuffix)) {
            assetSet.add(n.slice(8, -suffixLen));
        }
    }

    const rows = [];
    const usedCodes = new Set();
    for (const [emojiChar, info] of Object.entries(emojiMeta.byEmoji)) {
        const cands = emojiToCandidateCodes(emojiChar);
        const code = cands.find(c => assetSet.has(c));
        if (!code || usedCodes.has(code)) continue;
        usedCodes.add(code);
        const rawName = String(info?.name || info?.slug || code).trim();
        const title = prettifySlug(rawName);
        const kwList = Array.isArray(emojiMeta.libMap?.[emojiChar]) ? emojiMeta.libMap[emojiChar] : [];
        const tagSet = new Set();
        for (const kw of kwList) {
            const cleanKw = String(kw || '').replace(/_/g, ' ').trim();
            if (cleanKw && !/^[:;=8xX][-^]?[)(DPpOo/\\|3]$/.test(cleanKw)) {
                tagSet.add(cleanKw);
            }
        }
        if (info?.slug) tagSet.add(String(info.slug).replace(/_/g, ' '));
        if (info?.group) tagSet.add(String(info.group));
        rows.push([code, title, emojiChar, Array.from(tagSet).join(' ')]);
    }
    return rows;
}

/**
 * Load compact tuple arrays per source lazily:
 * - fluent_3d:     [code, title, emojiChar, searchTags]
 * - fluent_modern: [code, title, emojiChar, searchTags]
 * - thesvg:        [slug, title, searchExtra, hex, defaultRel, monoRel, lightRel, darkRel]
 * - dashboard:     string[] (svg filenames without .svg)
 * - selfhst:       [ref, name, hasLight(1|0), hasDark(1|0), extra]
 * - gilbarbara:    [fileNoSvg, name, shortname]
 * - svgl:          [title, categoryStr, lightFile, darkFile]
 * - tela_circle:   string[] (svg filenames without .svg)
 * - papirus:       string[] (svg filenames without .svg)
 * - devicon:       [name, variant, extraTags]
 * - skill_icons:   string[] (svg filenames without .svg)
 * - logos_apps:    string[] (svg filenames without .svg)
 * - simple:        [slug, title, hex, aliasStr]
 * - game_icons:    string[] ("<author>/<slug>")
 * - mono_gaming:   string[] (svg filenames without .svg)
 */
async function fetchSourceCatalogFresh(sourceId, extBaseUrl) {
    switch (sourceId) {
        case 'discord_emoji': {
            const base = String(extBaseUrl || '').replace(/\/+$/, '');
            if (!base) return [];
            try {
                const resp = await fetchWithTimeout(`${base}/icons/discord-emojis-catalog.json`, 12000);
                const raw = await resp.json();
                return Array.isArray(raw)
                    ? raw.filter(r => Array.isArray(r) && r.length >= 2 && String(r[0] || '').trim())
                    : [];
            } catch {
                return [];
            }
        }
        case 'fluent_3d':
            return await buildFluentEmojiCatalog(
                'https://data.jsdelivr.com/v1/packages/npm/@lobehub/fluent-emoji-3d@1.1.0?structure=flat',
                '.webp',
            );
        case 'fluent_modern':
            return await buildFluentEmojiCatalog(
                'https://data.jsdelivr.com/v1/packages/npm/@lobehub/fluent-emoji-modern@1.0.0?structure=flat',
                '.svg',
            );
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
        case 'gilbarbara': {
            const resp = await fetchWithTimeout('https://cdn.jsdelivr.net/gh/gilbarbara/logos@main/logos.json', 16000);
            const raw = await resp.json();
            return (Array.isArray(raw) ? raw : []).map(item => {
                const files = Array.isArray(item?.files) ? item.files : [];
                const picked = files.find(f => /-icon\.svg$/i.test(f)) || files[0] || '';
                const cleanFile = String(picked).replace(/\.svg$/i, '');
                return [cleanFile, String(item?.name || cleanFile), String(item?.shortname || '')];
            }).filter(r => r[0]);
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
        case 'tela_circle': {
            const resp = await fetchWithTimeout('https://data.jsdelivr.com/v1/packages/gh/vinceliuice/Tela-circle-icon-theme@master?structure=flat', 18000);
            const data = await resp.json();
            const prefix = '/src/scalable/apps/';
            return (data?.files || [])
                .map(f => String(f?.name || ''))
                .filter(n => n.startsWith(prefix) && n.endsWith('.svg'))
                .map(n => n.slice(prefix.length, -4));
        }
        case 'papirus': {
            const base = String(extBaseUrl || '').replace(/\/+$/, '');
            return await fetchLinesWithFallback(
                base ? [`${base}/icons/catalog-papirus.txt`] : [],
                'https://api.github.com/repos/PapirusDevelopmentTeam/papirus-icon-theme/git/trees/master:Papirus/64x64/apps',
            );
        }
        case 'devicon': {
            const resp = await fetchWithTimeout('https://cdn.jsdelivr.net/gh/devicons/devicon@master/devicon.json', 16000);
            const raw = await resp.json();
            return (Array.isArray(raw) ? raw : []).map(item => {
                const name = String(item?.name || '').trim();
                const svgs = Array.isArray(item?.versions?.svg) ? item.versions.svg : [];
                // Strictly forbid pure 'line' / 'line-wordmark' variants
                const variant = svgs.includes('original')
                    ? 'original'
                    : (svgs.includes('plain')
                        ? 'plain'
                        : (svgs.includes('original-wordmark')
                            ? 'original-wordmark'
                            : (svgs.includes('plain-wordmark') ? 'plain-wordmark' : '')));
                if (!name || !variant) return null;
                const extra = [
                    ...(Array.isArray(item.altnames) ? item.altnames : []),
                    ...(Array.isArray(item.tags) ? item.tags : []),
                ].join(' ');
                return [name, variant, extra];
            }).filter(Boolean);
        }
        case 'skill_icons': {
            const resp = await fetchWithTimeout('https://data.jsdelivr.com/v1/packages/gh/tandpfun/skill-icons@main?structure=flat', 15000);
            const data = await resp.json();
            return (data?.files || [])
                .map(f => String(f?.name || ''))
                .filter(n => n.startsWith('/icons/') && n.endsWith('.svg'))
                .map(n => n.slice(7, -4));
        }
        case 'logos_apps': {
            const base = String(extBaseUrl || '').replace(/\/+$/, '');
            return await fetchLinesWithFallback(
                base ? [`${base}/icons/catalog-logos-apps.txt`] : [],
                'https://api.github.com/repos/ln-dev7/logos-apps/git/trees/master:logos',
            );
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
        case 'game_icons': {
            const resp = await fetchWithTimeout('https://data.jsdelivr.com/v1/packages/gh/game-icons/icons@master?structure=flat', 18000);
            const data = await resp.json();
            return (data?.files || [])
                .map(f => String(f?.name || ''))
                .filter(n => /^\/[^/]+\/[^/]+\.svg$/i.test(n))
                .map(n => n.slice(1, -4));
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
    const isBundledJson = sourceId === 'discord_emoji';
    const isBundledTxt = sourceId === 'papirus' || sourceId === 'logos_apps';
    const memKey = isBundledJson ? `${sourceId}:${String(extBaseUrl || '').replace(/\/+$/, '')}` : sourceId;
    if (_memCatalog.has(memKey)) return _memCatalog.get(memKey);
    if (_inflightCatalog.has(memKey)) return _inflightCatalog.get(memKey);

    const skipIdb = isBundledTxt || isBundledJson;
    const promise = (async () => {
        if (!skipIdb) {
            const cached = await readCachedCatalog(sourceId);
            if (cached) {
                _memCatalog.set(memKey, cached);
                return cached;
            }
        }
        const fresh = await fetchSourceCatalogFresh(sourceId, extBaseUrl);
        if (!isBundledJson || extBaseUrl) {
            _memCatalog.set(memKey, fresh);
        }
        if (!skipIdb && fresh.length > 0) {
            void writeCachedCatalog(sourceId, fresh);
        }
        return fresh;
    })();

    _inflightCatalog.set(memKey, promise);
    try {
        return await promise;
    } finally {
        _inflightCatalog.delete(memKey);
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
        case 'discord_emoji': {
            const dotIdx = key.lastIndexOf('.');
            let idPart = key;
            let ext = 'png';
            if (dotIdx > 0) {
                const maybeExt = key.slice(dotIdx + 1).toLowerCase();
                if (maybeExt === 'gif' || maybeExt === 'png' || maybeExt === 'webp') {
                    idPart = key.slice(0, dotIdx);
                    ext = maybeExt;
                }
            }
            const encId = encodeURIComponent(idPart);
            return {
                src: `https://cdn.discordapp.com/emojis/${encId}.${ext}`,
                fallbackSrc: `https://media.discordapp.net/emojis/${encId}.${ext}`,
                tintCss: '',
                fallbackTintCss: '',
                monochrome: false,
                tintHex: '',
                label: idPart,
            };
        }
        case 'fluent_3d': {
            const code = encodeURIComponent(key);
            return {
                src: `https://cdn.jsdelivr.net/npm/@lobehub/fluent-emoji-3d@1.1.0/assets/${code}.webp`,
                fallbackSrc: `https://unpkg.com/@lobehub/fluent-emoji-3d@1.1.0/assets/${code}.webp`,
                tintCss: '',
                fallbackTintCss: '',
                monochrome: false,
                tintHex: '',
                label: prettifySlug(key),
            };
        }
        case 'fluent_modern': {
            const code = encodeURIComponent(key);
            return {
                src: `https://cdn.jsdelivr.net/npm/@lobehub/fluent-emoji-modern@1.0.0/assets/${code}.svg`,
                fallbackSrc: `https://unpkg.com/@lobehub/fluent-emoji-modern@1.0.0/assets/${code}.svg`,
                tintCss: '',
                fallbackTintCss: '',
                monochrome: false,
                tintHex: '',
                label: prettifySlug(key),
            };
        }
        case 'thesvg': {
            const rel = encPath(key);
            const isMono = /(?:^|\/|-)mono$/i.test(key);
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
        case 'gilbarbara': {
            const file = key.endsWith('.svg') ? key : `${key}.svg`;
            const rel = encPath(file);
            return {
                src: `https://cdn.jsdelivr.net/gh/gilbarbara/logos@main/logos/${rel}`,
                fallbackSrc: `https://raw.githubusercontent.com/gilbarbara/logos/main/logos/${rel}`,
                tintCss: '',
                fallbackTintCss: '',
                monochrome: false,
                tintHex: '',
                label: prettifySlug(key.replace(/-icon$/i, '').replace(/\.svg$/i, '')),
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
        case 'tela_circle': {
            const slug = encodeURIComponent(key);
            return {
                src: `https://cdn.jsdelivr.net/gh/vinceliuice/Tela-circle-icon-theme@master/src/scalable/apps/${slug}.svg`,
                fallbackSrc: `https://raw.githubusercontent.com/vinceliuice/Tela-circle-icon-theme/master/src/scalable/apps/${slug}.svg`,
                tintCss: '',
                fallbackTintCss: '',
                monochrome: false,
                tintHex: '',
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
        case 'devicon': {
            const parts = key.split('/');
            const name = parts[0] || key;
            const variant = parts[1] || 'original';
            const encName = encodeURIComponent(name);
            const encVar = encodeURIComponent(variant);
            return {
                src: `https://cdn.jsdelivr.net/gh/devicons/devicon@master/icons/${encName}/${encName}-${encVar}.svg`,
                fallbackSrc: `https://raw.githubusercontent.com/devicons/devicon/master/icons/${encName}/${encName}-${encVar}.svg`,
                tintCss: '',
                fallbackTintCss: '',
                monochrome: false,
                tintHex: '',
                label: prettifySlug(name),
            };
        }
        case 'skill_icons': {
            const name = encodeURIComponent(key);
            return {
                src: `https://cdn.jsdelivr.net/gh/tandpfun/skill-icons@main/icons/${name}.svg`,
                fallbackSrc: `https://raw.githubusercontent.com/tandpfun/skill-icons/main/icons/${name}.svg`,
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
        case 'game_icons': {
            const colorHex = hex || 'f8fafc';
            if (key.includes('/')) {
                const rel = encPath(key);
                const slug = key.split('/').pop() || key;
                return {
                    src: `https://cdn.jsdelivr.net/gh/game-icons/icons@master/${rel}.svg`,
                    fallbackSrc: `https://api.iconify.design/game-icons/${encodeURIComponent(slug)}.svg?color=%23${colorHex}`,
                    tintCss: '',
                    fallbackTintCss: '',
                    blendMode: 'screen',
                    monochrome: true,
                    tintHex: colorHex,
                    stripBlackBg: true,
                    label: prettifySlug(slug),
                };
            }
            // Legacy v1.5.4 compatibility (ext:game_icons:<slug>)
            const slug = encodeURIComponent(key);
            return {
                src: `https://api.iconify.design/game-icons/${slug}.svg?color=%23${colorHex}`,
                fallbackSrc: fallbackUri,
                tintCss: '',
                fallbackTintCss: '',
                monochrome: true,
                tintHex: colorHex,
                stripBlackBg: true,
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
        // Backwards compatibility for legacy saved user profiles referencing removed picker sources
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

/* ─── Scoring, Ranking & Unified Per-Source Matching ────────────────────────── */

function scoreMatch(slugLower, hayLower, terms) {
    let best = 0;
    for (const term of terms) {
        if (slugLower === term) return 100;
        if (
            slugLower.startsWith(`${term}-`)
            || slugLower.startsWith(`${term} `)
            || slugLower.startsWith(`${term}_`)
        ) {
            best = Math.max(best, 90);
        } else if (slugLower.startsWith(term)) {
            best = Math.max(best, 80);
        } else if (slugLower.includes(term)) {
            best = Math.max(best, 60);
        } else if (hayLower !== slugLower && hayLower.includes(term)) {
            best = Math.max(best, 40);
        }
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
        return { rows: _lastMatchCache.rows, meta: _lastMatchCache.meta };
    }
    const built = builder();
    if (Array.isArray(built)) {
        _lastMatchCache = { key: cacheKey, rows: built, meta: null };
        return { rows: built, meta: null };
    }
    _lastMatchCache = { key: cacheKey, rows: built.rows || [], meta: built.meta || null };
    return { rows: _lastMatchCache.rows, meta: _lastMatchCache.meta };
}

function stripEmojiVs(str) {
    return String(str || '').replace(/\ufe0f/g, '');
}

function buildLobeMatchedEntries(query, filterMode, extBaseUrl) {
    const base = String(extBaseUrl || '').replace(/\/+$/, '');
    const sourceTag = getIconSourceMeta('lobe').shortTag;
    const terms = expandSearchTerms(query);
    const out = [];
    for (let i = 0; i < LOBEHUB_SQUARE_ICONS.length; i++) {
        const row = LOBEHUB_SQUARE_ICONS[i];
        const [slug, brandTitle, isColorInt, bundledInt, zhAliases] = row;
        const isColor = isColorInt === 1;
        const bundled = bundledInt === 1;
        if (filterMode === 'color' && !isColor) continue;
        if (filterMode === 'mono' && isColor) continue;
        if (filterMode === 'offline' && !bundled) continue;
        if (filterMode === 'light' || filterMode === 'dark') continue;

        let score = 0;
        if (terms.length === 0) {
            score = bundled ? (isColor ? 100 : 80) : (isColor ? 60 : 40);
        } else {
            const slugLow = slug.toLowerCase().replace(/-color$/, '');
            const titleLow = brandTitle.toLowerCase();
            const hayLow = `${slug.toLowerCase()} ${titleLow} ${String(zhAliases || '').toLowerCase()}`;
            score = Math.max(scoreMatch(slugLow, hayLow, terms), scoreMatch(titleLow, hayLow, terms));
            if (!score) continue;
        }

        const id = `lobe:${slug}`;
        const cdnSrc = `https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@${LOBEHUB_NPM_VERSION}/icons/${slug}.svg`;
        const unpkgSrc = `https://unpkg.com/@lobehub/icons-static-svg@${LOBEHUB_NPM_VERSION}/icons/${slug}.svg`;
        const monoTint = !bundled && !isColor ? 'brightness(0) invert(1)' : '';
        out.push({
            score,
            title: brandTitle,
            item: {
                id,
                sourceId: 'lobe',
                sourceTag,
                title: brandTitle,
                subtitle: slug,
                previewUrl: (bundled && base) ? `${base}/icons/lobehub/${slug}.svg` : cdnSrc,
                fallbackUrl: (bundled && base) ? cdnSrc : unpkgSrc,
                tintCss: monoTint,
                fallbackTintCss: !isColor ? 'brightness(0) invert(1)' : '',
                monochrome: !isColor,
                tintHex: '',
            },
        });
    }
    if (terms.length > 0) {
        out.sort((a, b) => (b.score - a.score) || (a.title.length - b.title.length) || a.title.localeCompare(b.title));
    }
    return out;
}

function matchExternalCatalogEntries(sourceId, catalog, { query = '', filterMode = 'all', cleanHex = '', cap = 0 }) {
    const meta = getIconSourceMeta(sourceId);
    const sourceTag = meta.shortTag || sourceId;
    const terms = expandSearchTerms(query);
    const qTrim = String(query || '').trim();
    const qNoVs = stripEmojiVs(qTrim);

    // Filter-mode source gate for mix / single-source consistency
    if (filterMode === 'offline') return [];
    if (filterMode === 'color' && meta.tintable) return [];
    if (filterMode === 'mono' && !meta.tintable && sourceId !== 'thesvg') return [];

    const makeItem = (id, title, subtitle, spec, overrides = {}) => ({
        id,
        sourceId,
        sourceTag,
        title,
        subtitle,
        previewUrl: spec.src,
        fallbackUrl: spec.fallbackSrc || '',
        tintCss: spec.tintCss || '',
        fallbackTintCss: spec.fallbackTintCss || '',
        blendMode: spec.blendMode || '',
        monochrome: Boolean(spec.monochrome),
        tintHex: spec.tintHex || '',
        stripBlackBg: Boolean(spec.stripBlackBg),
        ...overrides,
    });

    if (sourceId === 'discord_emoji') {
        if (filterMode === 'light' || filterMode === 'dark') return [];
        if (!Array.isArray(catalog) || catalog.length === 0) return [];

        const normText = (str) => String(str || '')
            .normalize('NFKC')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .normalize('NFC')
            .toLowerCase();

        const isPriorityGuild = (gName) => {
            const g = normText(gName);
            return g.includes('类脑')
                || g.includes('οδυσσεια')
                || g.includes('odysseia')
                || g.includes('ιλιας')
                || g.includes('ilias');
        };

        const FAV_TOKEN_RE = /^(收藏|fav|favorite|favorites|星标)$/i;
        const GIF_TOKEN_RE = /^(gif|动图|动态|animated)$/i;
        const STATIC_TOKEN_RE = /^(png|静态|静图|static)$/i;

        let scored;
        if (!qTrim) {
            const favList = [];
            const prioGuildList = [];
            const otherList = [];
            for (const r of catalog) {
                const isFav = r[4] === 1 || r[4] === true;
                const gName = String(r[3] || '');
                if (isFav) favList.push({ row: r, title: String(r[1] || r[0]), score: 100 });
                else if (isPriorityGuild(gName)) prioGuildList.push({ row: r, title: String(r[1] || r[0]), score: 80 });
                else otherList.push({ row: r, title: String(r[1] || r[0]), score: 40 });
            }
            scored = favList.concat(prioGuildList, otherList);
        } else {
            const rawTokens = normText(qTrim).split(/\s+/).filter(Boolean);
            let wantFav = false;
            let wantGif = false;
            let wantStatic = false;
            const textTokens = [];
            for (const tok of rawTokens) {
                if (FAV_TOKEN_RE.test(tok)) wantFav = true;
                else if (GIF_TOKEN_RE.test(tok)) wantGif = true;
                else if (STATIC_TOKEN_RE.test(tok)) wantStatic = true;
                else textTokens.push(tok);
            }

            const expandGuildAlias = (tok) => {
                const alts = new Set([tok]);
                if (tok === 'odysseia') alts.add('οδυσσεια');
                if (tok === 'οδυσσεια') alts.add('odysseia');
                if (tok === 'ilias') alts.add('ιλιας');
                if (tok === 'ιλιας') alts.add('ilias');
                let matchedExact = false;
                for (const [zh, en] of ZH_TO_EN_TERMS) {
                    if (tok === zh) {
                        matchedExact = true;
                        for (const p of en.split(/\s+/)) {
                            if (p) alts.add(p);
                        }
                    }
                }
                if (!matchedExact) {
                    for (const [zh, en] of ZH_TO_EN_TERMS) {
                        if (tok.includes(zh)) {
                            for (const p of en.split(/\s+/)) {
                                if (p) alts.add(p);
                            }
                        }
                    }
                }
                return Array.from(alts);
            };
            const expandedTokenGroups = textTokens.map(expandGuildAlias);

            scored = [];
            for (const r of catalog) {
                const idStr = String(r[0] || '');
                const name = String(r[1] || idStr);
                const isAnim = r[2] === 1 || r[2] === true;
                const guildName = String(r[3] || '收藏外部表情');
                const isFav = r[4] === 1 || r[4] === true;

                if (wantFav && !isFav) continue;
                if (wantGif && !isAnim) continue;
                if (!wantGif && wantStatic && isAnim) continue;

                const nameLow = normText(name);
                const guildLow = normText(guildName);
                const hayLow = `${nameLow} ${guildLow} ${idStr}`;

                let score = 0;
                if (expandedTokenGroups.length === 0) {
                    // Pure "收藏" / "gif" / "静态" filter
                    score = isFav ? 100 : (isPriorityGuild(guildName) ? 90 : 80);
                } else {
                    let allGroupsMatched = true;
                    let bestScore = 0;
                    for (const group of expandedTokenGroups) {
                        const groupScore = Math.max(
                            scoreMatch(nameLow, hayLow, group),
                            group.some(t => guildLow.includes(t)) ? 80 : 0,
                        );
                        if (groupScore === 0) {
                            allGroupsMatched = false;
                            break;
                        }
                        if (groupScore > bestScore) bestScore = groupScore;
                    }
                    if (!allGroupsMatched) continue;
                    score = bestScore;
                    if (isFav && score < 100) score = Math.min(99, score + 5);
                }

                scored.push({ row: r, title: name, score, isFav, isAnim, prioGuild: isPriorityGuild(guildName) });
            }

            scored.sort((a, b) =>
                (b.score - a.score)
                || (Number(b.isFav) - Number(a.isFav))
                || (Number(b.prioGuild) - Number(a.prioGuild))
                || (Number(b.isAnim) - Number(a.isAnim))
                || (a.title.length - b.title.length)
                || a.title.localeCompare(b.title),
            );
        }

        const limited = cap > 0 ? scored.slice(0, cap) : scored;
        return limited.map(({ row: r, score }) => {
            const emojiId = String(r[0]);
            const name = String(r[1] || emojiId);
            const isAnimated = r[2] === 1 || r[2] === true;
            const guildName = String(r[3] || '收藏外部表情');
            const isFavorite = r[4] === 1 || r[4] === true;
            const ext = isAnimated ? 'gif' : 'png';
            const id = `ext:discord_emoji:${emojiId}.${ext}`;
            const spec = resolveExternalIconSpec(id, '');
            return {
                score,
                title: name,
                item: makeItem(
                    id,
                    `${isFavorite ? '★ ' : ''}${name}`,
                    `${guildName}${isAnimated ? ' · GIF' : ''}`,
                    spec,
                    { animated: isAnimated, isFavorite, guildName, cleanTitle: name },
                ),
            };
        });
    }

    if (sourceId === 'fluent_3d' || sourceId === 'fluent_modern') {
        if (filterMode === 'light' || filterMode === 'dark') return [];
        let scored;
        if (terms.length === 0) {
            const byEmoji = new Map();
            for (const r of catalog) {
                byEmoji.set(r[2], r);
                byEmoji.set(stripEmojiVs(r[2]), r);
            }
            scored = [];
            const seen = new Set();
            for (const emo of FEATURED_EMOJI_CHARS) {
                const hit = byEmoji.get(emo) || byEmoji.get(stripEmojiVs(emo));
                if (hit && !seen.has(hit)) {
                    seen.add(hit);
                    scored.push({ row: hit, title: hit[1], score: 100 });
                }
            }
            for (const r of catalog) {
                if (!seen.has(r)) {
                    scored.push({ row: r, title: r[1], score: 40 });
                    if (cap > 0 && scored.length >= cap) break;
                }
            }
        } else {
            scored = rankAllMatches(catalog, (r) => {
                const emojiChar = r[2];
                const titleLow = r[1].toLowerCase();
                const tagsLow = r[3].toLowerCase();
                const primaryTag = tagsLow.split(' ')[0] || '';
                const hayLow = `${titleLow} ${tagsLow}`;
                let score = 0;
                if (
                    qTrim
                    && (emojiChar === qTrim || stripEmojiVs(emojiChar) === qNoVs || qTrim.includes(emojiChar))
                ) {
                    score = 100;
                } else {
                    score = scoreMatch(titleLow, hayLow, terms);
                    if (score < 85 && primaryTag && terms.includes(primaryTag)) {
                        score = 85;
                    }
                }
                return score ? { row: r, title: r[1], score } : null;
            });
        }
        const limited = cap > 0 ? scored.slice(0, cap) : scored;
        return limited.map(({ row: r, score }) => {
            const id = `ext:${sourceId}:${r[0]}`;
            const spec = resolveExternalIconSpec(id, '');
            return {
                score,
                title: r[1],
                item: makeItem(id, `${r[2]} ${r[1]}`, r[0], spec),
            };
        });
    }

    if (sourceId === 'thesvg') {
        const pickRel = (row) => {
            const [, , , , def, mono, light, dark] = row;
            if (filterMode === 'mono') return mono || '';
            if (filterMode === 'light') return light || '';
            if (filterMode === 'dark') return dark || '';
            if (filterMode === 'color') {
                return (def && !/(?:^|\/|-)mono$/i.test(def) && def !== mono) ? def : '';
            }
            return def;
        };
        let scored;
        if (terms.length === 0) {
            const bySlug = new Map(catalog.map(r => [r[0], r]));
            scored = [];
            const seen = new Set();
            for (const slug of FEATURED_DEFAULT_SLUGS.thesvg) {
                const hit = bySlug.get(slug);
                if (hit && pickRel(hit) && !seen.has(hit)) {
                    seen.add(hit);
                    scored.push({ row: hit, title: hit[1], score: 100 });
                }
            }
            for (const r of catalog) {
                if (!seen.has(r) && pickRel(r)) {
                    scored.push({ row: r, title: r[1], score: 40 });
                    if (cap > 0 && scored.length >= cap) break;
                }
            }
        } else {
            scored = rankAllMatches(catalog, (r) => {
                if (!pickRel(r)) return null;
                const slugLow = r[0].toLowerCase();
                const hayLow = `${slugLow} ${r[1].toLowerCase()} ${r[2].toLowerCase()}`;
                const score = scoreMatch(slugLow, hayLow, terms);
                return score ? { row: r, title: r[1], score } : null;
            });
        }
        const limited = cap > 0 ? scored.slice(0, cap) : scored;
        return limited.map(({ row: r, score }) => {
            const rel = pickRel(r);
            const id = `ext:thesvg:${rel}`;
            const spec = resolveExternalIconSpec(id, '');
            // Protect black/mono-only default variants from turning invisible on dark background
            const isMono = spec.monochrome || Boolean(r[5] && rel === r[5]);
            return {
                score,
                title: r[1],
                item: makeItem(id, r[1], rel, spec, {
                    monochrome: isMono,
                    tintCss: isMono ? 'brightness(0) invert(1)' : '',
                    fallbackTintCss: isMono ? 'brightness(0) invert(1)' : '',
                }),
            };
        });
    }

    if (sourceId === 'selfhst') {
        const pickRef = (r) => {
            const [ref, , hasLight, hasDark] = r;
            if (filterMode === 'light') return hasLight ? `${ref}-light` : '';
            if (filterMode === 'dark') return hasDark ? `${ref}-dark` : '';
            return ref;
        };
        let scored;
        if (terms.length === 0) {
            const byRef = new Map(catalog.map(r => [r[0], r]));
            scored = [];
            const seen = new Set();
            for (const ref of FEATURED_DEFAULT_SLUGS.selfhst) {
                const hit = byRef.get(ref);
                if (hit && pickRef(hit) && !seen.has(hit)) {
                    seen.add(hit);
                    scored.push({ row: hit, title: hit[1], score: 100 });
                }
            }
            for (const r of catalog) {
                if (!seen.has(r) && pickRef(r)) {
                    scored.push({ row: r, title: r[1], score: 40 });
                    if (cap > 0 && scored.length >= cap) break;
                }
            }
        } else {
            scored = rankAllMatches(catalog, (r) => {
                if (!pickRef(r)) return null;
                const refLow = r[0].toLowerCase();
                const hayLow = `${refLow} ${r[1].toLowerCase()} ${r[4].toLowerCase()}`;
                const score = scoreMatch(refLow, hayLow, terms);
                return score ? { row: r, title: r[1], score } : null;
            });
        }
        const limited = cap > 0 ? scored.slice(0, cap) : scored;
        return limited.map(({ row: r, score }) => {
            const finalRef = pickRef(r);
            const id = `ext:selfhst:${finalRef}`;
            const spec = resolveExternalIconSpec(id, '');
            return { score, title: r[1], item: makeItem(id, r[1], finalRef, spec) };
        });
    }

    if (sourceId === 'gilbarbara') {
        if (filterMode === 'light' || filterMode === 'dark') return [];
        let scored;
        if (terms.length === 0) {
            const byFile = new Map(catalog.map(r => [r[0], r]));
            scored = [];
            const seen = new Set();
            for (const slug of FEATURED_DEFAULT_SLUGS.gilbarbara) {
                const hit = byFile.get(slug);
                if (hit && !seen.has(hit)) {
                    seen.add(hit);
                    scored.push({ row: hit, title: hit[1], score: 100 });
                }
            }
            for (const r of catalog) {
                if (!seen.has(r)) {
                    scored.push({ row: r, title: r[1], score: 40 });
                    if (cap > 0 && scored.length >= cap) break;
                }
            }
        } else {
            scored = rankAllMatches(catalog, (r) => {
                const shortLow = (r[2] || r[0]).toLowerCase();
                const hayLow = `${shortLow} ${r[0].toLowerCase()} ${r[1].toLowerCase()}`;
                const score = Math.max(scoreMatch(shortLow, hayLow, terms), scoreMatch(r[1].toLowerCase(), hayLow, terms));
                return score ? { row: r, title: r[1], score } : null;
            });
        }
        const limited = cap > 0 ? scored.slice(0, cap) : scored;
        return limited.map(({ row: r, score }) => {
            const id = `ext:gilbarbara:${r[0]}`;
            const spec = resolveExternalIconSpec(id, '');
            return { score, title: r[1], item: makeItem(id, r[1], r[0], spec) };
        });
    }

    if (sourceId === 'svgl') {
        const pickFile = (r) => {
            const [, , light, dark] = r;
            if (filterMode === 'dark') return dark || light;
            return light;
        };
        let scored;
        if (terms.length === 0) {
            scored = catalog.slice(0, cap > 0 ? cap : catalog.length).map((r, idx) => ({
                row: r,
                title: r[0],
                score: idx < 24 ? 100 : 40,
            }));
        } else {
            scored = rankAllMatches(catalog, (r) => {
                const tLow = r[0].toLowerCase();
                const hayLow = `${tLow} ${r[1].toLowerCase()}`;
                const score = scoreMatch(tLow, hayLow, terms);
                return score ? { row: r, title: r[0], score } : null;
            });
        }
        const limited = cap > 0 ? scored.slice(0, cap) : scored;
        return limited.map(({ row: r, score }) => {
            const file = pickFile(r);
            const id = `ext:svgl:${file}`;
            const spec = resolveExternalIconSpec(id, '');
            return { score, title: r[0], item: makeItem(id, r[0], r[1] || file, spec) };
        });
    }

    if (sourceId === 'devicon') {
        if (filterMode === 'light' || filterMode === 'dark') return [];
        let scored;
        if (terms.length === 0) {
            const byName = new Map(catalog.map(r => [r[0], r]));
            scored = [];
            const seen = new Set();
            for (const name of FEATURED_DEFAULT_SLUGS.devicon) {
                const hit = byName.get(name);
                if (hit && !seen.has(hit)) {
                    seen.add(hit);
                    scored.push({ row: hit, title: prettifySlug(hit[0]), score: 100 });
                }
            }
            for (const r of catalog) {
                if (!seen.has(r)) {
                    scored.push({ row: r, title: prettifySlug(r[0]), score: 40 });
                    if (cap > 0 && scored.length >= cap) break;
                }
            }
        } else {
            scored = rankAllMatches(catalog, (r) => {
                const nLow = r[0].toLowerCase();
                const hayLow = `${nLow} ${r[2].toLowerCase()}`;
                const score = scoreMatch(nLow, hayLow, terms);
                return score ? { row: r, title: prettifySlug(r[0]), score } : null;
            });
        }
        const limited = cap > 0 ? scored.slice(0, cap) : scored;
        return limited.map(({ row: r, score }) => {
            const id = `ext:devicon:${r[0]}/${r[1]}`;
            const spec = resolveExternalIconSpec(id, '');
            return { score, title: prettifySlug(r[0]), item: makeItem(id, prettifySlug(r[0]), `${r[0]}-${r[1]}`, spec) };
        });
    }

    if (sourceId === 'simple') {
        if (filterMode === 'light' || filterMode === 'dark') return [];
        let scored;
        if (terms.length === 0) {
            const bySlug = new Map(catalog.map(r => [r[0], r]));
            scored = [];
            const seen = new Set();
            for (const slug of FEATURED_DEFAULT_SLUGS.simple) {
                const hit = bySlug.get(slug);
                if (hit && !seen.has(hit)) {
                    seen.add(hit);
                    scored.push({ row: hit, title: hit[1], score: 100 });
                }
            }
            for (const r of catalog) {
                if (!seen.has(r)) {
                    scored.push({ row: r, title: r[1], score: 40 });
                    if (cap > 0 && scored.length >= cap) break;
                }
            }
        } else {
            scored = rankAllMatches(catalog, (r) => {
                const slugLow = r[0].toLowerCase();
                const hayLow = `${slugLow} ${r[1].toLowerCase()} ${r[3].toLowerCase()}`;
                const score = scoreMatch(slugLow, hayLow, terms);
                return score ? { row: r, title: r[1], score } : null;
            });
        }
        const limited = cap > 0 ? scored.slice(0, cap) : scored;
        return limited.map(({ row: r, score }) => {
            const useHex = cleanHex || (filterMode === 'mono' ? 'f8fafc' : r[2]);
            const id = `ext:simple:${r[0]}${useHex ? '@' + useHex : ''}`;
            const spec = resolveExternalIconSpec(id, '');
            return {
                score,
                title: r[1],
                item: makeItem(id, r[1], `#${useHex || r[2] || 'auto'}`, spec, {
                    monochrome: true,
                    tintHex: useHex || 'f8fafc',
                }),
            };
        });
    }

    // String-list sources: dashboard, tela_circle, papirus, skill_icons, logos_apps, game_icons, mono_gaming
    const supportsLightDark = sourceId === 'dashboard' || sourceId === 'skill_icons';
    if ((filterMode === 'light' || filterMode === 'dark') && !supportsLightDark) {
        return [];
    }
    const matchesFilter = (entry) => {
        if (filterMode === 'light') return /-light$/i.test(entry);
        if (filterMode === 'dark') return /-dark$/i.test(entry);
        return true;
    };
    const extractSlug = (entry) => (sourceId === 'game_icons' && entry.includes('/')) ? entry.split('/').pop() : entry;

    let scored;
    if (terms.length === 0) {
        const featured = FEATURED_DEFAULT_SLUGS[sourceId] || [];
        scored = [];
        const seen = new Set();
        if (featured.length > 0) {
            const bySlug = new Map();
            for (const n of catalog) {
                const k = extractSlug(n);
                if (!bySlug.has(k)) bySlug.set(k, n);
            }
            for (const f of featured) {
                const hit = bySlug.get(f);
                if (hit && matchesFilter(hit) && !seen.has(hit)) {
                    seen.add(hit);
                    scored.push({ slug: hit, title: prettifySlug(extractSlug(hit)), score: 100 });
                }
            }
        }
        for (const n of catalog) {
            if (!seen.has(n) && matchesFilter(n)) {
                scored.push({ slug: n, title: prettifySlug(extractSlug(n)), score: 40 });
                if (cap > 0 && scored.length >= cap) break;
            }
        }
    } else {
        scored = rankAllMatches(catalog, (entry) => {
            if (!matchesFilter(entry)) return null;
            const slugOnly = extractSlug(entry);
            const slugLow = slugOnly.toLowerCase();
            const hayLow = sourceId === 'game_icons' ? `${slugLow} ${entry.toLowerCase()}` : slugLow;
            const score = scoreMatch(slugLow, hayLow, terms);
            if (!score) return null;
            return { slug: entry, title: prettifySlug(slugOnly), score };
        });
    }

    const limited = cap > 0 ? scored.slice(0, cap) : scored;
    const hexSuffix = cleanHex && meta.tintable ? `@${cleanHex}` : '';
    return limited.map(({ slug, title, score }) => {
        const id = `ext:${sourceId}:${slug}${hexSuffix}`;
        const spec = resolveExternalIconSpec(id, '');
        return {
            score,
            title,
            item: makeItem(id, title, extractSlug(slug), spec),
        };
    });
}

function interleaveScoredBuckets(sourceBuckets) {
    const tiers = [100, 80, 60, 40];
    const bucketKey = (score) => {
        if (score >= 100) return 100;
        if (score >= 80) return 80;
        if (score >= 60) return 60;
        return 40;
    };

    const perSourceTier = new Map();
    for (const sid of MIX_SOURCE_PRIORITY) {
        const entries = sourceBuckets.get(sid) || [];
        const byTier = { 100: [], 80: [], 60: [], 40: [] };
        for (const e of entries) {
            byTier[bucketKey(e.score)].push(e.item);
        }
        perSourceTier.set(sid, byTier);
    }

    const merged = [];
    const seenUrls = new Set();
    const seenIds = new Set();

    for (const tier of tiers) {
        let maxLen = 0;
        for (const sid of MIX_SOURCE_PRIORITY) {
            const arr = perSourceTier.get(sid)[tier];
            if (arr.length > maxLen) maxLen = arr.length;
        }
        for (let idx = 0; idx < maxLen; idx++) {
            for (const sid of MIX_SOURCE_PRIORITY) {
                const item = perSourceTier.get(sid)[tier][idx];
                if (!item) continue;
                const urlKey = String(item.previewUrl || '').trim();
                if ((urlKey && seenUrls.has(urlKey)) || seenIds.has(item.id)) continue;
                if (urlKey) seenUrls.add(urlKey);
                seenIds.add(item.id);
                merged.push(item);
            }
        }
    }

    return merged;
}

async function searchAllMixSources({ query = '', filterMode = 'all', cleanHex = '', safeOffset = 0, safeLimit = 60, extBaseUrl = '' }) {
    const qNorm = String(query || '').trim().toLowerCase();
    const cacheKey = `all_mix|${qNorm}|${filterMode}|${cleanHex}|${extBaseUrl}`;

    if (_lastMatchCache.key === cacheKey && _lastMatchCache.meta) {
        const rows = _lastMatchCache.rows;
        const slice = rows.slice(safeOffset, safeOffset + safeLimit);
        return {
            items: slice,
            totalMatched: rows.length,
            totalCount: _lastMatchCache.meta.totalCount,
            sourcesLoaded: _lastMatchCache.meta.sourcesLoaded,
            hasMore: safeOffset + slice.length < rows.length,
        };
    }

    const sourceBuckets = new Map();
    const lobeEntries = buildLobeMatchedEntries(query, filterMode, extBaseUrl);
    sourceBuckets.set('lobe', lobeEntries.slice(0, MIX_PER_SOURCE_CAP));

    let totalCount = LOBEHUB_SQUARE_ICONS.length;
    let sourcesLoaded = 1;

    if (filterMode !== 'offline') {
        const extSourceIds = MIX_SOURCE_PRIORITY.filter(sid => sid !== 'lobe');
        const settled = await Promise.allSettled(
            extSourceIds.map(sid =>
                withSoftTimeout(ensureRemoteCatalog(sid, extBaseUrl), MIX_SOURCE_TIMEOUT)
                    .then(catalog => ({ sid, catalog })),
            ),
        );
        for (const res of settled) {
            if (res.status !== 'fulfilled') continue;
            const { sid, catalog } = res.value;
            if (!Array.isArray(catalog)) continue;
            totalCount += catalog.length;
            sourcesLoaded++;
            const matched = matchExternalCatalogEntries(sid, catalog, {
                query,
                filterMode,
                cleanHex,
                cap: MIX_PER_SOURCE_CAP,
            });
            if (matched.length > 0) {
                sourceBuckets.set(sid, matched);
            }
        }
    }

    const merged = interleaveScoredBuckets(sourceBuckets);
    _lastMatchCache = {
        key: cacheKey,
        rows: merged,
        meta: { totalCount, sourcesLoaded },
    };

    const slice = merged.slice(safeOffset, safeOffset + safeLimit);
    return {
        items: slice,
        totalMatched: merged.length,
        totalCount,
        sourcesLoaded,
        hasMore: safeOffset + slice.length < merged.length,
    };
}

export async function searchRemoteIconSource(sourceId, options = {}) {
    const { query = '', filterMode = 'all', tintHex = '', offset = 0, limit = 60, extBaseUrl = '' } = options;
    const cleanHex = normalizeHex6(tintHex);
    const safeOffset = Math.max(0, Math.floor(Number(offset) || 0));
    const safeLimit = Math.max(12, Math.min(200, Math.floor(Number(limit) || 60)));

    if (sourceId === 'all_mix') {
        return await searchAllMixSources({ query, filterMode, cleanHex, safeOffset, safeLimit, extBaseUrl });
    }

    if (sourceId === 'lobe') {
        const qNorm = String(query || '').trim().toLowerCase();
        const cacheKey = `lobe|${qNorm}|${filterMode}|${extBaseUrl}`;
        const { rows } = getOrBuildMatchedRows(cacheKey, () => buildLobeMatchedEntries(query, filterMode, extBaseUrl));
        const slice = rows.slice(safeOffset, safeOffset + safeLimit).map(e => e.item);
        return {
            items: slice,
            totalMatched: rows.length,
            totalCount: LOBEHUB_SQUARE_ICONS.length,
            hasMore: safeOffset + slice.length < rows.length,
        };
    }

    const catalog = await ensureRemoteCatalog(sourceId, extBaseUrl);
    const totalCount = catalog.length;
    const qNorm = String(query || '').trim().toLowerCase();
    const cacheKey = `${sourceId}|${qNorm}|${filterMode}|${cleanHex}|${totalCount}`;

    const { rows } = getOrBuildMatchedRows(cacheKey, () =>
        matchExternalCatalogEntries(sourceId, catalog, { query, filterMode, cleanHex, cap: 0 }),
    );
    const slice = rows.slice(safeOffset, safeOffset + safeLimit).map(e => e.item);
    return {
        items: slice,
        totalMatched: rows.length,
        totalCount,
        hasMore: safeOffset + slice.length < rows.length,
    };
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
    const stripBlackBg = itemMeta.stripBlackBg ?? spec.stripBlackBg ?? false;

    for (const url of urls) {
        try {
            const resp = await fetchWithTimeout(url, 12000);
            const ct = String(resp.headers.get('content-type') || '').toLowerCase();
            if (ct.includes('svg') || /\.svg(?:\?|$)/i.test(url) || url.startsWith('https://cdn.simpleicons.org/')) {
                const raw = await resp.text();
                const clean = sanitizeAndNormalizeSvg(raw, { monochrome, tintHex, stripBlackBg });
                if (!clean) continue;
                return { dataUrl: svgMarkupToDataUri(clean), mime: 'image/svg+xml' };
            }
            const blob = await resp.blob();
            const isGif = ct.includes('gif') || /\.gif(?:\?|$)/i.test(url) || (blob?.type || '').toLowerCase() === 'image/gif';
            const maxBlobBytes = isGif ? 4 * 1024 * 1024 : 512 * 1024;
            if (!blob || blob.size < 48 || blob.size > maxBlobBytes) continue;
            if (blob.type && !blob.type.startsWith('image/')) continue;
            const dataUrl = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result || ''));
                reader.onerror = () => reject(reader.error);
                reader.readAsDataURL(blob);
            });
            if (dataUrl.startsWith('data:image/')) {
                const resolvedMime = isGif ? 'image/gif' : (blob.type || 'image/png');
                return { dataUrl, mime: resolvedMime };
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
