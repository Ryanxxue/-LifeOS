"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Icon } from "@/components/ui/icon";

export default function AuthCallbackPage() {
  const router = useRouter();
  const [msg, setMsg] = useState("正在完成登录…");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

    (async () => {
      const supabase = createClient();
      const url = new URL(window.location.href);
      const code = url.searchParams.get("code");
      const nextParam = url.searchParams.get("next") || "/today";
      const next = nextParam.startsWith("/") ? nextParam : "/today";

      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error && !cancelled) {
          setFailed(true);
          setMsg(
            /code verifier/i.test(error.message)
              ? "登录链接是在另一个浏览器里打开的。请回到发验证码的那个浏览器再点一次，或在登录页重新发送。"
              : "登录链接已失效，请重新发送验证码。",
          );
          return;
        }
      }

      // 有些 Supabase 邮件链接走 implicit flow，token 在 #hash 里。
      const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
      const accessToken = hash.get("access_token");
      const refreshToken = hash.get("refresh_token");
      if (!code && accessToken && refreshToken) {
        const { error } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        window.history.replaceState({}, "", `${url.pathname}${url.search}`);
        if (error && !cancelled) {
          setFailed(true);
          setMsg("登录链接已失效，请重新发送登录邮件。");
          return;
        }
      }

      // 魔法链接的 hash 由 supabase-js 在客户端解析；等它把会话写进 cookie。
      for (let i = 0; i < 12; i++) {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (session) {
          if (!cancelled) {
            router.replace(next);
            router.refresh();
          }
          return;
        }
        await sleep(250);
      }

      if (!cancelled) {
        setFailed(true);
        setMsg("没有拿到登录会话。请回到登录页重新发送登录邮件。");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [router]);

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
