"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

type Platform = "ios" | "android" | "desktop" | "other";
type InstallResult = "accepted" | "dismissed" | "unavailable";

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

const PwaCtx = createContext<{
  canInstall: boolean;
  installed: boolean;
  platform: Platform;
  install: () => Promise<InstallResult>;
} | null>(null);

function detectPlatform(): Platform {
  if (typeof navigator === "undefined") return "other";
  const ua = navigator.userAgent;
  if (/iPad|iPhone|iPod/.test(ua)) return "ios";
  if (/Android/.test(ua)) return "android";
  if (/Macintosh|Windows|Linux|X11/.test(ua)) return "desktop";
  return "other";
}

function isStandalone() {
  if (typeof window === "undefined") return false;
  if (window.matchMedia("(display-mode: standalone)").matches) return true;
  if ((navigator as Navigator & { standalone?: boolean }).standalone) return true;
  // Desktop browsers report `fullscreen` for maximized/embedded windows, so only
  // trust it on mobile, where it really means "launched from the home screen".
  const mobile = /Android|iPhone|iPad|iPod/.test(navigator.userAgent);
  return mobile && window.matchMedia("(display-mode: fullscreen)").matches;
}

export function PwaProvider({ children }: { children: ReactNode }) {
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [platform, setPlatform] = useState<Platform>("other");

  useEffect(() => {
    setPlatform(detectPlatform());
    setInstalled(isStandalone());

    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPromptEvent(null);
    };
    const onDisplayChange = () => setInstalled(isStandalone());

    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    const mq = window.matchMedia("(display-mode: standalone)");
    mq.addEventListener?.("change", onDisplayChange);

    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      mq.removeEventListener?.("change", onDisplayChange);
    };
  }, []);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    const register = () => {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    };
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
    return () => window.removeEventListener("load", register);
  }, []);

  const install = useCallback(async (): Promise<InstallResult> => {
    if (!promptEvent) return "unavailable";
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      setPromptEvent(null);
      return choice.outcome === "accepted" ? "accepted" : "dismissed";
    } catch {
      setPromptEvent(null);
      return "unavailable";
    }
  }, [promptEvent]);

  const value = useMemo(
    () => ({ canInstall: Boolean(promptEvent), installed, platform, install }),
    [promptEvent, installed, platform, install],
  );

  return <PwaCtx.Provider value={value}>{children}</PwaCtx.Provider>;
}

export function usePwa() {
  const ctx = useContext(PwaCtx);
  if (!ctx) throw new Error("usePwa 必须在 PwaProvider 内使用");
  return ctx;
}
