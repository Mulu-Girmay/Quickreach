import { useEffect, useState } from "react";
import { Download, X } from "lucide-react";

const DISMISSED_KEY = "quickreach_pwa_prompt_dismissed";

function isStandaloneMode() {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)")?.matches === true ||
    window.navigator?.standalone === true
  );
}

export function PwaInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [dismissed, setDismissed] = useState(() => {
    try {
      return window.sessionStorage.getItem(DISMISSED_KEY) === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (isStandaloneMode()) return undefined;

    const handleBeforeInstallPrompt = (event) => {
      event.preventDefault();
      setDeferredPrompt(event);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  if (!deferredPrompt || dismissed || isStandaloneMode()) return null;

  const installApp = async () => {
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice?.outcome === "accepted") {
        setDeferredPrompt(null);
      }
    } catch {
      setDeferredPrompt(null);
    }
  };

  const dismissPrompt = () => {
    setDismissed(true);
    try {
      window.sessionStorage.setItem(DISMISSED_KEY, "1");
    } catch {
      // Ignore storage failures in restricted contexts.
    }
  };

  return (
    <aside
      aria-label="Install QuickReach app"
      className="fixed bottom-4 right-4 z-40 flex max-w-xs items-center gap-3 rounded-xl border border-border bg-page p-3 text-foreground shadow-lg"
    >
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold">Install QuickReach</p>
        <p className="text-[11px] text-muted">Quick access even on weak connections.</p>
      </div>
      <button
        type="button"
        onClick={installApp}
        className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg bg-alert px-3 text-xs font-semibold text-white hover:bg-alert-hover"
      >
        <Download size={14} />
        Install
      </button>
      <button
        type="button"
        onClick={dismissPrompt}
        aria-label="Dismiss install prompt"
        className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface hover:text-foreground"
      >
        <X size={14} />
      </button>
    </aside>
  );
}
