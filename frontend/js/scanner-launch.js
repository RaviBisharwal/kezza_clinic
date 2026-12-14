/* Shared AI Face & Scalp Scanner launcher (lazy-loads scanner modal + lead capture). */
(function () {
  'use strict';

  var MODAL_CSS_SRC = '/css/bundle-scanner-modal.min.css?v=d9a3dc0c';
  var MODAL_JS_SRC = '/js/scanner-modal.min.js?v=eabe71ee';
  var loadPromise = null;

  function loadScannerModalAssets() {
    if (window.KezzaScannerModal && typeof window.KezzaScannerModal.open === 'function') {
      return Promise.resolve();
    }
    if (loadPromise) return loadPromise;

    loadPromise = new Promise(function (resolve, reject) {
      if (!document.querySelector('link[href*="/css/bundle-scanner-modal"]')) {
        var link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = MODAL_CSS_SRC;
        document.head.appendChild(link);
      }

      var existingScript = document.querySelector('script[src*="/js/scanner-modal"]');
      if (existingScript) {
        if (window.KezzaScannerModal) {
          resolve();
          return;
        }
        existingScript.addEventListener('load', function () {
          if (window.KezzaScannerModal) resolve();
          else reject(new Error('AI Scanner failed to initialize'));
        }, { once: true });
        existingScript.addEventListener('error', function () {
          reject(new Error('AI Scanner script failed to load'));
        }, { once: true });
        return;
      }

      var script = document.createElement('script');
      script.src = MODAL_JS_SRC;
      script.async = true;
      script.onload = function () {
        if (window.KezzaScannerModal && typeof window.KezzaScannerModal.open === 'function') {
          resolve();
        } else {
          reject(new Error('AI Scanner failed to initialize'));
        }
      };
      script.onerror = function () {
        script.remove();
        reject(new Error('AI Scanner script failed to load'));
      };
      document.body.appendChild(script);
    }).catch(function (err) {
      loadPromise = null;
      throw err;
    });

    return loadPromise;
  }

  function closeMenusIfOpen() {
    var navMenu = document.getElementById('navMenu') || document.querySelector('.nav-links');
    var hamburger = document.getElementById('hamburger');
    var backdrop = document.getElementById('navBackdrop') || document.getElementById('drawerBackdrop');
    if (navMenu) navMenu.classList.remove('active');
    if (hamburger) {
      hamburger.classList.remove('active');
      hamburger.setAttribute('aria-expanded', 'false');
    }
    if (backdrop) backdrop.classList.remove('active');
    document.querySelectorAll('.nav-item-services-dropdown.services-dropdown-open, .nav-item-services-dropdown.dropdown-active').forEach(function (el) {
      el.classList.remove('services-dropdown-open', 'dropdown-active');
    });
    document.body.classList.remove('nav-drawer-open', 'services-menu-open');
    document.documentElement.classList.remove('nav-drawer-open');
  }

  function openKezzaScanner() {
    closeMenusIfOpen();
    if (/^\/face-scanner(?:\.html)?\/?$/i.test(window.location.pathname || '')) {
      var step1 = document.getElementById('step1');
      if (step1) {
        step1.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return Promise.resolve();
      }
    }
    return loadScannerModalAssets().then(function () {
      if (window.KezzaScannerModal && typeof window.KezzaScannerModal.open === 'function') {
        window.KezzaScannerModal.open();
      } else {
        window.location.assign('/face-scanner.html');
      }
    }).catch(function () {
      window.location.assign('/face-scanner.html');
    });
  }

  window.openKezzaScanner = openKezzaScanner;

  if (document.documentElement.dataset.kzScannerClickBound !== 'true') {
    document.documentElement.dataset.kzScannerClickBound = 'true';
    document.addEventListener('click', function (e) {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || (e.button !== 0 && e.detail !== 0)) return;
      var trigger = e.target.closest && e.target.closest('[data-open-scanner-modal], .nav-scanner-link, .dock-scan');
      if (!trigger) return;
      e.preventDefault();
      e.stopPropagation();
      openKezzaScanner();
    }, true);
  }
})();
