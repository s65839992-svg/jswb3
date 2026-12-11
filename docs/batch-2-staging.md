# JSwb3 第 2 批预发验收

需求基线为 [Google Drive PRD v0.13](https://docs.google.com/document/d/1NHXX1jDP4gMX8P0eMDikpJcZVvpLE0c7/edit)。部署基线见 [第 1 批验收](batch-1-staging.md)。本批交付邮箱注册登录、个人中心、发布资格、Google OAuth、管理员 TOTP、角色权限、用户管理和审计。业务发布、订单及资金功能留到后续批次。

## 合并验收摘要

| 项目 | 结果 |
| --- | --- |
| 邮箱验证码 | 预发真实送达、首次注册和复登通过，两次登录使用同一 UID。 |
| 个人中心与发布资格 | 预发密码登录、资料保存、发布资格和登出通过。 |
| 管理员权限 | 预发首位管理员 TOTP 初始化及登录通过。Owner 可查看管理数据，只读账号可查看用户且不显示编辑或冻结入口，直接访问审计被拒绝。编辑和冻结的服务端 403 已在本地集成测试验证。 |
| 构建与数据库 | 预发发布 #10 成功，构建可重复，D1 迁移重跑无待应用项。 |
| Google OAuth | 挂起。项目初始化或 Web 客户端创建受 Google 控制台错误阻断，真实授权回跳尚未验收。 |

第 2 批仅验收预发。合并不会触发 Cloudflare 发布，预发发布仍需手动运行工作流。

## 验收明细

- 本地 Worker 和 D1 集成测试通过。测试覆盖一次性邮箱验证码、注册 UID、密码修改、Google 回调状态与 PKCE、邮箱归属冲突、发布资格、后台 TOTP 防重放、只读角色、账号冻结和操作审计。邮件和 Google 使用测试替身。
- 本地 Cloudflare 构建通过。首次迁移应用 0001 和 0002，第二次无待应用项。
- 2026-12-11（北京时间），[GitHub Actions 预发运行 #10](https://github.com/s65839992-svg/jswb3/actions/runs/48697868131) 成功。代码提交为 `279ed26a67cab6b26f9334435ef957d1dd435260`，生效的预发 Worker 版本为 `acb19950-b465-4a4a-8189-c550fe70919a`。
- 两次构建输出一致，账号与权限测试通过。远端 D1 首次应用 `0002_accounts.sql`，第二次无待应用项。远端 `0001_staging_health.sql`、`0002_accounts.sql` 各一条。
- 独立请求 `/`、`/login`、`/admin/` 和 `/api/health` 均返回 HTTP 200。健康检查显示 `accountsSchemaVersion=2`，未登录访问 `/my` 跳转登录，直接访问后台用户 API 返回 401。
- 使用一次性预发测试账号验证密码登录、保存并重新读取个人资料、读取发布资格及退出后拒绝访问。测试账号与会话已清理。
- 首次部署时三项凭证尚待配置。邮件和管理员已完成后续预发复验，Google 授权回跳继续挂起。

## 预发凭证

以下值配置在 Cloudflare Worker `jswb3-staging` 的运行时环境。GitHub `staging` 环境现有部署令牌用于 CI，应用运行时凭证由 Worker 单独保存。

| 用途 | 变量名 | 配置 |
| --- | --- | --- |
| 邮箱验证码 | `RESEND_API_KEY`、`AUTH_EMAIL_FROM`、`AUTH_CODE_KEY` | Resend 发送密钥、已验证域名的发件地址、独立随机验证码签名密钥。验收需一个可收信的测试邮箱。 |
| Google 登录 | `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`、`GOOGLE_REDIRECT_URI` | 建立 Web 应用 OAuth 客户端，将测试账号加入 Google 同意屏幕测试用户。将 `https://jswb3-staging.bitmorgan.workers.dev/auth/google/callback` 加为授权重定向 URI，并以该值配置 Worker。 |
| 管理员 | `ADMIN_TOTP_KEY`、`ADMIN_BOOTSTRAP_TOKEN` | TOTP 密文使用 32 字节 base64url 随机密钥。首次在 `/admin/` 使用一次性随机令牌初始化管理员，验证 Google 验证器动态码后再登录。初始化完成后可移除 bootstrap 令牌。保留同一 TOTP 密钥以便现有账号登录。 |

本地使用 Node.js 24，执行 `npm ci`、`npm run build`、`npm test`、`npm run migrate:local`。本地账号集成测试启动独立 Worker 和 D1，使用随机测试密钥。

### 初次运行时配置复核（历史）

预发已保存 Resend 发送密钥、发件地址、Google 客户端 ID 和预发回调地址。Cloudflare Worker 尚未显示 `AUTH_CODE_KEY`、`GOOGLE_CLIENT_SECRET`、`ADMIN_TOTP_KEY` 和 `ADMIN_BOOTSTRAP_TOKEN`。预发 D1 中管理员数量为 0。Resend 已验证 `notify.jswb3.dev` 的发送能力，但该子域没有公开 MX 记录，真实送达验收仍需一个可收信的测试地址。三项端到端验收待完成。

### Google OAuth 初始化受阻

原 Google Cloud 项目 `meta-will-515803-g3` 创建 Web OAuth 客户端失败，跟踪编号 `c8516756014727294`。去掉回调后重试，客户端列表仍为空。新建专用项目 `ancient-tractor-517404-v0` 后，Google Auth Platform 在品牌初始化阶段返回「创建 OAuth 配置时出错」，尚未到达客户端及回调配置阶段。预发 Google 登录端到端验收待完成。

### 邮箱验证码真实验收

预发已验证三项运行时密钥以加密类型生效。两次向同一测试邮箱发送真实验证码，首次进入个人中心显示邮箱已验证、UID 为 `U00145`。退出后用第二封验证码再次登录，个人中心仍显示 `U00145`。测试邮箱和验证码未写入仓库。

首位管理员初始化曾遇到频率限制，后续已完成绑定和登录，见下一节。

### 管理员 TOTP 真实验收

首位预发管理员已绑定 TOTP，并用有效动态码成功登录。D1 核实管理员为启用状态、拥有 `Owner` 角色、存在有效后台会话及创建审计记录。浏览器确认该会话可加载用户列表、审计记录和角色列表，并显示用户编辑及冻结控件。预发只读账号 `A00002` 通过 TOTP 登录后能加载用户列表，未渲染编辑表单、冻结控件、角色管理或审计入口。用同一会话直接访问 `/api/admin/audit`，服务端返回 `forbidden`。直接提交用户编辑或冻结请求返回 403 已由本地集成测试覆盖，线上未对用户记录提交写操作。前述初始化限流已解除。Google OAuth 保持挂起。
