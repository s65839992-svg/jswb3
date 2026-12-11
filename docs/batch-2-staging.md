# JSwb3 第 2 批预发验收

需求基线为 [Google Drive PRD v0.13](https://docs.google.com/document/d/1NHXX1jDP4gMX8P0eMDikpJcZVvpLE0c7/edit)。部署基线见 [第 1 批验收](batch-1-staging.md)。本批交付邮箱注册登录、个人中心、发布资格、Google OAuth、管理员 TOTP、角色权限、用户管理和审计。业务发布、订单及资金功能留到后续批次。

## 验收

- 本地 Worker 和 D1 集成测试通过。测试覆盖一次性邮箱验证码、注册 UID、密码修改、Google 回调状态与 PKCE、邮箱归属冲突、发布资格、后台 TOTP 防重放、只读角色、账号冻结和操作审计。邮件和 Google 使用测试替身。
- 本地 Cloudflare 构建通过。首次迁移应用 0001 和 0002，第二次无待应用项。
- 线上预发验收结果将在 GitHub Actions 发布及复核后补录。

## 预发凭证

以下值配置在 Cloudflare Worker `jswb3-staging` 的运行时环境。GitHub `staging` 环境现有部署令牌用于 CI，应用运行时凭证由 Worker 单独保存。

| 用途 | 变量名 | 配置 |
| --- | --- | --- |
| 邮箱验证码 | `RESEND_API_KEY`、`AUTH_EMAIL_FROM`、`AUTH_CODE_KEY` | Resend 发送密钥、已验证域名的发件地址、独立随机验证码签名密钥。验收需一个可收信的测试邮箱。 |
| Google 登录 | `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`、`GOOGLE_REDIRECT_URI` | 建立 Web 应用 OAuth 客户端，将测试账号加入 Google 同意屏幕测试用户。将 `https://jswb3-staging.bitmorgan.workers.dev/auth/google/callback` 加为授权重定向 URI，并以该值配置 Worker。 |
| 管理员 | `ADMIN_TOTP_KEY`、`ADMIN_BOOTSTRAP_TOKEN` | TOTP 密文使用 32 字节 base64url 随机密钥。首次在 `/admin/` 使用一次性随机令牌初始化管理员，验证 Google 验证器动态码后再登录。初始化完成后可移除 bootstrap 令牌。保留同一 TOTP 密钥以便现有账号登录。 |

本地使用 Node.js 24，执行 `npm ci`、`npm run build`、`npm test`、`npm run migrate:local`。本地账号集成测试启动独立 Worker 和 D1，使用随机测试密钥。
