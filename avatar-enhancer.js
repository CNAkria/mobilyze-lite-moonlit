/**
 * @file mobilyze-lite-moonlit/avatar-enhancer.js
 * @description Upgrades SillyTavern square chat avatar thumbnails to full-resolution original
 *              character/persona images via srcset, using incremental DOM mutation filtering.
 */

'use strict';

import { log } from './logger.js';

const MODULE = 'avatar-enhancer';

let _active           = false;
let _observer         = null;
let _observedChat     = null;
let _domWatchObserver = null;
let _boundEvents      = [];

function stripOrigin(url) {
    if (!url) return '';
    const origin = window.location?.origin;
    if (origin && url.startsWith(origin)) {
        return url.slice(origin.length);
    }
    return url;
}

function encodePathSegments(path) {
    return path.split('/').map((seg) => encodeURIComponent(seg)).join('/');
}

function decodeURIComponentSafe(value) {
    try {
        return decodeURIComponent(value);
    } catch (err) {
        return value;
    }
}

function parseAvatarSource(rawSrc) {
    if (!rawSrc) return null;
    if (/^(data:|blob:)/i.test(rawSrc)) return null;

    if (/^https?:\/\//i.test(rawSrc) && !rawSrc.startsWith(window.location.origin)) {
        return null;
    }

    const normalized = stripOrigin(rawSrc);
    const trimmed = normalized.startsWith('/') ? normalized.slice(1) : normalized;

    try {
        const parsed = new URL(normalized, window.location.origin);
        if (parsed.pathname.endsWith('thumbnail')) {
            const type = parsed.searchParams.get('type');
            const file = parsed.searchParams.get('file');
            if (type && file) {
                return { type, file };
            }
        }
    } catch (err) {
        // Fall through
    }

    if (trimmed.startsWith('characters/')) {
        return { type: 'avatar', file: decodeURIComponentSafe(trimmed.replace(/^characters\//, '')) };
    }
    if (trimmed.startsWith('User Avatars/')) {
        return { type: 'persona', file: decodeURIComponentSafe(trimmed.replace(/^User Avatars\//, '')) };
    }
    if (trimmed.startsWith('User%20Avatars/')) {
        return { type: 'persona', file: decodeURIComponentSafe(trimmed.replace(/^User%20Avatars\//, '')) };
    }

    return { type: null, file: trimmed };
}

function getAvatarSources(rawSrc) {
    const info = parseAvatarSource(rawSrc);
    if (!info || !info.file) {
        return { thumb: null, original: null };
    }

    const { type, file } = info;
    const ensureAbsolute = (path) => (path.startsWith('/') ? path : `/${path}`);

    const thumb = (type === 'avatar' || type === 'persona' || type === 'user')
        ? `/thumbnail?type=${encodeURIComponent(type)}&file=${encodeURIComponent(file)}`
        : ensureAbsolute(file);

    let original;
    if (type === 'avatar') {
        original = ensureAbsolute(`characters/${encodePathSegments(file)}`);
    } else if (type === 'persona' || type === 'user') {
        original = ensureAbsolute(`User%20Avatars/${encodePathSegments(file)}`);
    } else {
        original = ensureAbsolute(encodePathSegments(file));
    }

    return {
        thumb: stripOrigin(thumb),
        original: stripOrigin(original),
    };
}

function formatSrcsetUrl(url) {
    return url.replace(/,/g, '%2C');
}

function handleAvatarError() {
    const img = this;
    if (img.dataset.mlmManagedSrcset) {
        img.dataset.mlmOriginalFailed = img.dataset.mlmManagedSrcset;
        img.removeAttribute('srcset');
        delete img.dataset.mlmManagedSrcset;
        delete img.dataset.mlmOriginalSrc;
    }
}

function enhanceSingleAvatar(img) {
    const srcCandidate = img.getAttribute('src') || img.getAttribute('data-src');
    if (!srcCandidate) return;

    const { thumb, original } = getAvatarSources(srcCandidate);
    if (!original) return;

    const thumbUrl = thumb || original;
    img.dataset.mlmThumbSrc = thumbUrl;
    img.dataset.mlmOriginalSrc = original;

    if (original === thumbUrl) return;

    const srcsetVal = formatSrcsetUrl(original);
    if (img.dataset.mlmOriginalFailed === srcsetVal) {
        return;
    }

    if (!img.dataset.mlmErrorBound) {
        img.dataset.mlmErrorBound = '1';
        img.addEventListener('error', handleAvatarError);
    }

    if (img.getAttribute('srcset') !== srcsetVal) {
        img.setAttribute('srcset', srcsetVal);
        img.dataset.mlmManagedSrcset = srcsetVal;
    }
}

export function refreshChatAvatars() {
    if (!_active) return;
    ensureChatObserver();
    const chat = document.getElementById('chat');
    if (!chat) return;
    chat.querySelectorAll('.mes:not(.smallSysMes) .avatar img').forEach(enhanceSingleAvatar);
}

function bindHostEvents() {
    if (_boundEvents.length > 0) return;
    const ctx = globalThis.SillyTavern?.getContext?.();
    const eventSource = ctx?.eventSource;
    const eventTypes = ctx?.event_types || ctx?.eventTypes;
    if (!eventSource || !eventTypes) return;

    const candidateEvents = [
        eventTypes.APP_READY,
        eventTypes.CHARACTER_MESSAGE_RENDERED,
        eventTypes.USER_MESSAGE_RENDERED,
        eventTypes.MESSAGE_SWIPED,
        eventTypes.CHAT_CHANGED,
    ].filter(Boolean);

    for (const eventName of candidateEvents) {
        const handler = () => refreshChatAvatars();
        eventSource.on(eventName, handler);
        _boundEvents.push({ eventSource, eventName, handler });
    }
}

function unbindHostEvents() {
    for (const { eventSource, eventName, handler } of _boundEvents) {
        try {
            eventSource.removeListener?.(eventName, handler);
            eventSource.off?.(eventName, handler);
        } catch (err) {
            // ignore
        }
    }
    _boundEvents = [];
}

function ensureChatObserver() {
    const chat = document.getElementById('chat');
    if (chat && chat === _observedChat && _observer) return;

    if (_observer) {
        _observer.disconnect();
        _observer = null;
    }
    _observedChat = chat || null;

    if (!chat) {
        if (!_domWatchObserver && document.body) {
            _domWatchObserver = new MutationObserver(() => {
                if (document.getElementById('chat')) {
                    _domWatchObserver.disconnect();
                    _domWatchObserver = null;
                    refreshChatAvatars();
                }
            });
            _domWatchObserver.observe(document.body, { childList: true, subtree: true });
        }
        return;
    }

    if (_domWatchObserver) {
        _domWatchObserver.disconnect();
        _domWatchObserver = null;
    }

    _observer = new MutationObserver((mutations) => {
        for (const m of mutations) {
            if (m.type === 'attributes' && m.target?.matches?.('.avatar img')) {
                enhanceSingleAvatar(m.target);
                continue;
            }
            if (m.type === 'childList' && m.addedNodes.length > 0) {
                if (m.target?.closest?.('.mes_text, .mes_reasoning_details')) continue;
                for (const node of m.addedNodes) {
                    if (node.nodeType !== 1) continue;
                    if (node.matches?.('.avatar img')) {
                        enhanceSingleAvatar(node);
                    } else if (node.querySelectorAll) {
                        node.querySelectorAll('.mes:not(.smallSysMes) .avatar img, .avatar img').forEach(enhanceSingleAvatar);
                    }
                }
            }
        }
    });

    _observer.observe(chat, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['src'],
    });
}

export function activateAvatarEnhancer() {
    if (_active) {
        bindHostEvents();
        refreshChatAvatars();
        return;
    }
    _active = true;
    ensureChatObserver();
    bindHostEvents();
    refreshChatAvatars();
    log(MODULE, 'Activated original avatar resolution enhancer');
}

export function deactivateAvatarEnhancer() {
    if (!_active) return;
    _active = false;

    if (_observer) {
        _observer.disconnect();
        _observer = null;
    }
    if (_domWatchObserver) {
        _domWatchObserver.disconnect();
        _domWatchObserver = null;
    }
    _observedChat = null;
    unbindHostEvents();

    const chat = document.getElementById('chat');
    if (chat) {
        chat.querySelectorAll('.mes .avatar img').forEach((img) => {
            if (img.dataset.mlmManagedSrcset) {
                if (img.getAttribute('srcset') === img.dataset.mlmManagedSrcset) {
                    img.removeAttribute('srcset');
                }
                delete img.dataset.mlmManagedSrcset;
            }
            if (img.dataset.mlmErrorBound) {
                img.removeEventListener('error', handleAvatarError);
                delete img.dataset.mlmErrorBound;
            }
            delete img.dataset.mlmOriginalSrc;
            delete img.dataset.mlmThumbSrc;
            delete img.dataset.mlmOriginalFailed;
        });
    }
    log(MODULE, 'Deactivated original avatar resolution enhancer');
}
