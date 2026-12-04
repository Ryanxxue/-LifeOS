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
      if (g === "off") setGlass(false);
    } catch {}
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try {
      localStorage.setItem("lifeos.theme", theme);
    } catch {}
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
