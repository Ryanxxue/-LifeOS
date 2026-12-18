"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { bindPendingUser, flushPending } from "@/lib/pending";
import { useLifeData } from "@/lib/use-life";
import { Icon, type IconName } from "./ui/icon";
import { useTheme } from "./ui/theme";
import { useUser } from "./user-context";

const TABS: { href: string; label: string; icon: IconName }[] = [
  { href: "/today", label: "今日", icon: "home" },
  { href: "/calendar", label: "日历", icon: "calendar" },
  { href: "/library", label: "阅读与学习", icon: "bookop" },
  { href: "/trend", label: "趋势", icon: "chart" },
  { href: "/me", label: "我的", icon: "person" },
];

const TITLES: Record<string, string> = {
  "/today": "今日",
  "/calendar": "日历",
  "/library": "阅读与学习",
  "/trend": "趋势",
  "/me": "我的",
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const user = useUser();
  const { theme, toggleTheme } = useTheme();
  const qc = useQueryClient();
  const { data } = useLifeData();
  const lastRun = (data?.kv["sources_last_run"] || data?.kv["coros_last_run"]) as
    | { at?: string; ok?: boolean; partial?: boolean }
    | undefined;
  const syncState =
    !data || data.offline || !lastRun?.at
      ? "off"
      : lastRun.ok === false || lastRun.partial
        ? "err"
        : "ok";

  useEffect(() => {
    bindPendingUser(user.id);
    const supabase = createClient();

    async function flush() {
      if (!navigator.onLine) return;
      const r = await flushPending(supabase, user.id);
      if (r.ok > 0) qc.invalidateQueries({ queryKey: ["life", user.id] });
    }
    flush();
    window.addEventListener("online", flush);
    const timer = setInterval(flush, 60_000);
    return () => {
      window.removeEventListener("online", flush);
      clearInterval(timer);
    };
  }, [user.id, qc]);

  const title = TITLES[pathname] || "LifeOS";
  const initial = (user.email || "·").slice(0, 1).toUpperCase();

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">L</div>
          <div className="brand-name">LifeOS</div>
        </div>
        <nav className="side-nav">
          {TABS.map((t) => {
            const on = pathname === t.href;
            return (
              <Link
                key={t.href}
                href={t.href}
                className={"side-link" + (on ? " on" : "")}
                aria-current={on ? "page" : undefined}
              >
                <Icon name={t.icon} size={18} />
                <span>{t.label}</span>
              </Link>
            );
          })}
        </nav>
        <div className="side-foot">
          LifeOS · 个人生活面板
          <br />
          数据保存在你的 Supabase
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="topbar-inner">
            <h1>{title}</h1>
            <div className="right">
              <button
                className="iconbtn"
                onClick={toggleTheme}
                aria-label={theme === "dark" ? "切换到浅色模式" : "切换到深色模式"}
                title="切换主题"
              >
                <Icon name={theme === "dark" ? "sun" : "moon"} size={17} />
              </button>
              <Link
                href="/me"
                className="iconbtn avatar-btn"
                aria-label={
                  syncState === "err"
                    ? "我的，数据源同步异常"
                    : syncState === "ok"
                      ? "我的，数据源正常"
                      : "我的"
                }
                title="我的"
              >
                <span style={{ fontSize: 13, fontWeight: 600 }}>{initial}</span>
                <span className={"avatar-dot " + syncState} aria-hidden="true" />
              </Link>
            </div>
          </div>
        </header>

        <main className="content">{children}</main>

        <nav className="tabbar" aria-label="主导航">
          <div className="tabbar-inner">
            {TABS.map((t) => {
              const on = pathname === t.href;
              return (
                <Link
                  key={t.href}
                  href={t.href}
                  className={"tab" + (on ? " on" : "")}
                  aria-current={on ? "page" : undefined}
                >
                  <Icon name={t.icon} size={21} />
                  <span>{t.label === "阅读与学习" ? "学习" : t.label}</span>
                </Link>
              );
            })}
          </div>
        </nav>
      </div>
    </div>
  );
}
