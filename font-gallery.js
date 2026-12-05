/**
 * @file mobilyze-lite-moonlit/font-gallery.js
 * @description Antigravity Workbench & LobeHub-style Visual Font Vault Gallery Modal.
 *              Supports live custom preview text, category chips, search, ★ favorites,
 *              viewport IntersectionObserver lazy FontFace loading (concurrency-limited),
 *              and one-tap per-module typography assignment.
 */

'use strict';

import {
    FONT_VAULT_CATEGORIES,
    getUnifiedGalleryFonts,
    ensureGalleryFontPreviewReady,
    getFontDisplayLabel,
} from './font-manager.js';

const MODAL_ID = 'mlm-font-gallery-modal';

export const FONT_TARGET_SLOTS = Object.freeze([
    { key: 'fontTimestamp',   selectId: 'mlm-font-timestamp',   label: '④ 发送时间戳字体' },
    { key: 'fontMeta',        selectId: 'mlm-font-meta',        label: '⑤ 底部统计数字 (#楼层/耗时/Token)' },
    { key: 'fontName',        selectId: 'mlm-font-name',        label: '④ 角色 / 用户名字字体' },
    { key: 'fontModel',       selectId: 'mlm-font-model',       label: '⑥ AI 模型徽章文字字体' },
    { key: 'fontTyping',      selectId: 'mlm-font-typing',      label: '⑦ 内置输入提示器字体' },
    { key: 'fontBody',        selectId: 'mlm-font-body',        label: '⑧ 消息正文字体' },
    { key: 'fontPlaceholder', selectId: 'mlm-font-placeholder', label: '⑨ 输入框占位文字字体' },
    { key: '__ALL_HUD__',     selectId: '',                     label: '⚡ 一键套用至全部 HUD 栏 (名字+时间+统计+模型)' },
]);

const SAMPLE_PRESETS = Object.freeze([
    { label: '时间统计', text: '2026年12月5日 15:47 · #128 542.6s · Moonlit 希恩' },
    { label: '西文机甲', text: 'MOONLIT HUD · GEMINI 4 CARBON · #128 542.6s' },
    { label: '中文正文', text: '海湾夜色晴朗微风，霓虹灯影映在二十五层全景玻璃窗上。' },
]);

let _currentTargetKey = 'fontTimestamp';
let _currentCategory = 'all';
let _searchQuery = '';
let _sampleText = SAMPLE_PRESETS[0].text;
let _observer = null;
let _loadQueue = [];
let _activeWorkers = 0;
let _escBound = null;
const MAX_CONCURRENT_LOADS = 4;

let _ctxCallbacks = {
    getSettings: null,
    saveSettings: null,
    onApplyFont: null,
};

export function configureFontGallery(callbacks) {
    _ctxCallbacks = { ..._ctxCallbacks, ...callbacks };
}

export function resolveSlotKeyFromSelectId(selectId) {
    const hit = FONT_TARGET_SLOTS.find(s => s.selectId === selectId);
    return hit ? hit.key : 'fontTimestamp';
}

function applyLukerSafeOverlayBox(el) {
    if (!el || !document.body) return;
    const bodyPos = globalThis.getComputedStyle(document.body).position;
    const htmlZero = document.documentElement.getBoundingClientRect().height < 50;
    if (bodyPos !== 'static' || htmlZero) {
        if (bodyPos === 'static') {
            document.body.style.position = 'relative';
        }
        el.style.position = 'absolute';
    } else {
        el.style.position = 'fixed';
    }
    el.style.top = '0';
    el.style.left = '0';
    el.style.right = '0';
    el.style.bottom = '0';
}

function teardownObserverAndQueue() {
    if (_observer) {
        _observer.disconnect();
        _observer = null;
    }
    _loadQueue = [];
}

function pumpLoadQueue() {
    const settings = _ctxCallbacks.getSettings?.() || {};
    const repoSlug = settings.fontVaultRepo || '';

    while (_activeWorkers < MAX_CONCURRENT_LOADS && _loadQueue.length > 0) {
        const task = _loadQueue.shift();
        if (!task || task.cancelled) continue;
        _activeWorkers++;
        ensureGalleryFontPreviewReady(task.item, repoSlug)
            .then((ok) => {
                if (task.cancelled || !task.cardEl?.isConnected) return;
                const statusEl = task.cardEl.querySelector('.mlm-fg-load-pill');
                if (statusEl) {
                    statusEl.textContent = ok ? '已就绪' : '离线不可达';
                    statusEl.classList.toggle('is-ready', !!ok);
                    statusEl.classList.toggle('is-fail', !ok);
                }
            })
            .finally(() => {
                _activeWorkers = Math.max(0, _activeWorkers - 1);
                pumpLoadQueue();
            });
    }
}

function enqueueCardFontLoad(item, cardEl) {
    if (!item || item.ready) return;
    if (_loadQueue.some(q => q.item.id === item.id && !q.cancelled)) return;
    const statusEl = cardEl.querySelector('.mlm-fg-load-pill');
    if (statusEl) statusEl.textContent = '加载中...';
    _loadQueue.push({ item, cardEl, cancelled: false });
    pumpLoadQueue();
}

function getCurrentSlotFontValue(settings) {
    if (_currentTargetKey === '__ALL_HUD__') {
        return settings.fontTimestamp || '';
    }
    return settings[_currentTargetKey] || '';
}

function formatSizeBadge(sizeKB) {
    if (!sizeKB || sizeKB <= 0) return '';
    if (sizeKB >= 1024) return `${(sizeKB / 1024).toFixed(1)} MB`;
    return `${sizeKB} KB`;
}

function updateStatusFooter(msg) {
    const el = document.getElementById('mlm-fg-status-text');
    if (el) el.textContent = msg;
}

function renderCategoryChips() {
    const bar = document.getElementById('mlm-fg-cat-bar');
    if (!bar) return;
    const settings = _ctxCallbacks.getSettings?.() || {};
    const starredSet = new Set(Array.isArray(settings.starredVaultFonts) ? settings.starredVaultFonts : []);

    bar.innerHTML = '';
    for (const cat of FONT_VAULT_CATEGORIES) {
        const count = getUnifiedGalleryFonts({ query: '', category: cat.id, starredSet }).length;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mlm-fg-cat-chip' + (_currentCategory === cat.id ? ' active' : '');
        btn.dataset.cat = cat.id;
        btn.textContent = `${cat.label} (${count})`;
        btn.addEventListener('click', () => {
            _currentCategory = cat.id;
            renderCategoryChips();
            renderGalleryCards();
        });
        bar.appendChild(btn);
    }
}

function renderGalleryCards() {
    const grid = document.getElementById('mlm-fg-grid');
    if (!grid) return;

    for (const q of _loadQueue) q.cancelled = true;
    teardownObserverAndQueue();

    const settings = _ctxCallbacks.getSettings?.() || {};
    const starredSet = new Set(Array.isArray(settings.starredVaultFonts) ? settings.starredVaultFonts : []);
    const activeVal = getCurrentSlotFontValue(settings);

    const items = getUnifiedGalleryFonts({
        query: _searchQuery,
        category: _currentCategory,
        starredSet,
    });

    const countBadge = document.getElementById('mlm-fg-count-badge');
    if (countBadge) countBadge.textContent = `${items.length} 款`;

    grid.innerHTML = '';
    if (!items.length) {
        grid.innerHTML = `<div class="mlm-fg-empty">没有找到匹配的字体，可切换分类或清空搜索词重试。</div>`;
        return;
    }

    _observer = typeof IntersectionObserver === 'function'
        ? new IntersectionObserver((entries) => {
            for (const ent of entries) {
                if (!ent.isIntersecting) continue;
                const cardEl = ent.target;
                _observer?.unobserve(cardEl);
                const itemRef = cardEl.__mlmFontItem;
                if (itemRef && !itemRef.ready) {
                    enqueueCardFontLoad(itemRef, cardEl);
                }
            }
        }, {
            root: grid,
            rootMargin: '240px 0px',
            threshold: 0.01,
        })
        : null;

    const frag = document.createDocumentFragment();
    for (const item of items) {
        const isSelected = activeVal === item.id;
        const isStarred = starredSet.has(item.id);

        const card = document.createElement('div');
        card.className = 'mlm-fg-card' + (isSelected ? ' is-selected' : '');
        card.dataset.fontId = item.id;
        card.__mlmFontItem = item;

        const sizeTxt = formatSizeBadge(item.sizeKB);
        const cjkBadge = item.hasCjk
            ? `<span class="mlm-fg-pill cjk">支持中文</span>`
            : `<span class="mlm-fg-pill latin">西文/数字</span>`;
        const loadBadge = item.ready
            ? `<span class="mlm-fg-load-pill is-ready">已就绪</span>`
            : `<span class="mlm-fg-load-pill">云端按需</span>`;

        card.innerHTML = `
            <div class="mlm-fg-card-head">
                <div class="mlm-fg-card-title-wrap">
                    <span class="mlm-fg-card-name"></span>
                    <span class="mlm-fg-card-sub"></span>
                </div>
                <button type="button" class="mlm-fg-star-btn ${isStarred ? 'starred' : ''}" title="收藏 / 取消收藏">${isStarred ? '★' : '☆'}</button>
            </div>
            <div class="mlm-fg-card-preview"></div>
            <div class="mlm-fg-card-foot">
                <div class="mlm-fg-pills">
                    <span class="mlm-fg-pill src">${item.badge}</span>
                    ${cjkBadge}
                    ${sizeTxt ? `<span class="mlm-fg-pill sz">${sizeTxt}</span>` : ''}
                </div>
                ${loadBadge}
            </div>
        `;

        card.querySelector('.mlm-fg-card-name').textContent = item.name;
        card.querySelector('.mlm-fg-card-sub').textContent = item.subLabel;

        const prevEl = card.querySelector('.mlm-fg-card-preview');
        prevEl.style.fontFamily = item.previewFamily;
        prevEl.textContent = _sampleText || SAMPLE_PRESETS[0].text;

        const starBtn = card.querySelector('.mlm-fg-star-btn');
        starBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            const s = _ctxCallbacks.getSettings?.();
            if (!s) return;
            const set = new Set(Array.isArray(s.starredVaultFonts) ? s.starredVaultFonts : []);
            if (set.has(item.id)) set.delete(item.id);
            else set.add(item.id);
            s.starredVaultFonts = Array.from(set);
            _ctxCallbacks.saveSettings?.();
            const nowStar = set.has(item.id);
            starBtn.classList.toggle('starred', nowStar);
            starBtn.textContent = nowStar ? '★' : '☆';
            renderCategoryChips();
            if (_currentCategory === 'starred' && !nowStar) {
                renderGalleryCards();
            }
        });

        card.addEventListener('click', async () => {
            const slotMeta = FONT_TARGET_SLOTS.find(s => s.key === _currentTargetKey) || FONT_TARGET_SLOTS[0];
            updateStatusFooter(`正在加载并套用「${item.name}」...`);
            await ensureGalleryFontPreviewReady(item, settings.fontVaultRepo || '');
            _ctxCallbacks.onApplyFont?.(_currentTargetKey, item.id);

            grid.querySelectorAll('.mlm-fg-card.is-selected').forEach(el => el.classList.remove('is-selected'));
            card.classList.add('is-selected');
            const loadPill = card.querySelector('.mlm-fg-load-pill');
            if (loadPill) {
                loadPill.textContent = '已就绪';
                loadPill.classList.add('is-ready');
            }
            updateStatusFooter(`已套用「${item.name}」→ ${slotMeta.label}`);
        });

        frag.appendChild(card);
        if (_observer && !item.ready) {
            _observer.observe(card);
        } else if (!item.ready) {
            enqueueCardFontLoad(item, card);
        }
    }

    grid.appendChild(frag);
}

export function closeFontGalleryModal() {
    teardownObserverAndQueue();
    if (_escBound) {
        document.removeEventListener('keydown', _escBound, true);
        _escBound = null;
    }
    const modal = document.getElementById(MODAL_ID);
    if (modal) {
        modal.classList.remove('open');
    }
}

export function openFontGalleryModal(targetKeyOrSelectId = 'fontTimestamp') {
    if (!document.body) return;

    const matchedBySelect = FONT_TARGET_SLOTS.find(s => s.selectId === targetKeyOrSelectId);
    const matchedByKey = FONT_TARGET_SLOTS.find(s => s.key === targetKeyOrSelectId);
    _currentTargetKey = matchedBySelect?.key || matchedByKey?.key || 'fontTimestamp';

    let modal = document.getElementById(MODAL_ID);
    if (!modal) {
        modal = document.createElement('div');
        modal.id = MODAL_ID;
        modal.innerHTML = `
            <div class="mlm-fg-sheet" role="dialog" aria-label="Moonlit 可视化字体仓库">
                <div class="mlm-fg-topbar">
                    <div class="mlm-fg-title-group">
                        <span class="mlm-fg-title">✦ Moonlit 可视化字体库</span>
                        <span class="mlm-fg-badge" id="mlm-fg-count-badge">257 款</span>
                    </div>
                    <button type="button" class="mlm-fg-close-btn" id="mlm-fg-close-btn" title="关闭画廊">✕</button>
                </div>

                <div class="mlm-fg-target-bar">
                    <span class="mlm-fg-target-lbl">套用目标</span>
                    <select id="mlm-fg-target-select" class="mlm-fg-select"></select>
                    <button type="button" class="mlm-fg-reset-slot-btn" id="mlm-fg-reset-slot-btn" title="恢复该模块为默认主题字体">↺ 默认</button>
                </div>

                <div class="mlm-fg-preview-bar">
                    <input type="text" id="mlm-fg-sample-input" class="mlm-fg-input" placeholder="输入任意预览文字实时查看所有字体效果...">
                    <div class="mlm-fg-sample-pills" id="mlm-fg-sample-pills"></div>
                </div>

                <div class="mlm-fg-search-row">
                    <input type="text" id="mlm-fg-search-input" class="mlm-fg-input" placeholder="搜索字体名或风格：DS-Digital / Gobold / Pixel / 文楷 / 宋体 / Gothic...">
                </div>

                <div class="mlm-fg-cat-bar" id="mlm-fg-cat-bar"></div>

                <div class="mlm-fg-grid" id="mlm-fg-grid"></div>

                <div class="mlm-fg-footer">
                    <span id="mlm-fg-status-text">点按任意字体卡片即可实时套用并自动离线缓存</span>
                    <button type="button" class="mlm-fg-done-btn" id="mlm-fg-done-btn">完成</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        // Backdrop click to close
        modal.addEventListener('click', (ev) => {
            if (ev.target === modal) closeFontGalleryModal();
        });
        modal.querySelector('#mlm-fg-close-btn')?.addEventListener('click', closeFontGalleryModal);
        modal.querySelector('#mlm-fg-done-btn')?.addEventListener('click', closeFontGalleryModal);

        // Populate target slot dropdown
        const targetSel = modal.querySelector('#mlm-fg-target-select');
        if (targetSel) {
            targetSel.innerHTML = FONT_TARGET_SLOTS
                .map(s => `<option value="${s.key}">${s.label}</option>`)
                .join('');
            targetSel.addEventListener('change', () => {
                _currentTargetKey = targetSel.value || 'fontTimestamp';
                const s = _ctxCallbacks.getSettings?.() || {};
                const curLabel = getFontDisplayLabel(getCurrentSlotFontValue(s));
                updateStatusFooter(`当前目标已切换 · 现用字体：${curLabel}`);
                renderGalleryCards();
            });
        }

        // Reset current slot to default
        modal.querySelector('#mlm-fg-reset-slot-btn')?.addEventListener('click', () => {
            _ctxCallbacks.onApplyFont?.(_currentTargetKey, '');
            const slotMeta = FONT_TARGET_SLOTS.find(s => s.key === _currentTargetKey) || FONT_TARGET_SLOTS[0];
            modal.querySelectorAll('.mlm-fg-card.is-selected').forEach(el => el.classList.remove('is-selected'));
            updateStatusFooter(`已将「${slotMeta.label}」恢复为默认主题字体`);
        });

        // Live preview text input + preset pills
        const sampleInput = modal.querySelector('#mlm-fg-sample-input');
        if (sampleInput) {
            sampleInput.value = _sampleText;
            sampleInput.addEventListener('input', () => {
                _sampleText = sampleInput.value || SAMPLE_PRESETS[0].text;
                modal.querySelectorAll('.mlm-fg-card-preview').forEach((el) => {
                    el.textContent = _sampleText;
                });
            });
        }

        const pillsWrap = modal.querySelector('#mlm-fg-sample-pills');
        if (pillsWrap) {
            for (const preset of SAMPLE_PRESETS) {
                const pBtn = document.createElement('button');
                pBtn.type = 'button';
                pBtn.className = 'mlm-fg-sample-pill';
                pBtn.textContent = preset.label;
                pBtn.addEventListener('click', () => {
                    _sampleText = preset.text;
                    if (sampleInput) sampleInput.value = _sampleText;
                    modal.querySelectorAll('.mlm-fg-card-preview').forEach((el) => {
                        el.textContent = _sampleText;
                    });
                });
                pillsWrap.appendChild(pBtn);
            }
        }

        // Search input
        const searchInp = modal.querySelector('#mlm-fg-search-input');
        if (searchInp) {
            searchInp.value = _searchQuery;
            searchInp.addEventListener('input', () => {
                _searchQuery = searchInp.value || '';
                renderGalleryCards();
            });
        }
    }

    applyLukerSafeOverlayBox(modal);
    const targetSel = modal.querySelector('#mlm-fg-target-select');
    if (targetSel) targetSel.value = _currentTargetKey;

    const settings = _ctxCallbacks.getSettings?.() || {};
    const curVal = getCurrentSlotFontValue(settings);
    const slotMeta = FONT_TARGET_SLOTS.find(s => s.key === _currentTargetKey) || FONT_TARGET_SLOTS[0];
    updateStatusFooter(`正在配置：${slotMeta.label}（当前：${getFontDisplayLabel(curVal)}）`);

    renderCategoryChips();
    renderGalleryCards();
    modal.classList.add('open');

    if (!_escBound) {
        _escBound = (ev) => {
            if (ev.key === 'Escape') closeFontGalleryModal();
        };
        document.addEventListener('keydown', _escBound, true);
    }
}
