"use client";

import { useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export default function PwaInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isIosSafari, setIsIosSafari] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [bannerVisible, setBannerVisible] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // ignore SW registration failure
      });
    }

    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as any).standalone === true;
    setIsStandalone(standalone);
    if (standalone) return;

    const ua = window.navigator.userAgent.toLowerCase();
    const isIos = /iphone|ipad|ipod/.test(ua);
    const isSafari = /safari/.test(ua) && !/crios|fxios|edgios/.test(ua);
    if (isIos && isSafari) {
      setIsIosSafari(true);
    }

    let wasDismissed = false;
    try {
      wasDismissed = localStorage.getItem("pwa_install_dismissed") === "true";
    } catch {
      // ignore
    }

    if (isIos && isSafari && !wasDismissed) {
      setBannerVisible(true);
    }

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      if (!wasDismissed) {
        setBannerVisible(true);
      }
    };

    const handleOpenInstall = async () => {
      if (deferredPrompt) {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === "accepted") {
          setDeferredPrompt(null);
          setBannerVisible(false);
        }
      } else {
        setGuideOpen(true);
      }
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("open-pwa-install", handleOpenInstall);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("open-pwa-install", handleOpenInstall);
    };
  }, [deferredPrompt]);

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setDeferredPrompt(null);
        setBannerVisible(false);
      }
    } else {
      setGuideOpen(true);
    }
  };

  const handleDismiss = () => {
    setBannerVisible(false);
    try {
      localStorage.setItem("pwa_install_dismissed", "true");
    } catch {
      // ignore
    }
  };

  if (isStandalone) return null;

  return (
    <>
      {bannerVisible && (deferredPrompt || isIosSafari) && (
        <div className="fixed bottom-20 md:bottom-4 left-3 right-3 sm:left-auto sm:right-5 sm:max-w-sm z-40 rounded-2xl bg-surface border border-default shadow-2xl p-3.5 flex items-center justify-between gap-3 animate-in fade-in">
          <div className="flex items-center gap-3 min-w-0">
            <img src="/icon-192.png" alt="ProfitPulse" className="w-9 h-9 rounded-xl shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-primary truncate">Install ProfitPulse App</p>
              <p className="text-[11px] text-secondary truncate">
                {isIosSafari
                  ? "Tap Share → Add to Home Screen"
                  : "Add to your home screen for full-screen access"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleInstallClick}
              className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors cursor-pointer"
            >
              {deferredPrompt ? "Install" : "How"}
            </button>
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="Dismiss install prompt"
              className="w-7 h-7 rounded-lg bg-base border border-default text-muted hover:text-primary flex items-center justify-center cursor-pointer"
            >
              <i className="las la-times text-xs" />
            </button>
          </div>
        </div>
      )}

      {guideOpen && (
        <div
          className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in"
          onClick={() => setGuideOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-surface border border-default shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 border-b border-subtle flex items-center justify-between">
              <div className="flex items-center gap-3">
                <img src="/icon-192.png" alt="ProfitPulse" className="w-9 h-9 rounded-xl" />
                <div>
                  <h3 className="text-base font-bold text-primary">Install ProfitPulse App</h3>
                  <p className="text-xs text-secondary">Run full-screen on mobile or desktop</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                className="w-8 h-8 rounded-lg bg-base border border-default text-secondary hover:text-primary flex items-center justify-center cursor-pointer"
                aria-label="Close"
              >
                <i className="las la-times" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs sm:text-sm">
              <div className="rounded-xl bg-base border border-default p-3.5 space-y-1">
                <p className="font-bold text-primary flex items-center gap-2">
                  <i className="lab la-android text-emerald-500 text-base" />
                  Android (Chrome / Edge)
                </p>
                <p className="text-secondary text-xs leading-relaxed">
                  Open the live HTTPS site in Chrome, tap <strong>⋮</strong> (top-right menu) → <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                </p>
              </div>

              <div className="rounded-xl bg-base border border-default p-3.5 space-y-1">
                <p className="font-bold text-primary flex items-center gap-2">
                  <i className="lab la-apple text-primary text-base" />
                  iPhone / iPad (Safari)
                </p>
                <p className="text-secondary text-xs leading-relaxed">
                  Open in <strong>Safari</strong>, tap the <strong>Share</strong> icon (square with arrow) → <strong>Add to Home Screen</strong> → <strong>Add</strong>.
                </p>
              </div>

              <div className="rounded-xl bg-base border border-default p-3.5 space-y-1">
                <p className="font-bold text-primary flex items-center gap-2">
                  <i className="las la-desktop text-blue-500 text-base" />
                  Desktop (Chrome / Edge)
                </p>
                <p className="text-secondary text-xs leading-relaxed">
                  Click the <strong>Install icon</strong> in the right side of the browser address bar to launch ProfitPulse as a standalone window.
                </p>
              </div>
            </div>

            <div className="p-4 border-t border-subtle flex justify-end bg-base/40">
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
