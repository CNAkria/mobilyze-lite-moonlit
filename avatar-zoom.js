/**
 * @file mobilyze-lite-moonlit/avatar-zoom.js
 * @description Click/tap avatar to open draggable & pinch/wheel zoomable high-res preview.
 *              Uses document-level delegation so #chat replacement at startup never breaks binding.
 */

'use strict';

import { log } from './logger.js';

const MODULE     = 'avatarzoom';
const CLICK_NS   = 'click.mlmAvatarZoom';
const OVERLAY_ID = 'mlm-floating-avatar';

let _active    = false;
let _touchMode = false;

function resolveOriginalAvatarUrl(imgEl, fallbackSrc) {
    const preResolved = imgEl?.dataset?.mlmOriginalSrc;
    if (preResolved) return preResolved;

    if (fallbackSrc && fallbackSrc.includes('thumbnail?type=')) {
        try {
            const parsed = new URL(fallbackSrc, window.location.origin);
            const type = parsed.searchParams.get('type');
            const file = parsed.searchParams.get('file');
            if (file) {
                const encoded = file.split('/').map(encodeURIComponent).join('/');
                return (type === 'user' || type === 'persona')
                    ? `/User%20Avatars/${encoded}`
                    : `/characters/${encoded}`;
            }
        } catch (err) {
            // Fall back to thumbnail below
        }
    }
    return fallbackSrc;
}

function openFloatingAvatar(highResSrc, fallbackSrc) {
    $(`#${OVERLAY_ID}`).remove();

    const container = $('<div>').attr('id', OVERLAY_ID);
    if (_touchMode) container.addClass('mlm-touch');

    const img = $('<img>').attr('src', highResSrc).on('error', function () {
        if (fallbackSrc && this.src !== fallbackSrc) {
            this.src = fallbackSrc;
        }
    });
    const closeWrapper = $('<div>').attr('id', 'mlm-close-wrapper')
        .html('<i class="fa-solid fa-circle-xmark mlm-close-btn"></i>');

    container.append(img, closeWrapper);
    document.documentElement.appendChild(container[0]);

    let posX = 0;
    let posY = 0;
    let scale = 1;
    let centered = false;

    const applyTransform = () => {
        container.css({ left: posX, top: posY, transform: `scale(${scale})` });
        closeWrapper.css({ transform: `scale(${1 / scale})` });
    };

    const centerOnScreen = () => {
        const w = container[0].offsetWidth;
        const h = container[0].offsetHeight;
        posX = (window.innerWidth - w) / 2;
        posY = (window.innerHeight - h) / 2;
        applyTransform();
        if (!centered) {
            centered = true;
            container.addClass('mlm-visible');
        }
    };

    img.on('load', centerOnScreen);
    if (img[0].complete) centerOnScreen();

    closeWrapper.on('click', (ev) => {
        ev.stopPropagation();
        container.remove();
    });

    container.on('contextmenu', (ev) => ev.preventDefault());

    container.on('wheel', (ev) => {
        ev.preventDefault();
        scale = ev.originalEvent.deltaY < 0
            ? Math.min(4, scale + 0.15)
            : Math.max(0.3, scale - 0.15);
        applyTransform();
    });

    const pointers = new Map();
    let dragStartX = 0;
    let dragStartY = 0;
    let pinchStartDist = 0;
    let pinchStartScale = 1;

    const getDistance = () => {
        const pts = Array.from(pointers.values());
        return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    };

    container.on('pointerdown', (ev) => {
        if ($(ev.target).closest('#mlm-close-wrapper').length) return;
        try { container[0].setPointerCapture(ev.pointerId); } catch (err) { /* ignore */ }
        pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

        if (pointers.size === 1) {
            dragStartX = ev.clientX - posX;
            dragStartY = ev.clientY - posY;
        } else if (pointers.size === 2) {
            pinchStartDist = getDistance();
            pinchStartScale = scale;
        }
    });

    container.on('pointermove', (ev) => {
        if (!pointers.has(ev.pointerId)) return;
        pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

        if (pointers.size === 2) {
            const dist = getDistance();
            if (pinchStartDist > 0) {
                scale = Math.min(4, Math.max(0.3, pinchStartScale * (dist / pinchStartDist)));
                applyTransform();
            }
        } else if (pointers.size === 1) {
            posX = ev.clientX - dragStartX;
            posY = ev.clientY - dragStartY;
            applyTransform();
        }
    });

    const releasePointer = (ev) => {
        pointers.delete(ev.pointerId);
        try { container[0].releasePointerCapture(ev.pointerId); } catch (err) { /* already released */ }

        if (pointers.size === 1) {
            const remaining = Array.from(pointers.values())[0];
            dragStartX = remaining.x - posX;
            dragStartY = remaining.y - posY;
        }
    };

    container.on('pointerup pointercancel', releasePointer);

    log(MODULE, 'Floating avatar opened', { highResSrc });
}

function onAvatarClick(e) {
    const $img = $(this);
    if (!$img.closest('.avatar, .mes_avatar, .character_avatar, .past-chat-avatar').length) return;

    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    const src = $img.attr('src') || '';
    const highResSrc = resolveOriginalAvatarUrl(this, src);
    openFloatingAvatar(highResSrc, src);
}

export function activateAvatarZoom(touchMode) {
    _touchMode = !!touchMode;
    $(`#${OVERLAY_ID}`).toggleClass('mlm-touch', _touchMode);
    if (_active) return;
    _active = true;
    $(document).off(CLICK_NS).on(CLICK_NS, '#chat img', onAvatarClick);
    log(MODULE, 'Activated', { touchMode: _touchMode });
}

export function deactivateAvatarZoom() {
    if (!_active && !$(`#${OVERLAY_ID}`).length) return;
    _active = false;
    $(document).off(CLICK_NS);
    $(`#${OVERLAY_ID}`).remove();
    log(MODULE, 'Deactivated');
}
