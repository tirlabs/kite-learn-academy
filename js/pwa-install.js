/* KiteLearn home-screen installation helper. */
(function () {
    "use strict";

    const DISMISS_KEY = "kitelearn_install_prompt_dismissed_until";
    const DISMISS_DAYS = 30;
    const isStandalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
    const ua = navigator.userAgent || "";
    const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    const isMobile = isIOS || isAndroid || /Mobile/i.test(ua);

    if (isStandalone || !isMobile) return;

    // Ensure every page has the root-scoped PWA manifest, including deep links.
    if (!document.querySelector('link[rel="manifest"]')) {
        const manifest = document.createElement("link");
        manifest.rel = "manifest";
        manifest.href = "/manifest.json";
        document.head.appendChild(manifest);
    }

    // Register the root service worker from any page in the site.
    if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("/service-worker.js").catch(() => {});
    }

    let deferredPrompt = null;
    let promptElement = null;

    function wasRecentlyDismissed() {
        try {
            return Number(localStorage.getItem(DISMISS_KEY) || 0) > Date.now();
        } catch (_) {
            return false;
        }
    }

    function dismissPrompt() {
        try {
            localStorage.setItem(DISMISS_KEY, String(Date.now() + DISMISS_DAYS * 24 * 60 * 60 * 1000));
        } catch (_) {}
        if (promptElement) promptElement.remove();
        promptElement = null;
    }

    function instructions() {
        if (isIOS) {
            return 'Tap the <strong>Share</strong> button in your browser, then choose <strong> Add to Home Screen</strong>.';
        }
        if (isAndroid && !deferredPrompt) {
            return 'Open your browser menu <strong>⋮</strong>, then choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.';
        }
        return 'Keep KiteLearn handy on your home screen and open your lessons anytime.';
    }

    function renderPrompt() {
        if (promptElement || wasRecentlyDismissed()) return;

        promptElement = document.createElement("section");
        promptElement.className = "kitelearn-install-prompt";
        promptElement.setAttribute("role", "dialog");
        promptElement.setAttribute("aria-label", "Install KiteLearn");
        promptElement.innerHTML = `
            <div class="kitelearn-install-mark">
                <img class="kitelearn-install-icon" src="/icons/icon-192.png" alt="" aria-hidden="true">
            </div>
            <div class="kitelearn-install-copy">
                <span class="kitelearn-install-eyebrow">LEARN ANYTIME</span>
                <strong>Take KiteLearn with you</strong>
                <p>${instructions()}</p>
            </div>
            <div class="kitelearn-install-actions">
                <button type="button" class="kitelearn-install-dismiss">Not now</button>
                ${deferredPrompt ? '<button type="button" class="kitelearn-install-action">Install app</button>' : ""}
            </div>`;
        document.body.appendChild(promptElement);

        promptElement.querySelector(".kitelearn-install-dismiss").addEventListener("click", dismissPrompt);
        const installButton = promptElement.querySelector(".kitelearn-install-action");
        if (installButton) {
            installButton.addEventListener("click", async () => {
                if (!deferredPrompt) return;
                deferredPrompt.prompt();
                const result = await deferredPrompt.userChoice;
                deferredPrompt = null;
                if (result && result.outcome === "accepted") {
                    if (promptElement) promptElement.remove();
                    promptElement = null;
                } else if (installButton.isConnected) {
                    installButton.remove();
                }
            });
        }
    }

    function addStyles() {
        if (document.getElementById("kitelearn-install-prompt-style")) return;
        const style = document.createElement("style");
        style.id = "kitelearn-install-prompt-style";
        style.textContent = `
            .kitelearn-install-prompt{
                position:fixed;z-index:10050;left:50%;bottom:calc(24px + env(safe-area-inset-bottom));
                transform:translateX(-50%);width:min(92vw,650px);box-sizing:border-box;
                display:grid;grid-template-columns:64px minmax(0,1fr) auto;align-items:center;gap:18px;
                padding:22px 24px;border:1px solid #e4eaf5;border-radius:24px;
                background:rgba(255,255,255,.98);color:#17233f;
                box-shadow:0 18px 55px rgba(20,38,74,.16),0 3px 10px rgba(20,38,74,.05);
                font-family:inherit;backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px)
            }
            .kitelearn-install-mark{width:64px;height:64px;display:grid;place-items:center;overflow:hidden;
                border-radius:18px;background:#f1f5ff;border:1px solid #e4eaf5}
            .kitelearn-install-icon{display:block;width:52px;height:52px;object-fit:contain}
            .kitelearn-install-copy{min-width:0}
            .kitelearn-install-eyebrow{display:block;margin:0 0 5px;color:#2563eb;font-size:10px;
                line-height:1.2;font-weight:800;letter-spacing:1.35px}
            .kitelearn-install-copy strong{display:block;font-size:18px;line-height:1.3;font-weight:750;letter-spacing:-.25px;color:#17233f}
            .kitelearn-install-copy p{margin:6px 0 0;color:#647086;font-size:14px;line-height:1.5;overflow-wrap:break-word}
            .kitelearn-install-copy p strong{display:inline;font-size:inherit;line-height:inherit;font-weight:700;color:#34435f;letter-spacing:0}
            .kitelearn-install-actions{display:flex;align-items:center;justify-content:flex-end;gap:8px;white-space:nowrap}
            .kitelearn-install-actions button{min-height:42px;border:0;border-radius:12px;padding:0 14px;
                background:transparent;color:#647086;font-family:inherit;font-size:13px;font-weight:650;cursor:pointer}
            .kitelearn-install-actions button:focus-visible{outline:3px solid rgba(37,99,235,.35);outline-offset:2px}
            .kitelearn-install-actions .kitelearn-install-action{padding:0 18px;background:#2563eb;color:#fff;
                box-shadow:0 5px 12px rgba(37,99,235,.2)}
            .kitelearn-install-actions .kitelearn-install-action:hover{background:#1d4ed8}
            @media(max-width:680px){
                .kitelearn-install-prompt{left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));
                    transform:none;width:auto;grid-template-columns:52px minmax(0,1fr);gap:12px 14px;
                    padding:17px;border-radius:20px}
                .kitelearn-install-mark{width:52px;height:52px;border-radius:15px}
                .kitelearn-install-icon{width:43px;height:43px}
                .kitelearn-install-copy strong{font-size:16px}
                .kitelearn-install-copy p{font-size:13px;line-height:1.45}
                .kitelearn-install-actions{grid-column:1 / -1;justify-content:flex-end;padding-top:2px}
                .kitelearn-install-actions button{min-height:40px}
            }
            @media(max-width:360px){
                .kitelearn-install-prompt{padding:14px;gap:10px 11px}
                .kitelearn-install-copy strong{font-size:15px}
                .kitelearn-install-copy p{font-size:12px}
            }
            @media(prefers-reduced-motion:no-preference){
                .kitelearn-install-prompt{animation:kitelearn-install-in .28s ease-out both}
                @keyframes kitelearn-install-in{from{opacity:0;transform:translate(-50%,10px)}to{opacity:1;transform:translate(-50%,0)}}
                @media(max-width:680px){@keyframes kitelearn-install-in{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:translateY(0)}}}
            }
        `;
        document.head.appendChild(style);
    }

    window.addEventListener("beforeinstallprompt", event => {
        event.preventDefault();
        deferredPrompt = event;
        if (promptElement) {
            const copy = promptElement.querySelector(".kitelearn-install-copy p");
            if (copy) copy.textContent = "Add KiteLearn to your home screen for quick access to your lessons.";
            if (!promptElement.querySelector(".kitelearn-install-action")) {
                const button = document.createElement("button");
                button.type = "button";
                button.className = "kitelearn-install-action";
                button.textContent = "Install";
                promptElement.querySelector(".kitelearn-install-actions").appendChild(button);
                button.addEventListener("click", async () => {
                    if (!deferredPrompt) return;
                    deferredPrompt.prompt();
                    const result = await deferredPrompt.userChoice;
                    deferredPrompt = null;
                    if (result && result.outcome === "accepted") dismissPrompt();
                    else button.remove();
                });
            }
        }
    });

    window.addEventListener("appinstalled", () => {
        if (promptElement) promptElement.remove();
        promptElement = null;
    });

    function init() {
        if (wasRecentlyDismissed()) return;
        addStyles();
        window.setTimeout(renderPrompt, 2500);
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init, { once: true });
    } else {
        init();
    }
})();
