"use client";

import { useEffect, useState } from "react";
import { Download, X } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

function isStandaloneMode(): boolean {
  if (typeof window === "undefined") return false;
  const mq = window.matchMedia?.("(display-mode: standalone)").matches ?? false;
  const iosStandalone =
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return mq || iosStandalone;
}

export function PwaManager() {
  const [mounted, setMounted] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [showHint, setShowHint] = useState(false);

  useEffect(() => {
    setMounted(true);
    setInstalled(isStandaloneMode());

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Silent failure in restricted/private contexts
      });
    }

    const mq = window.matchMedia?.("(display-mode: standalone)");
    const onDisplayChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setInstalled(true);
        setDeferredPrompt(null);
        setShowHint(false);
      }
    };
    mq?.addEventListener?.("change", onDisplayChange);

    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const onAppInstalled = () => {
      setInstalled(true);
      setDeferredPrompt(null);
      setShowHint(false);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);

    return () => {
      mq?.removeEventListener?.("change", onDisplayChange);
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  if (!mounted || installed) return null;

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === "accepted") {
          setInstalled(true);
        }
      } finally {
        setDeferredPrompt(null);
        setShowHint(false);
      }
      return;
    }
    setShowHint((prev) => !prev);
  };

  return (
    <div className="fixed right-4 bottom-4 z-50 flex flex-col items-end gap-2">
      {showHint && (
        <div
          role="dialog"
          aria-label="Install ReturnDesk app instructions"
          className="w-64 rounded-md border border-rule-strong bg-surface p-3 text-xs text-ink shadow-lg"
        >
          <div className="flex items-start justify-between gap-2">
            <span className="font-semibold text-ink">Install ReturnDesk</span>
            <button
              type="button"
              onClick={() => setShowHint(false)}
              aria-label="Close install instructions"
              className="rounded-sm p-0.5 text-ink-tertiary hover:bg-surface-muted hover:text-ink"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="mt-1.5 leading-5 text-ink-secondary">
            Use your browser menu to install: in Chrome/Edge click the install icon in the address bar; on iOS Safari tap{" "}
            <strong className="text-ink">Share → Add to Home Screen</strong>.
          </p>
        </div>
      )}

      <button
        type="button"
        onClick={handleInstallClick}
        aria-label="Install ReturnDesk app"
        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-rule-strong bg-lavender px-3 text-xs font-semibold text-accent-on shadow-md transition-colors hover:bg-lavender-hover"
      >
        <Download className="h-3.5 w-3.5" strokeWidth={2.2} />
        <span>Install app</span>
      </button>
    </div>
  );
}
