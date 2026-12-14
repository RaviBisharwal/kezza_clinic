// Kezza Clinic - Unified Quick Actions & Scroll Enhancements
// Loaded on every page. Paths are root-relative (/js/…) so they also work on
// pages inside folders such as /hair-transplant/ and /blog/<post>/.
(function () {
    // Phones/tablets: a tap also fires "mouseenter/mouseover/mousemove". Several page
    // scripts use those for desktop hover effects (cards that lift, tilt or zoom), which
    // made cards jump on every tap and stay stuck in the hover pose. Ignore them on
    // touch-only devices; clicks and taps are not affected.
    if (window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches) {
        ['mouseenter', 'mouseover', 'mousemove'].forEach(function (type) {
            window.addEventListener(type, function (e) { e.stopPropagation(); }, true);
        });
    }

    var CHATBOT_SRC = '/js/kezza-ai.min.js?v=f105d529';

    var chatbotLoad;
    function loadChatbot() {
        if (window.KezzaAI) return Promise.resolve();
        if (chatbotLoad) return chatbotLoad;

        chatbotLoad = new Promise(function (resolve, reject) {
            var script = document.createElement('script');
            script.src = CHATBOT_SRC;
            script.onload = function () {
                if (!window.KezzaAI) {
                    reject(new Error('Chat assistant did not start'));
                    return;
                }
                var launcher = document.getElementById('kezzaChatLauncher');
                if (launcher) launcher.remove();
                resolve();
            };
            script.onerror = function () {
                script.remove();
                reject(new Error('Chat assistant could not load'));
            };
            document.body.appendChild(script);
        }).catch(function (error) {
            chatbotLoad = null;
            throw error;
        });
        return chatbotLoad;
    }
    window.kezzaLoadChatbot = function (onReady) {
        return loadChatbot().then(onReady, function () {});
    };

    function addChatLauncher(showError) {
        if (window.KezzaAI || /admin/i.test(window.location.pathname) || document.getElementById('kezzaChatLauncher')) return;
        var launcher = document.createElement('button');
        launcher.id = 'kezzaChatLauncher';
        launcher.type = 'button';
        launcher.className = 'kezza-chat-fab';
        launcher.setAttribute('aria-label', 'Open Kezza Assistant');
        launcher.setAttribute('aria-haspopup', 'dialog');
        launcher.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H8l-6 4V4a2 2 0 0 1 2-2Zm0 2v14.3L7.4 16H20V4H4Zm3 5h2v2H7V9Zm4 0h2v2h-2V9Zm4 0h2v2h-2V9Z"/></svg>';
        launcher.addEventListener('click', function () {
            if (launcher.getAttribute('aria-busy') === 'true') return;
            launcher.setAttribute('aria-busy', 'true');
            loadChatbot().then(function () {
                window.KezzaAI.openChat();
            }).catch(function () {
                launcher.removeAttribute('aria-busy');
                showError('The assistant could not load. Please try again.');
            });
        });
        document.body.appendChild(launcher);
    }

    function loadSoftNavigation() {
        if (document.querySelector('script[data-kezza-soft-navigation]')) return;
        var script = document.createElement('script');
        script.src = '/js/soft-navigation.min.js?v=f27ba7ff';
        script.async = false;
        script.defer = true;
        script.dataset.kezzaSoftNavigation = 'true';
        document.body.appendChild(script);
    }

    // Sections the Book buttons lead to. Blog headings with similar ids are skipped below.
    var BOOKING_SECTION = /^#(?:contact-form-anchor|schedule-assessment|consultation|book-consultation|kz-ad-[a-z]+-form)$/;
    var arrivalObserver = null;
    var ringTimer = 0;

    // One short ring around the booking form (or block), to show where to type or tap.
    function ringAround(card) {
        var box = card.getBoundingClientRect();
        // A block as wide as the screen has no room for a ring: it would show as two stray lines.
        if (box.left < 8 && box.right > document.documentElement.clientWidth - 8) return;
        // Teal does not show on the teal call-to-action bands: white there.
        var colour = card.closest('.final-cta-section, .prp-cta-banner-section') ? '255, 255, 255' : '0, 175, 192';
        var from = { outlineStyle: 'solid', outlineWidth: '3px', outlineColor: 'rgba(' + colour + ', 0.95)', outlineOffset: '6px' };
        var to = { outlineStyle: 'solid', outlineWidth: '3px', outlineColor: 'rgba(' + colour + ', 0)', outlineOffset: '14px' };
        // A bare form has square edges flush with its fields: round the ring.
        if (getComputedStyle(card).borderRadius === '0px') from.borderRadius = to.borderRadius = '14px';
        card.animate([from, to], { duration: 1100, easing: 'ease-out' });
    }

    // On reaching a booking section, its content rises into place as the heading comes on screen, and the
    // form gets the ring once it has stayed on screen (on phones it is often well below the heading).
    // ringOnly: on a direct visit the page's own fade is the entrance, and a later rise would dim a
    // section already being read. Script animations, not CSS classes: a card's own CSS entrance
    // animation would start again when such a class was removed.
    function playBookingArrival(hash, ringOnly) {
        if (arrivalObserver) arrivalObserver.disconnect();
        arrivalObserver = null;
        window.clearTimeout(ringTimer);
        if (!BOOKING_SECTION.test(hash) || !('IntersectionObserver' in window) ||
            window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

        var section = document.getElementById(hash.slice(1));
        if (!section || /^H[1-6]$/.test(section.tagName)) return;
        // An offer page's id is on the form itself; elsewhere it is on the section around it.
        var isForm = section.tagName === 'FORM';
        var form = isForm ? section : section.querySelector('form');
        var block = isForm ? section.closest('.lp-form-card') || section : section.firstElementChild || section;
        if (!form && block.childElementCount === 1) block = block.firstElementChild;
        var card = form ? form.closest('.form-card, .cta-booking-form-box, .lp-form-card') || form : block;
        var heading = section.querySelector('h2, h3') || block;
        if (!block.animate) return;

        // Waits for each to be on screen, so a movement is not over before the page has scrolled there.
        var risen = ringOnly === true;
        arrivalObserver = new IntersectionObserver(function (entries, observer) {
            entries.forEach(function (entry) {
                if (entry.target === heading && entry.isIntersecting && !risen) {
                    risen = true;
                    block.animate([
                        { opacity: 0.3, transform: 'translateY(18px)' },
                        { opacity: 1, transform: 'translateY(0)' }
                    ], { duration: 450, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
                }
                if (entry.target === card) {
                    // Only after it has stayed there: a scroll passing over the form must not use the ring up.
                    window.clearTimeout(ringTimer);
                    if (!entry.isIntersecting) return;
                    ringTimer = window.setTimeout(function () {
                        observer.unobserve(card);
                        ringAround(card);
                    }, 300);
                }
            });
        }, { rootMargin: '0px 0px -25% 0px' });
        arrivalObserver.observe(heading);
        arrivalObserver.observe(card);
    }

    function bindBookingNavigation() {
        if (document.documentElement.dataset.kzBookingNavigationBound === 'true') return;
        document.documentElement.dataset.kzBookingNavigationBound = 'true';

        var routeEventMarker = '__kezzaRouteNavigationHandled';

        function normalizePath(path) {
            var normalized = path.replace(/\/index\.html$/i, '/');
            return normalized.endsWith('/') ? normalized : normalized + '/';
        }

        document.addEventListener('click', function (event) {
            if (event.defaultPrevented || event[routeEventMarker] || event.metaKey || event.ctrlKey ||
                event.shiftKey || event.altKey || (event.button !== 0 && event.detail !== 0)) return;

            var link = event.target.closest('a[href]');
            if (!link || link.target && link.target.toLowerCase() !== '_self' || link.hasAttribute('download')) return;
            if (link.hasAttribute('data-book-slot') || link.classList.contains('ba-book-btn') || event.target.closest('[data-book-slot], .ba-book-btn')) return;

            var targetUrl;
            try {
                targetUrl = new URL(link.href, window.location.href);
            } catch (error) {
                return;
            }

            if (targetUrl.origin !== window.location.origin || normalizePath(targetUrl.pathname) !== '/contact/') return;

            var label = [link.textContent, link.getAttribute('aria-label'), link.getAttribute('title')]
                .filter(Boolean).join(' ').toLowerCase();
            if (!/\b(book|booking|consultation|appointment|visit|slot)\b/.test(label)) return;

            if (!targetUrl.hash) targetUrl.hash = 'contact-form-anchor';
            var reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            var mobileMotion = window.matchMedia && window.matchMedia('(max-width: 768px)').matches;
            var motionDuration = reducedMotion ? 0 : (mobileMotion ? 420 : 300);
            if (normalizePath(window.location.pathname) === '/contact/') {
                event.preventDefault();
                event[routeEventMarker] = true;
                if (link.dataset.kzBookingPending !== 'true') {
                    link.dataset.kzBookingPending = 'true';
                    link.classList.add('kz-booking-navigation-active');
                    link.setAttribute('aria-busy', 'true');
                    window.setTimeout(function () {
                        link.dataset.kzBookingPending = 'false';
                        link.classList.remove('kz-booking-navigation-active');
                        link.removeAttribute('aria-busy');
                    }, motionDuration);
                }
                var contactFormAnchor = document.getElementById('contact-form-anchor');
                if (contactFormAnchor) {
                    contactFormAnchor.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
                    playBookingArrival('#contact-form-anchor');
                } else {
                    window.location.assign(targetUrl.href);
                }
                return;
            }

            event.preventDefault();
            event[routeEventMarker] = true;
            if (link.dataset.kzBookingPending === 'true') return;

            link.dataset.kzBookingPending = 'true';
            link.classList.add('kz-booking-navigation-active');
            link.setAttribute('aria-busy', 'true');

            window.setTimeout(function () {
                try {
                    if (window.KezzaSoftNavigation && typeof window.KezzaSoftNavigation.navigate === 'function') {
                        window.KezzaSoftNavigation.navigate(targetUrl.href);
                    } else {
                        window.location.assign(targetUrl.href);
                    }
                } catch (error) {
                    window.location.assign(targetUrl.href);
                }
            }, reducedMotion ? 0 : (mobileMotion ? 420 : 300));
        }, true);

        // A link to a section of the page already shown. Other pages are handled when they open.
        document.addEventListener('click', function (event) {
            var link = event.target.closest && event.target.closest('a[href]');
            if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            var url;
            try {
                url = new URL(link.href, window.location.href);
            } catch (error) {
                return;
            }
            if (url.origin === window.location.origin && url.hash &&
                normalizePath(url.pathname) === normalizePath(window.location.pathname)) {
                playBookingArrival(url.hash);
            }
        }, true);
    }

    var videoObserver = null;
    var observedVideos = new WeakSet();
    function observeVideos(scope) {
        if (!('IntersectionObserver' in window)) return;
        if (!videoObserver) {
            videoObserver = new IntersectionObserver(function (entries) {
                entries.forEach(function (entry) {
                    var video = entry.target;
                    if (entry.isIntersecting && entry.intersectionRatio >= 0.25) {
                        video.muted = true;
                        video.playsInline = true;
                        var playPromise = video.play();
                        if (playPromise !== undefined) playPromise.catch(function () {});
                    } else if (!video.paused) {
                        video.pause();
                    }
                });
            }, { threshold: [0.1, 0.25, 0.5] });
        }
        (scope || document).querySelectorAll('video').forEach(function (video) {
            if (observedVideos.has(video)) return;
            observedVideos.add(video);
            video.muted = true;
            video.setAttribute('muted', '');
            video.setAttribute('playsinline', '');
            videoObserver.observe(video);
        });
    }

    window.KezzaQuickActions = {
        refresh: function (takenToSection) {
            observeVideos(document.getElementById('kz-route-outlet') || document);
            // false: see loadRouteImages() in soft-navigation.js. A ring still waiting is left to wait.
            if (takenToSection !== false) playBookingArrival(window.location.hash);
        },
        trackConversion: function (eventName, clinic) {
            try {
                window.dataLayer = window.dataLayer || [];
                window.dataLayer.push({
                    event: eventName || 'generate_lead',
                    clinic_location: clinic || 'Jaipur',
                    lead_source: 'AI Scanner',
                    page_path: window.location.pathname
                });
                if (typeof window.gtag === 'function') {
                    window.gtag('event', eventName || 'generate_lead', {
                        event_category: 'lead_capture',
                        event_label: clinic || 'Jaipur',
                        value: 1
                    });
                }
                if (typeof window.fbq === 'function') {
                    window.fbq('track', 'Lead', { content_name: 'AI Scanner', clinic_location: clinic || 'Jaipur' });
                }
            } catch (err) {}
        }
    };

    function initQuickActions() {
        // 1. Floating Quick Dock — stays out of the way while people read or book
        (function initDock() {
            var dock = document.querySelector('.floating-quick-dock');
            if (!dock) return;
            var lastScrollY = window.scrollY || 0;
            var hiddenForScroll = lastScrollY > 72;

            function isCompactViewport() {
                return !!(window.matchMedia && window.matchMedia('(max-width: 1024px), (hover: none)').matches);
            }

            function syncDock() {
                var chatOpen = document.body.classList.contains('kezza-chat-open') || !!document.querySelector('#kezzaChatWindow.open');
                var menuOpen = document.body.classList.contains('services-menu-open') || !!document.querySelector('.services-dropdown-open');
                var modalOpen = document.body.classList.contains('ks-modal-open') || !!document.querySelector('.ks-modal.ks-active, .ks-modal-backdrop.ks-active');
                var compact = isCompactViewport();
                var contactSection = document.querySelector('.contact-form-section');
                var contactRect = contactSection && contactSection.getBoundingClientRect();
                var contactInView = !!(contactRect && contactRect.bottom > 0 && contactRect.top < window.innerHeight);
                var formFocused = !!(contactSection && contactSection.contains(document.activeElement));

                if (!compact) hiddenForScroll = false;
                if (chatOpen || menuOpen || modalOpen || (compact && (hiddenForScroll || contactInView || formFocused))) {
                    dock.classList.add('dock-hidden');
                } else {
                    dock.classList.remove('dock-hidden');
                }
            }

            function onDockScroll() {
                var currentY = Math.max(0, window.scrollY || 0);
                var delta = currentY - lastScrollY;

                if (!isCompactViewport()) {
                    hiddenForScroll = false;
                } else if (currentY <= 72) {
                    hiddenForScroll = false;
                } else if (delta > 5) {
                    hiddenForScroll = true;
                } else if (delta < -5) {
                    hiddenForScroll = false;
                }

                lastScrollY = currentY;
                syncDock();
            }

            // The contact page is form-first, so keep the dock from covering its
            // fields and submit button even when the page opens at scroll position 0.
            syncDock();
            window.addEventListener('scroll', onDockScroll, { passive: true });
            window.addEventListener('resize', syncDock, { passive: true });
            document.addEventListener('kezzaChatStateChange', syncDock);
            document.addEventListener('focusin', syncDock);
            document.addEventListener('focusout', syncDock);
            document.addEventListener('kezza:routechange', function () {
                lastScrollY = window.scrollY || 0;
                hiddenForScroll = isCompactViewport() && lastScrollY > 72;
                syncDock();
            });
        })();

        // Fallback AI Scanner modal launcher for pages without scanner-launch.js
        var scannerModalLoad = null;
        function loadScannerModalFallback() {
            if (window.KezzaScannerModal && typeof window.KezzaScannerModal.open === 'function') {
                return Promise.resolve();
            }
            if (scannerModalLoad) return scannerModalLoad;
            scannerModalLoad = new Promise(function (resolve, reject) {
                if (!document.querySelector('link[href*="/css/bundle-scanner-modal"]')) {
                    var link = document.createElement('link');
                    link.rel = 'stylesheet';
                    link.href = '/css/bundle-scanner-modal.min.css?v=d9a3dc0c';
                    document.head.appendChild(link);
                }
                var script = document.createElement('script');
                script.src = '/js/scanner-modal.min.js?v=eabe71ee';
                script.async = true;
                script.onload = function () {
                    if (window.KezzaScannerModal && typeof window.KezzaScannerModal.open === 'function') resolve();
                    else reject(new Error('AI Scanner failed to start'));
                };
                script.onerror = function () {
                    script.remove();
                    reject(new Error('AI Scanner could not load'));
                };
                document.body.appendChild(script);
            }).catch(function (err) {
                scannerModalLoad = null;
                throw err;
            });
            return scannerModalLoad;
        }

        if (document.documentElement.dataset.kzQuickScannerFallbackBound !== 'true') {
            document.documentElement.dataset.kzQuickScannerFallbackBound = 'true';
            document.addEventListener('click', function (e) {
                if (typeof window.openKezzaScanner === 'function') return;
                if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || (e.button !== 0 && e.detail !== 0)) return;
                var trigger = e.target.closest && e.target.closest('[data-open-scanner-modal], .nav-scanner-link, .dock-scan');
                if (!trigger) return;
                e.preventDefault();
                e.stopPropagation();
                if (/^\/face-scanner(?:\.html)?\/?$/i.test(window.location.pathname || '')) {
                    var step1 = document.getElementById('step1');
                    if (step1) { step1.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
                }
                loadScannerModalFallback().then(function () {
                    window.KezzaScannerModal.open();
                }).catch(function () {
                    window.location.assign('/face-scanner.html');
                });
            }, true);
        }

        // 4. Open the assistant only for explicitly marked chat actions
        function openChatbotConsultant() {
            var navMenu = document.getElementById('navMenu') || document.querySelector('.nav-links');
            var hamburger = document.getElementById('hamburger');
            var backdrop = document.getElementById('drawerBackdrop') || document.getElementById('navBackdrop');
            if (navMenu) navMenu.classList.remove('active');
            if (hamburger) {
                hamburger.classList.remove('active');
                hamburger.setAttribute('aria-expanded', 'false');
            }
            if (backdrop) backdrop.classList.remove('active');
            document.body.classList.remove('nav-drawer-open');
            document.documentElement.classList.remove('nav-drawer-open');

            loadChatbot().then(function () {
                window.KezzaAI.openChat(true);
            }).catch(function () {
                showShareToast('The assistant could not load. Please try again.');
            });
        }
        window.kezzaOpenChatConsultant = openChatbotConsultant;

        document.addEventListener('click', function (e) {
            var btn = e.target.closest('[data-open-chatbot-consultant]');
            if (btn) {
                var targetHref = (btn.getAttribute('href') || '').toLowerCase();
                if (targetHref.indexOf('contact') !== -1) {
                    return; // allow normal navigation to contact page consultation form
                }
                e.preventDefault();
                e.stopPropagation();
                openChatbotConsultant();
            }
        });

        // ── 5. Universal Conversion Tracking (Phone & WhatsApp Clicks) ───────
        document.addEventListener('click', function (e) {
            var telLink = e.target.closest('a[href^="tel:"]');
            if (telLink) {
                var phoneNum = (telLink.getAttribute('href') || '').replace(/^tel:/i, '').trim();
                try {
                    window.dataLayer = window.dataLayer || [];
                    window.dataLayer.push({
                        event: 'click_to_call',
                        phone_number: phoneNum,
                        link_text: (telLink.innerText || '').trim().slice(0, 50),
                        page_path: window.location.pathname
                    });
                    if (typeof window.gtag === 'function') {
                        window.gtag('event', 'click_to_call', {
                            event_category: 'engagement',
                            event_label: phoneNum,
                            value: 1
                        });
                    }
                    if (typeof window.fbq === 'function') {
                        window.fbq('trackCustom', 'ClickToCall', { phone: phoneNum });
                    }
                } catch (err) {}
                return;
            }

            var waLink = e.target.closest('a[href*="wa.me"], a[href*="whatsapp.com"], .btn-wa, .cty-btn-wa, .dock-wa');
            if (waLink) {
                // Only the address goes to analytics, never the prefilled message (?text=...): that can
                // hold the visitor's name, treatment, date and reference number.
                var waTarget = (waLink.getAttribute('href') || '').split(/[?#]/)[0];
                try {
                    window.dataLayer = window.dataLayer || [];
                    window.dataLayer.push({
                        event: 'click_whatsapp',
                        target_url: waTarget,
                        link_text: (waLink.innerText || '').trim().slice(0, 50),
                        page_path: window.location.pathname
                    });
                    if (typeof window.gtag === 'function') {
                        window.gtag('event', 'click_whatsapp', {
                            event_category: 'engagement',
                            event_label: waTarget,
                            value: 1
                        });
                    }
                    if (typeof window.fbq === 'function') {
                        window.fbq('trackCustom', 'ClickWhatsApp', { url: waTarget });
                    }
                } catch (err) {}
            }
        }, { capture: true, passive: true });

        // ── 6. Professional Social Share & Link Copy Engine ───────────────────
        function showShareToast(msg) {
            var existing = document.getElementById('kzShareToast');
            if (existing) existing.remove();
            var toast = document.createElement('div');
            toast.id = 'kzShareToast';
            toast.className = 'kz-share-toast';
            toast.innerHTML = '<i class="fas fa-check-circle" aria-hidden="true"></i> <span>' + (msg || 'Link copied to clipboard!') + '</span>';
            document.body.appendChild(toast);
            requestAnimationFrame(function () {
                toast.classList.add('show');
            });
            setTimeout(function () {
                toast.classList.remove('show');
                setTimeout(function () { toast.remove(); }, 350);
            }, 2600);
        }
        window.kzShowShareToast = showShareToast;

        function fallbackCopy(text) {
            var tempInput = document.createElement('input');
            tempInput.value = text;
            tempInput.style.position = 'fixed';
            tempInput.style.opacity = '0';
            document.body.appendChild(tempInput);
            tempInput.select();
            try {
                document.execCommand('copy');
                showShareToast('Link copied to clipboard! Share on WhatsApp or social media.');
            } catch (err) {}
            document.body.removeChild(tempInput);
        }

        document.addEventListener('click', function (e) {
            var copyBtn = e.target.closest('.kz-share-copy, .btn-copy-link');
            if (copyBtn) {
                e.preventDefault();
                var url = copyBtn.getAttribute('data-url') || window.location.href;
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(url).then(function () {
                        showShareToast('Link copied to clipboard! Share on WhatsApp or social media.');
                    }).catch(function () {
                        fallbackCopy(url);
                    });
                } else {
                    fallbackCopy(url);
                }
                return;
            }

            var shareTrigger = e.target.closest('.social-icon.share-trigger');
            if (shareTrigger) {
                e.preventDefault();
                var pageUrl = window.location.href;
                var pageTitle = document.title || 'Kezza Hair & Skin Clinic';
                if (navigator.share) {
                    navigator.share({
                        title: pageTitle,
                        url: pageUrl
                    }).catch(function () {});
                } else {
                    if (navigator.clipboard && navigator.clipboard.writeText) {
                        navigator.clipboard.writeText(pageUrl).then(function () {
                            showShareToast('Page link copied to clipboard!');
                        });
                    } else {
                        fallbackCopy(pageUrl);
                    }
                }
            }
        });

        bindBookingNavigation();

        function scheduleNonCritical(fn, timeoutMs) {
            if ('requestIdleCallback' in window) {
                window.requestIdleCallback(fn, { timeout: timeoutMs || 800 });
            } else {
                setTimeout(fn, 0);
            }
        }

        addChatLauncher(showShareToast);
        scheduleNonCritical(function () {
            observeVideos(document);
        }, 600);
        scheduleNonCritical(function () {
            loadSoftNavigation();
            playBookingArrival(window.location.hash, true);
        }, 1200);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initQuickActions);
    } else {
        initQuickActions();
    }
})();
