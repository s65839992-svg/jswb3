# JSwb3 第 1 批预发验收

验收日期为 2026-12-11（北京时间）。在原 Google Drive 文件夹核对了文件列表，最新版为 [PRD v0.13](https://docs.google.com/document/d/1NHXX1jDP4gMX8P0eMDikpJcZVvpLE0c7/edit)。本批代码提交为 `8eb6fff503e89359e8f4a3aec291367ec24ff18b`，基于 `a9f8cfc5abd7a99bd9ce4c62fdb932914a34f9d5`。

| 验收项 | 结果 |
| --- | --- |
| [前台](https://jswb3-staging.bitmorgan.workers.dev/) | HTTPS 200，显示 APP 应用市场。 |
| [管理后台](https://jswb3-staging.bitmorgan.workers.dev/admin/) | HTTPS 200，显示管理工作台。当前仅有预发入口和静态说明。 |
| 双语 | 默认简体中文。切换英文后，后台沿用同一浏览器的语言选择。 |
| [Worker 与 D1](https://jswb3-staging.bitmorgan.workers.dev/api/health) | HTTPS 200，返回 `status=ok`、`environment=staging`、`schemaVersion=1`。未知路径返回 404，向健康接口提交 POST 返回 405。 |
| 构建 | 连续两次执行 `npm run build`，Cloudflare Build Output 目录内容一致。 |
| 本地 D1 | 第一次应用 `0001_staging_health.sql`，第二次无待应用迁移。 |
| 远端 D1 | 用 Cloudflare D1 API 应用同一 SQL 并写入与 CLI 兼容的迁移记录。再次检查时迁移已登记，记录只有一条，版本为 1。 |
| GitHub Actions 预发发布 | 首次预发由 Cloudflare API 上传本地构建包。手动发布作业需要 GitHub `staging` 环境的部署凭证，并且工作流须在默认分支可见。 |

Worker 为 `jswb3-staging`，D1 为独立的 `jswb3-staging` 数据库。首次预发的 Worker 版本为 `36db0812-6523-4cd1-847e-72f6a72ecae3`。前台和后台壳共用这个 Worker 的不同路由。后台入口可公开访问，只返回静态页面。本批范围包括前台、后台、Worker、D1 迁移及预发工作流。正式登录、发布、交易和支付属于后续批次。

## 本地运行

使用 Node.js 24 和 npm。

```sh
npm ci
npm run build
npm run migrate:local
npm run dev
```

访问本地服务的 `/`、`/admin/` 和 `/api/health`。再次执行 `npm run migrate:local` 可确认迁移已记录。

## GitHub Actions

推送和 PR 执行构建及本地数据库迁移。手动发布只允许从 `main` 或本批开发分支运行，发布目标固定为预发。首次通过 Actions 发布前，在仓库的 `staging` 环境配置 `CLOUDFLARE_API_TOKEN`，授予目标账户的 Workers 脚本编辑及 D1 编辑权限。发布作业执行远端迁移、部署和三个 HTTPS 入口的验收。
