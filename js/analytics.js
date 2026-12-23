/* KiteLearn analytics integrations.
 * GA4 loads only after explicit analytics opt-in. Optional Clarity, Google Ads
 * and Meta integrations remain disabled until real account IDs are supplied.
 */
(function () {
    "use strict";

    const CONFIG = {
        ga4MeasurementId: "G-664MNZY7MG",
        clarityProjectId: "",       // Add the real Microsoft Clarity project ID.
        googleAdsConversionId: "",  // Example format: AW-123456789
        googleAdsSignUpLabel: "",   // Conversion label from Google Ads.
        metaPixelId: ""             // Add the real Meta Pixel ID.
    };

    const safeStore = {
        get(key) { try { return window.localStorage.getItem(key); } catch (_) { return null; } },
        set(key, value) { try { window.localStorage.setItem(key, value); } catch (_) {} },
        getSession(key) { try { return window.sessionStorage.getItem(key); } catch (_) { return null; } },
        setSession(key, value) { try { window.sessionStorage.setItem(key, value); } catch (_) {} }
    };

    function sendGoogleAdsSignUp() {
        if (!CONFIG.googleAdsConversionId || !CONFIG.googleAdsSignUpLabel || typeof window.gtag !== "function") return;
        window.gtag("event", "conversion", {
            send_to: `${CONFIG.googleAdsConversionId}/${CONFIG.googleAdsSignUpLabel}`
        });
    }

    function sendMetaEvent(name, params) {
        if (typeof window.fbq === "function") window.fbq("track", name, params || {});
    }

    function hasAnalyticsConsent() {
        return safeStore.get("kitelearn_analytics_consent") === "granted";
    }

    function loadGoogleAnalytics() {
        if (!hasAnalyticsConsent() || window.__kitelearnGaLoaded) return;
        window.__kitelearnGaLoaded = true;
        window.dataLayer = window.dataLayer || [];
        window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
        window.gtag("js", new Date());
        window.gtag("config", CONFIG.ga4MeasurementId, { anonymize_ip: true });
        const script = document.createElement("script");
        script.async = true;
        script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(CONFIG.ga4MeasurementId)}`;
        document.head.appendChild(script);
    }

    function track(name, params) {
        if (!hasAnalyticsConsent()) return;
        const data = params || {};
        if (typeof window.gtag === "function") window.gtag("event", name, data);
        window.dataLayer = window.dataLayer || [];
        window.dataLayer.push({ event: `kitelearn_${name}`, ...data });

        if (name === "sign_up") {
            sendGoogleAdsSignUp();
            sendMetaEvent("CompleteRegistration", { content_name: "KiteLearn account" });
        } else if (name === "lesson_start") {
            sendMetaEvent("ViewContent", { content_name: "KiteLearn lesson" });
        } else if (name === "lesson_complete") {
            sendMetaEvent("CompleteTutorial", { content_name: "KiteLearn lesson" });
        }
    }

    window.KiteLearnAnalytics = {
        track,
        getAnalyticsConsent: hasAnalyticsConsent,
        setAnalyticsConsent(granted) {
            safeStore.set("kitelearn_analytics_consent", granted ? "granted" : "denied");
            if (granted) {
                loadGoogleAnalytics();
                this.trackReturnVisit();
                document.dispatchEvent(new CustomEvent("kitelearn:analytics-consent-granted"));
            }
            const banner = document.getElementById("kitelearn-analytics-consent");
            if (banner) banner.hidden = true;
        },
        trackReturnVisit() {
            const now = Date.now();
            const lastVisit = Number(safeStore.get("kl_last_visit") || 0);
            const isReturning = lastVisit > 0 && (now - lastVisit) > 30 * 60 * 1000;
            safeStore.set("kl_last_visit", String(now));
            if (isReturning && !safeStore.getSession("kl_return_visit_sent")) {
                safeStore.setSession("kl_return_visit_sent", "1");
                track("return_visit");
            }
        },
        config: CONFIG
    };

    // Optional third-party analytics/advertising integrations remain disabled unless
    // separately configured and must also respect the user's analytics choice.
    if (hasAnalyticsConsent()) loadGoogleAnalytics();

    // Microsoft Clarity: activated only after the real project ID is configured.
    if (hasAnalyticsConsent() && CONFIG.clarityProjectId) {
        (function (c, l, a, r, i, t, y) {
            c[a] = c[a] || function () { (c[a].q = c[a].q || []).push(arguments); };
            t = l.createElement(r); t.async = 1; t.src = "https://www.clarity.ms/tag/" + i;
            y = l.getElementsByTagName(r)[0]; y.parentNode.insertBefore(t, y);
        })(window, document, "clarity", "script", CONFIG.clarityProjectId);
    }

    // Meta Pixel: activated only after the real Pixel ID is configured.
    if (hasAnalyticsConsent() && CONFIG.metaPixelId) {
        !function (f, b, e, v, n, t, s) {
            if (f.fbq) return; n = f.fbq = function () {
                n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments);
            };
            if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = "2.0";
            n.queue = []; t = b.createElement(e); t.async = !0; t.src = v;
            s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s);
        }(window, document, "script", "https://connect.facebook.net/en_US/fbevents.js");
        window.fbq("init", CONFIG.metaPixelId);
        window.fbq("track", "PageView");
    }

    function ensureConsentBanner() {
        let banner = document.getElementById("kitelearn-analytics-consent");
        if (!banner) {
            const style = document.createElement("style");
            style.id = "kitelearn-analytics-consent-style";
            style.textContent = `
                .kitelearn-consent-banner{position:fixed;z-index:10000;left:50%;bottom:16px;transform:translateX(-50%);width:min(92vw,780px);box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;gap:18px;padding:16px;border:1px solid #e2e8f0;border-radius:14px;background:#fff;color:#111827;box-shadow:0 12px 36px rgba(15,23,42,.18);font:14px/1.45 Arial,sans-serif}
                .kitelearn-consent-banner[hidden]{display:none!important}.kitelearn-consent-banner p{margin:4px 0 0;color:#475569}.kitelearn-consent-banner a{color:#2563eb}.kitelearn-consent-actions{display:flex;gap:8px;flex-shrink:0}.kitelearn-consent-actions button{border:1px solid #d1d5db;border-radius:8px;padding:9px 13px;background:#fff;color:#111827;font-weight:600;cursor:pointer}.kitelearn-consent-actions button:last-child{background:#111827;border-color:#111827;color:#fff}
                @media(max-width:620px){.kitelearn-consent-banner{left:12px;right:12px;bottom:12px;transform:none;width:auto;display:block}.kitelearn-consent-actions{margin-top:12px;justify-content:flex-end}}
            `;
            document.head.appendChild(style);
            banner = document.createElement("section");
            banner.id = "kitelearn-analytics-consent";
            banner.className = "kitelearn-consent-banner";
            banner.setAttribute("aria-label", "Analytics preferences");
            banner.hidden = true;
            banner.innerHTML = '<div><strong>Help improve KiteLearn?</strong><p>Allow optional Google Analytics to measure visits and learning engagement. Essential sign-in and learning functions work either way. <a href="/privacy.html">Read the Privacy Policy</a>.</p></div><div class="kitelearn-consent-actions"><button type="button" id="kitelearn-analytics-reject">No thanks</button><button type="button" id="kitelearn-analytics-accept">Allow analytics</button></div>';
            document.body.appendChild(banner);
        }
        const accept = document.getElementById("kitelearn-analytics-accept");
        const reject = document.getElementById("kitelearn-analytics-reject");
        if (accept && !accept.dataset.analyticsBound) {
            accept.dataset.analyticsBound = "1";
            accept.addEventListener("click", () => window.KiteLearnAnalytics.setAnalyticsConsent(true));
        }
        if (reject && !reject.dataset.analyticsBound) {
            reject.dataset.analyticsBound = "1";
            reject.addEventListener("click", () => window.KiteLearnAnalytics.setAnalyticsConsent(false));
        }
        if (!safeStore.get("kitelearn_analytics_consent")) banner.hidden = false;
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", ensureConsentBanner, { once: true });
    } else {
        ensureConsentBanner();
    }
    if (hasAnalyticsConsent()) window.KiteLearnAnalytics.trackReturnVisit();

    // Load the independent PWA installation helper on all pages using this shared script.
    const installHelper = document.createElement("script");
    installHelper.src = "/js/pwa-install.js";
    installHelper.async = true;
    document.head.appendChild(installHelper);
})();
