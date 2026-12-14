"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

type Theme = "dark" | "light";

const ThemeCtx = createContext<{
  theme: Theme;
  glass: boolean;
  toggleTheme: () => void;
  toggleGlass: () => void;
} | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>("dark");
  const [glass, setGlass] = useState(true);

  useEffect(() => {
    try {
      const t = localStorage.getItem("lifeos.theme");
      const g = localStorage.getItem("lifeos.glass");
      if (t === "light" || t === "dark") setTheme(t);
      if (g === "off") {
        setGlass(false);
      } else if (g === null) {
        // 低端设备默认关闭玻璃，避免滚动掉帧
        const nav = navigator as Navigator & { deviceMemory?: number };
        const lowMem = (nav.deviceMemory ?? 8) <= 4;
        const lowCpu = (nav.hardwareConcurrency ?? 8) <= 4;
        if (lowMem || lowCpu) setGlass(false);
      }
    } catch {}
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try {
      localStorage.setItem("lifeos.theme", theme);
    } catch {}
  }, [theme]);

  useEffect(() => {
    const color = theme === "dark" ? "#000000" : "#f5f5f7";
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.setAttribute("name", "theme-color");
      document.head.appendChild(meta);
    }
    meta.setAttribute("content", color);
    document.documentElement.style.colorScheme = theme;
  }, [theme]);

  useEffect(() => {
    document.documentElement.setAttribute("data-glass", glass ? "on" : "off");
    try {
      localStorage.setItem("lifeos.glass", glass ? "on" : "off");
    } catch {}
  }, [glass]);

  const toggleTheme = useCallback(
    () => setTheme((t) => (t === "dark" ? "light" : "dark")),
    [],
  );
  const toggleGlass = useCallback(() => setGlass((g) => !g), []);

  return (
    <ThemeCtx.Provider value={{ theme, glass, toggleTheme, toggleGlass }}>
      {children}
    </ThemeCtx.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeCtx);
  if (!ctx) throw new Error("useTheme 必须在 ThemeProvider 内使用");
  return ctx;
}
