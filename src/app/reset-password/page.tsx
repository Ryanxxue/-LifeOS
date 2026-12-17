"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Icon } from "@/components/ui/icon";

function mapError(msg: string): string {
  const m = msg.toLowerCase();
  if (m.includes("rate limit") || m.includes("too many")) return "请求太频繁，请稍后再试";
  if (m.includes("password") && (m.includes("at least") || m.includes("short") || m.includes("length"))) {
    return "密码至少需要 6 位";
  }
  if (m.includes("expired") || m.includes("invalid")) return "链接已失效，请重新发送重置密码邮件";
  return msg;
}

export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 6) {
      setErr("密码至少需要 6 位");
      return;
    }
    if (password !== confirm) {
      setErr("两次输入的密码不一致");
      return;
    }
    setBusy(true);
    setErr("");
    const supabase = createClient();
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) {
      setErr(mapError(error.message));
      return;
    }
    router.replace("/today");
    router.refresh();
  }

  return (
    <div className="login">
      <div className="brand">
        <Icon name="home" size={28} strokeWidth={2.1} />
      </div>
      <h1>设置新密码</h1>

      <form onSubmit={submit}>
        <div className="card">
          <label className="field">
            <span className="label">新密码</span>
            <input
              type="password"
              autoComplete="new-password"
              autoFocus
              placeholder="至少 6 位"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={err ? true : undefined}
              aria-describedby={err ? "reset-error" : undefined}
            />
          </label>
          <label className="field">
            <span className="label">确认密码</span>
            <input
              type="password"
              autoComplete="new-password"
              placeholder="再输一次"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              aria-invalid={err ? true : undefined}
              aria-describedby={err ? "reset-error" : undefined}
            />
          </label>
        </div>
        {err && (
          <div
            id="reset-error"
            role="alert"
            className="err"
            style={{ color: "var(--red)", fontSize: 13, margin: "10px 4px" }}
          >
            {err}
          </div>
        )}
        <button className="btn primary block" style={{ height: 50 }} disabled={busy} type="submit">
          {busy ? "保存中…" : "保存并登录"}
        </button>
      </form>
    </div>
  );
}
