// Runs once per visit. Soft navigation (js/soft-navigation.js) can load this file after the page has
// loaded, when the first page did not have it.
(function (init) {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(function () {
  // 1. Navbar Scroll Glassmorphism (skipped if smooth-scroll.js is already running)
  const navbar = document.querySelector(".navbar");
  if (navbar && !window.KezzaSmoothScroll) {
    let isScrolled = false, ticking = false;
    window.addEventListener("scroll", function () {
      if (!ticking) {
        requestAnimationFrame(function () {
          const scrolled = (window.pageYOffset || document.documentElement.scrollTop || 0) > 30;
          if (scrolled !== isScrolled) {
            isScrolled = scrolled;
            navbar.classList.toggle("is-scrolled", isScrolled);
            navbar.classList.toggle("scrolled", isScrolled);
          }
          ticking = false;
        });
        ticking = true;
      }
    }, { passive: true });
  }

  // 2. Lazy Loading for Images
  document.querySelectorAll("img").forEach(function (img, idx) {
    if (idx > 1 && !img.hasAttribute("loading")) {
      img.setAttribute("loading", "lazy");
    }
  });

  // 3. Dynamic Back Button for Breadcrumbs
  function ensureBackButton() {
    const breadcrumbNavs = document.querySelectorAll('.service-breadcrumbs, .sm-breadcrumbs, .dc-breadcrumbs, [aria-label="Breadcrumb"]');
    breadcrumbNavs.forEach(function (bc) {
      if (bc.querySelector('.kz-back-btn')) return;
      const ol = bc.querySelector('ol, ul');
      if (!ol) return;
      
      const isHindi = (document.documentElement.lang && document.documentElement.lang.startsWith('hi')) || window.location.pathname.startsWith('/hi/');
      const labelText = isHindi ? 'वापस' : 'Back';
      const titleText = isHindi ? 'वापस जाएँ' : 'Go Back';
      
      const btn = document.createElement('a');
      btn.className = 'kz-back-btn';
      btn.setAttribute('aria-label', titleText);
      btn.setAttribute('title', titleText);
      btn.href = 'javascript:void(0);';
      btn.innerHTML = '<i class="fas fa-arrow-left" aria-hidden="true"></i> <span>' + labelText + '</span>';
      
      const links = ol.querySelectorAll('a');
      let fallback = '/';
      if (links.length >= 2) {
        fallback = links[links.length - 1].getAttribute('href') || '/';
      } else if (links.length === 1) {
        fallback = links[0].getAttribute('href') || '/';
      }
      
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        if (window.history.length > 1 && document.referrer && document.referrer.indexOf(window.location.hostname) !== -1) {
          window.history.back();
        } else {
          window.location.href = fallback;
        }
      });
      
      let wrap = bc.querySelector('.sp-breadcrumb-wrap, .dc-breadcrumb-wrap, .sm-breadcrumb-wrap');
      if (!wrap) {
        wrap = document.createElement('div');
        wrap.className = 'sp-breadcrumb-wrap';
        wrap.style.display = 'flex';
        wrap.style.alignItems = 'center';
        wrap.style.gap = '12px';
        wrap.style.flexWrap = 'wrap';
        ol.parentNode.insertBefore(wrap, ol);
        wrap.appendChild(btn);
        wrap.appendChild(ol);
      } else {
        wrap.insertBefore(btn, wrap.firstChild);
      }
    });
  }
  ensureBackButton();
  // A page shown by soft navigation brings new breadcrumbs.
  document.addEventListener('kezza:routechange', ensureBackButton);

  // 4. Floating Back to Top Button
  function ensureBackToTop() {
    // smooth-scroll.js already provides the back-to-top button on pages that load it.
    if (window.KezzaSmoothScroll) return;
    let topBtn = document.getElementById('kzBackToTop');
    if (!topBtn) {
      topBtn = document.createElement('button');
      topBtn.type = 'button';
      topBtn.id = 'kzBackToTop';
      topBtn.setAttribute('aria-label', 'Scroll back to top');
      topBtn.setAttribute('title', 'Back to top');
      topBtn.innerHTML = '<i class="fas fa-chevron-up" aria-hidden="true"></i>';
      document.body.appendChild(topBtn);
    }
    
    topBtn.addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    
    window.addEventListener('scroll', function () {
      if ((window.pageYOffset || document.documentElement.scrollTop || 0) > 320) {
        topBtn.classList.add('is-visible');
      } else {
        topBtn.classList.remove('is-visible');
      }
    }, { passive: true });
  }
  ensureBackToTop();

  // 5. "Book Consultation" links that point at #chat-consultant open the AI chat.
  //    (quick-actions.js handles the header/drawer buttons and [data-open-chatbot-consultant].)
  document.addEventListener('click', function (e) {
    const btn = e.target.closest('a[href="#chat-consultant"]');
    if (!btn) return;
    e.preventDefault();
    if (typeof window.kezzaOpenChatConsultant === 'function') {
      window.kezzaOpenChatConsultant();
    } else if (typeof window.openKezzaChat === 'function') {
      window.openKezzaChat(true);
    }
  });

  // 6. Progressive Skeleton Shimmer for Unloaded Images across pages
  function initMediaSkeletons() {
    const frameSelectors = [
      '.hero-slideshow',
      '.gallery-carousel-card',
      '.treatment-thumb-box',
      '.kz-branch-media',
      '.ba-slider-container',
      '.service-media-frame',
      '.dc-hero-media-wrap',
      '.sm-hero-media-wrap',
      '.doctor-image-wrapper',
      '.doctor-card-img',
      '.kz-doc-mini'
    ];
    document.querySelectorAll(frameSelectors.join(',')).forEach(function (frame) {
      if (frame.dataset.kzSkelBound === '1') return;
      const img = frame.classList.contains('hero-slideshow')
        ? frame.querySelector('.slide:first-child img')
        : frame.classList.contains('ba-slider-container')
          ? frame.querySelector('img.ba-img-after')
          : frame.querySelector('img');
      if (!img) return;
      frame.dataset.kzSkelBound = '1';
      if (img.complete && img.naturalWidth > 0) return;

      frame.classList.add('kz-img-loading');
      let cleared = false;
      function finish() {
        if (cleared) return;
        cleared = true;
        frame.classList.remove('kz-img-loading');
        frame.classList.add('kz-img-ready');
      }
      img.addEventListener('load', finish, { once: true });
      img.addEventListener('error', finish, { once: true });
      setTimeout(finish, 4000);
    });
  }
  initMediaSkeletons();
  document.addEventListener('kezza:routechange', initMediaSkeletons);
});
