"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Icon } from "@/components/ui/icon";

function mapLinkError(message: string): string {
  if (/code verifier|pkce/i.test(message)) {
    return "这个链接需要在申请重置密码的同一个浏览器里打开。请回到原来的浏览器再点一次，或在登录页重新发送。";
  }
  if (/expired|invalid|otp|flow state/i.test(message)) {
    return "链接已失效，请重新发送邮件。";
  }
  return "登录没有完成，请返回登录页重新发送邮件。";
}

export default function AuthCallbackPage() {
  const [msg, setMsg] = useState("正在完成登录…");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

    (async () => {
      const supabase = createClient();
      const url = new URL(window.location.href);
      const code = url.searchParams.get("code");
      const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
      const hashType = hash.get("type");
      const nextParam =
        url.searchParams.get("next") ||
        (hashType === "recovery" ? "/reset-password" : "/today");
      const next =
        nextParam.startsWith("/") && !nextParam.startsWith("//")
          ? nextParam
          : "/today";

      // createBrowserClient 初始化时可能已经自动交换了 PKCE code。
      // 等初始化结束，避免对同一个 code 再换一次导致误报链接失效。
      const { error: initError } = await supabase.auth.initialize();
      let session = (await supabase.auth.getSession()).data.session;

      // 兼容 implicit flow：token 在 #hash 里（旧邮件或管理员生成的链接）。
      if (!session) {
        const accessToken = hash.get("access_token");
        const refreshToken = hash.get("refresh_token");
        if (accessToken && refreshToken) {
          const { error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          window.history.replaceState({}, "", `${url.pathname}${url.search}`);
          if (error && !cancelled) {
            setFailed(true);
            setMsg("登录链接已失效，请重新发送邮件。");
            return;
          }
          session = (await supabase.auth.getSession()).data.session;
        }
      }

      // 没有 verifier cookie 时初始化不会自动处理 code，这里手动换一次。
      if (!session && code && !initError) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error && !cancelled) {
          setFailed(true);
          setMsg(mapLinkError(error.message));
          return;
        }
        session = (await supabase.auth.getSession()).data.session;
      }

      for (let i = 0; !session && i < 8; i++) {
        await sleep(250);
        session = (await supabase.auth.getSession()).data.session;
      }

      if (!session) {
        if (!cancelled) {
          setFailed(true);
          setMsg(
            initError
              ? mapLinkError(initError.message)
              : "没有拿到登录会话。请回到登录页重新发送邮件。",
          );
        }
        return;
      }

      if (!cancelled) {
        // 整页跳转，确保刚写入的会话 cookie 会被中间件读到。
        window.location.replace(next);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="login" style={{ textAlign: "center", alignItems: "center" }}>
      <div className="brand" style={{ margin: "0 auto 22px" }}>
        <Icon name={failed ? "info" : "check"} size={28} strokeWidth={2.1} />
      </div>
      <h1>{failed ? "登录没有完成" : "登录中"}</h1>
      <p style={{ maxWidth: 360 }}>{msg}</p>
      {failed && (
        <a className="btn primary" href="/login" style={{ height: 46, padding: "0 22px" }}>
          返回登录页
        </a>
      )}
    </div>
  );
}
