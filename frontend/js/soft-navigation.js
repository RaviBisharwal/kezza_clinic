(function () {
    'use strict';

    if (window.KezzaSoftNavigation) return;

    var COMMON_SCRIPTS = new Set([
        'script.min.js',
        'mobile-menu.min.js',
        'telecrm.min.js',
        'services-navigation.min.js',
        'quick-actions.min.js',
        'scroll-3d.min.js',
        'scanner-launch.min.js',
        'smooth-scroll.min.js',
        'scroll-3d.min.js',
        'translate.min.js',
        'pro-animations.min.js',
        'media-fallbacks.min.js'
    ]);
    var ROUTE_META = [
        ['name', 'description'],
        ['name', 'robots'],
        ['name', 'author'],
        ['name', 'theme-color'],
        ['property', /^og:/],
        ['name', /^twitter:/]
    ];
    var excludedStyles = new Set([
        'fa-subset.min.css',
        'header-pro.css',
        'mobile-perf.css',
        'upgrades-pro.css'
    ]);
    // The AI scanner page runs as its own app (camera, timers, saved session). It is always opened and
    // left with a full page load, so nothing of it keeps running or showing on the next page.
    // The booking confirmation page fills in the patient's reference and details from a script that also
    // sends analytics events, which a page switch does not run: without a full load, Back showed
    // "KZ-PENDING" in place of the reference.
    var FULL_LOAD_PAGE = /\/(?:face-scanner|consultation-confirmed)(?:\.html|\/|$)/i;
    // Pages in Hindi (/hi/...) and, once a visitor has chosen हिंदी, pages shown through Google Translate
    // are opened with a full page load: the language switcher and the translation then start from the
    // new page itself, as on a direct visit.
    var HINDI_PAGE = /^\/hi(?:\/|$)/i;
    // Outside the header and footer, a page's HTML can bring these. After a page switch they show only
    // if the new page has them too: other pages' CSS may not style them, and they would then appear
    // as plain text (skip link) or as a large logo above the content (logo watermark). A page that has
    // one gets it even when the first page of the visit had none.
    var PAGE_FURNITURE = ['a.skip-to-content', '.scroll3d-bg'];
    // These stay on screen between pages, but each page has its own version: on treatment pages the
    // floating dock's "Book Visit" goes to the page's own form (#schedule-assessment), which other pages
    // do not have, and one article has its doctor's own numbers. Their links follow the page shown.
    var PAGE_BARS = ['#floatingQuickDock', '.social-sidebar'];
    var outlet;
    // Between showing a page and running its scripts, its forms have no handler yet.
    var routeScriptsPending = false;
    var heldSubmit = null;
    // Site-wide scripts loaded in this visit (by the first page's HTML or since): each runs once and stays.
    var siteScripts = new Set();
    var routeStyles = new Set();
    var styleLoads = new WeakMap();
    var currentRuntime = null;
    var activeRequest = null;
    var navigationSequence = 0;
    var shownRequest = 0;
    var routeEventMarker = '__kezzaRouteNavigationHandled';
    var codeCache = new Map();
    var baseUrl = window.location.href;

    function isLocalUrl(value, reference) {
        try {
            return new URL(value, reference).origin === window.location.origin;
        } catch (error) {
            return false;
        }
    }

    function normalizedUrl(value, reference) {
        var url;
        try {
            url = new URL(value, reference);
        } catch (error) {
            return value;
        }
        if (url.origin !== window.location.origin) return value;
        return url.pathname + url.search + url.hash;
    }

    function normalizeShellLinks(referenceUrl) {
        var shellBase = referenceUrl || baseUrl;
        var shell = document.querySelectorAll('.navbar, .footer');
        shell.forEach(function (element) {
            element.querySelectorAll('[href], [src], [poster]').forEach(function (node) {
                ['href', 'src', 'poster'].forEach(function (attribute) {
                    if (!node.hasAttribute(attribute)) return;
                    var value = node.getAttribute(attribute);
                    if (attribute === 'href' && node.classList.contains('btn-drawer-book')) {
                        try {
                            var ctaUrl = new URL(value, shellBase);
                            if (/\/contact\.html$/i.test(ctaUrl.pathname)) {
                                value = '/contact/' + ctaUrl.search + ctaUrl.hash;
                            }
                        } catch (error) {}
                    }
                    node.setAttribute(attribute, normalizedUrl(value, shellBase));
                });
            });
            element.querySelectorAll('[srcset]').forEach(function (node) {
                var srcset = node.getAttribute('srcset').split(',').map(function (candidate) {
                    var parts = candidate.trim().split(/\s+/, 2);
                    parts[0] = normalizedUrl(parts[0], shellBase);
                    return parts.join(' ');
                });
                node.setAttribute('srcset', srcset.join(', '));
            });
        });
    }

    function makeOutlet(nav, footer) {
        if (!nav || !footer || nav.parentNode !== footer.parentNode) return null;
        var wrapper = document.createElement('div');
        wrapper.id = 'kz-route-outlet';
        var node = nav.nextSibling;
        while (node && node !== footer) {
            var next = node.nextSibling;
            if (node.nodeType !== Node.ELEMENT_NODE || node.tagName.toLowerCase() !== 'script') {
                wrapper.appendChild(node);
            } else {
                node.remove();
            }
            node = next;
        }
        nav.parentNode.insertBefore(wrapper, footer);
        return wrapper;
    }

    function prepareSourceContent(sourceDocument, sourceUrl) {
        var nav = sourceDocument.querySelector('.navbar');
        var footer = sourceDocument.querySelector('.footer');
        if (!nav || !footer || nav.parentNode !== footer.parentNode) return null;
        var content = document.createDocumentFragment();
        var scriptNodes = Array.from(sourceDocument.body.querySelectorAll('script')).filter(function (script) {
            return script.type !== 'application/ld+json';
        });
        var node = nav.nextSibling;
        while (node && node !== footer) {
            var next = node.nextSibling;
            if (node.nodeType === Node.ELEMENT_NODE && node.tagName.toLowerCase() === 'script') {
                node.remove();
            } else {
                content.appendChild(node.cloneNode(true));
            }
            node = next;
        }
        content.querySelectorAll('script').forEach(function (script) { script.remove(); });
        normalizeFragment(content, sourceUrl);
        return { content: content, scripts: scriptNodes };
    }

    function normalizeFragment(fragment, referenceUrl) {
        var elements = [];
        if (fragment.nodeType === Node.ELEMENT_NODE) elements.push(fragment);
        elements.push.apply(elements, Array.from(fragment.querySelectorAll('*')));
        elements.forEach(function (element) {
            ['href', 'src', 'poster', 'action', 'formaction'].forEach(function (attribute) {
                if (element.hasAttribute(attribute)) {
                    var value = element.getAttribute(attribute);
                    // In-page references (#section) stay as written, as on a direct visit: page scripts
                    // compare them with "#" + id, and an SVG <use href="#icon"> needs them that way.
                    if (value.charAt(0) === '#') return;
                    element.setAttribute(attribute, normalizedUrl(value, referenceUrl));
                }
            });
            if (element.hasAttribute('srcset')) {
                var srcset = element.getAttribute('srcset').split(',').map(function (candidate) {
                    var parts = candidate.trim().split(/\s+/, 2);
                    parts[0] = normalizedUrl(parts[0], referenceUrl);
                    return parts.join(' ');
                });
                element.setAttribute('srcset', srcset.join(', '));
            }
        });
    }

    function routeStylesFrom(sourceDocument, sourceUrl) {
        return Array.from(sourceDocument.querySelectorAll('link[rel~="stylesheet"][href]')).map(function (link) {
            return { node: link, href: new URL(link.getAttribute('href'), sourceUrl).href };
        }).filter(function (entry) {
            if (!isLocalUrl(entry.href, sourceUrl)) return false;
            var url = new URL(entry.href, sourceUrl);
            var name = url.pathname.split('/').pop();
            return url.pathname.indexOf('/css/') !== -1 &&
                !excludedStyles.has(name) &&
                (name.indexOf('bundle-') === 0 || name.endsWith('.css'));
        });
    }

    // Loads the next page's stylesheets without applying them (media=print) and resolves to a function
    // that applies them and removes the others. navigate() calls it only when it shows that page, so a
    // navigation that is cancelled or overtaken by a newer one leaves the page on screen as it is.
    function loadRouteStyles(sourceDocument, sourceUrl) {
        var links = routeStylesFrom(sourceDocument, sourceUrl).map(function (entry) {
            var link = Array.from(routeStyles).find(function (existing) {
                return existing.href === entry.href;
            });
            if (link) return link;
            link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = entry.href;
            link.media = 'print';
            link.dataset.kzRouteStyle = 'true';
            styleLoads.set(link, new Promise(function (resolve) {
                var timeoutId = window.setTimeout(resolve, 3000);
                var finish = function () {
                    window.clearTimeout(timeoutId);
                    resolve();
                };
                link.addEventListener('load', finish, { once: true });
                link.addEventListener('error', finish, { once: true });
            }));
            document.head.appendChild(link);
            routeStyles.add(link);
            return link;
        });

        // A stylesheet still loading for an earlier navigation is waited for, not loaded twice.
        return Promise.all(links.map(function (link) { return styleLoads.get(link); })).then(function () {
            return function applyRouteStyles() {
                var wanted = new Set(links);
                links.forEach(function (link) {
                    if (styleLoads.has(link)) link.media = 'all';
                });
                Array.from(routeStyles).forEach(function (link) {
                    if (!wanted.has(link)) {
                        link.remove();
                        routeStyles.delete(link);
                    }
                });
            };
        });
    }

    // A body-level part of the next page with its addresses made absolute. In-page links (#...) stay as
    // they are, so they work on whichever page is shown, as on a direct visit.
    function pagePartCopy(source, sourceUrl) {
        var copy = source.cloneNode(true);
        [copy].concat(Array.from(copy.querySelectorAll('*'))).forEach(function (element) {
            ['href', 'src', 'poster'].forEach(function (attribute) {
                var value = element.getAttribute(attribute);
                if (value && value.charAt(0) !== '#') element.setAttribute(attribute, normalizedUrl(value, sourceUrl));
            });
        });
        return copy;
    }

    function matchPageFurniture(sourceDocument, sourceUrl) {
        PAGE_FURNITURE.forEach(function (selector) {
            var source = sourceDocument.querySelector('body > ' + selector);
            var elements = document.querySelectorAll('body > ' + selector);
            if (source && !elements.length) {
                var nav = document.querySelector('body > .navbar');
                document.body.insertBefore(pagePartCopy(source, sourceUrl), nav || document.body.firstChild);
                return;
            }
            elements.forEach(function (element) {
                if (!source) {
                    element.setAttribute('data-kz-route-hidden', '');
                    return;
                }
                element.removeAttribute('data-kz-route-hidden');
                // The skip link leads to the new page's own start (#home on the home page, #content-start
                // on most others).
                var href = source.getAttribute('href');
                if (href && element.getAttribute('href') !== href) {
                    element.setAttribute('href', href.charAt(0) === '#' ? href : normalizedUrl(href, sourceUrl));
                }
            });
        });
        PAGE_BARS.forEach(function (selector) {
            var bar = document.querySelector('body > ' + selector);
            if (!bar) return;
            var source = sourceDocument.querySelector('body > ' + selector);
            if (!source) {
                bar.setAttribute('data-kz-route-hidden', '');
                return;
            }
            bar.removeAttribute('data-kz-route-hidden');
            // The same element is kept (scripts hold it); its links and labels come from the new page.
            var copy = pagePartCopy(source, sourceUrl);
            if (bar.innerHTML !== copy.innerHTML) bar.innerHTML = copy.innerHTML;
        });
    }

    function elementForHash(hash) {
        if (!hash || hash.length < 2) return null;
        var id = hash.slice(1);
        try {
            id = decodeURIComponent(id);
        } catch (error) {}
        return document.getElementById(id);
    }

    function replaceRouteStyles(sourceDocument) {
        document.querySelectorAll('style[data-kz-route-inline-style]').forEach(function (style) {
            style.remove();
        });
        sourceDocument.head.querySelectorAll('style').forEach(function (sourceStyle) {
            var style = document.createElement('style');
            style.dataset.kzRouteInlineStyle = 'true';
            style.textContent = sourceStyle.textContent;
            document.head.appendChild(style);
        });
    }

    function updateHead(sourceDocument, sourceUrl) {
        document.title = sourceDocument.title || document.title;
        document.documentElement.lang = sourceDocument.documentElement.lang || 'en';

        ROUTE_META.forEach(function (definition) {
            var attribute = definition[0];
            var selectorValue = definition[1];
            var matcher = typeof selectorValue === 'string'
                ? function (value) { return value === selectorValue; }
                : function (value) { return selectorValue.test(value || ''); };
            var sourceMetas = Array.from(sourceDocument.head.querySelectorAll('meta[' + attribute + ']')).filter(function (meta) {
                return matcher(meta.getAttribute(attribute));
            });
            var existingMetas = Array.from(document.head.querySelectorAll('meta[' + attribute + ']')).filter(function (meta) {
                return matcher(meta.getAttribute(attribute));
            });
            sourceMetas.forEach(function (sourceMeta) {
                var key = sourceMeta.getAttribute(attribute);
                var existing = existingMetas.find(function (meta) {
                    return meta.getAttribute(attribute) === key;
                });
                if (!existing) {
                    existing = document.createElement('meta');
                    existing.setAttribute(attribute, key);
                    document.head.appendChild(existing);
                }
                existing.content = sourceMeta.content;
            });
            existingMetas.forEach(function (meta) {
                if (!sourceMetas.some(function (sourceMeta) {
                    return sourceMeta.getAttribute(attribute) === meta.getAttribute(attribute);
                })) meta.remove();
            });
        });

        var canonical = sourceDocument.querySelector('link[rel="canonical"]');
        var liveCanonical = document.querySelector('link[rel="canonical"]');
        if (canonical) {
            if (!liveCanonical) {
                liveCanonical = document.createElement('link');
                liveCanonical.rel = 'canonical';
                document.head.appendChild(liveCanonical);
            }
            liveCanonical.href = normalizedUrl(canonical.getAttribute('href'), sourceUrl);
        } else if (liveCanonical) {
            liveCanonical.remove();
        }

        document.querySelectorAll('script[type="application/ld+json"]').forEach(function (script) {
            script.remove();
        });
        sourceDocument.querySelectorAll('script[type="application/ld+json"]').forEach(function (script) {
            var copy = document.createElement('script');
            copy.type = 'application/ld+json';
            copy.textContent = script.textContent;
            document.head.appendChild(copy);
        });
    }

    // The header marks the same items as the new page's own HTML does (on treatment pages: SERVICES and
    // the page's entry in the services menu), so it looks as it does when that page is opened directly.
    function updateActiveNavigation(url, sourceDocument) {
        var sourceMenu = sourceDocument && sourceDocument.querySelector('.nav-menu');
        if (sourceMenu) {
            // Soft navigation retains the shell. Keep local booking anchors and branch numbers in sync.
            var primary = sourceDocument.querySelector('.nav-cta .btn-primary');
            var phone = sourceDocument.querySelector('.nav-cta .btn-nav-call');
            if (primary) document.querySelectorAll('.nav-cta .btn-primary, .btn-drawer-book').forEach(function (link) {
                link.setAttribute('href', primary.getAttribute('href'));
            });
            if (phone) document.querySelectorAll('.nav-cta .btn-nav-call, .btn-drawer-call').forEach(function (link) {
                link.setAttribute('href', phone.getAttribute('href'));
                var number = phone.textContent.trim();
                if (link.classList.contains('btn-drawer-call')) link.lastChild.textContent = ' Call ' + number;
                else {
                    link.title = phone.title;
                    link.querySelector('span').textContent = number;
                }
            });
            // A header link and its counterpart in the new page's header: same address (or id) and same
            // classes. Several links can share an address (the drawer logo and "Home" both go to /).
            var keyOf = function (link, reference) {
                var address = '';
                try {
                    address = link.id ? '#' + link.id : new URL(link.getAttribute('href'), reference).pathname;
                } catch (error) {}
                var classes = Array.from(link.classList).filter(function (name) {
                    return name !== 'active' && name !== 'notranslate';
                }).sort().join(' ');
                return address + ' ' + classes;
            };
            var sourceLinks = Array.from(sourceMenu.querySelectorAll('a[href]'));
            var sourceKeys = sourceLinks.map(function (link) { return keyOf(link, url); });
            var used = new Set();
            document.querySelectorAll('.nav-menu a[href]').forEach(function (link) {
                var key = keyOf(link, window.location.href);
                var index = sourceKeys.findIndex(function (sourceKey, i) { return sourceKey === key && !used.has(i); });
                var match = index === -1 ? null : sourceLinks[index];
                if (match) used.add(index);
                link.classList.toggle('active', !!match && match.classList.contains('active'));
                if (match && match.getAttribute('aria-current') === 'page') link.setAttribute('aria-current', 'page');
                else link.removeAttribute('aria-current');
            });
            return;
        }
        var currentPath = url.pathname.replace(/index\.html$/, '');
        if (!currentPath.endsWith('/') && !/\.[a-z0-9]+$/i.test(currentPath)) currentPath += '/';
        document.querySelectorAll('.nav-menu a[href]').forEach(function (link) {
            var linkUrl;
            try {
                linkUrl = new URL(link.href, window.location.href);
            } catch (error) {
                return;
            }
            var active = linkUrl.origin === url.origin && linkUrl.pathname === currentPath;
            if (!active && currentPath.indexOf('/blog/') === 0) {
                active = linkUrl.pathname === '/blog/';
            }
            link.classList.toggle('active', active);
            if (active) link.setAttribute('aria-current', 'page');
            else link.removeAttribute('aria-current');
        });
    }

    function closeMobileMenu() {
        var menu = document.getElementById('navMenu');
        var hamburger = document.getElementById('hamburger');
        if (menu) menu.classList.remove('active');
        if (hamburger) {
            hamburger.classList.remove('active');
            hamburger.setAttribute('aria-expanded', 'false');
        }
        var backdrop = document.getElementById('navBackdrop');
        if (backdrop) backdrop.classList.remove('active');
        document.body.classList.remove('nav-drawer-open', 'services-menu-open');
        document.documentElement.classList.remove('nav-drawer-open');
        document.querySelectorAll('.services-dropdown-open, .dropdown-active, .mobile-dropdown-open, .services-mega-open, .mega-active, .mobile-mega-open')
            .forEach(function (element) {
                element.classList.remove('services-dropdown-open', 'dropdown-active', 'mobile-dropdown-open', 'services-mega-open', 'mega-active', 'mobile-mega-open');
            });
        document.querySelectorAll('.services-nav-toggle, .services-mega-toggle').forEach(function (toggle) {
            toggle.setAttribute('aria-expanded', 'false');
        });
    }

    function scrollToInstant(top) {
        var root = document.documentElement;
        var previousScrollBehavior = root.style.scrollBehavior;
        root.style.scrollBehavior = 'auto';
        // Without this the scroll can still be smooth (seen on the home page).
        void root.offsetWidth;
        window.scrollTo(0, Math.max(0, Number(top) || 0));
        root.style.scrollBehavior = previousScrollBehavior;
    }

    function addAbortSignal(options, signal) {
        if (options && typeof options === 'object' && options.signal) return options;
        if (typeof options === 'boolean') return { capture: options, signal: signal };
        return Object.assign({}, options || {}, { signal: signal });
    }

    function createRouteRuntime() {
        var controller = new AbortController();
        var timers = new Set();
        var frames = new Set();
        var observers = new Set();
        var additions = new Set();
        var cleanups = [];
        var originalAdd = EventTarget.prototype.addEventListener;
        var originalRemove = EventTarget.prototype.removeEventListener;
        var originalSetTimeout = window.setTimeout;
        var originalClearTimeout = window.clearTimeout;
        var originalSetInterval = window.setInterval;
        var originalClearInterval = window.clearInterval;
        var originalRequestFrame = window.requestAnimationFrame;
        var originalCancelFrame = window.cancelAnimationFrame;
        var originalIdle = window.requestIdleCallback;
        var originalCancelIdle = window.cancelIdleCallback;
        var originalIntersectionObserver = window.IntersectionObserver;
        var originalMutationObserver = window.MutationObserver;
        var startHead = new Set(document.head.children);
        var startBody = new Set(document.body.children);

        var patchDepth = 0;
        var savedGlobals = null;

        function clearTimer(id, interval, idle) {
            Array.from(timers).forEach(function (timer) {
                if (timer.id === id) timers.delete(timer);
            });
            if (idle && originalCancelIdle) originalCancelIdle.call(window, id);
            else if (interval) originalClearInterval.call(window, id);
            else originalClearTimeout.call(window, id);
        }

        function wrappedCallback(callback) {
            if (typeof callback !== 'function') return callback;
            return function () {
                var context = this;
                var args = arguments;
                return withPatches(function () { return callback.apply(context, args); });
            };
        }

        function patchGlobals() {
            if (patchDepth++ > 0) return;
            savedGlobals = {
                add: EventTarget.prototype.addEventListener,
                setTimeout: window.setTimeout,
                clearTimeout: window.clearTimeout,
                setInterval: window.setInterval,
                clearInterval: window.clearInterval,
                requestAnimationFrame: window.requestAnimationFrame,
                cancelAnimationFrame: window.cancelAnimationFrame,
                requestIdleCallback: window.requestIdleCallback,
                cancelIdleCallback: window.cancelIdleCallback,
                IntersectionObserver: window.IntersectionObserver,
                MutationObserver: window.MutationObserver
            };

            EventTarget.prototype.addEventListener = function (type, listener, options) {
                if (this === controller.signal) {
                    return originalAdd.call(this, type, listener, options);
                }
                if ((this === document || this === window) && (type === 'DOMContentLoaded' || type === 'load')) {
                    type = 'kezza:routechange';
                }
                var scopedListener = listener;
                if (typeof listener === 'function') scopedListener = wrappedCallback(listener);
                else if (listener && typeof listener.handleEvent === 'function') {
                    scopedListener = { handleEvent: wrappedCallback(listener.handleEvent.bind(listener)) };
                }
                if (options && typeof options === 'object' && options.signal) {
                    var target = this;
                    var capture = !!options.capture;
                    originalAdd.call(controller.signal, 'abort', function () {
                        originalRemove.call(target, type, scopedListener, capture);
                    }, { once: true });
                    return originalAdd.call(this, type, scopedListener, options);
                }
                return originalAdd.call(this, type, scopedListener, addAbortSignal(options, controller.signal));
            };

            window.setTimeout = function (callback, delay) {
                var id = originalSetTimeout.apply(window, [wrappedCallback(callback), delay].concat(Array.prototype.slice.call(arguments, 2)));
                timers.add({ id: id, interval: false });
                return id;
            };
            window.clearTimeout = function (id) { clearTimer(id, false, false); };
            window.setInterval = function (callback, delay) {
                var id = originalSetInterval.apply(window, [wrappedCallback(callback), delay].concat(Array.prototype.slice.call(arguments, 2)));
                timers.add({ id: id, interval: true });
                return id;
            };
            window.clearInterval = function (id) { clearTimer(id, true, false); };
            window.requestAnimationFrame = function (callback) {
                var id = originalRequestFrame.call(window, wrappedCallback(callback));
                frames.add(id);
                return id;
            };
            window.cancelAnimationFrame = function (id) {
                frames.delete(id);
                originalCancelFrame.call(window, id);
            };
            if (originalIdle) {
                window.requestIdleCallback = function (callback, options) {
                    var id = originalIdle.call(window, wrappedCallback(callback), options);
                    timers.add({ id: id, interval: false, idle: true });
                    return id;
                };
                window.cancelIdleCallback = function (id) { clearTimer(id, false, true); };
            }

            function trackObserver(Observer) {
                if (!Observer) return Observer;
                return function (callback) {
                    var args = Array.prototype.slice.call(arguments);
                    args[0] = wrappedCallback(callback);
                    var observer = new (Function.prototype.bind.apply(Observer, [null].concat(args)))();
                    observers.add(observer);
                    return observer;
                };
            }
            if (originalIntersectionObserver) window.IntersectionObserver = trackObserver(originalIntersectionObserver);
            if (originalMutationObserver) window.MutationObserver = trackObserver(originalMutationObserver);
        }

        function restoreGlobals() {
            if (!patchDepth || --patchDepth > 0) return;
            EventTarget.prototype.addEventListener = savedGlobals.add;
            window.setTimeout = savedGlobals.setTimeout;
            window.clearTimeout = savedGlobals.clearTimeout;
            window.setInterval = savedGlobals.setInterval;
            window.clearInterval = savedGlobals.clearInterval;
            window.requestAnimationFrame = savedGlobals.requestAnimationFrame;
            window.cancelAnimationFrame = savedGlobals.cancelAnimationFrame;
            if (originalIdle) window.requestIdleCallback = savedGlobals.requestIdleCallback;
            if (originalCancelIdle) window.cancelIdleCallback = savedGlobals.cancelIdleCallback;
            window.IntersectionObserver = savedGlobals.IntersectionObserver;
            window.MutationObserver = savedGlobals.MutationObserver;
            savedGlobals = null;
        }

        function withPatches(callback) {
            patchGlobals();
            try { return callback(); }
            finally { restoreGlobals(); }
        }

        this.run = function (code) {
            var execute = new Function(
                'window', 'document', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
                'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback',
                'IntersectionObserver', 'MutationObserver',
                code
            );
            withPatches(function () {
                execute(
                    window, document, window.setTimeout, window.clearTimeout, window.setInterval, window.clearInterval,
                    window.requestAnimationFrame, window.cancelAnimationFrame, window.requestIdleCallback, window.cancelIdleCallback,
                    window.IntersectionObserver, window.MutationObserver
                );
            });
        };

        this.dispatch = function () {
            document.dispatchEvent(new Event('kezza:routechange'));
            window.dispatchEvent(new Event('kezza:routechange'));
        };

        this.finish = function () {
            while (patchDepth) restoreGlobals();

            Array.from(document.head.children).forEach(function (element) {
                if (!startHead.has(element) && (element.tagName === 'STYLE' || element.tagName === 'LINK')) additions.add(element);
            });
            Array.from(document.body.children).forEach(function (element) {
                if (!startBody.has(element) && element !== outlet) additions.add(element);
            });
            additions.forEach(function (element) {
                cleanups.push(function () {
                    if (element.parentNode) element.remove();
                });
            });

            return function () {
                controller.abort();
                timers.forEach(function (timer) {
                    if (timer.idle && originalCancelIdle) originalCancelIdle.call(window, timer.id);
                    else if (timer.interval) originalClearInterval.call(window, timer.id);
                    else originalClearTimeout.call(window, timer.id);
                });
                frames.forEach(function (id) { originalCancelFrame.call(window, id); });
                observers.forEach(function (observer) { observer.disconnect(); });
                cleanups.forEach(function (cleanup) { cleanup(); });
            };
        };
    }

    function routeInlineHandlerNames(sourceDocument) {
        var names = new Set();
        sourceDocument.body.querySelectorAll('*').forEach(function (element) {
            Array.from(element.attributes).forEach(function (attribute) {
                if (!/^on/i.test(attribute.name)) return;
                var match;
                var pattern = /\b([A-Za-z_$][\w$]*)\s*\(/g;
                while ((match = pattern.exec(attribute.value))) names.add(match[1]);
            });
        });
        return names;
    }

    function isTrackingScript(script) {
        var source = (script.textContent || '').trim();
        return !source || source.indexOf('googletagmanager.com') !== -1 ||
            source.indexOf('gtag(') !== -1 ||
            source.indexOf('footer-year') !== -1;
    }

    // Resolves to the function that removes what the page's scripts set up, to null when another page was
    // shown meanwhile, or to false when one of them could not be loaded.
    async function loadRouteCode(sourceDocument, scripts, sourceUrl, isShown) {
        var routeCode = [];
        var missingCode = false;
        var siteScriptLoads = [];
        for (var index = 0; index < scripts.length; index += 1) {
            var script = scripts[index];
            if (script.hasAttribute('src')) {
                var scriptUrl = new URL(script.getAttribute('src'), sourceUrl);
                if (scriptUrl.origin !== window.location.origin) continue;
                var filename = scriptUrl.pathname.split('/').pop();
                if (!filename.endsWith('.js')) continue;
                if (COMMON_SCRIPTS.has(filename)) {
                    // A site-wide script that the first page did not have (the confirmation page has no
                    // TeleCRM script, for example) is loaded once, as a normal script, and stays.
                    if (!siteScripts.has(filename) && isShown()) {
                        siteScripts.add(filename);
                        var siteScript = document.createElement('script');
                        siteScript.src = scriptUrl.href;
                        siteScriptLoads.push(new Promise(function (resolve) {
                            siteScript.addEventListener('load', resolve, { once: true });
                            siteScript.addEventListener('error', resolve, { once: true });
                            window.setTimeout(resolve, 5000);
                        }));
                        document.body.appendChild(siteScript);
                    }
                    continue;
                }
                // Page scripts run for every page shown, even when the first page already loaded
                // the same file: its listeners are on elements that no longer exist.
                try {
                    if (!codeCache.has(scriptUrl.href)) {
                        codeCache.set(scriptUrl.href, fetch(scriptUrl.href).then(function (response) {
                            if (!response.ok) throw new Error('Could not load page script');
                            return response.text();
                        }));
                    }
                    routeCode.push(await codeCache.get(scriptUrl.href));
                } catch (error) {
                    codeCache.delete(scriptUrl.href);
                    console.error('Kezza page script failed to load', scriptUrl.href, error);
                    missingCode = true;
                }
            } else if (script.type !== 'application/ld+json' && !isTrackingScript(script)) {
                routeCode.push(script.textContent || '');
            }
        }
        // The page's own scripts may use them (TeleCRM), and its forms are held until those have run.
        await Promise.all(siteScriptLoads);
        // Another page was shown while these scripts were loading: they must not run on it.
        if (!isShown()) return null;
        if (missingCode) return false;

        var runtime = new createRouteRuntime();
        var globalHandlers = routeInlineHandlerNames(sourceDocument);
        routeCode.forEach(function (code) {
            var exports = [];
            globalHandlers.forEach(function (name) {
                if (new RegExp('\\bfunction\\s+' + name + '\\s*\\(').test(code)) {
                    exports.push('window[' + JSON.stringify(name) + '] = ' + name + ';');
                }
            });
            try {
                runtime.run(code + '\n' + exports.join('\n'));
            } catch (error) {
                console.error('Kezza inline page behavior failed', error);
            }
        });
        runtime.dispatch();
        var dispose = runtime.finish();
        return dispose;
    }

    function prepareInitialPage() {
        var nav = document.querySelector('.navbar');
        var footer = document.querySelector('.footer');
        if (!nav || !footer) return false;
        // Noted before makeOutlet() takes the first page's script tags out of the content.
        Array.from(document.scripts).forEach(function (script) {
            if (!script.src) return;
            try {
                siteScripts.add(new URL(script.src, window.location.href).pathname.split('/').pop());
            } catch (error) {}
        });
        outlet = document.getElementById('kz-route-outlet') || makeOutlet(nav, footer);
        if (!outlet) return false;
        // Stylesheets the page loads late (rel=preload, made a stylesheet once loaded) count too: one still
        // loading when the visitor moves on would otherwise style every later page.
        routeStyles = new Set(Array.from(document.head.querySelectorAll('link[rel~="stylesheet"][href], link[rel="preload"][as="style"][href]')).filter(function (link) {
            var name = new URL(link.href, window.location.href).pathname.split('/').pop();
            return name.indexOf('bundle-') === 0 ||
                (new URL(link.href, window.location.href).pathname.indexOf('/css/') !== -1 && !excludedStyles.has(name));
        }));
        normalizeShellLinks();

        // The first page's own <style> blocks (from its HTML and its page scripts) would otherwise stay
        // for the whole visit and restyle every later page: remove them on leaving, as for later pages.
        document.head.querySelectorAll('style:not([id])').forEach(function (style) {
            style.dataset.kzRouteInlineStyle = 'true';
        });

        var style = document.createElement('style');
        style.id = 'kz-soft-navigation-style';
        style.textContent = [
            '[data-kz-route-hidden]{display:none!important}',
            '#kz-soft-nav-progress{position:fixed;z-index:10001;top:0;left:0;width:100%;height:3px;pointer-events:none;opacity:0;transition:opacity .18s ease}',
            '#kz-soft-nav-progress::before{content:"";display:block;width:100%;height:100%;background:#00afc0;transform:scaleX(0);transform-origin:left;transition:transform .22s ease}',
            '#kz-soft-nav-progress.is-loading{opacity:1}',
            '#kz-soft-nav-progress.is-loading::before{transform:scaleX(.68)}',
            '#kz-route-outlet{transition:opacity .16s ease}',
            '#kz-route-outlet.is-loading{opacity:.62}',
            '@media(prefers-reduced-motion:reduce){#kz-route-outlet{transition:none}}'
        ].join('');
        document.head.appendChild(style);

        var progress = document.createElement('div');
        progress.id = 'kz-soft-nav-progress';
        progress.setAttribute('aria-hidden', 'true');
        document.body.appendChild(progress);

        var navSkeleton = document.createElement('div');
        navSkeleton.id = 'kz-soft-nav-skeleton';
        navSkeleton.setAttribute('aria-hidden', 'true');
        navSkeleton.innerHTML = [
            '<div class="kz-nav-sk-inner">',
                '<div class="kz-nav-sk-hero">',
                    '<div class="kz-sk-block" style="width:160px;height:22px;border-radius:999px;"></div>',
                    '<div class="kz-sk-block" style="width:68%;height:34px;"></div>',
                    '<div class="kz-sk-block" style="width:48%;height:34px;"></div>',
                    '<div class="kz-sk-block" style="width:82%;height:14px;margin-top:6px;"></div>',
                '</div>',
                '<div class="kz-nav-sk-grid">',
                    '<div class="kz-nav-sk-card"><div class="kz-sk-block kz-nav-sk-thumb"></div><div class="kz-sk-block kz-sk-line w-74"></div><div class="kz-sk-block kz-sk-line w-100"></div></div>',
                    '<div class="kz-nav-sk-card"><div class="kz-sk-block kz-nav-sk-thumb"></div><div class="kz-sk-block kz-sk-line w-74"></div><div class="kz-sk-block kz-sk-line w-100"></div></div>',
                    '<div class="kz-nav-sk-card"><div class="kz-sk-block kz-nav-sk-thumb"></div><div class="kz-sk-block kz-sk-line w-74"></div><div class="kz-sk-block kz-sk-line w-100"></div></div>',
                '</div>',
            '</div>'
        ].join('');
        document.body.appendChild(navSkeleton);

        history.replaceState(Object.assign({}, history.state || {}, {
            kzSoftNavigation: true,
            kzScrollY: window.scrollY,
            kzScrollRestore: true
        }), '', window.location.href);
        return true;
    }

    var skeletonTimer = null;

    function setProgress(active) {
        var progress = document.getElementById('kz-soft-nav-progress');
        var navSkeleton = document.getElementById('kz-soft-nav-skeleton');
        if (progress) progress.classList.toggle('is-loading', active);
        if (outlet) outlet.classList.toggle('is-loading', active);
        if (skeletonTimer) {
            clearTimeout(skeletonTimer);
            skeletonTimer = null;
        }
        if (navSkeleton) {
            if (active) {
                skeletonTimer = setTimeout(function () {
                    if (activeRequest) navSkeleton.classList.add('is-visible');
                }, 140);
            } else {
                navSkeleton.classList.remove('is-visible');
            }
        }
    }

    // A newly opened page fades in and rises a little; only the content between header and footer moves.
    // Without the rise (a #section link, already in place) it only brightens from the loading dim.
    function playPageEnter(rise) {
        if (!outlet.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        outlet.animate(rise
            ? [{ opacity: 0.3, transform: 'translateY(14px)' }, { opacity: 1, transform: 'translateY(0)' }]
            : [{ opacity: 0.62 }, { opacity: 1 }],
        { duration: 400, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    }

    // takenToSection: false when the visitor is not being taken to a #section (a page opened at its
    // top, or Back/Forward to a saved place), so no booking-section entrance is due.
    function loadRouteImages(takenToSection) {
        if (window.KezzaQuickActions && typeof window.KezzaQuickActions.refresh === 'function') {
            window.KezzaQuickActions.refresh(takenToSection);
        }
        if (window.KezzaMediaFallbacks && typeof window.KezzaMediaFallbacks.refresh === 'function') {
            window.KezzaMediaFallbacks.refresh();
        }
        if (window.KezzaProAnimations && typeof window.KezzaProAnimations.refresh === 'function') {
            window.KezzaProAnimations.refresh();
        }
        if (window.KezzaSmoothScroll && typeof window.KezzaSmoothScroll.refresh === 'function') {
            window.KezzaSmoothScroll.refresh();
        }
    }

    function trackPageView(url) {
        window.dataLayer = window.dataLayer || [];
        window.dataLayer.push({
            event: 'page_view',
            page_path: url.pathname + url.search,
            page_title: document.title
        });
        if (typeof window.gtag === 'function') {
            window.gtag('event', 'page_view', {
                page_path: url.pathname + url.search,
                page_title: document.title
            });
        }
    }

    async function navigate(targetUrl, options) {
        var settings = options || {};
        var requestId = ++navigationSequence;
        if (activeRequest) activeRequest.abort();
        activeRequest = new AbortController();
        setProgress(true);

        try {
            var response = await fetch(targetUrl.href, {
                signal: activeRequest.signal,
                credentials: 'same-origin',
                headers: { 'X-Kezza-Soft-Navigation': '1' }
            });
            if (!response.ok || requestId !== navigationSequence) throw new Error('Page request failed');
            var finalUrl = new URL(response.url);
            finalUrl.hash = targetUrl.hash;
            if (finalUrl.origin !== window.location.origin) throw new Error('Page redirected outside this website');

            var html = await response.text();
            var sourceDocument = new DOMParser().parseFromString(html, 'text/html');
            var prepared = prepareSourceContent(sourceDocument, finalUrl.href);
            if (!prepared) throw new Error('This page uses a separate layout');

            var applyRouteStyles = await loadRouteStyles(sourceDocument, finalUrl.href);
            if (requestId !== navigationSequence) return;

            if (settings.push) {
                history.replaceState(Object.assign({}, history.state || {}, {
                    kzSoftNavigation: true,
                    kzScrollY: window.scrollY,
                    kzScrollRestore: true
                }), '', window.location.href);
                history.pushState({
                    kzSoftNavigation: true,
                    kzScrollY: 0,
                    kzScrollRestore: false
                }, '', finalUrl.pathname + finalUrl.search + finalUrl.hash);
            } else if (finalUrl.href !== window.location.href) {
                history.replaceState(Object.assign({}, history.state || {}, { kzSoftNavigation: true }), '', finalUrl.pathname + finalUrl.search + finalUrl.hash);
            }

            if (currentRuntime) currentRuntime();
            currentRuntime = null;
            closeMobileMenu();
            var persistentBodyClasses = Array.from(document.body.classList).filter(function (name) {
                return /^(?:kezza-chat|ks-modal|kz-modal|nav-drawer|services-menu|is-scrolling)/.test(name);
            });
            // <body> survives a page switch: remove what the previous page put there for itself.
            document.querySelectorAll('body > .wa-followup-backdrop, body > [data-kz-page-only]').forEach(function (element) {
                element.remove();
            });
            // The fade-in on <body> belongs to the first page load only: without this, a new page's stylesheet
            // that arrives late would start it again, header and all.
            document.body.style.animation = 'none';
            applyRouteStyles();
            outlet.replaceChildren(prepared.content);
            shownRequest = requestId;
            routeScriptsPending = true;
            heldSubmit = null;
            matchPageFurniture(sourceDocument, finalUrl.href);
            document.body.className = sourceDocument.body.className;
            persistentBodyClasses.forEach(function (name) { document.body.classList.add(name); });
            updateHead(sourceDocument, finalUrl.href);
            replaceRouteStyles(sourceDocument);
            updateActiveNavigation(new URL(window.location.href), sourceDocument);
            baseUrl = finalUrl.href;
            normalizeShellLinks(baseUrl);
            // A link to a whole page opens at its top at once and plays its entrance there. With a #section,
            // or on Back/Forward, the place is only set after the page's scripts: the dim stays until then.
            var opensAtTop = Boolean(settings.push) && !finalUrl.hash;
            if (opensAtTop) {
                outlet.classList.remove('is-loading');
                scrollToInstant(0);
                playPageEnter(true);
            }
            try {
                var dispose = await loadRouteCode(sourceDocument, prepared.scripts, finalUrl.href, function () {
                    return shownRequest === requestId;
                });
                if (dispose === false && shownRequest === requestId) {
                    // Without its scripts the page's forms would be sent by the browser itself (name and
                    // number in the web address, enquiry lost): open it again with a full page load.
                    window.location.reload();
                    return;
                }
                // A newer page may have been shown while this page's scripts were loading.
                if (shownRequest === requestId) currentRuntime = dispose;
                else if (dispose) dispose();
            } catch (error) {
                console.error('Kezza route behavior could not start', error);
            }
            if (shownRequest === requestId) releaseHeldSubmit();

            if (shownRequest !== requestId) return;
            loadRouteImages(settings.push ? Boolean(finalUrl.hash) : !settings.restoreScroll);

            var destination = new URL(window.location.href);
            if (!settings.push && settings.restoreScroll && Number.isFinite(settings.scrollY)) {
                scrollToInstant(settings.scrollY);
            } else if (destination.hash) {
                var target = elementForHash(destination.hash);
                if (target) target.scrollIntoView({ block: 'start' });
                else scrollToInstant(0);
            } else if (!settings.push && Number.isFinite(settings.scrollY)) {
                scrollToInstant(settings.scrollY);
            } else if (!opensAtTop) {
                // (A page opened at its top is left alone: the visitor may have scrolled since.)
                scrollToInstant(0);
            }
            // A #section link: the section is in place now (unless an even newer page is on its way).
            if (settings.push && finalUrl.hash && requestId === navigationSequence) playPageEnter(false);

            var heading = outlet.querySelector('h1');
            // Not if the visitor is already in a field of this page: on phones that would close the keyboard.
            if (heading && !outlet.contains(document.activeElement)) {
                if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
                heading.focus({ preventScroll: true });
            }
            trackPageView(destination);
        } catch (error) {
            if (error.name === 'AbortError') return;
            if (requestId === navigationSequence && settings.fallback !== false) {
                window.location.assign(targetUrl.href);
                return;
            }
            if (requestId === navigationSequence) console.error('Kezza soft navigation failed', error);
        } finally {
            if (requestId === navigationSequence) {
                setProgress(false);
                activeRequest = null;
            }
        }
    }

    function hindiChosen() {
        try {
            if (window.localStorage.getItem('kz_user_lang') === 'hi') return true;
        } catch (error) {}
        return /(?:^|;\s*)googtrans=[^;]*\/hi/.test(document.cookie);
    }

    function needsFullLoad(url) {
        return FULL_LOAD_PAGE.test(url.pathname) ||
            HINDI_PAGE.test(url.pathname) !== HINDI_PAGE.test(new URL(baseUrl).pathname) ||
            hindiChosen();
    }

    function shouldHandleLink(event, link) {
        if (!link || event.defaultPrevented || event.button !== 0 ||
            event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
        if (link.hasAttribute('download') || link.hasAttribute('data-no-soft-navigation') ||
            (link.target && link.target.toLowerCase() !== '_self')) return false;
        if (link.closest('.services-nav-toggle, .services-mega-toggle, [data-open-scanner-modal], .nav-scanner-link, .dock-scan')) return false;

        var href = link.getAttribute('href') || '';
        if (!href || /^(?:#|javascript:|mailto:|tel:|sms:)/i.test(href)) return false;
        var url;
        try {
            url = new URL(href, window.location.href);
        } catch (error) {
            return false;
        }
        if (url.origin !== window.location.origin || needsFullLoad(url)) return false;
        if (/^\/api(?:\/|$)/i.test(url.pathname) || /\.(?:pdf|zip|rar|7z|docx?|xlsx?|pptx?|mp4|webm|mp3|wav|jpe?g|png|gif|webp|svg|ico)$/i.test(url.pathname)) return false;
        return true;
    }

    function onLinkClick(event) {
        var link = event.target.closest('a[href]');
        if (event[routeEventMarker] || !shouldHandleLink(event, link)) return;
        var targetUrl = new URL(link.href, window.location.href);
        if (targetUrl.pathname === window.location.pathname && targetUrl.search === window.location.search) {
            if (!targetUrl.hash) {
                event[routeEventMarker] = true;
                event.preventDefault();
                closeMobileMenu();
            }
            return;
        }
        event[routeEventMarker] = true;
        event.preventDefault();
        closeMobileMenu();
        navigate(targetUrl, { push: true, fallback: true });
    }

    // A form shown before its page's scripts have run would be sent by the browser itself: the visitor's
    // name and number would go into the web address and the enquiry nowhere. It is held, and sent again
    // once the scripts have set it up. (Listens on window, so it runs before any other submit listener.)
    function holdEarlySubmit(event) {
        if (!routeScriptsPending || !outlet || !outlet.contains(event.target)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        heldSubmit = event.target;
    }

    function releaseHeldSubmit() {
        routeScriptsPending = false;
        var form = heldSubmit;
        heldSubmit = null;
        if (form && form.isConnected && typeof form.requestSubmit === 'function') form.requestSubmit();
    }

    // Back/forward between #sections of the page already shown: scroll, and leave the content
    // and its working scripts alone.
    function showSection(url, state) {
        navigationSequence += 1;
        if (activeRequest) activeRequest.abort();
        activeRequest = null;
        setProgress(false);
        var saved = state && Number.isFinite(state.kzScrollY) && state.kzScrollRestore !== false;
        var section = elementForHash(url.hash);
        if (saved) scrollToInstant(state.kzScrollY);
        else if (section) section.scrollIntoView({ block: 'start' });
        else scrollToInstant(0);
    }

    function onPopState(event) {
        if (event[routeEventMarker]) return;
        event[routeEventMarker] = true;
        var currentUrl = new URL(window.location.href);
        var shownUrl = new URL(baseUrl);
        if (currentUrl.pathname === shownUrl.pathname && currentUrl.search === shownUrl.search) {
            showSection(currentUrl, event.state);
            return;
        }
        if (needsFullLoad(currentUrl)) {
            window.location.reload();
            return;
        }
        if (event.state && Number.isFinite(event.state.kzScrollY)) {
            navigate(currentUrl, {
                push: false,
                scrollY: event.state.kzScrollY,
                restoreScroll: event.state.kzScrollRestore !== false,
                fallback: true
            });
        } else {
            navigate(currentUrl, { push: false, fallback: true });
        }
    }

    function start() {
        if (FULL_LOAD_PAGE.test(window.location.pathname) || !prepareInitialPage()) return;
        document.addEventListener('click', onLinkClick, true);
        window.addEventListener('submit', holdEarlySubmit, true);
        // Run ahead of legacy route listeners and claim each history event once.
        window.addEventListener('popstate', onPopState, true);
        history.scrollRestoration = 'manual';
        window.KezzaSoftNavigation = {
            navigate: function (url) {
                navigate(new URL(url, window.location.href), { push: true, fallback: true });
            }
        };
    }

    start();
})();
