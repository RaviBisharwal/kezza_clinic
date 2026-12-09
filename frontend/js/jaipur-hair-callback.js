(function () {
    'use strict';

    if (document.documentElement.dataset.jaipurCallbackReady) return;
    document.documentElement.dataset.jaipurCallbackReady = 'true';

    var pending = new WeakSet();
    var accepted = new WeakSet();
    var sourceLabel = 'Jaipur Hair Transplant Callback';
    var messages = {
        en: {
            name: 'Enter your name.',
            phone: 'Enter a valid Indian WhatsApp number.',
            sending: 'Sending your request…',
            received: 'Request received. The Jaipur team will call or message you during clinic hours. Reference: ',
            failed: 'We could not confirm your request. Try again or message the Jaipur team on WhatsApp.'
        },
        hi: {
            name: 'अपना नाम लिखें।',
            phone: 'सही भारतीय WhatsApp नंबर लिखें।',
            sending: 'आपका अनुरोध भेजा जा रहा है…',
            received: 'अनुरोध मिल गया है। जयपुर टीम क्लिनिक के समय में आपको कॉल या WhatsApp करेगी। रेफ़रेंस ',
            failed: 'अनुरोध की पुष्टि नहीं हो सकी। फिर कोशिश करें या जयपुर टीम को WhatsApp करें।'
        }
    };

    function normalizePhone(value) {
        return value.replace(/\D/g, '').replace(/^(?:91|0)(?=[6-9]\d{9}$)/, '');
    }

    function campaignChannel() {
        var url = new URL(window.location.href);
        var referrerUrl = document.referrer ? new URL(document.referrer) : null;
        // A visitor from Maps lands on the Jaipur branch page before following its callback link.
        var campaignUrl = !url.searchParams.has('utm_source') && referrerUrl?.origin === url.origin ? referrerUrl : url;
        var source = (campaignUrl.searchParams.get('utm_source') || '').toLowerCase();
        var medium = (campaignUrl.searchParams.get('utm_medium') || '').toLowerCase();
        var referrer = referrerUrl?.hostname || '';
        if (source === 'google' && ['cpc', 'ppc', 'paidsearch'].includes(medium)) return 'Google Search';
        if (['google_business_profile', 'gmb', 'google_maps'].includes(source)) return 'Google Business Profile';
        if (['instagram', 'facebook', 'youtube'].includes(source) ||
            /(?:^|\.)(?:instagram|facebook|youtube)\.com$/.test(referrer)) return 'Social';
        if ((source === 'google' && medium === 'organic') || /(?:^|\.)google\.(?:com|co\.in|in)$/.test(referrer)) {
            return 'Google Organic';
        }
        if (medium === 'referral' || (referrer && referrer !== url.hostname)) return 'Referral';
        return 'Direct';
    }

    function recordConfirmedCallback() {
        if (typeof window.gtag !== 'function') return;
        try {
            window.gtag('event', 'kezza_callback_confirmed', {
                page_location: window.location.origin + window.location.pathname
            });
        } catch (_) {
            // The request is already saved if collection is blocked.
        }
    }

    document.addEventListener('submit', async function (event) {
        var form = event.target;
        if (!form || !form.matches || !form.matches('form[data-kezza-callback]')) return;
        event.preventDefault();
        if (pending.has(form) || accepted.has(form) || !form.reportValidity()) return;

        var name = form.elements.namedItem('name');
        var phone = form.elements.namedItem('phone');
        var consent = form.elements.namedItem('consent');
        var honeypot = form.elements.namedItem('kz_hp');
        var status = form.querySelector('[data-callback-status]');
        var fallback = form.querySelector('[data-callback-fallback]');
        var button = form.querySelector('button[type="submit"]');
        var copy = form.dataset.locale === 'hi' ? messages.hi : messages.en;
        var mobile = normalizePhone(phone.value);

        if (honeypot && honeypot.value.trim()) return;
        if (!consent.checked) return;
        if (name.value.trim().length < 2) {
            status.textContent = copy.name;
            status.dataset.state = 'error';
            name.focus();
            return;
        }
        if (!/^[6-9]\d{9}$/.test(mobile)) {
            status.textContent = copy.phone;
            status.dataset.state = 'error';
            phone.focus();
            return;
        }

        pending.add(form);
        button.disabled = true;
        if (fallback) fallback.hidden = true;
        status.textContent = copy.sending;
        status.dataset.state = 'pending';
        try {
            var receipt = await window.KezzaTeleCRM?.submitWebsiteLead(form, {
                name: name.value.trim(),
                phone: mobile,
                clinic: form.dataset.clinic,
                category: 'Hair',
                department: 'Hair',
                treatment: form.dataset.treatment,
                source: sourceLabel + ' (' + campaignChannel() + ')',
                page: window.location.origin + window.location.pathname,
                consent: true
            });
            if (!receipt || !receipt.leadId || /-SPAM$/i.test(receipt.leadId)) throw new Error('Callback receipt missing');
            accepted.add(form);
            form.reset();
            status.textContent = copy.received + receipt.leadId;
            status.dataset.state = 'success';
            recordConfirmedCallback();
        } catch (_) {
            status.textContent = copy.failed;
            status.dataset.state = 'error';
            if (fallback) fallback.hidden = false;
        } finally {
            pending.delete(form);
            button.disabled = accepted.has(form);
        }
    });
}());
