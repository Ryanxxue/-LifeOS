# LifeOS · 生活记录

一个单用户的个人生活面板：每日打卡、阅读与划线、学习计划、Garmin / COROS 身体数据，以及趋势分析。

**当前线上：** <https://lifeos-sandy-eight.vercel.app> · Supabase 项目 `dppnrjalrccwjzzfjlcl`（ap-northeast-2）· 登录方式为邮箱魔法链接（免费项目默认模板）。

这是原 `Ryanxxue/-LifeOS`（WorkBuddy 单文件版）的 **Next.js + Supabase + Vercel** 重构版：交互与数据模型保持一致，但去掉了「所有资源内联进一个 250KB HTML」的部署约束，并把第三方令牌移到服务端。

---

## 功能

| 页面 | 能力 |
|---|---|
| 今日 | 今日身体状态（睡眠/深睡/HRV/静息心率/压力/训练负荷/步数）、打卡胶囊、编辑打卡项、本周回顾对比上周、在读横滑、最近运动 |
| 日历 | 月历完成度热力（4 级）、有运动标记、点选某天查看打卡/身体数据/运动记录、回到今天 |
| 阅读与学习 | 三列书架（在读/读完筛选）、封面渐变、书籍详情、进度滑杆、划线增删、粘贴划线导入、学习计划周目标与「记一次」 |
| 趋势 | 30/60/90 天切换、完成率/睡眠/HRV 均值与上期对比、sparkline、折线图、HRV×静息心率双线 |
| 我的 | 账号信息、数据健康、Garmin / COROS 连接与联合同步、健康数据 API、微信读书 Key、外观（深色/玻璃）、JSON 备份导出导入、最近删除恢复、打卡项管理、退出登录 |

其他：邮箱验证码登录、行级安全（RLS）、软删除、离线打卡队列（联网自动重放）、本机快照（后端不可达时只读展示）、PWA manifest。

---

## 技术栈

- **Next.js 15**（App Router、Server Components、Route Handlers）+ TypeScript
- **Supabase**：Postgres + Auth（邮箱 OTP）+ RLS
- **TanStack Query**：缓存、乐观更新、失败回滚
- **Tailwind CSS v4** + 一套自定义设计 token（暗色默认、iOS 风格）
- **Vercel** 部署；Garmin / COROS / 微信读书通过 Route Handler 在服务端代理

```
src/
  app/
    (app)/                 登录后的五个页面（共享 AppShell）
    api/coros/*            COROS OAuth + MCP 同步（服务端）
    api/garmin/*           Garmin Personal API Key + 状态
    api/health/pull        同时拉 Garmin + COROS，Garmin 优先合并
    api/weread/*           微信读书网关代理（绕开 CORS）
    login/                 邮箱验证码登录
    auth/callback/         魔法链接兜底
  components/              页面组件、弹层、图表、Toast/Confirm
  lib/
    data.ts                一次性拉取 9 张表（失败时回落本机快照）
    actions.ts             全部写操作（乐观更新 + 软删除）
    metrics.ts             打卡完成率、周回顾、相关性、运动类型
    coros/                 OAuth 存储、MCP 客户端、文本/JSON 解析
    weread.ts              划线文本解析、书架响应解析
    backup.ts              导出 / 合并导入（兼容旧版备份）
supabase/migrations/0001_init.sql
supabase/migrations/0002_health_field_sources_sync_state.sql
```

---

## 一、建库（5 分钟）

1. 打开 [supabase.com](https://supabase.com) → New project，记下 **Project URL** 和 **anon key**。
2. 进入 **SQL Editor**，依次把 `supabase/migrations/0001_init.sql`、`supabase/migrations/0002_health_field_sources_sync_state.sql` 整段粘贴执行（老库补执行 0002 即可）。
3. **Authentication → Providers → Email** 保持开启。Supabase 免费项目默认只发送**登录链接**（模板不可编辑），点邮件里的
   **Sign in / 登录** 按钮即可，会回到 `/auth/callback` 自动完成登录。

   如果之后配置了**自定义 SMTP**，可以编辑 **Email Templates → Magic Link**，在正文里加上：

   ```html
   <p>你的验证码是：{{ .Token }}</p>
   ```

   这样登录页也可以直接输 6 位验证码。

4. **Authentication → URL Configuration**：
   - Site URL：`http://localhost:3000`（线上改成 Vercel 域名）
   - Redirect URLs：`http://localhost:3000/**`、`https://<你的域名>/**`

5. 到 **Project Settings → API** 复制 **service_role** key（或旧版 API Keys 页的 `service_role`）。它只给服务端用，**不要**加 `NEXT_PUBLIC_` 前缀。

> `0001_init.sql` 末尾包含 `authenticated` / `service_role` 的表与序列授权。Supabase 新项目不一定自动给 public 表授权；
> 漏掉这一步时前端每条查询都会 **403 `permission denied for table habits`**，和 RLS 无关。

---

## 二、本地启动

```bash
cp .env.example .env.local     # Windows: copy .env.example .env.local
# 填入 NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY
npm install
npm run dev
```

打开 <http://localhost:3000> → 输邮箱 → 收 6 位验证码 → 登录。

> 没有配置 Supabase 时，页面会显示三步配置引导，不会白屏。

### 没有 Supabase 也能先看界面

```bash
npm run preview:mock
```

它会用内存假数据启动一个本地「Supabase」（54321）并拉起 `next dev`。打开 <http://localhost:3000>，邮箱随便填、验证码随便 6 位数字即可进入。数据只存在内存里，重启即清空，不会连接任何真实服务。

常用命令：

```bash
npm run dev        # 开发
npm run build      # 生产构建（Vercel 同款）
npm run typecheck  # tsc --noEmit
npm test           # vitest：日期/统计/微信读书/COROS 解析
```

---

## 三、部署到 Vercel

1. 把仓库推到 GitHub / GitLab，Vercel → **Add New Project** → Import。
2. **Environment Variables** 填四项：

   | 变量 | 说明 |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | Supabase Project URL |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon key（公开，靠 RLS 保护） |
   | `SUPABASE_SERVICE_ROLE_KEY` | 仅服务端，用于 COROS / 微信读书代理 |
   | `NEXT_PUBLIC_APP_URL` | 最终域名，如 `https://lifeos-xxx.vercel.app` |

3. Deploy。首次部署后，把 Supabase 的 Site URL / Redirect URLs 换成 Vercel 域名。
4. 重新部署一次（`NEXT_PUBLIC_*` 是构建期内联的）。

> `NEXT_PUBLIC_APP_URL` 必须和实际域名一致：COROS 的 OAuth 回调地址是 `${APP_URL}/api/coros/callback`，微信读书虽然不走回调，但复制链接等地方也会用到。

### 安装到手机（PWA）

部署后可以直接当 App 用，不需要上架：

- **iPhone / iPad**：用 Safari 打开线上地址 → 底部「分享」 → 「添加到主屏幕」。
- **Android**：用 Chrome 打开 → 菜单「安装应用 / 添加到主屏幕」，或直接点「我的 → 添加到主屏幕」。
- **桌面 Chrome / Edge**：地址栏右侧的安装图标，或「我的 → 添加到主屏幕」。

实现细节：

| 文件 | 作用 |
|---|---|
| `public/manifest.webmanifest` | 名称、图标、`/today` 启动页、快捷方式、独立窗口（standalone） |
| `public/icons/*.png` | 192/512/maskable/apple-touch 四种尺寸，由 `public/icon.svg` 生成 |
| `public/sw.js` | Service Worker：页面网络优先、静态资源缓存优先、断网回退 `offline.html` |
| `public/offline.html` | 离线时的提示页，说明打卡会进本机队列 |
| `src/components/pwa.tsx` | 注册 SW、捕获 `beforeinstallprompt`、`usePwa()` |

`/sw.js`、`/offline.html`、`/icons/*` 已在 middleware 里排除，未登录也能取到；退出登录会清掉运行时缓存。改了 `sw.js` 的缓存策略后，记得把文件顶部的 `VERSION` 加一。

---

## 四、数据模型

9 张业务表，每张都有 `owner_id uuid not null default auth.uid()`，RLS 策略只授予 `authenticated`：

| 表 | 用途 | 关键约束 |
|---|---|---|
| `habits` | 打卡项（软归档 `archived`） | — |
| `checkins` | 每日打卡 | unique(owner, habit, day) |
| `health_daily` | 睡眠总量/深睡/REM/浅睡、HRV、静息心率、压力、训练负荷、步数 | unique(owner, day) |
| `activities` | 运动记录 | unique(owner, external_id) |
| `books` | 书架 | unique(owner, external_id)、unique(owner, lower(title))、status/progress CHECK |
| `notes` | 书籍划线 | unique(owner, book, md5(content)) |
| `study_plans` | 学习计划 | — |
| `study_logs` | 学习打卡 | unique(owner, plan, day) |
| `app_kv` | 非敏感 KV（客户端可读写；不再放同步锁与诊断） | unique(owner, k) |
| `sync_state` | 服务端同步锁与同步诊断（service_role 写，客户端只读） | unique(owner, k) |

另有 `integration_secrets`：**开启 RLS 但不建任何策略**，只有 service_role 能访问，用来存 COROS token、Garmin Personal API Key 与微信读书 Key。浏览器拿不到，导出备份也不包含。

几条实现约定：

- 所有删除都是软删除；「最近删除」可恢复，历史完成率不会被改写。
- 每条写入都显式带 `owner_id`，并在返回后校验；未登录请求由 RLS 直接拒绝。
- 健康数据字段级合并与来源优先级由 `merge_health_rows` 在单事务内完成；同步锁和诊断在客户端不可写的 `sync_state`。
- `checkins` 用 `upsert(..., ignoreDuplicates)` 保证幂等；离线队列以「目标状态」重放，不会重复插入。
- 打卡完成率 = 当天有效打卡项（考虑 `created_at` / `archived_at`）中已完成的比例；当天没有有效打卡项返回 `null`，不是 0%。

---

## 五、Garmin / COROS 接入（可选）

### 5.1 双源合并规则

每次「同步全部数据源」会**同时**请求 Garmin 与 COROS，按天合并：

- 同一天同一字段：Garmin 有有效值就用 Garmin，否则用 COROS（Garmin 优先级更高）。
- 来源优先级固定为 `manual > Garmin > COROS > 外部 API`；低优先级只能补空字段，不能覆盖高优先级已有值。
- Garmin 的 0 步数、异常短睡眠、0 HRV 等会被视为「没测到」，不会覆盖 COROS 的有效值。
- 合并按字段进行，记录在每个字段的 `field_sources` 上；行级 `source` 是实际用到的来源组合（如 `manual+garmin+coros`），今日/日历会显示来源。
- 合并写入走数据库函数 `merge_health_rows`（单事务 + 行锁），避免并发同步/手动写入互相覆盖。
- 两个源都失败才整体报错；单个源失败或超时不会清空另一个源的数据。
- 同时同步会加锁，第二个请求返回 409；8 秒内重复同步返回 429；单个源最多等 40 秒并真正 abort 底层请求。
- 同步日期由前端传入本地 `today`，不再依赖 Vercel 的 UTC 日期。
- Garmin 提供睡眠（总/深/REM/浅）、HRV、静息心率、压力、步数；训练负荷目前由 COROS 补。
- 运动记录两边都会写；同一天、同一类、时长接近的视为同一场，写入时跳过重复的 COROS，读取时再按 Garmin 优先去重，**不会物理删除**旧记录。

`POST /api/coros/sync` 保留兼容，但现在也会同时拉两个源；新代码用 `POST /api/health/pull`。

### 5.2 Garmin（Personal API）

1. Garmin Connect 网页版 → 设置 → Personal API 生成只读 Key（30 天到 1 年有效）。
2. 「我的 → 数据源 → Garmin Connect」填 Key，选国际版 `.com` 或中国版 `.cn`；保存前会真实换取一次令牌，Key 无效不会写库。
3. Key 用 AES-256-GCM 加密后存 `integration_secrets`（provider `garmin`，密钥由 service_role key 派生），浏览器和备份都看不到明文；服务端用它换 24 小时 Bearer token，过期自动重换。
4. 支持 7/30/90 天同步；Garmin 日常汇总最多 366 天，睡眠/HRV 按 31 天分块，运动记录自动翻页，COROS 仍最多 14 天。
5. Key 失效时「我的」会显示错误，到 Garmin 重新生成并填写即可；已使用超过 25 天会提示可能临近过期。

Personal API 是 Garmin 官方只读接口，不需要 Garmin 密码；区域选错会换不到令牌。

### 5.3 COROS（OAuth + MCP）

原版在浏览器里做 OAuth + PKCE + MCP，令牌存在 `app_kv`（用户可读）。新版改成服务端流程：

1. 点「我的 → 数据源 → COROS」→ `/api/coros/connect`
2. 服务端用动态客户端注册拿到 `client_id`，生成 PKCE verifier/challenge，写进 10 分钟有效的 httpOnly cookie，302 到 COROS 授权页
3. 回调 `/api/coros/callback` 校验 state → 换取 token → 写 `integration_secrets`（service_role）
4. 「同步全部数据源」会同时拉 COROS：服务端续期 token → 初始化 MCP → 只调用 `query*` 只读工具 → 解析文本/JSON

同步只调用白名单里的 7 个只读接口：

```
queryDailyHealthData / querySleepOverview / querySleepHrv / queryRestingHeartRate
/ queryStressLevel / queryTrainingLoadAssessment / querySportRecords
```

`create / update / upload / schedule` 之类会改 COROS 数据的工具**不会被调用**。解析失败的字段不会硬写，而是记进 `sync_state.sources_last_run`，在「同步诊断」里能看到原因（诊断文本与条数有上限，避免无限增长）。

需要额外配置（一般不用改）：

```env
NEXT_PUBLIC_COROS_BASE=https://mcpcn.coros.com
NEXT_PUBLIC_COROS_CLIENT_NAME=生活记录面板
```

> COROS 官方接口与返回格式可能变化。解析器对「纯文本报告」和「结构化 JSON」都做了兼容，并在越界/单位不明时跳过该字段。

### 5.4 对外健康数据接口

在「我的 → 健康数据 API」生成一次令牌，之后可以从 iOS 快捷指令、脚本或其他设备直接同步 `health_daily`：

| 方法 | 地址 | 用途 |
|---|---|---|
| `POST` | `/api/health/sync` | 写入/更新，`Authorization: Bearer <令牌>` |
| `GET` | `/api/health/sync?from=2026-01-01&to=2026-12-31&limit=2000` | 读回全部健康数据，最多 2000 天 |
| `OPTIONS` | `/api/health/sync` | CORS 预检 |

可写字段：`sleep_total`、`sleep_deep`、`sleep_rem`、`sleep_light`（小时）、`hrv`（ms）、`resting_hr`（bpm）、`stress`（0–100）、`training_load`、`steps`。只传需要的字段，未传的字段保持库里原值；一天一条，按 `owner_id + day` upsert。

```bash
curl -X POST https://lifeos-sandy-eight.vercel.app/api/health/sync \
  -H "Authorization: Bearer lhk_xxx" \
  -H "Content-Type: application/json" \
  -d '{
    "source": "apple-health",
    "days": [
      { "day": "2026-12-14", "sleep_total": 7.5, "hrv": 45, "resting_hr": 52, "steps": 8000 }
    ]
  }'
```

返回 `{ ok, written, skipped, errors }`。单次最多 1000 天，请求体上限 1 MB；`source` 不传时沿用原值；外部请求自报 `manual`、`garmin`、`coros` 等特权来源会降级为 `api`，不能覆盖设备或手动数据。令牌只在生成时显示一次，服务端只存 SHA-256 哈希（`integration_secrets`，provider `health_api`），可随时在「我的」撤销。

> 同时连接 Garmin / COROS 时，设备同步会按 `manual > Garmin > COROS > 外部 API` 覆盖同一天同字段；外部 API 适合补设备没有的数据。

登录态下的客户端健康写入走 `POST /api/health/manual`，和外部 API、设备同步共用 `writeHealthRows`，来源记为 `manual`，设备同步不会反向覆盖。

---

## 六、微信读书（可选）

原版因浏览器 CORS 只能粘贴划线。新版有两种方式：

1. **粘贴导入**：复制微信读书里的划线文本 →「我的 / 书架 → 粘贴划线导入」，自动识别书名、作者、章节，同一本书去重。
2. **一键同步书架**：在「我的 → 微信读书」填入 Agent Gateway 的 API Key（`wrk-...`）。保存前会真实拉一次书架；Key 存在服务端 `integration_secrets`，之后由 `/api/weread/shelf` 代拉并按 `external_id` / 书名合并进度。

---

## 七、备份与迁移

- 「我的 → 导出备份」生成 `lifeos-backup-YYYY-MM-DD.json`，包含 8 张业务表，不含 `owner_id`、令牌和 API Key。
- 「导入恢复」是**合并式**：按名称/书名/日期/external_id 补缺失项，恢复软删除，不覆盖现有内容。
- 兼容旧版备份：旧 `life-dashboard` 格式的 `tables` 会自动映射成新版 `data`；旧备份里的 `app_kv`（可能含 COROS token）会被忽略。

---

## 八、与原版的差异

| 项 | 原版 | 新版 |
|---|---|---|
| 前端 | 原生 JS，18 万字符 `app.js` | Next.js + TS + 组件化 |
| 构建 | `build.py` 把 5 个 JS 内联成单文件 | 标准 Next 构建，静态资源正常加载 |
| 数据库 | `owner_id text default auth.uid()` | `uuid` 外键到 `auth.users` |
| 令牌 | COROS token 存 `app_kv`（前端可读） | `integration_secrets` + service_role，浏览器不可读；Garmin Key 也只存服务端 |
| 微信读书 | 受 CORS 限制，只能粘贴 | Vercel Route Handler 代理，可一键同步书架 |
| 离线 | SW 缓存 + 离线打卡 | 离线打卡队列 + 本机快照；**暂未加 Service Worker** |
| 会话 | 额外镜像到 400 天 cookie 抗 iOS 回收 | 使用 Supabase 官方 cookie 会话（`@supabase/ssr`） |

**暂未实现**：Service Worker（因此断网后重新打开页面不能保证有壳）、原生 App 外壳、Garmin / COROS 自动定时同步（Vercel Cron 可以后加，目前手动同步）。

---

## 九、安全边界

- 前端所有校验都不是安全边界；真正的隔离是 RLS `owner_id = auth.uid()`。
- anon key 可以公开，前提是 RLS 正确；不要关闭 RLS。
- service_role key 只放 Vercel 环境变量，绝不进 `NEXT_PUBLIC_*`、不进仓库。
- `/api/coros/*`、`/api/weread/*`、`/api/garmin/*` 都会先校验登录 session；写入时 `owner_id` 只取自 session，不信任请求体。
- Garmin Personal API Key 在写入前用 AES-256-GCM 加密（密钥由 service_role key 派生），只存 `integration_secrets`（provider `garmin`）；换取 24 小时令牌，Key 不回传浏览器。
- `/api/health/sync` 用独立的 Bearer 令牌（只存 SHA-256 哈希）；`owner_id` 由令牌反查，不接受请求体指定。令牌可在「我的 → 健康数据 API」撤销。
- 建议在 Supabase 里开启邮箱确认，并在 Auth → Rate Limits 里收紧 OTP 频率。

---

## 十、故障排查

| 现象 | 原因 |
|---|---|
| 页面显示「还差一步」 | `.env.local` 没填 / 服务没重启 |
| 邮件只有链接没有 6 位数字 | 免费项目默认如此，直接点链接即可；要验证码需自定义 SMTP 并加 `{{ .Token }}` |
| 所有查询 403 `permission denied for table ...` | 迁移末尾的 `grant ... to authenticated / service_role` 没执行 |
| 登录后一直跳回 `/login` | Supabase Site URL / Redirect URL 与访问域名不一致；或 cookie 被浏览器拦截 |
| 「数据没有加载出来」 | RLS 未执行、anon key 错、网络不可达 |
| COROS 连接 403 / access_denied | `NEXT_PUBLIC_APP_URL` 与授权回调域名不一致，或 COROS 应用注册的 redirect_uri 对不上 |
| Garmin 提示「Key 被拒绝」 | Key 过期/删除了，或账号区域选错（国际版 `.com` / 中国版 `.cn`）；到 Garmin Connect → Personal API 重新生成 |
| 同步提示缺少 `SUPABASE_SERVICE_ROLE_KEY` | Vercel 环境变量没配（本地是 `.env.local`） |
| 微信读书 Key 保存失败 | Key 无效 / 网关限流；错误信息会原样显示 |

---

## 十一、数据回归

`npm run regress:data` 会对**真实 Supabase** 跑一遍所有业务表：

- 用 `SUPABASE_SERVICE_ROLE_KEY` 临时创建两个一次性账号，跑完自动删除（级联清空测试行）；
- 两个账号用 anon key + 密码登录，走和浏览器完全相同的 RLS 路径；
- 每张表验证：新增 → 回显 → 更新 → 回显 → 软删除/归档 → 回显 → 恢复；
- 额外覆盖：唯一约束、`updated_at` 触发器、跨用户读写隔离、匿名拒绝、`integration_secrets` 不可被客户端访问、以及 `fetchAllRows` 的 1000 行分页。

约 10 秒，不读写你的真实数据。需要 `.env.local` 里的三项 Supabase 配置。

---

## License

个人项目，未附 License。原版交互与数据模型来自 `Ryanxxue/-LifeOS`。
