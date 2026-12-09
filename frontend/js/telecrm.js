/**
 * Kezza Hair & Skin Clinic — TeleCRM Integration Module
 *
 * Official TeleCRM Async API v2 Integration
 * Browser posts to /api/telecrm-lead; the server forwards to TeleCRM.
 * Docs: https://docs.telecrm.in/async-api/create-or-update-lead
 *
 * Supports:
 *  - Website form delivery to TeleCRM and Google Sheets through the site's APIs
 *  - Contact page form (#contactForm, sent by whatsapp-form.js) and treatment and doctor pages
 *    (.pg-lead-form, sent by treatment-page.js)
 *  - AI face scanner & modal leads
 *  - Custom programmatic calls via window.KezzaTeleCRM.sendLead(data)
 */
(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define([], factory);
    } else if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else if (!root.KezzaTeleCRM) {
        root.KezzaTeleCRM = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    // ── CONFIGURATION ─────────────────────────────────────────────────────────
    var CONFIG = {
        // Same-origin endpoint. The TeleCRM token stays on the server and
        // must never be added to this file.
        endpoint: '/api/telecrm-lead',

        // Global enable/disable flag
        enabled: true,

        // Request timeout in milliseconds
        timeoutMs: 15000,

        // Debug logging (set to true in development)
        debug: false
    };

    function log() {
        if (CONFIG.debug && typeof console !== 'undefined' && console.log) {
            console.log.apply(console, ['[TeleCRM]'].concat(Array.prototype.slice.call(arguments)));
        }
    }

    function warn() {
        if (typeof console !== 'undefined' && console.warn) {
            console.warn.apply(console, ['[TeleCRM]'].concat(Array.prototype.slice.call(arguments)));
        }
    }

    function error() {
        if (typeof console !== 'undefined' && console.error) {
            console.error.apply(console, ['[TeleCRM]'].concat(Array.prototype.slice.call(arguments)));
        }
    }

    // ── PHONE NUMBER FORMATTING ──────────────────────────────────────────────
    // TeleCRM expects Indian mobile numbers with country code: 91XXXXXXXXXX
    function formatPhone(phone) {
        if (!phone) return '';
        var digits = String(phone).replace(/\D/g, '');
        if (digits.length === 10 && /^[6-9]/.test(digits)) {
            return '91' + digits;
        }
        if (digits.length === 11 && digits.charAt(0) === '0') {
            return '91' + digits.slice(1);
        }
        if (digits.length === 12 && digits.indexOf('91') === 0) {
            return digits;
        }
        return digits;
    }

    // ── PAYLOAD BUILDER ──────────────────────────────────────────────────────
    function buildPayload(raw) {
        raw = raw || {};
        var phone = formatPhone(raw.phone || raw.whatsapp || raw.WhatsApp || raw.mobile || '');
        var name = (raw.name || raw.Name || raw.fullName || 'Consultation Inquirer').trim();
        var city = raw.city || raw.location || raw.patientLocation || raw.clinic || 'Jaipur';
        var clinic = raw.clinic || raw.Clinic || raw.location || 'Jaipur';
        var treatment = raw.treatment || raw.Treatment || raw.service || raw.procedure || 'General Consultation';
        var category = raw.category || raw.Category || raw.department || raw.Department || 'Consultation';
        var email = raw.email || raw.Email || '';
        var leadId = raw.leadId || raw.consultationId || raw['Lead ID'] || ('KEZZA-' + new Date().getFullYear() + '-' + Math.floor(1000 + Math.random() * 9000));
        var preferredSlot = raw.preferredSlot || raw.preferredTime || raw['Preferred Slot'] || 'Any Time (9 AM – 8 PM)';
        var pageUrl = raw.page || (typeof window !== 'undefined' && window.location ? window.location.href : '');
        var source = raw.source || raw.Source || ('Website Form (' + (typeof window !== 'undefined' && window.location ? window.location.pathname : '/') + ')');
        var specialist = raw.specialist || raw.doctor || '';
        var userMessage = raw.message || raw.concern || raw.concernDetails || '';

        // Comprehensive note for the TeleCRM calling dashboard
        var summaryNotes = [
            'Lead Reference: ' + leadId,
            'Treatment: ' + treatment,
            'Category: ' + category,
            'Clinic: ' + clinic + (city && city !== clinic ? ' (City: ' + city + ')' : ''),
            'Preferred Slot: ' + preferredSlot,
            specialist ? 'Specialist: ' + specialist : '',
            userMessage ? 'User Message: ' + userMessage : '',
            'Source: ' + source,
            'Page: ' + pageUrl
        ].filter(Boolean).join(' | ');

        var fields = {
            name: name,
            phone: phone
        };

        if (email) fields.email = email;
        if (city) fields.city = city;
        if (clinic) fields.clinic = clinic;
        if (treatment) fields.treatment = treatment;
        if (category) fields.category = category;
        if (source) fields.source = source;
        if (preferredSlot) fields.preferred_slot = preferredSlot;
        if (leadId) fields.lead_id = leadId;
        fields.notes = summaryNotes;

        return {
            fields: fields,
            actions: [
                {
                    type: 'SYSTEM_NOTE',
                    fields: {
                        note: summaryNotes
                    }
                }
            ]
        };
    }

    // ── SEND LEAD TO TELECRM ASYNC API ───────────────────────────────────────
    function sendLead(leadData) {
        if (!CONFIG.enabled) {
            log('Integration disabled via CONFIG.enabled = false');
            return Promise.resolve({ success: false, reason: 'disabled' });
        }

        var payload = buildPayload(leadData);
        if (!payload.fields.phone) {
            warn('Cannot send lead without a valid phone number', leadData);
            return Promise.resolve({ success: false, reason: 'missing_phone' });
        }

        var url = CONFIG.endpoint;
        log('Sending lead to:', url, payload);

        var controller = typeof AbortController === 'function' ? new AbortController() : null;
        var timeoutId = null;

        var fetchPromise = new Promise(function (resolve) {
            if (controller) {
                timeoutId = setTimeout(function () {
                    controller.abort();
                    warn('Request timed out after ' + CONFIG.timeoutMs + 'ms');
                    resolve({ success: false, reason: 'timeout' });
                }, CONFIG.timeoutMs);
            }

            fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
                // Forms move on right after sending (confirmation page, WhatsApp): keep the request going.
                keepalive: true,
                signal: controller ? controller.signal : undefined
            })
            .then(function (response) {
                if (timeoutId) clearTimeout(timeoutId);
                return response.text().then(function (text) {
                    var parsed = null;
                    try {
                        parsed = JSON.parse(text);
                    } catch (e) {
                        parsed = { raw: text };
                    }

                    if (response.ok) {
                        log('Lead successfully synced to TeleCRM:', parsed);
                        resolve({
                            success: true,
                            status: parsed.status || 'Created',
                            leadIds: parsed.modifiedLeadIds || [],
                            data: parsed
                        });
                    } else if (response.status === 403 && (text.indexOf('ENTERPRISE_LICENSE_EXPIRED') !== -1 || (parsed && parsed.error === 'ENTERPRISE_LICENSE_EXPIRED'))) {
                        // Account license status notice: don't break user flow
                        warn('TeleCRM account enterprise license is currently expired or pending renewal in TeleCRM dashboard. Payload verified and ready.', parsed);
                        resolve({
                            success: false,
                            status: 403,
                            reason: 'ENTERPRISE_LICENSE_EXPIRED',
                            message: 'Enterprise license expired in TeleCRM dashboard',
                            data: parsed
                        });
                    } else {
                        warn('TeleCRM returned HTTP ' + response.status + ':', text);
                        resolve({
                            success: false,
                            status: response.status,
                            reason: 'http_error',
                            data: parsed
                        });
                    }
                });
            })
            .catch(function (err) {
                if (timeoutId) clearTimeout(timeoutId);
                warn('Network error pushing to TeleCRM:', err && err.message ? err.message : err);
                resolve({
                    success: false,
                    reason: 'network_error',
                    error: err && err.message ? err.message : String(err)
                });
            });
        });

        return fetchPromise;
    }

    var leadRequests = new WeakMap();

    async function submitWebsiteLead(form, lead) {
        var timeout;
        try {
            // Reuse the reference when an unchanged submission is retried after a timeout.
            var signature = JSON.stringify(lead);
            var request = leadRequests.get(form);
            if (!request || request.signature !== signature) {
                var random = globalThis.crypto.getRandomValues(new Uint32Array(3));
                var reference = Array.from(random, function(value) { return value.toString(16).padStart(8, '0'); }).join('');
                request = { signature: signature, leadId: 'KEZZA-' + new Date().getFullYear() + '-' + reference };
                leadRequests.set(form, request);
            }
            var payload = Object.assign({}, lead, { leadId: request.leadId });
            Promise.resolve().then(function() { return sendLead(payload); }).catch(function() {});

            var controller = new AbortController();
            timeout = setTimeout(function() { controller.abort(); }, 18000);
            var response = await fetch('/api/lead', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
                signal: controller.signal
            });
            var data = response.ok ? await response.json() : null;
            if (data && data.sheetSynced === true && data.leadId) return data;
        } catch (error) {
            // The form can still offer the direct WhatsApp action.
        } finally {
            clearTimeout(timeout);
        }
        return null;
    }

    // These two forms go on to WhatsApp after the clinic website records the request.
    var AUTO_FORMS = '#consultationBookingForm, #electrolysisBookingForm';
    var pending = new WeakSet();
    var attached = false;

    async function submitWhatsAppForm(event) {
        var form = event.target;
        if (!form || typeof form.matches !== 'function' || !form.matches(AUTO_FORMS) || event.defaultPrevented) return;
        event.preventDefault();
        if (pending.has(form) || !form.reportValidity()) return;

        var inputs = form.elements;
        var name = inputs.namedItem('name').value.trim();
        if (name.length < 2) {
            inputs.namedItem('name').focus();
            return;
        }
        var phone = inputs.namedItem('phone').value;
        var branch = inputs.namedItem('branch').value;
        var clinic = branch.charAt(0).toUpperCase() + branch.slice(1).toLowerCase();
        var service = inputs.namedItem('service') || inputs.namedItem('zone');
        var selection = service.selectedOptions[0]?.textContent.trim() || '';
        var lead = {
            name: name,
            phone: phone,
            clinic: clinic,
            category: form.dataset.department,
            treatment: form.dataset.treatment,
            concern: selection,
            source: form.dataset.source,
            consent: true
        };

        var button = form.querySelector('button[type="submit"]');
        var label = button.innerHTML;
        pending.add(form);
        button.disabled = true;
        button.textContent = 'Sending request…';
        try {
            var receipt = await submitWebsiteLead(form, lead);
            if (!form.isConnected) return;
            var message = 'Hi Kezza Clinic, I would like to book a ' + lead.treatment +
                ' consultation for ' + name + ' at the ' + clinic + ' clinic.';
            if (form.id === 'consultationBookingForm') message += '\nCallback number: ' + phone;
            if (selection) message += '\nService or area: ' + selection;
            if (receipt) message += '\nReference: ' + receipt.leadId;
            window.location.assign('https://wa.me/919284517427?text=' + encodeURIComponent(message));
        } finally {
            button.disabled = false;
            button.innerHTML = label;
            pending.delete(form);
        }
    }

    function autoAttach() {
        if (typeof document === 'undefined' || attached) return;
        attached = true;

        // Listen to custom kezza:lead event for decoupled architectures
        document.addEventListener('kezza:lead', function (event) {
            if (event && event.detail) {
                sendLead(event.detail);
            }
        });

        // One listener on the document instead of one per form: a page opened through soft navigation
        // brings new forms after this script has run.
        document.addEventListener('submit', submitWhatsAppForm);
    }

    if (typeof document !== 'undefined') {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', autoAttach);
        } else {
            autoAttach();
        }
    }

    // ── PUBLIC API EXPORT ────────────────────────────────────────────────────
    return {
        CONFIG: CONFIG,
        sendLead: sendLead,
        submitWebsiteLead: submitWebsiteLead,
        buildPayload: buildPayload,
        formatPhone: formatPhone,
        autoAttach: autoAttach
    };
}));
