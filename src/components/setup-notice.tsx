export function SetupNotice() {
  return (
    <div className="login">
      <div className="brand">
        <span style={{ fontSize: 28, fontWeight: 700 }}>L</span>
      </div>
      <h1>还差一步</h1>
      <p>
        当前还没有配置 Supabase。照着下面三步做完，刷新页面就能登录。
      </p>

      <div className="card pad" style={{ lineHeight: 1.8, fontSize: 14 }}>
        <div style={{ fontWeight: 600, marginBottom: 6 }}>1. 建一个 Supabase 项目</div>
        <div style={{ color: "var(--text-2)", marginBottom: 14 }}>
          打开 supabase.com → New project。然后在 SQL Editor 里执行{" "}
          <code>supabase/migrations/0001_init.sql</code> 的全部内容。
        </div>
        <div style={{ fontWeight: 600, marginBottom: 6 }}>2. 填环境变量</div>
        <div style={{ color: "var(--text-2)", marginBottom: 14 }}>
          复制 <code>.env.example</code> 为 <code>.env.local</code>，填入 Project URL、anon key
          和 service_role key，然后重启 <code>npm run dev</code>。
        </div>
        <div style={{ fontWeight: 600, marginBottom: 6 }}>3. 登录邮件</div>
        <div style={{ color: "var(--text-2)" }}>
          免费项目默认发送登录链接：点邮件里的按钮就会自动回到应用。配置自定义 SMTP
          后，可以在邮件模板里加 <code>{"{{ .Token }}"}</code> 改用 6 位验证码。
        </div>
      </div>

      <p className="note">
        详细步骤（含 Vercel 部署、Garmin / COROS / 微信读书接入）见项目根目录 README.md。
      </p>
    </div>
  );
}
