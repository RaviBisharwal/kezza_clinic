/**
 * Kezza Clinic — Home Page Upgrade
 * Progressive enhancements layered on top of the existing scripts. Every block
 * bails out quietly if its markup is absent, so this file is safe to include on
 * any page. Count-up stats and the before/after drag live in pro-animations.js;
 * this file only ADDS keyboard access and ARIA to that slider.
 */
(function () {
    'use strict';

    /* ── 1. Services: reveal the remaining treatments (phones only) ────── */
    function initServicesReveal() {
        var viewer = document.getElementById('servicesViewer');
        var btn = document.getElementById('servicesMoreBtn');
        if (!viewer || !btn) return;

        btn.addEventListener('click', function () {
            var collapsed = viewer.classList.toggle('kz-svc-collapsed');
            btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
            btn.innerHTML = (collapsed ? 'View All Treatments' : 'Show Fewer Treatments') +
                ' <i class="fas fa-arrow-down" aria-hidden="true"></i>';
        });

        // Switching category tabs re-collapses so the button stays truthful
        document.querySelectorAll('.viewer-tabs-nav [data-category], .service-category-card').forEach(function (t) {
            t.addEventListener('click', function () {
                viewer.classList.add('kz-svc-collapsed');
                btn.setAttribute('aria-expanded', 'false');
                btn.innerHTML = 'View All Treatments <i class="fas fa-arrow-down" aria-hidden="true"></i>';
            });
        });
    }

    /* ── 1b. Verticals Carousel: horizontal scroll tracks, arrows, drag, and sticky nav ── */
    function initVerticalsCarousel() {
        var tracks = document.querySelectorAll('.kz-cards-scroll-track');
        if (!tracks.length) return;

        tracks.forEach(function (track) {
            var container = track.closest('.kz-cards-scroll-container') || track.parentElement;
            var verticalBlock = track.closest('.kz-vertical-block');
            var prevBtn = verticalBlock ? verticalBlock.querySelector('.kz-scroll-prev') : null;
            var nextBtn = verticalBlock ? verticalBlock.querySelector('.kz-scroll-next') : null;
            var progressBar = container ? container.querySelector('.kz-scroll-progress-fill') : null;

            function getScrollAmount() {
                var firstCard = track.querySelector('.treatment-item-card');
                return firstCard ? (firstCard.offsetWidth + 22) : 340;
            }

            function updateControls() {
                var maxScroll = track.scrollWidth - track.clientWidth;
                if (prevBtn) {
                    var atStart = track.scrollLeft <= 5;
                    prevBtn.disabled = atStart;
                    prevBtn.style.opacity = atStart ? '0.35' : '1';
                    prevBtn.style.pointerEvents = atStart ? 'none' : 'auto';
                }
                if (nextBtn) {
                    var atEnd = track.scrollLeft >= maxScroll - 5;
                    nextBtn.disabled = atEnd;
                    nextBtn.style.opacity = atEnd ? '0.35' : '1';
                    nextBtn.style.pointerEvents = atEnd ? 'none' : 'auto';
                }
                if (progressBar && maxScroll > 0) {
                    var pct = Math.min(100, Math.max(16, (track.scrollLeft / maxScroll) * 100));
                    progressBar.style.width = pct + '%';
                }
            }

            if (prevBtn) {
                prevBtn.addEventListener('click', function () {
                    track.scrollBy({ left: -getScrollAmount(), behavior: 'smooth' });
                });
            }
            if (nextBtn) {
                nextBtn.addEventListener('click', function () {
                    track.scrollBy({ left: getScrollAmount(), behavior: 'smooth' });
                });
            }

            track.addEventListener('scroll', function () {
                requestAnimationFrame(updateControls);
            }, { passive: true });

            // Mouse Drag to Scroll
            var isDown = false;
            var startX = 0;
            var scrollLeftStart = 0;

            track.addEventListener('mousedown', function (e) {
                if (e.target.closest('a, button')) return;
                isDown = true;
                track.classList.add('is-dragging');
                startX = e.pageX - track.offsetLeft;
                scrollLeftStart = track.scrollLeft;
            });
            window.addEventListener('mouseup', function () {
                if (isDown) {
                    isDown = false;
                    track.classList.remove('is-dragging');
                }
            });
            track.addEventListener('mousemove', function (e) {
                if (!isDown) return;
                e.preventDefault();
                var x = e.pageX - track.offsetLeft;
                var walk = (x - startX) * 1.4;
                track.scrollLeft = scrollLeftStart - walk;
            });

            updateControls();
        });

        // Tab switching: Show ONLY the selected vertical
        var navBtns = document.querySelectorAll('.kz-vnav-btn[data-tab]');
        var verticalBlocks = document.querySelectorAll('.kz-vertical-block[data-vertical]');

        function switchVerticalTab(tabName) {
            navBtns.forEach(function (btn) {
                var isActive = btn.getAttribute('data-tab') === tabName;
                btn.classList.toggle('active', isActive);
                btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
            });

            verticalBlocks.forEach(function (block) {
                var isActive = block.getAttribute('data-vertical') === tabName;
                block.classList.toggle('active', isActive);
                var cards = block.querySelectorAll('.treatment-item-card');
                if (isActive) {
                    cards.forEach(function (card, idx) {
                        card.style.setProperty('--kz-i', String(Math.min(idx, 4)));
                        card.classList.add('kz-cascade-in');
                    });
                    var track = block.querySelector('.kz-cards-scroll-track');
                    if (track) {
                        setTimeout(function () {
                            track.dispatchEvent(new Event('scroll'));
                        }, 50);
                    }
                } else {
                    cards.forEach(function (card) {
                        card.classList.remove('kz-cascade-in');
                    });
                }
            });
        }

        navBtns.forEach(function (btn) {
            btn.addEventListener('click', function (e) {
                e.preventDefault();
                var tab = btn.getAttribute('data-tab');
                if (tab) {
                    switchVerticalTab(tab);
                }
            });
        });
    }

    /* ── 2. Before/After slider: keyboard + ARIA ───────────────────────────
       pro-animations.js already handles mouse and touch. This adds the
       accessible half without touching that logic.                          */
    function initComparisonA11y() {
        var container = document.querySelector('.ba-slider-container');
        if (!container) return;

        var beforeWrap = container.querySelector('.ba-img-before-wrap');
        var divider = container.querySelector('.ba-divider');
        var handle = container.querySelector('.ba-handle');
        if (!beforeWrap || !divider || !handle) return;

        handle.setAttribute('role', 'slider');
        handle.setAttribute('tabindex', '0');
        handle.setAttribute('aria-label', 'Before and after comparison. Use the left and right arrow keys to reveal more of each image.');
        handle.setAttribute('aria-valuemin', '5');
        handle.setAttribute('aria-valuemax', '95');
        handle.setAttribute('aria-valuenow', '50');
        handle.setAttribute('aria-orientation', 'horizontal');

        function currentPct() {
            var v = parseFloat(beforeWrap.style.width);
            return isNaN(v) ? 50 : v;
        }

        function setPct(pct) {
            pct = Math.max(5, Math.min(95, pct));
            beforeWrap.style.width = pct + '%';
            divider.style.left = pct + '%';
            handle.setAttribute('aria-valuenow', String(Math.round(pct)));
        }

        handle.addEventListener('keydown', function (e) {
            var step = e.shiftKey ? 10 : 2;
            var pct = currentPct();

            switch (e.key) {
                case 'ArrowLeft':
                case 'ArrowDown':  setPct(pct - step); break;
                case 'ArrowRight':
                case 'ArrowUp':    setPct(pct + step); break;
                case 'Home':       setPct(5);  break;
                case 'End':        setPct(95); break;
                case 'PageDown':   setPct(pct - 10); break;
                case 'PageUp':     setPct(pct + 10); break;
                default: return;
            }
            e.preventDefault();
        });
    }

    /* ── 3. FAQ accordion ──────────────────────────────────────────────── */
    function initFaq() {
        var items = document.querySelectorAll('.kz-faq-item');
        if (!items.length) return;

        items.forEach(function (item) {
            var btn = item.querySelector('.kz-faq-q');
            var panel = item.querySelector('.kz-faq-a');
            if (!btn || !panel) return;

            btn.addEventListener('click', function () {
                var isOpen = item.classList.contains('is-open');

                // Single-open accordion
                items.forEach(function (other) {
                    other.classList.remove('is-open');
                    var ob = other.querySelector('.kz-faq-q');
                    if (ob) ob.setAttribute('aria-expanded', 'false');
                });

                if (!isOpen) {
                    item.classList.add('is-open');
                    btn.setAttribute('aria-expanded', 'true');
                }
            });
        });
    }

    /* ── 4. Auto-dismiss the chat teaser so it stops covering content ──── */
    function initTeaserAutoDismiss() {
        var tries = 0;
        var timer = setInterval(function () {
            tries++;
            var tip = document.querySelector('.kezza-chat-tooltip');
            if (tip) {
                clearInterval(timer);
                setTimeout(function () {
                    tip.style.transition = 'opacity .4s ease, transform .4s ease';
                    tip.style.opacity = '0';
                    tip.style.transform = 'translateY(8px)';
                    setTimeout(function () {
                        if (tip.parentNode) tip.style.display = 'none';
                    }, 420);
                }, 7000);
            }
            if (tries > 40) clearInterval(timer);
        }, 500);
    }

    /* ── 5. Branch clinic locations filter tabs ──────────────────────── */
    function initBranchFilters() {
        var filterBtns = document.querySelectorAll('.kz-visit-pill-btn');
        var branches = document.querySelectorAll('.kz-branch-grid .kz-branch');
        if (!filterBtns.length || !branches.length) return;
        var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        filterBtns.forEach(function (btn) {
            btn.addEventListener('click', function () {
                var city = this.getAttribute('data-city') || 'all';

                filterBtns.forEach(function (b) { b.classList.remove('active'); });
                this.classList.add('active');

                var visibleIdx = 0;
                branches.forEach(function (branch) {
                    var branchCity = branch.getAttribute('data-city');
                    branch.classList.remove('kz-cascade-in');
                    if (city === 'all' || branchCity === city) {
                        branch.style.display = 'flex';
                        branch.classList.add('is-revealed');
                        if (!reduced) {
                            branch.style.setProperty('--kz-i', String(visibleIdx));
                            void branch.offsetWidth;
                            branch.classList.add('kz-cascade-in');
                        }
                        visibleIdx++;
                    } else {
                        branch.style.display = 'none';
                    }
                });
            });
        });
    }

    /* ── 6. Modern Editorial Motion Architecture ─────────────────────────── */
    var routeCleanups = [];
    function registerCleanup(fn) {
        routeCleanups.push(fn);
    }

    function prefersReducedMotion() {
        return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }

    /* 6a. Scroll-linked Hero Depth Parallax (Desktop only) */
    function initHeroParallax() {
        if (prefersReducedMotion()) return;
        var desktopMq = window.matchMedia && window.matchMedia('(min-width: 993px)');
        if (!desktopMq || !desktopMq.matches) return;

        var stage = document.querySelector('.hero-stage');
        if (!stage) return;

        var stageHeight = stage.offsetHeight || 640;
        var inView = true;
        var rafId = 0;

        function updateDepth() {
            rafId = 0;
            if (!inView) return;
            var y = window.pageYOffset || document.documentElement.scrollTop || 0;
            var p = Math.min(1, Math.max(0, y / Math.max(stageHeight * 0.9, 1)));
            stage.style.setProperty('--kz-hero-p', p.toFixed(4));
        }

        function onScroll() {
            if (!inView || rafId) return;
            rafId = requestAnimationFrame(updateDepth);
        }

        function onResize() {
            stageHeight = stage.offsetHeight || 640;
            if (!rafId) rafId = requestAnimationFrame(updateDepth);
        }

        var io = null;
        if ('IntersectionObserver' in window) {
            io = new IntersectionObserver(function (entries) {
                inView = entries[0].isIntersecting;
                if (inView) onScroll();
            }, { rootMargin: '100px 0px' });
            io.observe(stage);
        }

        window.addEventListener('scroll', onScroll, { passive: true });
        window.addEventListener('resize', onResize, { passive: true });
        updateDepth();

        registerCleanup(function () {
            if (io) io.disconnect();
            if (rafId) cancelAnimationFrame(rafId);
            window.removeEventListener('scroll', onScroll);
            window.removeEventListener('resize', onResize);
        });
    }

    /* 6b. Fluid Gliding Pill Indicator for Tab & Filter Bars */
    function initSlidingTabs() {
        var configs = [
            { container: '.kz-verticals-nav-inner', active: '.kz-vnav-btn.active' },
            { container: '.testi-clinic-tabs', active: '.testi-clinic-tab.active' },
            { container: '.kz-visit-filters', active: '.kz-visit-pill-btn.active' }
        ];

        configs.forEach(function (cfg) {
            var container = document.querySelector(cfg.container);
            if (!container || container.dataset.gliderInit === 'true') return;
            container.dataset.gliderInit = 'true';

            var glider = container.querySelector('.kz-tab-glider');
            if (!glider) {
                glider = document.createElement('span');
                glider.className = 'kz-tab-glider is-instant';
                glider.setAttribute('aria-hidden', 'true');
                container.insertBefore(glider, container.firstChild);
            }
            container.classList.add('has-glider');

            function syncGlider(instant) {
                var activeBtn = container.querySelector(cfg.active);
                if (!activeBtn || activeBtn.offsetWidth === 0) {
                    glider.style.opacity = '0';
                    return;
                }
                if (instant) glider.classList.add('is-instant');
                glider.style.width = activeBtn.offsetWidth + 'px';
                glider.style.height = activeBtn.offsetHeight + 'px';
                glider.style.transform = 'translate3d(' + activeBtn.offsetLeft + 'px, ' + activeBtn.offsetTop + 'px, 0)';
                glider.style.opacity = '1';
                if (instant) {
                    requestAnimationFrame(function () {
                        glider.classList.remove('is-instant');
                    });
                }
            }

            syncGlider(true);

            function onClick() {
                requestAnimationFrame(function () {
                    syncGlider(false);
                });
            }
            container.addEventListener('click', onClick);

            var ro = null;
            if ('ResizeObserver' in window) {
                ro = new ResizeObserver(function () { syncGlider(true); });
                ro.observe(container);
            }

            if (document.fonts && document.fonts.ready) {
                document.fonts.ready.then(function () { syncGlider(true); });
            }

            registerCleanup(function () {
                container.removeEventListener('click', onClick);
                if (ro) ro.disconnect();
            });
        });
    }

    /* 6c. Editorial Scroll Reveals for Section Headings not handled by pro-animations.js */
    function initEditorialReveals() {
        if (prefersReducedMotion() || !('IntersectionObserver' in window)) return;
        document.documentElement.classList.add('kz-motion-ready');

        var targets = [];
        var branchHeader = document.querySelector('.kz-branches-header');
        if (branchHeader) targets.push({ el: branchHeader, delay: 0 });

        var faqTitle = document.querySelector('.kz-faq-title');
        if (faqTitle) targets.push({ el: faqTitle, delay: 0 });

        if (!targets.length) return;

        var io = new IntersectionObserver(function (entries, observer) {
            entries.forEach(function (entry) {
                if (!entry.isIntersecting) return;
                var el = entry.target;
                el.classList.add('kz-in');
                observer.unobserve(el);
                setTimeout(function () {
                    el.style.removeProperty('--kz-delay');
                }, 850);
            });
        }, { threshold: 0.06, rootMargin: '120px 0px 40px 0px' });

        targets.forEach(function (item) {
            var el = item.el;
            if (el.classList.contains('kz-in')) return;
            el.classList.add('kz-reveal-up');
            if (item.delay > 0) {
                el.style.setProperty('--kz-delay', item.delay.toFixed(3) + 's');
            }
            var rect = el.getBoundingClientRect();
            if (rect.top < window.innerHeight + 60) {
                el.classList.add('kz-in');
                el.style.removeProperty('--kz-delay');
            } else {
                io.observe(el);
            }
        });

        registerCleanup(function () { io.disconnect(); });
    }

    /* 6d. Desktop Cursor-Follow Specular Sheen on Feature & Stat Cards */
    function initCursorSheen() {
        if (prefersReducedMotion()) return;
        var pointerMq = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)');
        if (!pointerMq || !pointerMq.matches) return;

        var grids = document.querySelectorAll('.features-grid-pro, .stats-grid-pro');
        grids.forEach(function (grid) {
            var activeCard = null;
            var latestX = 0;
            var latestY = 0;
            var rafId = 0;

            function paint() {
                rafId = 0;
                if (!activeCard) return;
                var rect = activeCard.getBoundingClientRect();
                activeCard.style.setProperty('--kz-mx', (latestX - rect.left).toFixed(1) + 'px');
                activeCard.style.setProperty('--kz-my', (latestY - rect.top).toFixed(1) + 'px');
            }

            function onMove(e) {
                if (document.body && document.body.classList.contains('is-scrolling')) return;
                var card = e.target.closest('.feature-card-pro, .stat-box-pro');
                if (!card) return;
                activeCard = card;
                latestX = e.clientX;
                latestY = e.clientY;
                if (!rafId) rafId = requestAnimationFrame(paint);
            }

            function onLeave() {
                activeCard = null;
                if (rafId) {
                    cancelAnimationFrame(rafId);
                    rafId = 0;
                }
            }

            grid.addEventListener('pointermove', onMove, { passive: true });
            grid.addEventListener('pointerleave', onLeave, { passive: true });

            registerCleanup(function () {
                if (rafId) cancelAnimationFrame(rafId);
                grid.removeEventListener('pointermove', onMove);
                grid.removeEventListener('pointerleave', onLeave);
            });
        });
    }

    /* 6e. One-Time Architectural Before/After Reveal Sweep */
    function initComparisonPeek() {
        if (prefersReducedMotion() || !('IntersectionObserver' in window)) return;
        var container = document.getElementById('hairComparisonSlider');
        if (!container || container.dataset.peekDone === 'true') return;

        var beforeWrap = container.querySelector('.ba-img-before-wrap');
        var beforeImg = beforeWrap ? beforeWrap.querySelector('img') : null;
        var divider = container.querySelector('.ba-divider');
        var handle = container.querySelector('.ba-handle');
        if (!beforeWrap || !divider) return;

        var cancelled = false;
        var rafId = 0;

        function cancelPeek() {
            cancelled = true;
            if (rafId) cancelAnimationFrame(rafId);
            beforeWrap.style.transition = '';
        }

        container.addEventListener('pointerdown', cancelPeek, { once: true, passive: true });
        container.addEventListener('touchstart', cancelPeek, { once: true, passive: true });
        if (handle) handle.addEventListener('keydown', cancelPeek, { once: true });

        var io = new IntersectionObserver(function (entries) {
            if (!entries[0].isIntersecting || cancelled) return;
            io.disconnect();
            container.dataset.peekDone = 'true';

            setTimeout(function () {
                if (cancelled) return;
                if (beforeImg && container.offsetWidth > 0 && container.offsetHeight > 0) {
                    beforeImg.style.width = Math.round(container.offsetWidth) + 'px';
                    beforeImg.style.height = Math.round(container.offsetHeight) + 'px';
                }
                beforeWrap.style.transition = 'none';
                var start = performance.now();
                var duration = 1450;

                function step(now) {
                    if (cancelled) return;
                    var t = Math.min(1, (now - start) / duration);
                    // Smooth single-period sine sweep: 50 -> 34 -> 66 -> 50
                    var envelope = Math.sin(Math.PI * t);
                    var offset = Math.sin(Math.PI * 2 * t) * 16 * envelope;
                    var pct = 50 - offset;

                    beforeWrap.style.width = pct.toFixed(2) + '%';
                    divider.style.left = pct.toFixed(2) + '%';
                    if (handle) handle.setAttribute('aria-valuenow', String(Math.round(pct)));

                    if (t < 1) {
                        rafId = requestAnimationFrame(step);
                    } else {
                        beforeWrap.style.width = '50%';
                        divider.style.left = '50%';
                        beforeWrap.style.transition = '';
                        if (handle) handle.setAttribute('aria-valuenow', '50');
                    }
                }
                rafId = requestAnimationFrame(step);
            }, 200);
        }, { threshold: 0.45 });

        io.observe(container);

        registerCleanup(function () {
            cancelPeek();
            io.disconnect();
            container.removeEventListener('pointerdown', cancelPeek);
            container.removeEventListener('touchstart', cancelPeek);
            if (handle) handle.removeEventListener('keydown', cancelPeek);
        });
    }

    /* 6f. Staggered Entrance for Dynamically Loaded Patient Reviews */
    function initReviewsCascade() {
        if (prefersReducedMotion() || !('MutationObserver' in window)) return;
        var grid = document.getElementById('testiGrid');
        if (!grid) return;

        function cascadeCards() {
            var cards = grid.querySelectorAll('.testi-card-pro');
            cards.forEach(function (card, idx) {
                card.style.setProperty('--kz-i', String(Math.min(idx, 5)));
                card.classList.add('kz-cascade-in');
            });
        }

        cascadeCards();

        var mo = new MutationObserver(function () {
            cascadeCards();
        });
        mo.observe(grid, { childList: true });

        registerCleanup(function () { mo.disconnect(); });
    }

    function cleanupAll() {
        while (routeCleanups.length) {
            try { routeCleanups.pop()(); } catch (e) {}
        }
        document.documentElement.classList.remove('kz-motion-ready');
    }

    function boot() {
        initServicesReveal();
        initVerticalsCarousel();
        initComparisonA11y();
        initFaq();
        initTeaserAutoDismiss();
        initBranchFilters();
        initEditorialReveals();
        initHeroParallax();
        initSlidingTabs();
        initCursorSheen();
        initComparisonPeek();
        initReviewsCascade();

        // Defer binding route-leave cleanup past soft-navigation's synchronous kezza:routechange dispatch.
        setTimeout(function () {
            document.addEventListener('kezza:routechange', cleanupAll, { once: true });
        }, 0);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})();
