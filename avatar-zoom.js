/**
 * @file mobilyze-lite-moonlit/avatar-zoom.js
 * @description JanitorAI-style borderless floating portrait viewer:
 *              - Zero blur/dim backdrop (transparent PNG & irregular cutouts stay crisp with zero box)
 *              - Luker-safe positioning on document.body (immune to html 0px overflow:clip trap)
 *              - 1-finger drag, 2-finger simultaneous pinch-to-zoom & free rotation, double-tap reset
 *              - Desktop wheel zoom + Shift/Alt+wheel rotation
 *              - Close button pinned at TOP-LEFT of the image (stays upright & constant size)
 *              - Optional tap-outside-to-close (OFF by default so users can keep portraits floating while chatting)
 */

'use strict';

import { log } from './logger.js';

const MODULE     = 'avatarzoom';
const CLICK_NS   = 'click.mlmAvatarZoom';
const OVERLAY_ID = 'mlm-floating-avatar';

let _active       = false;
let _touchMode    = false;
let _closeOutside = false;
let _outsideBound = null;
let _escBound     = null;

function applyLukerSafeFloatPos(el) {
    if (!el || !document.body) return;
    const bodyPos = globalThis.getComputedStyle(document.body).position;
    const htmlZero = document.documentElement.getBoundingClientRect().height < 50;
    if (bodyPos !== 'static' || htmlZero) {
        if (bodyPos === 'static') document.body.style.position = 'relative';
        el.style.position = 'absolute';
    } else {
        el.style.position = 'fixed';
    }
}

function unbindGlobalDismiss() {
    if (_outsideBound) {
        document.removeEventListener('pointerdown', _outsideBound, true);
        _outsideBound = null;
    }
    if (_escBound) {
        document.removeEventListener('keydown', _escBound, true);
        _escBound = null;
    }
}

export function closeFloatingAvatar() {
    unbindGlobalDismiss();
    document.getElementById(OVERLAY_ID)?.remove();
}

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
        } catch {
            // Fall back to thumbnail below
        }
    }
    return fallbackSrc;
}

function openFloatingAvatar(highResSrc, fallbackSrc) {
    closeFloatingAvatar();
    if (!document.body) return;

    const container = document.createElement('div');
    container.id = OVERLAY_ID;
    if (_touchMode) container.classList.add('mlm-touch');

    const img = document.createElement('img');
    img.src = highResSrc;
    img.alt = '';
    img.draggable = false;
    img.addEventListener('error', function () {
        if (fallbackSrc && this.src !== fallbackSrc) {
            this.src = fallbackSrc;
        }
    });

    const closeWrapper = document.createElement('button');
    closeWrapper.type = 'button';
    closeWrapper.id = 'mlm-close-wrapper';
    closeWrapper.title = '关闭悬浮立绘（双击立绘可重置大小与角度）';
    closeWrapper.innerHTML = '<i class="fa-solid fa-xmark mlm-close-btn"></i>';

    container.append(img, closeWrapper);
    document.body.appendChild(container);
    applyLukerSafeFloatPos(container);

    let posX = 0;
    let posY = 0;
    let scale = 1;
    let angleDeg = 0;
    let centered = false;
    let lastTapAt = 0;
    let lastTapX = 0;
    let lastTapY = 0;

    const applyTransform = (instant = false) => {
        if (instant) container.classList.add('mlm-gesture-active');
        else container.classList.remove('mlm-gesture-active');

        container.style.left = `${posX}px`;
        container.style.top = `${posY}px`;
        container.style.transform = `scale(${scale.toFixed(4)}) rotate(${angleDeg.toFixed(2)}deg)`;
        // Counter-scale & counter-rotate the top-left close button so X stays upright and easy to tap
        closeWrapper.style.transform = `scale(${(1 / Math.max(0.35, scale)).toFixed(4)}) rotate(${(-angleDeg).toFixed(2)}deg)`;
    };

    const centerOnScreen = (resetPose = false) => {
        if (resetPose) {
            scale = 1;
            angleDeg = 0;
        }
        const vw = window.innerWidth || document.documentElement.clientWidth || 390;
        const vh = window.innerHeight || document.body.clientHeight || 820;
        const w = container.offsetWidth || img.naturalWidth || 240;
        const h = container.offsetHeight || img.naturalHeight || 320;
        posX = Math.round((vw - w) / 2);
        posY = Math.round((vh - h) / 2);
        applyTransform(false);
        if (!centered) {
            centered = true;
            container.classList.add('mlm-visible');
        }
    };

    img.addEventListener('load', () => centerOnScreen(false));
    if (img.complete && img.naturalWidth > 0) centerOnScreen(false);
    setTimeout(() => {
        if (!centered && container.isConnected) centerOnScreen(false);
    }, 120);

    closeWrapper.addEventListener('pointerdown', (ev) => {
        ev.stopPropagation();
    });
    closeWrapper.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        closeFloatingAvatar();
    });

    container.addEventListener('contextmenu', (ev) => ev.preventDefault());

    // Desktop mouse wheel: zoom normally, Shift/Alt + wheel rotates smoothly
    container.addEventListener('wheel', (ev) => {
        ev.preventDefault();
        if (ev.shiftKey || ev.altKey) {
            angleDeg += ev.deltaY < 0 ? -8 : 8;
        } else {
            scale = ev.deltaY < 0
                ? Math.min(5, scale + 0.14)
                : Math.max(0.25, scale - 0.14);
        }
        applyTransform(false);
    }, { passive: false });

    // Multi-touch pointer engine: 1-finger drag + 2-finger simultaneous pinch-zoom, rotation & pan
    const pointers = new Map();
    let dragStartX = 0;
    let dragStartY = 0;
    let dragMoved = false;
    let pinchStartDist = 0;
    let pinchStartScale = 1;
    let pinchStartAngle = 0;
    let pinchStartRot = 0;
    let pinchStartMidX = 0;
    let pinchStartMidY = 0;
    let pinchStartPosX = 0;
    let pinchStartPosY = 0;

    const getTwoFingerMetrics = () => {
        const [a, b] = Array.from(pointers.values());
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        return {
            dist: Math.hypot(dx, dy),
            angle: Math.atan2(dy, dx) * (180 / Math.PI),
            midX: (a.x + b.x) / 2,
            midY: (a.y + b.y) / 2,
        };
    };

    container.addEventListener('pointerdown', (ev) => {
        if (ev.target?.closest?.('#mlm-close-wrapper')) return;
        ev.stopPropagation();
        try { container.setPointerCapture(ev.pointerId); } catch {}
        pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

        if (pointers.size === 1) {
            dragStartX = ev.clientX - posX;
            dragStartY = ev.clientY - posY;
            dragMoved = false;
        } else if (pointers.size === 2) {
            dragMoved = true;
            const m = getTwoFingerMetrics();
            pinchStartDist = Math.max(1, m.dist);
            pinchStartScale = scale;
            pinchStartAngle = m.angle;
            pinchStartRot = angleDeg;
            pinchStartMidX = m.midX;
            pinchStartMidY = m.midY;
            pinchStartPosX = posX;
            pinchStartPosY = posY;
        }
        container.classList.add('mlm-gesture-active');
    });

    container.addEventListener('pointermove', (ev) => {
        if (!pointers.has(ev.pointerId)) return;
        pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

        if (pointers.size === 2) {
            const m = getTwoFingerMetrics();
            if (pinchStartDist > 0) {
                scale = Math.min(5, Math.max(0.25, pinchStartScale * (m.dist / pinchStartDist)));
            }
            let deltaAngle = m.angle - pinchStartAngle;
            if (deltaAngle > 180) deltaAngle -= 360;
            if (deltaAngle < -180) deltaAngle += 360;
            angleDeg = pinchStartRot + deltaAngle;
            posX = pinchStartPosX + (m.midX - pinchStartMidX);
            posY = pinchStartPosY + (m.midY - pinchStartMidY);
            applyTransform(true);
        } else if (pointers.size === 1) {
            const nextX = ev.clientX - dragStartX;
            const nextY = ev.clientY - dragStartY;
            if (Math.hypot(nextX - posX, nextY - posY) > 4) dragMoved = true;
            posX = nextX;
            posY = nextY;
            applyTransform(true);
        }
    });

    const releasePointer = (ev) => {
        if (!pointers.has(ev.pointerId)) return;
        const wasSingleTap = pointers.size === 1 && !dragMoved;
        pointers.delete(ev.pointerId);
        try { container.releasePointerCapture(ev.pointerId); } catch {}

        if (pointers.size === 1) {
            const [remaining] = Array.from(pointers.values());
            dragStartX = remaining.x - posX;
            dragStartY = remaining.y - posY;
            dragMoved = true;
        } else if (pointers.size === 0) {
            container.classList.remove('mlm-gesture-active');
            if (wasSingleTap) {
                const now = Date.now();
                if (now - lastTapAt < 300 && Math.hypot(ev.clientX - lastTapX, ev.clientY - lastTapY) < 32) {
                    lastTapAt = 0;
                    centerOnScreen(true);
                } else {
                    lastTapAt = now;
                    lastTapX = ev.clientX;
                    lastTapY = ev.clientY;
                }
            }
        }
    };

    container.addEventListener('pointerup', releasePointer);
    container.addEventListener('pointercancel', releasePointer);

    // Optional tap-outside-to-close (no blur/dim backdrop!) + Escape key close
    _outsideBound = (ev) => {
        if (!_closeOutside) return;
        if (ev.target?.closest?.(`#${OVERLAY_ID}`)) return;
        closeFloatingAvatar();
    };
    document.addEventListener('pointerdown', _outsideBound, true);

    _escBound = (ev) => {
        if (ev.key === 'Escape') {
            closeFloatingAvatar();
        }
    };
    document.addEventListener('keydown', _escBound, true);

    log(MODULE, 'Floating avatar opened (borderless + 2-finger rotate)', { highResSrc });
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

export function activateAvatarZoom(touchMode, closeOutside = false) {
    _touchMode = !!touchMode;
    _closeOutside = !!closeOutside;
    const existing = document.getElementById(OVERLAY_ID);
    if (existing) existing.classList.toggle('mlm-touch', _touchMode);
    if (_active) return;
    _active = true;
    $(document).off(CLICK_NS).on(CLICK_NS, '#chat img', onAvatarClick);
    log(MODULE, 'Activated', { touchMode: _touchMode, closeOutside: _closeOutside });
}

export function deactivateAvatarZoom() {
    if (!_active && !document.getElementById(OVERLAY_ID)) return;
    _active = false;
    $(document).off(CLICK_NS);
    closeFloatingAvatar();
    log(MODULE, 'Deactivated');
}
