"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Icon } from "@/components/ui/icon";

type Step = "email" | "code";

function mapError(msg: string): string {
  const m = msg.toLowerCase();
  if (m.includes("rate limit") || m.includes("too many")) return "请求太频繁，请稍后再试";
  if (m.includes("invalid") && m.includes("otp")) return "验证码不正确或已过期";
  if (m.includes("expired")) return "验证码已过期，请重新发送";
  if (m.includes("email") && m.includes("invalid")) return "邮箱格式看起来不对";
  return msg;
}

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") || "/today";

  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(params.get("error") || "");
  const [notice, setNotice] = useState("");
  const [countdown, setCountdown] = useState(0);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (countdown <= 0) return;
    const t = setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [countdown]);

  useEffect(() => {
    if (step === "code") codeRef.current?.focus();
  }, [step]);

  async function sendCode(e?: React.FormEvent) {
    e?.preventDefault();
    const addr = email.trim();
    if (!addr || !addr.includes("@")) {
      setErr("请填写邮箱地址");
      return;
    }
    setBusy(true);
    setErr("");
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOtp({
      email: addr,
      options: {
        shouldCreateUser: true,
        emailRedirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    setBusy(false);
    if (error) {
      setErr(mapError(error.message));
      return;
    }
    setStep("code");
    setNotice(`登录邮件已发送到 ${addr}`);
    setCountdown(60);
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    const token = code.replace(/\s/g, "");
    if (token.length < 6) {
      setErr("请输入 6 位验证码，或直接点邮件里的登录链接");
      return;
    }
    setBusy(true);
    setErr("");
    const supabase = createClient();
    const { error } = await supabase.auth.verifyOtp({
      email: email.trim(),
      token,
      type: "email",
    });
    if (error) {
      setBusy(false);
      setErr(mapError(error.message));
      return;
    }
    router.replace(next.startsWith("/") ? next : "/today");
    router.refresh();
  }

  return (
    <div className="login">
      <div className="brand">
        <Icon name="home" size={28} strokeWidth={2.1} />
      </div>
      <h1>生活记录</h1>
      <p>每日打卡、阅读、学习与身体数据。数据存在你自己的 Supabase 里，按账号隔离。</p>

      {step === "email" ? (
        <form onSubmit={sendCode}>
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
            {busy ? "发送中…" : "发送验证码"}
          </button>
        </form>
      ) : (
        <form onSubmit={verify}>
          <div className="card">
            <div className="field" style={{ paddingBottom: 6 }}>
              <span className="label">邮箱</span>
              <span style={{ flex: 1, color: "var(--text-2)", fontSize: 14 }}>{email}</span>
              <button
                type="button"
                style={{ color: "var(--blue)", fontSize: 13 }}
                onClick={() => {
                  setStep("email");
                  setCode("");
                  setErr("");
                }}
              >
                修改
              </button>
            </div>
            <label className="field">
              <span className="label">验证码</span>
              <input
                ref={codeRef}
                className="code-input"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={8}
                placeholder="6 位数字"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/[^\d]/g, ""))}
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
              <br />
              点邮件里的 <b>Sign in / 登录</b> 按钮就会自动回到这里完成登录。
              如果邮件模板里包含 6 位验证码，也可以直接填在上面。
            </div>
          )}
          {err && (
            <div
              id="login-error"
              role="alert"
              style={{ color: "var(--red)", fontSize: 13, margin: "10px 4px" }}
            >
              {err}
            </div>
          )}
          <button
            className="btn primary block"
            style={{ height: 50, marginTop: 6 }}
            disabled={busy}
            type="submit"
          >
            {busy ? "验证中…" : "登录"}
          </button>
          <button
            type="button"
            className="btn block"
            style={{ height: 44, marginTop: 8 }}
            disabled={busy || countdown > 0}
            onClick={() => sendCode()}
          >
            {countdown > 0 ? `${countdown}s 后重新发送` : "重新发送验证码"}
          </button>
        </form>
      )}

      <p className="note">
        第一次登录会自动创建账号。
        <br />
        Supabase 免费项目默认发送登录链接；配置自定义 SMTP 后，可在邮件模板里加{" "}
        <code>{"{{ .Token }}"}</code> 改用 6 位验证码。
      </p>
    </div>
  );
}
