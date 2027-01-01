(function () {
    var MIN_SCALE = 1;
    var MAX_SCALE = 4;
    var ZOOM_STEP = 0.5;
    var CLOSE_DELAY_MS = 160;
    var SWIPE_MIN_X = 50;
    var DRAG_CLICK_THRESHOLD = 5;

    var rawImages = document.querySelectorAll('.bw-cover-image img, .bw-prose img');
    var images = [];
    for (var i = 0; i < rawImages.length; i++) {
        var candidate = rawImages[i];
        if (!candidate.getAttribute('src')) continue;
        if (candidate.closest('a')) continue;
        if (candidate.closest('.bw-wechat-card')) continue;
        if (candidate.hasAttribute('data-no-lightbox') || candidate.closest('[data-no-lightbox]')) continue;
        if (candidate.classList.contains('no-lightbox')) continue;
        images.push(candidate);
    }

    if (!images.length) return;

    var reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function getCaption(img) {
        var figure = img.closest('figure');
        if (figure) {
            var figcaption = figure.querySelector('figcaption');
            if (figcaption) {
                var text = figcaption.textContent.trim();
                if (text) return text;
            }
        }
        return (img.getAttribute('alt') || '').trim();
    }

    var overlay = null;
    var stageEl = null;
    var imgEl = null;
    var counterEl = null;
    var zoomOutBtn = null;
    var zoomResetBtn = null;
    var zoomInBtn = null;
    var closeBtn = null;
    var prevBtn = null;
    var nextBtn = null;
    var captionEl = null;
    var captionTextEl = null;

    var currentIndex = -1;
    var scale = 1;
    var tx = 0;
    var ty = 0;
    var isOpen = false;
    var lastFocused = null;
    var closeTimer = null;
    var switchFrame = null;

    var activePointers = new Map();
    var dragState = null;
    var pinchState = null;
    var movedDuringGesture = false;
    var suppressBackdropClick = false;
    var suppressTimer = null;

    function setSuppressBackdropClick() {
        suppressBackdropClick = true;
        if (suppressTimer) clearTimeout(suppressTimer);
        suppressTimer = setTimeout(function () {
            suppressBackdropClick = false;
            suppressTimer = null;
        }, 120);
    }

    function createButton(className, text, ariaLabel, title) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = className;
        btn.textContent = text;
        btn.setAttribute('aria-label', ariaLabel);
        if (title) btn.setAttribute('title', title);
        return btn;
    }

    function buildLightbox() {
        if (overlay) return;

        overlay = document.createElement('div');
        overlay.className = 'bw-lightbox';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-label', '图片预览');
        overlay.hidden = true;

        var toolbar = document.createElement('div');
        toolbar.className = 'bw-lightbox-toolbar';

        counterEl = document.createElement('span');
        counterEl.className = 'bw-lightbox-counter';
        counterEl.setAttribute('aria-live', 'polite');

        var actions = document.createElement('div');
        actions.className = 'bw-lightbox-actions';

        zoomOutBtn = createButton('bw-lightbox-btn', '−', '缩小图片', '缩小 (-)');
        zoomResetBtn = createButton('bw-lightbox-btn bw-lightbox-zoom-label', '100%', '重置缩放', '重置缩放 (0)');
        zoomInBtn = createButton('bw-lightbox-btn', '+', '放大图片', '放大 (+)');
        closeBtn = createButton('bw-lightbox-btn', '×', '关闭预览', '关闭 (Esc)');

        actions.appendChild(zoomOutBtn);
        actions.appendChild(zoomResetBtn);
        actions.appendChild(zoomInBtn);
        actions.appendChild(closeBtn);

        toolbar.appendChild(counterEl);
        toolbar.appendChild(actions);

        prevBtn = createButton('bw-lightbox-nav bw-lightbox-prev', '←', '上一张图片', '上一张 (←)');
        nextBtn = createButton('bw-lightbox-nav bw-lightbox-next', '→', '下一张图片', '下一张 (→)');

        stageEl = document.createElement('div');
        stageEl.className = 'bw-lightbox-stage';

        imgEl = document.createElement('img');
        imgEl.className = 'bw-lightbox-img';
        imgEl.draggable = false;
        imgEl.alt = '';
        stageEl.appendChild(imgEl);

        captionEl = document.createElement('div');
        captionEl.className = 'bw-lightbox-caption';
        captionTextEl = document.createElement('span');
        captionTextEl.className = 'bw-lightbox-caption-text';
        captionEl.appendChild(captionTextEl);

        overlay.appendChild(toolbar);
        overlay.appendChild(prevBtn);
        overlay.appendChild(stageEl);
        overlay.appendChild(nextBtn);
        overlay.appendChild(captionEl);

        document.body.appendChild(overlay);

        closeBtn.addEventListener('click', closeLightbox);
        zoomOutBtn.addEventListener('click', function () {
            setZoom(scale - ZOOM_STEP);
        });
        zoomInBtn.addEventListener('click', function () {
            setZoom(scale + ZOOM_STEP);
        });
        zoomResetBtn.addEventListener('click', resetZoom);
        prevBtn.addEventListener('click', function () {
            if (images.length > 1) showImage(currentIndex - 1);
        });
        nextBtn.addEventListener('click', function () {
            if (images.length > 1) showImage(currentIndex + 1);
        });

        overlay.addEventListener('click', function (e) {
            if (suppressBackdropClick) return;
            if (e.target === overlay || e.target === stageEl) {
                closeLightbox();
            }
        });

        imgEl.addEventListener('click', function (e) {
            e.stopPropagation();
            if (movedDuringGesture) {
                movedDuringGesture = false;
                return;
            }
            if (scale > 1.001) {
                resetZoom();
            } else {
                zoomToPoint(2, e.clientX, e.clientY);
            }
        });

        imgEl.addEventListener('load', function () {
            if (!isOpen) return;
            clampTransform();
            applyTransform();
        });

        overlay.addEventListener('wheel', function (e) {
            if (!isOpen) return;
            e.preventDefault();
            var factor = Math.exp(-e.deltaY * 0.002);
            zoomToPoint(scale * factor, e.clientX, e.clientY);
        }, { passive: false });

        stageEl.addEventListener('pointerdown', onPointerDown);
        stageEl.addEventListener('pointermove', onPointerMove);
        stageEl.addEventListener('pointerup', onPointerUp);
        stageEl.addEventListener('pointercancel', onPointerUp);
    }

    function clamp(val, min, max) {
        return Math.min(max, Math.max(min, val));
    }

    function clampTransform() {
        scale = clamp(scale, MIN_SCALE, MAX_SCALE);
        if (scale <= 1.001) {
            scale = 1;
            tx = 0;
            ty = 0;
            return;
        }
        var maxX = Math.max(0, (imgEl.offsetWidth * scale - stageEl.clientWidth) / 2);
        var maxY = Math.max(0, (imgEl.offsetHeight * scale - stageEl.clientHeight) / 2);
        tx = clamp(tx, -maxX, maxX);
        ty = clamp(ty, -maxY, maxY);
    }

    function applyTransform() {
        if (!imgEl || !overlay) return;
        imgEl.style.transform = 'translate3d(' + tx + 'px, ' + ty + 'px, 0) scale(' + scale + ')';
        var isZoomed = scale > 1.001;
        overlay.classList.toggle('is-zoomed', isZoomed);
        zoomResetBtn.textContent = Math.round(scale * 100) + '%';
        zoomOutBtn.disabled = scale <= MIN_SCALE + 0.001;
        zoomInBtn.disabled = scale >= MAX_SCALE - 0.001;
    }

    function zoomToPoint(nextScale, clientX, clientY) {
        var targetScale = clamp(nextScale, MIN_SCALE, MAX_SCALE);
        if (Math.abs(targetScale - scale) < 0.001) return;

        if (targetScale <= 1.001) {
            scale = 1;
            tx = 0;
            ty = 0;
            applyTransform();
            return;
        }

        var rect = stageEl.getBoundingClientRect();
        var cx = clientX - (rect.left + rect.width / 2);
        var cy = clientY - (rect.top + rect.height / 2);
        var ratio = targetScale / scale;
        tx = cx - (cx - tx) * ratio;
        ty = cy - (cy - ty) * ratio;
        scale = targetScale;
        clampTransform();
        applyTransform();
    }

    function setZoom(nextScale) {
        var targetScale = clamp(nextScale, MIN_SCALE, MAX_SCALE);
        if (targetScale <= 1.001) {
            resetZoom();
            return;
        }
        var ratio = targetScale / scale;
        tx *= ratio;
        ty *= ratio;
        scale = targetScale;
        clampTransform();
        applyTransform();
    }

    function resetZoom() {
        scale = 1;
        tx = 0;
        ty = 0;
        applyTransform();
    }

    function getPointerDistance(p1, p2) {
        var dx = p1.x - p2.x;
        var dy = p1.y - p2.y;
        return Math.sqrt(dx * dx + dy * dy);
    }

    function getPointerMidpoint(p1, p2) {
        return {
            x: (p1.x + p2.x) / 2,
            y: (p1.y + p2.y) / 2
        };
    }

    function onPointerDown(e) {
        if (!isOpen) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;

        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (activePointers.size === 1) {
            movedDuringGesture = false;
            pinchState = null;
            dragState = {
                pointerId: e.pointerId,
                pointerType: e.pointerType,
                startX: e.clientX,
                startY: e.clientY,
                startTx: tx,
                startTy: ty,
                startedOnImage: e.target === imgEl,
                didPan: false
            };
        } else if (activePointers.size === 2) {
            var pts = Array.from(activePointers.values());
            var dist = getPointerDistance(pts[0], pts[1]);
            if (dist > 0) {
                if (stageEl.setPointerCapture) {
                    activePointers.forEach(function (_, id) {
                        try {
                            stageEl.setPointerCapture(id);
                        } catch (err) {}
                    });
                }
                dragState = null;
                movedDuringGesture = true;
                overlay.classList.add('is-dragging');
                pinchState = {
                    startDist: dist,
                    startScale: scale,
                    startTx: tx,
                    startTy: ty,
                    startMid: getPointerMidpoint(pts[0], pts[1])
                };
            }
        }
    }

    function onPointerMove(e) {
        if (!isOpen || !activePointers.has(e.pointerId)) return;
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (activePointers.size === 2 && pinchState) {
            var pts = Array.from(activePointers.values());
            var dist = getPointerDistance(pts[0], pts[1]);
            if (dist <= 0) return;
            var mid = getPointerMidpoint(pts[0], pts[1]);
            var rect = stageEl.getBoundingClientRect();
            var nextScale = clamp(pinchState.startScale * (dist / pinchState.startDist), MIN_SCALE, MAX_SCALE);
            var ratio = nextScale / pinchState.startScale;
            var startCx = pinchState.startMid.x - (rect.left + rect.width / 2);
            var startCy = pinchState.startMid.y - (rect.top + rect.height / 2);
            var currCx = mid.x - (rect.left + rect.width / 2);
            var currCy = mid.y - (rect.top + rect.height / 2);

            scale = nextScale;
            tx = currCx - (startCx - pinchState.startTx) * ratio;
            ty = currCy - (startCy - pinchState.startTy) * ratio;
            clampTransform();
            applyTransform();
            return;
        }

        if (dragState && dragState.pointerId === e.pointerId) {
            var dx = e.clientX - dragState.startX;
            var dy = e.clientY - dragState.startY;
            var distMoved = Math.sqrt(dx * dx + dy * dy);
            if (distMoved > DRAG_CLICK_THRESHOLD) {
                movedDuringGesture = true;
            }
            if (scale > 1.001) {
                if (!dragState.didPan && distMoved > DRAG_CLICK_THRESHOLD) {
                    dragState.didPan = true;
                    overlay.classList.add('is-dragging');
                    if (stageEl.setPointerCapture) {
                        try {
                            stageEl.setPointerCapture(e.pointerId);
                        } catch (err) {}
                    }
                }
                if (dragState.didPan) {
                    tx = dragState.startTx + dx;
                    ty = dragState.startTy + dy;
                    clampTransform();
                    applyTransform();
                }
            }
        }
    }

    function onPointerUp(e) {
        if (!activePointers.has(e.pointerId)) return;
        activePointers.delete(e.pointerId);

        if (stageEl.releasePointerCapture) {
            try {
                stageEl.releasePointerCapture(e.pointerId);
            } catch (err) {}
        }

        if (pinchState && activePointers.size < 2) {
            pinchState = null;
            overlay.classList.remove('is-dragging');
            setSuppressBackdropClick();
            if (activePointers.size === 1) {
                var remaining = activePointers.entries().next().value;
                dragState = {
                    pointerId: remaining[0],
                    pointerType: e.pointerType,
                    startX: remaining[1].x,
                    startY: remaining[1].y,
                    startTx: tx,
                    startTy: ty,
                    startedOnImage: true,
                    didPan: true
                };
            }
            return;
        }

        if (dragState && dragState.pointerId === e.pointerId) {
            var dx = e.clientX - dragState.startX;
            var dy = e.clientY - dragState.startY;
            var wasPan = dragState.didPan;
            var wasTouchSwipe = dragState.pointerType !== 'mouse' &&
                scale <= 1.001 &&
                images.length > 1 &&
                Math.abs(dx) > SWIPE_MIN_X &&
                Math.abs(dx) > Math.abs(dy) * 1.5;

            dragState = null;
            overlay.classList.remove('is-dragging');

            if (wasPan) {
                setSuppressBackdropClick();
            } else if (wasTouchSwipe) {
                setSuppressBackdropClick();
                movedDuringGesture = false;
                if (dx < 0) {
                    showImage(currentIndex + 1);
                } else {
                    showImage(currentIndex - 1);
                }
            }
        }
    }

    function showImage(index) {
        var total = images.length;
        currentIndex = ((index % total) + total) % total;
        var srcImg = images[currentIndex];

        overlay.classList.add('is-switching');
        scale = 1;
        tx = 0;
        ty = 0;
        applyTransform();

        imgEl.src = srcImg.currentSrc || srcImg.src;
        imgEl.alt = srcImg.getAttribute('alt') || '';

        var caption = getCaption(srcImg);
        if (caption) {
            captionTextEl.textContent = caption;
            captionEl.hidden = false;
        } else {
            captionTextEl.textContent = '';
            captionEl.hidden = true;
        }

        var hasMultiple = total > 1;
        counterEl.hidden = !hasMultiple;
        prevBtn.hidden = !hasMultiple;
        nextBtn.hidden = !hasMultiple;
        if (hasMultiple) {
            counterEl.textContent = (currentIndex + 1) + ' / ' + total;
        }

        if (switchFrame) cancelAnimationFrame(switchFrame);
        switchFrame = requestAnimationFrame(function () {
            if (overlay) overlay.classList.remove('is-switching');
            switchFrame = null;
        });
    }

    function getFocusableElements() {
        var nodes = overlay.querySelectorAll('button');
        var list = [];
        for (var j = 0; j < nodes.length; j++) {
            var el = nodes[j];
            if (!el.hidden && !el.disabled && el.offsetParent !== null) {
                list.push(el);
            }
        }
        return list;
    }

    function onKeyDown(e) {
        if (!isOpen) return;
        if (e.key === 'Escape') {
            e.preventDefault();
            closeLightbox();
        } else if (e.key === 'ArrowLeft') {
            if (images.length > 1) {
                e.preventDefault();
                showImage(currentIndex - 1);
            }
        } else if (e.key === 'ArrowRight') {
            if (images.length > 1) {
                e.preventDefault();
                showImage(currentIndex + 1);
            }
        } else if (e.key === '+' || e.key === '=') {
            e.preventDefault();
            setZoom(scale + ZOOM_STEP);
        } else if (e.key === '-' || e.key === '_') {
            e.preventDefault();
            setZoom(scale - ZOOM_STEP);
        } else if (e.key === '0') {
            e.preventDefault();
            resetZoom();
        } else if (e.key === 'Tab') {
            var focusables = getFocusableElements();
            if (!focusables.length) return;
            var first = focusables[0];
            var last = focusables[focusables.length - 1];
            if (e.shiftKey) {
                if (document.activeElement === first || !overlay.contains(document.activeElement)) {
                    e.preventDefault();
                    last.focus();
                }
            } else {
                if (document.activeElement === last || !overlay.contains(document.activeElement)) {
                    e.preventDefault();
                    first.focus();
                }
            }
        }
    }

    function onResize() {
        if (!isOpen) return;
        clampTransform();
        applyTransform();
    }

    function openLightbox(index) {
        buildLightbox();
        if (closeTimer) {
            clearTimeout(closeTimer);
            closeTimer = null;
        }
        lastFocused = document.activeElement;
        isOpen = true;
        activePointers.clear();
        dragState = null;
        pinchState = null;
        movedDuringGesture = false;

        document.documentElement.classList.add('bw-lightbox-open');
        overlay.hidden = false;
        showImage(index);

        document.addEventListener('keydown', onKeyDown);
        window.addEventListener('resize', onResize);

        if (reducedMotion) {
            overlay.classList.add('is-open');
        } else {
            requestAnimationFrame(function () {
                if (isOpen && overlay) {
                    overlay.classList.add('is-open');
                }
            });
        }

        closeBtn.focus();
    }

    function closeLightbox() {
        if (!isOpen || !overlay) return;
        isOpen = false;
        activePointers.clear();
        dragState = null;
        pinchState = null;
        overlay.classList.remove('is-open', 'is-dragging');
        document.documentElement.classList.remove('bw-lightbox-open');
        document.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('resize', onResize);

        var finishClose = function () {
            if (!isOpen && overlay) {
                overlay.hidden = true;
            }
            closeTimer = null;
        };

        if (reducedMotion) {
            finishClose();
        } else {
            closeTimer = setTimeout(finishClose, CLOSE_DELAY_MS);
        }

        if (lastFocused && document.contains(lastFocused) && typeof lastFocused.focus === 'function') {
            lastFocused.focus();
        }
        lastFocused = null;
    }

    images.forEach(function (img, idx) {
        var caption = getCaption(img);
        img.classList.add('bw-lightbox-trigger');
        img.setAttribute('tabindex', '0');
        img.setAttribute('role', 'button');
        img.setAttribute('aria-label', caption ? '放大查看图片：' + caption : '放大查看图片');

        img.addEventListener('click', function (e) {
            e.preventDefault();
            openLightbox(idx);
        });

        img.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openLightbox(idx);
            }
        });
    });
})();
