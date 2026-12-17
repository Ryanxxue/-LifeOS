"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { appUrl } from "@/lib/supabase/config";
import { Icon } from "@/components/ui/icon";

type Mode = "password" | "forgot";

function mapError(msg: string): string {
  const m = msg.toLowerCase();
  if (m.includes("rate limit") || m.includes("too many")) return "请求太频繁，请稍后再试";
  if (m.includes("invalid login credentials")) return "邮箱或密码不正确";
  if (m.includes("email not confirmed")) return "邮箱还没验证，请查收验证邮件";
  if (m.includes("password") && (m.includes("at least") || m.includes("short") || m.includes("length"))) {
    return "密码至少需要 6 位";
  }
  if (m.includes("email") && m.includes("invalid")) return "邮箱格式看起来不对";
  if (m.includes("failed to fetch") || m.includes("network")) return "网络异常，请稍后再试";
  return msg;
}

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") || "/today";

  const [mode, setMode] = useState<Mode>("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(params.get("error") || "");
  const [notice, setNotice] = useState("");

  function validEmail(): string | null {
    const addr = email.trim();
    if (!addr || !addr.includes("@")) {
      setErr("请填写邮箱地址");
      return null;
    }
    return addr;
  }

  async function login(e: React.FormEvent) {
    e.preventDefault();
    const addr = validEmail();
    if (!addr) return;
    if (!password) {
      setErr("请填写密码");
      return;
    }
    setBusy(true);
    setErr("");
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithPassword({
      email: addr,
      password,
    });
    setBusy(false);
    if (error) {
      setErr(mapError(error.message));
      return;
    }
    router.replace(next.startsWith("/") ? next : "/today");
    router.refresh();
  }

  async function sendReset(e: React.FormEvent) {
    e.preventDefault();
    const addr = validEmail();
    if (!addr) return;
    setBusy(true);
    setErr("");
    setNotice("");
    const supabase = createClient();
    // 始终回到配置的正式地址：Vercel 部署别名不在 Supabase 白名单里，
    // 否则邮件链接会被打回站点根路径，再被中间件跳到登录页。
    const { error } = await supabase.auth.resetPasswordForEmail(addr, {
      redirectTo: `${appUrl()}/auth/callback?next=/reset-password`,
    });
    setBusy(false);
    if (error) {
      setErr(mapError(error.message));
      return;
    }
    setNotice(`重置密码邮件已发送到 ${addr}，点邮件里的链接设置新密码。`);
  }

  function switchMode(m: Mode) {
    setMode(m);
    setErr("");
    setNotice("");
  }

  return (
    <div className="login">
      <div className="brand">
        <Icon name="home" size={28} strokeWidth={2.1} />
      </div>
      <h1>生活记录</h1>

      {mode === "password" ? (
        <form onSubmit={login}>
          <div className="card">
            <label className="field">
              <span className="label">邮箱</span>
              <input
                type="email"
                inputMode="email"
                autoComplete="email"
                autoFocus
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={err ? true : undefined}
                aria-describedby={err ? "login-error" : undefined}
              />
            </label>
            <label className="field">
              <span className="label">密码</span>
              <input
                type="password"
                autoComplete="current-password"
                placeholder="密码"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={err ? true : undefined}
                aria-describedby={err ? "login-error" : undefined}
              />
            </label>
          </div>
          {err && (
            <div
              id="login-error"
              role="alert"
              className="err"
              style={{ color: "var(--red)", fontSize: 13, margin: "10px 4px" }}
            >
              {err}
            </div>
          )}
          <button className="btn primary block" style={{ height: 50 }} disabled={busy} type="submit">
            {busy ? "登录中…" : "登录"}
          </button>
          <button
            type="button"
            className="btn block"
            style={{ height: 44, marginTop: 8 }}
            disabled={busy}
            onClick={() => switchMode("forgot")}
          >
            忘记密码 / 首次设置密码
          </button>
        </form>
      ) : (
        <form onSubmit={sendReset}>
          <div className="card">
            <label className="field">
              <span className="label">邮箱</span>
              <input
                type="email"
                inputMode="email"
                autoComplete="email"
                autoFocus
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={err ? true : undefined}
                aria-describedby={err ? "login-error" : undefined}
              />
            </label>
          </div>
          {notice && !err && (
            <div
              role="status"
              style={{ color: "var(--text-2)", fontSize: 13, margin: "10px 4px", lineHeight: 1.6 }}
            >
              {notice}
            </div>
          )}
          {err && (
            <div
              id="login-error"
              role="alert"
              className="err"
              style={{ color: "var(--red)", fontSize: 13, margin: "10px 4px" }}
            >
              {err}
            </div>
          )}
          <button className="btn primary block" style={{ height: 50 }} disabled={busy} type="submit">
            {busy ? "发送中…" : "发送重置密码邮件"}
          </button>
          <button
            type="button"
            className="btn block"
            style={{ height: 44, marginTop: 8 }}
            disabled={busy}
            onClick={() => switchMode("password")}
          >
            返回密码登录
          </button>
        </form>
      )}
    </div>
  );
}
