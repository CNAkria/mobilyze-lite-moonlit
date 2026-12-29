/**
 * @file mobilyze-lite-moonlit/chat-manager.js
 * @description Upgraded mobile-first Chat History Manager replacing plain dropdowns and
 *              enhancing SillyTavern's native Manage Chat Files popup:
 *              - Dual tabs: Current Character/Group Chats & Cross-Character Recent Chats
 *              - Live search, sort (recent / messages / name), multi-line snippet expand
 *              - Inline rename, JSONL/TXT export (LukerAndroid bridge + desktop fallback),
 *                two-tap Android-safe delete, new chat, import chat, and native fallback link
 */

'use strict';

import { log, warn } from './logger.js';

const MODULE        = 'chat-mgr';
const PANEL_ID      = 'mlm-chat-mgr-panel';
const FILE_INPUT_ID = 'mlm-cm-import-input';

let _activeTab       = 'current'; // 'current' | 'recent'
let _sortMode        = 'recent';  // 'recent' | 'count' | 'name'
let _searchQuery     = '';
let _currentChats    = [];
let _recentChats     = [];
let _expandedKeys    = new Set();
let _renamingKey     = '';
let _deleteArmedKey  = '';
let _deleteArmTimer  = null;
let _loadReqSeq      = 0;
let _escBound        = null;
let _nativeHookOn    = false;
let _nativeClickBind = null;
let _bypassNative    = false;
let _onChatSwitched  = null;

function getCtx() {
    return globalThis.SillyTavern?.getContext?.() ?? null;
}

function getHeaders(omitContentType = false) {
    const ctx = getCtx();
    if (typeof ctx?.getRequestHeaders === 'function') {
        try {
            return ctx.getRequestHeaders(omitContentType ? { omitContentType: true } : undefined);
        } catch {
            return ctx.getRequestHeaders();
        }
    }
    return omitContentType ? {} : { 'Content-Type': 'application/json' };
}

function stripJsonl(name) {
    return String(name ?? '').replace(/\.jsonl$/i, '').trim();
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

function parseTimestampMs(raw) {
    if (!raw) return 0;
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw > 1e12 ? raw : raw * 1000;
    const str = String(raw).trim();
    if (!str) return 0;
    if (typeof globalThis.moment === 'function') {
        const m = globalThis.moment(str);
        if (m?.isValid?.()) return m.valueOf();
    }
    const stMatch = str.match(/(\d{4})-(\d{1,2})-(\d{1,2})[T@\s](\d{1,2})[h:](\d{1,2})(?:[m:](\d{1,2}))?/i);
    if (stMatch) {
        return new Date(
            Number(stMatch[1]),
            Number(stMatch[2]) - 1,
            Number(stMatch[3]),
            Number(stMatch[4]),
            Number(stMatch[5]),
            Number(stMatch[6] || 0),
        ).getTime();
    }
    const parsed = Date.parse(str);
    return Number.isFinite(parsed) ? parsed : 0;
}

function formatDateLabel(ms, fallbackRaw) {
    if (!ms) return String(fallbackRaw || '').slice(0, 16);
    const d = new Date(ms);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    if (y === new Date().getFullYear()) {
        return `${m}-${day} ${hh}:${mm}`;
    }
    return `${y}-${m}-${day}`;
}

function cleanSnippet(raw) {
    return String(raw ?? '')
        .replace(/<thinking\b[^>]*>[\s\S]*?<\/thinking>/gi, '')
        .replace(/<thought\b[^>]*>[\s\S]*?<\/thought>/gi, '')
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 4500) {
    const ac = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ac ? setTimeout(() => ac.abort(), timeoutMs) : null;
    try {
        const resp = await fetch(url, ac ? { ...options, signal: ac.signal } : options);
        if (!resp.ok) return null;
        return await resp.json();
    } catch {
        return null;
    } finally {
        if (timer) clearTimeout(timer);
    }
}

async function fetchCurrentScopeChats() {
    const ctx = getCtx();
    if (!ctx) return [];

    if (ctx.groupId) {
        let raw = null;
        try {
            const mod = await import('../../../group-chats.js');
            if (typeof mod?.getGroupPastChats === 'function') {
                raw = await mod.getGroupPastChats(ctx.groupId);
            }
        } catch {
            raw = null;
        }
        if (!Array.isArray(raw)) {
            const group = Array.isArray(ctx.groups) ? ctx.groups.find(g => String(g.id) === String(ctx.groupId)) : null;
            raw = Array.isArray(group?.chats) ? group.chats.map(name => ({ file_name: String(name) })) : [];
        }
        return raw.map(entry => {
            const name = stripJsonl(entry?.file_name || entry);
            const tsMs = parseTimestampMs(entry?.last_mes);
            return {
                key: `group:${ctx.groupId}:${name}`,
                name,
                isGroup: true,
                groupId: String(ctx.groupId),
                avatar: '',
                charName: '',
                tsMs,
                dateText: formatDateLabel(tsMs, entry?.last_mes),
                preview: cleanSnippet(entry?.mes || ''),
                countNum: Number(entry?.chat_items) || 0,
                countText: entry?.chat_items !== undefined && entry?.chat_items !== '' ? `${entry.chat_items} 条` : '',
                sizeText: String(entry?.file_size || ''),
            };
        }).filter(x => x.name);
    }

    if (ctx.characterId !== undefined && ctx.characterId !== null) {
        const ch = ctx.characters?.[ctx.characterId];
        const avatar = ch?.avatar;
        if (!avatar) return [];
        const headers = getHeaders();
        let raw = await fetchJsonWithTimeout('/api/characters/chats', {
            method: 'POST',
            headers,
            body: JSON.stringify({ avatar_url: avatar }),
        }, 4200);
        if (!Array.isArray(raw)) {
            raw = await fetchJsonWithTimeout('/api/characters/chats', {
                method: 'POST',
                headers,
                body: JSON.stringify({ avatar_url: avatar, simple: true }),
            }, 4200);
        }
        if (!Array.isArray(raw)) return [];
        return raw.map(entry => {
            const name = stripJsonl(entry?.file_name || entry);
            const tsMs = parseTimestampMs(entry?.last_mes);
            return {
                key: `char:${avatar}:${name}`,
                name,
                isGroup: false,
                groupId: '',
                avatar,
                charName: String(ch?.name || ''),
                tsMs,
                dateText: formatDateLabel(tsMs, entry?.last_mes),
                preview: cleanSnippet(entry?.mes || ''),
                countNum: Number(entry?.chat_items) || 0,
                countText: entry?.chat_items !== undefined && entry?.chat_items !== '' ? `${entry.chat_items} 条` : '',
                sizeText: String(entry?.file_size || ''),
            };
        }).filter(x => x.name);
    }

    return [];
}

async function fetchRecentAllChats() {
    const ctx = getCtx();
    const raw = await fetchJsonWithTimeout('/api/chats/recent', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ max: 60 }),
        cache: 'no-cache',
    }, 4500);
    if (!Array.isArray(raw)) return [];

    const charByAvatar = new Map();
    if (Array.isArray(ctx?.characters)) {
        ctx.characters.forEach((ch, idx) => {
            if (ch?.avatar) charByAvatar.set(ch.avatar, { ch, idx });
        });
    }
    const groupById = new Map();
    if (Array.isArray(ctx?.groups)) {
        ctx.groups.forEach((g) => {
            if (g?.id) groupById.set(String(g.id), g);
        });
    }

    return raw.map(entry => {
        const name = stripJsonl(entry?.file_name || entry?.chat_id || '');
        const groupId = entry?.group ? String(entry.group) : '';
        const avatar = String(entry?.avatar || '');
        const isGroup = Boolean(groupId);
        const charInfo = !isGroup && avatar ? charByAvatar.get(avatar) : null;
        const groupObj = isGroup ? groupById.get(groupId) : null;
        const entityName = isGroup
            ? String(groupObj?.name || entry?.group_name || '群聊')
            : String(charInfo?.ch?.name || entry?.character_name || avatar.replace(/\.png$/i, '') || '角色');
        const avatarThumb = !isGroup && avatar
            ? `/thumbnail?type=avatar&file=${encodeURIComponent(avatar)}`
            : (groupObj?.avatar_url || '');
        const tsMs = parseTimestampMs(entry?.last_mes);
        return {
            key: isGroup ? `group:${groupId}:${name}` : `char:${avatar}:${name}`,
            name,
            isGroup,
            groupId,
            avatar,
            charIdx: charInfo ? charInfo.idx : -1,
            charName: entityName,
            avatarThumb,
            tsMs,
            dateText: formatDateLabel(tsMs, entry?.last_mes),
            preview: cleanSnippet(entry?.mes || ''),
            countNum: Number(entry?.chat_items) || 0,
            countText: entry?.chat_items !== undefined && entry?.chat_items !== '' ? `${entry.chat_items} 条` : '',
            sizeText: String(entry?.file_size || ''),
        };
    }).filter(x => x.name);
}

function setStatusText(text) {
    const el = document.getElementById('mlm-cm-status');
    if (el) el.textContent = text;
}

function sortItems(items) {
    const list = items.slice();
    if (_sortMode === 'count') {
        list.sort((a, b) => (b.countNum - a.countNum) || (b.tsMs - a.tsMs) || a.name.localeCompare(b.name));
    } else if (_sortMode === 'name') {
        list.sort((a, b) => a.name.localeCompare(b.name));
    } else {
        list.sort((a, b) => (b.tsMs - a.tsMs) || a.name.localeCompare(b.name));
    }
    return list;
}

function isItemCurrentlyOpen(item) {
    const ctx = getCtx();
    const curChat = stripJsonl(ctx?.getCurrentChatId?.() || '');
    if (!curChat || item.name !== curChat) return false;
    if (item.isGroup) {
        return String(ctx?.groupId || '') === String(item.groupId);
    }
    if (!item.avatar) return true;
    const curAvatar = ctx?.characters?.[ctx?.characterId]?.avatar || '';
    return !curAvatar || curAvatar === item.avatar;
}

async function openChatItem(item) {
    const ctx = getCtx();
    if (!ctx || !item?.name) return;
    closeChatManager();
    try {
        if (item.isGroup) {
            if (typeof ctx.openGroupChat === 'function') {
                await ctx.openGroupChat(item.groupId, item.name);
            }
            _onChatSwitched?.();
            return;
        }
        const curAvatar = ctx.characters?.[ctx.characterId]?.avatar || '';
        if (item.avatar && item.avatar !== curAvatar) {
            const targetIdx = Array.isArray(ctx.characters)
                ? ctx.characters.findIndex(c => c?.avatar === item.avatar)
                : -1;
            if (targetIdx >= 0 && typeof ctx.selectCharacterById === 'function') {
                await ctx.selectCharacterById(targetIdx);
            }
        }
        const activeNow = stripJsonl(ctx.getCurrentChatId?.() || '');
        if (activeNow !== item.name && typeof ctx.openCharacterChat === 'function') {
            await ctx.openCharacterChat(item.name);
        }
        _onChatSwitched?.();
    } catch (err) {
        warn(MODULE, 'Failed to open chat item', { name: item.name, error: err?.message });
        globalThis.toastr?.error?.(`切换聊天失败：${err?.message || err}`, 'CN的模块化视觉中心');
    }
}

async function renameChatItem(item, nextRawName) {
    const nextName = stripJsonl(nextRawName);
    if (!nextName || nextName === item.name) {
        _renamingKey = '';
        renderList();
        return;
    }
    const ctx = getCtx();
    setStatusText(`正在重命名「${item.name}」...`);
    try {
        const isCurrentEntity = item.isGroup
            ? String(ctx?.groupId || '') === String(item.groupId)
            : (ctx?.characters?.[ctx?.characterId]?.avatar === item.avatar || !item.avatar);

        if (isCurrentEntity && typeof ctx?.renameChat === 'function') {
            await ctx.renameChat(item.name, nextName);
        } else {
            const resp = await fetch('/api/chats/rename', {
                method: 'POST',
                headers: getHeaders(),
                body: JSON.stringify({
                    is_group: !!item.isGroup,
                    avatar_url: item.avatar || ctx?.characters?.[ctx?.characterId]?.avatar,
                    original_file: `${item.name}.jsonl`,
                    renamed_file: `${nextName}.jsonl`,
                }),
            });
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            const data = await resp.json().catch(() => ({}));
            if (data?.error) throw new Error(data.error);
        }
        _renamingKey = '';
        globalThis.toastr?.success?.(`已重命名为「${nextName}」`, 'CN的模块化视觉中心');
        await refreshActiveTabData();
        _onChatSwitched?.();
    } catch (err) {
        warn(MODULE, 'Rename failed', { from: item.name, to: nextName, error: err?.message });
        setStatusText(`重命名失败：${err?.message || err}`);
        globalThis.toastr?.error?.(`重命名失败：${err?.message || err}`, 'CN的模块化视觉中心');
    }
}

function saveTextFileDownload(textContent, fileName, mimeType) {
    const blob = new Blob([textContent], { type: mimeType });
    if (typeof globalThis.LukerAndroid?.saveFileFromDataUrl === 'function') {
        const reader = new FileReader();
        reader.onload = () => {
            try {
                globalThis.LukerAndroid.saveFileFromDataUrl(String(reader.result || ''), fileName, mimeType);
            } catch (err) {
                warn(MODULE, 'LukerAndroid export fallback', { error: err?.message });
                triggerAnchorDownload(blob, fileName);
            }
        };
        reader.readAsDataURL(blob);
        return;
    }
    triggerAnchorDownload(blob, fileName);
}

function triggerAnchorDownload(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 8000);
}

async function exportChatItem(item, format = 'jsonl') {
    const ctx = getCtx();
    const ext = format === 'txt' ? 'txt' : 'jsonl';
    const fileName = `${item.name}.${ext}`;
    const mimeType = ext === 'txt' ? 'text/plain;charset=utf-8' : 'application/x-ndjson;charset=utf-8';
    setStatusText(`正在导出 ${fileName}...`);
    try {
        if (isItemCurrentlyOpen(item) && typeof ctx?.saveChat === 'function') {
            await ctx.saveChat().catch(() => {});
        }
        const resp = await fetch('/api/chats/export', {
            method: 'POST',
            headers: getHeaders(),
            body: JSON.stringify({
                is_group: !!item.isGroup,
                avatar_url: item.avatar || ctx?.characters?.[ctx?.characterId]?.avatar,
                file: `${item.name}.jsonl`,
                exportfilename: fileName,
                format: ext,
            }),
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const ct = String(resp.headers.get('content-type') || '');
        let payload = '';
        if (ct.includes('application/json')) {
            const json = await resp.json();
            if (json?.error) throw new Error(json.error);
            payload = typeof json?.result === 'string' ? json.result : JSON.stringify(json, null, 2);
        } else {
            payload = await resp.text();
        }
        saveTextFileDownload(payload, fileName, mimeType);
        setStatusText(`已导出 ${fileName}`);
        globalThis.toastr?.success?.(`已导出 ${fileName}`, 'CN的模块化视觉中心');
    } catch (err) {
        warn(MODULE, 'Export failed', { name: item.name, format: ext, error: err?.message });
        setStatusText(`导出失败：${err?.message || err}`);
        globalThis.toastr?.error?.(`导出失败：${err?.message || err}`, 'CN的模块化视觉中心');
    }
}

async function deleteChatItem(item) {
    const ctx = getCtx();
    setStatusText(`正在删除「${item.name}」...`);
    try {
        const deletingActive = isItemCurrentlyOpen(item);
        if (deletingActive && typeof ctx?.executeSlashCommandsWithOptions === 'function') {
            await ctx.executeSlashCommandsWithOptions('/delchat');
        } else if (item.isGroup) {
            const resp = await fetch('/api/chats/group/delete', {
                method: 'POST',
                headers: getHeaders(),
                body: JSON.stringify({ id: item.name }),
            });
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        } else {
            const resp = await fetch('/api/chats/delete', {
                method: 'POST',
                headers: getHeaders(),
                body: JSON.stringify({
                    chatfile: `${item.name}.jsonl`,
                    avatar_url: item.avatar || ctx?.characters?.[ctx?.characterId]?.avatar,
                }),
            });
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        }
        _deleteArmedKey = '';
        globalThis.toastr?.success?.(`已删除聊天「${item.name}」`, 'CN的模块化视觉中心');
        await refreshActiveTabData();
        _onChatSwitched?.();
    } catch (err) {
        warn(MODULE, 'Delete chat failed', { name: item.name, error: err?.message });
        setStatusText(`删除失败：${err?.message || err}`);
        globalThis.toastr?.error?.(`删除失败：${err?.message || err}`, 'CN的模块化视觉中心');
    }
}

function triggerImportChat() {
    const nativeInput = document.getElementById('chat_import_file');
    if (nativeInput instanceof HTMLInputElement) {
        closeChatManager();
        nativeInput.click();
        return;
    }
    let inp = document.getElementById(FILE_INPUT_ID);
    if (!(inp instanceof HTMLInputElement)) {
        inp = document.createElement('input');
        inp.id = FILE_INPUT_ID;
        inp.type = 'file';
        inp.accept = '.jsonl,.json';
        inp.style.display = 'none';
        inp.addEventListener('change', async () => {
            const file = inp.files?.[0];
            inp.value = '';
            if (!file) return;
            const ctx = getCtx();
            const ch = ctx?.characters?.[ctx?.characterId];
            if (!ch?.avatar) {
                globalThis.toastr?.warning?.('请先进入一个角色聊天后再导入', 'CN的模块化视觉中心');
                return;
            }
            const fd = new FormData();
            fd.append('avatar', file);
            fd.append('file_type', file.name.endsWith('.jsonl') ? 'jsonl' : 'json');
            fd.append('avatar_url', ch.avatar);
            fd.append('user_name', String(ctx?.name1 || 'User'));
            fd.append('character_name', String(ch.name || 'Character'));
            setStatusText(`正在导入 ${file.name}...`);
            try {
                const resp = await fetch('/api/chats/import', {
                    method: 'POST',
                    headers: getHeaders(true),
                    body: fd,
                });
                if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
                globalThis.toastr?.success?.(`已导入 ${file.name}`, 'CN的模块化视觉中心');
                await refreshActiveTabData();
            } catch (err) {
                setStatusText(`导入失败：${err?.message || err}`);
                globalThis.toastr?.error?.(`导入失败：${err?.message || err}`, 'CN的模块化视觉中心');
            }
        });
        document.body.appendChild(inp);
    }
    inp.click();
}

function triggerNewChat() {
    closeChatManager();
    const btn = document.getElementById('option_start_new_chat');
    if (btn instanceof HTMLElement) {
        btn.click();
        return;
    }
    getCtx()?.executeSlashCommandsWithOptions?.('/newchat');
}

export function openNativeChatManager() {
    closeChatManager();
    const opt = document.getElementById('option_select_chat');
    if (opt instanceof HTMLElement) {
        _bypassNative = true;
        try {
            opt.click();
        } finally {
            setTimeout(() => { _bypassNative = false; }, 120);
        }
    }
}

function renderList() {
    const panel = document.getElementById(PANEL_ID);
    const listEl = document.getElementById('mlm-cm-list');
    if (!panel || !listEl) return;

    const ctx = getCtx();
    const hasCurrentScope = Boolean(ctx?.groupId || (ctx?.characterId !== undefined && ctx?.characterId !== null));

    panel.querySelectorAll('.mlm-cm-tab').forEach(btn => {
        const tab = btn.dataset.tab;
        btn.classList.toggle('active', tab === _activeTab);
        if (tab === 'current') {
            btn.textContent = hasCurrentScope
                ? `当前角色 (${_currentChats.length})`
                : '当前角色';
        } else if (tab === 'recent') {
            btn.textContent = _recentChats.length > 0
                ? `全部近期 (${_recentChats.length})`
                : '全部近期';
        }
    });

    const sortBtn = document.getElementById('mlm-cm-sort-btn');
    if (sortBtn) {
        sortBtn.textContent = _sortMode === 'count' ? '条数 ↓' : (_sortMode === 'name' ? '名称 A-Z' : '最近 ↓');
    }

    const source = _activeTab === 'recent' ? _recentChats : _currentChats;
    const q = _searchQuery.trim().toLowerCase();
    const filtered = sortItems(q
        ? source.filter(item =>
            item.name.toLowerCase().includes(q)
            || item.preview.toLowerCase().includes(q)
            || item.charName.toLowerCase().includes(q))
        : source);

    const badge = document.getElementById('mlm-cm-badge');
    if (badge) {
        badge.textContent = q ? `${filtered.length}/${source.length} 个记录` : `共 ${source.length} 个记录`;
    }

    listEl.textContent = '';
    if (!filtered.length) {
        const empty = document.createElement('div');
        empty.className = 'mlm-cm-empty';
        if (_activeTab === 'current' && !hasCurrentScope) {
            empty.textContent = '当前未进入具体角色或群聊，可切换到「全部近期」查看所有角色的历史对话。';
        } else {
            empty.textContent = q ? '没有匹配的聊天记录，请调整搜索关键词。' : '暂无历史聊天记录。';
        }
        listEl.appendChild(empty);
        return;
    }

    const frag = document.createDocumentFragment();
    for (const item of filtered) {
        const isCurrent = isItemCurrentlyOpen(item);
        const isExpanded = _expandedKeys.has(item.key);
        const isRenaming = _renamingKey === item.key;
        const isDeleteArmed = _deleteArmedKey === item.key;

        const card = document.createElement('div');
        card.className = 'mlm-cm-card'
            + (isCurrent ? ' is-current' : '')
            + (isExpanded ? ' is-expanded' : '');

        const head = document.createElement('div');
        head.className = 'mlm-cm-card-head';

        const left = document.createElement('div');
        left.className = 'mlm-cm-card-left';

        if (_activeTab === 'recent' && item.avatarThumb) {
            const img = document.createElement('img');
            img.className = 'mlm-cm-thumb';
            img.src = item.avatarThumb;
            img.alt = '';
            img.loading = 'lazy';
            img.onerror = () => { img.style.display = 'none'; };
            left.appendChild(img);
        }

        const titleCol = document.createElement('div');
        titleCol.className = 'mlm-cm-title-col';

        const titleLine = document.createElement('div');
        titleLine.className = 'mlm-cm-title-line';
        if (isCurrent) {
            const curTag = document.createElement('span');
            curTag.className = 'mlm-cm-cur-pill';
            curTag.textContent = '当前';
            titleLine.appendChild(curTag);
        }
        if (_activeTab === 'recent' && item.charName) {
            const charTag = document.createElement('span');
            charTag.className = 'mlm-cm-char-pill';
            charTag.textContent = item.charName;
            titleLine.appendChild(charTag);
        }
        const nameEl = document.createElement('span');
        nameEl.className = 'mlm-cm-name';
        nameEl.textContent = item.name;
        nameEl.title = item.name;
        titleLine.appendChild(nameEl);

        const metaLine = document.createElement('div');
        metaLine.className = 'mlm-cm-meta-line';
        const metaParts = [item.countText, item.sizeText, item.dateText].filter(Boolean);
        metaLine.textContent = metaParts.join(' · ') || '聊天记录';

        titleCol.append(titleLine, metaLine);
        left.appendChild(titleCol);
        head.appendChild(left);

        const openPill = document.createElement('span');
        openPill.className = 'mlm-cm-open-pill';
        openPill.textContent = isCurrent ? '继续' : '打开 ↵';
        head.appendChild(openPill);
        card.appendChild(head);

        if (item.preview) {
            const prev = document.createElement('div');
            prev.className = 'mlm-cm-preview';
            prev.textContent = item.preview;
            card.appendChild(prev);
        }

        if (isRenaming) {
            const renRow = document.createElement('div');
            renRow.className = 'mlm-cm-rename-row';
            renRow.addEventListener('click', ev => ev.stopPropagation());

            const inp = document.createElement('input');
            inp.type = 'text';
            inp.className = 'mlm-cm-rename-input';
            inp.value = item.name;
            inp.placeholder = '输入新的聊天名称...';
            inp.addEventListener('keydown', (ev) => {
                if (ev.key === 'Enter') {
                    ev.preventDefault();
                    void renameChatItem(item, inp.value);
                } else if (ev.key === 'Escape') {
                    ev.stopPropagation();
                    _renamingKey = '';
                    renderList();
                }
            });

            const saveBtn = document.createElement('button');
            saveBtn.type = 'button';
            saveBtn.className = 'mlm-cm-mini-btn is-primary';
            saveBtn.textContent = '保存';
            saveBtn.addEventListener('click', () => void renameChatItem(item, inp.value));

            const cancelBtn = document.createElement('button');
            cancelBtn.type = 'button';
            cancelBtn.className = 'mlm-cm-mini-btn';
            cancelBtn.textContent = '取消';
            cancelBtn.addEventListener('click', () => {
                _renamingKey = '';
                renderList();
            });

            renRow.append(inp, saveBtn, cancelBtn);
            card.appendChild(renRow);
            requestAnimationFrame(() => {
                inp.focus();
                inp.select();
            });
        }

        const foot = document.createElement('div');
        foot.className = 'mlm-cm-card-foot';
        foot.addEventListener('click', ev => ev.stopPropagation());

        const actLeft = document.createElement('div');
        actLeft.className = 'mlm-cm-act-group';

        const renBtn = document.createElement('button');
        renBtn.type = 'button';
        renBtn.className = 'mlm-cm-mini-btn';
        renBtn.innerHTML = '<i class="fa-solid fa-pen"></i> 重命名';
        renBtn.addEventListener('click', () => {
            _renamingKey = _renamingKey === item.key ? '' : item.key;
            renderList();
        });

        const expJsonlBtn = document.createElement('button');
        expJsonlBtn.type = 'button';
        expJsonlBtn.className = 'mlm-cm-mini-btn';
        expJsonlBtn.innerHTML = '<i class="fa-solid fa-download"></i> JSONL';
        expJsonlBtn.addEventListener('click', () => void exportChatItem(item, 'jsonl'));

        const expTxtBtn = document.createElement('button');
        expTxtBtn.type = 'button';
        expTxtBtn.className = 'mlm-cm-mini-btn';
        expTxtBtn.textContent = 'TXT';
        expTxtBtn.addEventListener('click', () => void exportChatItem(item, 'txt'));

        actLeft.append(renBtn, expJsonlBtn, expTxtBtn);

        const actRight = document.createElement('div');
        actRight.className = 'mlm-cm-act-group';

        if (item.preview && item.preview.length > 72) {
            const expBtn = document.createElement('button');
            expBtn.type = 'button';
            expBtn.className = 'mlm-cm-mini-btn';
            expBtn.textContent = isExpanded ? '收起' : '预览';
            expBtn.addEventListener('click', () => {
                if (_expandedKeys.has(item.key)) _expandedKeys.delete(item.key);
                else _expandedKeys.add(item.key);
                renderList();
            });
            actRight.appendChild(expBtn);
        }

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'mlm-cm-mini-btn is-danger' + (isDeleteArmed ? ' is-armed' : '');
        delBtn.textContent = isDeleteArmed ? '再点确认删除' : '删除';
        delBtn.addEventListener('click', () => {
            if (_deleteArmedKey === item.key) {
                if (_deleteArmTimer) { clearTimeout(_deleteArmTimer); _deleteArmTimer = null; }
                void deleteChatItem(item);
                return;
            }
            _deleteArmedKey = item.key;
            if (_deleteArmTimer) clearTimeout(_deleteArmTimer);
            _deleteArmTimer = setTimeout(() => {
                _deleteArmedKey = '';
                _deleteArmTimer = null;
                renderList();
            }, 3200);
            renderList();
        });
        actRight.appendChild(delBtn);

        foot.append(actLeft, actRight);
        card.appendChild(foot);

        card.addEventListener('click', () => {
            if (isCurrent) {
                closeChatManager();
                return;
            }
            void openChatItem(item);
        });

        frag.appendChild(card);
    }

    listEl.appendChild(frag);
}

async function refreshActiveTabData() {
    const listEl = document.getElementById('mlm-cm-list');
    const reqId = ++_loadReqSeq;
    if (listEl) {
        listEl.innerHTML = '<div class="mlm-cm-empty"><i class="fa-solid fa-spinner fa-spin"></i> 正在加载聊天记录...</div>';
    }
    setStatusText('正在读取聊天记录...');

    const [curList, recList] = await Promise.all([
        _activeTab === 'current' ? fetchCurrentScopeChats() : Promise.resolve(_currentChats),
        _activeTab === 'recent' ? fetchRecentAllChats() : Promise.resolve(_recentChats),
    ]);
    if (reqId !== _loadReqSeq) return;

    if (_activeTab === 'current') _currentChats = curList;
    else _recentChats = recList;

    renderList();
    setStatusText('点选卡片切换聊天 · 支持重命名、导入/导出 JSONL 与跨角色最近聊天');
}

function ensurePanelDom() {
    let panel = document.getElementById(PANEL_ID);
    if (panel) return panel;

    panel = document.createElement('div');
    panel.id = PANEL_ID;
    panel.innerHTML = `
        <div class="mlm-cm-sheet" role="dialog" aria-label="聊天记录管理面板">
            <div class="mlm-cm-topbar">
                <div class="mlm-cm-title-wrap">
                    <span class="mlm-cm-title">🗂 聊天记录管理</span>
                    <span class="mlm-cm-badge" id="mlm-cm-badge"></span>
                </div>
                <button type="button" class="mlm-cm-close" id="mlm-cm-close" title="关闭面板">✕</button>
            </div>

            <div class="mlm-cm-tabs-row">
                <div class="mlm-cm-tabs">
                    <button type="button" class="mlm-cm-tab active" data-tab="current">当前角色</button>
                    <button type="button" class="mlm-cm-tab" data-tab="recent">全部近期</button>
                </div>
                <div class="mlm-cm-top-actions">
                    <button type="button" class="mlm-cm-chip-btn is-accent" id="mlm-cm-new-btn">+ 新建</button>
                    <button type="button" class="mlm-cm-chip-btn" id="mlm-cm-import-btn">↑ 导入</button>
                    <button type="button" class="mlm-cm-chip-btn" id="mlm-cm-sort-btn">最近 ↓</button>
                </div>
            </div>

            <div class="mlm-cm-search-bar">
                <i class="fa-solid fa-magnifying-glass mlm-cm-search-ico"></i>
                <input type="search" id="mlm-cm-search" class="mlm-cm-input" placeholder="搜索聊天名、角色名或末尾消息内容..." autocomplete="off">
            </div>

            <div class="mlm-cm-list" id="mlm-cm-list"></div>

            <div class="mlm-cm-footer">
                <span id="mlm-cm-status">点选卡片切换聊天 · 支持重命名与导出</span>
                <button type="button" class="mlm-cm-native-link" id="mlm-cm-native-btn" title="回退打开酒馆原生聊天管理弹窗">原生管理页</button>
            </div>
        </div>
    `;
    document.body.appendChild(panel);

    panel.addEventListener('click', (ev) => {
        if (ev.target === panel) closeChatManager();
    });
    panel.querySelector('#mlm-cm-close')?.addEventListener('click', closeChatManager);
    panel.querySelector('#mlm-cm-new-btn')?.addEventListener('click', triggerNewChat);
    panel.querySelector('#mlm-cm-import-btn')?.addEventListener('click', triggerImportChat);
    panel.querySelector('#mlm-cm-native-btn')?.addEventListener('click', openNativeChatManager);

    panel.querySelector('#mlm-cm-sort-btn')?.addEventListener('click', () => {
        _sortMode = _sortMode === 'recent' ? 'count' : (_sortMode === 'count' ? 'name' : 'recent');
        renderList();
    });

    panel.querySelectorAll('.mlm-cm-tab').forEach(btn => {
        btn.addEventListener('click', () => {
            const nextTab = btn.dataset.tab === 'recent' ? 'recent' : 'current';
            if (nextTab === _activeTab) return;
            _activeTab = nextTab;
            _renamingKey = '';
            _deleteArmedKey = '';
            void refreshActiveTabData();
        });
    });

    const searchInp = panel.querySelector('#mlm-cm-search');
    searchInp?.addEventListener('input', () => {
        _searchQuery = searchInp.value || '';
        renderList();
    });

    return panel;
}

export function isChatManagerOpen() {
    return Boolean(document.getElementById(PANEL_ID)?.classList.contains('open'));
}

export function closeChatManager() {
    const panel = document.getElementById(PANEL_ID);
    if (panel) panel.classList.remove('open');
    _renamingKey = '';
    _deleteArmedKey = '';
    if (_deleteArmTimer) {
        clearTimeout(_deleteArmTimer);
        _deleteArmTimer = null;
    }
}

export function openChatManager({ tab = null, onChatSwitched = null } = {}) {
    if (!document.body) return;
    if (typeof onChatSwitched === 'function') _onChatSwitched = onChatSwitched;

    const ctx = getCtx();
    const hasCurrentScope = Boolean(ctx?.groupId || (ctx?.characterId !== undefined && ctx?.characterId !== null));
    if (tab === 'recent' || tab === 'current') {
        _activeTab = tab;
    } else if (!hasCurrentScope) {
        _activeTab = 'recent';
    } else {
        _activeTab = 'current';
    }

    const panel = ensurePanelDom();
    applyLukerSafeOverlayBox(panel);
    const searchInp = panel.querySelector('#mlm-cm-search');
    if (searchInp) searchInp.value = _searchQuery;
    panel.classList.add('open');

    if (!_escBound) {
        _escBound = (ev) => {
            if (ev.key === 'Escape' && isChatManagerOpen()) {
                closeChatManager();
            }
        };
        document.addEventListener('keydown', _escBound, true);
    }

    void refreshActiveTabData();
    log(MODULE, 'Opened upgraded chat manager', { tab: _activeTab });
}

export function configureNativeChatManagerHook(enable, onChatSwitched = null) {
    _nativeHookOn = Boolean(enable);
    if (typeof onChatSwitched === 'function') _onChatSwitched = onChatSwitched;

    if (!_nativeHookOn) {
        if (_nativeClickBind) {
            document.removeEventListener('click', _nativeClickBind, true);
            _nativeClickBind = null;
        }
        return;
    }

    if (!_nativeClickBind) {
        _nativeClickBind = (ev) => {
            if (!_nativeHookOn || _bypassNative) return;
            const target = ev.target;
            if (!(target instanceof Element)) return;
            const opt = target.closest('#option_select_chat');
            if (!opt) return;
            ev.preventDefault();
            ev.stopImmediatePropagation();
            ev.stopPropagation();
            const optMenu = document.getElementById('options');
            if (optMenu instanceof HTMLElement) optMenu.style.display = 'none';
            openChatManager({ tab: 'current' });
        };
        document.addEventListener('click', _nativeClickBind, true);
    }
}

export function deactivateChatManager() {
    configureNativeChatManagerHook(false);
    closeChatManager();
    if (_escBound) {
        document.removeEventListener('keydown', _escBound, true);
        _escBound = null;
    }
}
