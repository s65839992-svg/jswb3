# staging 发布与 D1 迁移分离（方案 A）

保留原 staging 环境与旧令牌。不要覆盖原密钥。新流程不引用原密钥，未配置时停止。不要在聊天、日志、仓库中保存令牌。

## 发布前准备

- 只允许已审核的 main 完整提交手动触发。普通 push、PR 仅执行本地 CI。禁用旧分支、提交标记、强制接管、重复运行入口。两个流程共用部署并发组。
- 上线前在 GitHub 为 staging-worker、staging-d1-verify、staging-d1-apply 分别限制允许分支和审批人，尤其是 apply 需独立复核。环境名本身不保证审批。若无法设置保护，保持凭据未配置。不要配置同名仓库级或组织级回退凭据。
- staging-worker 仅配置 STAGING_WORKER_TOKEN，限 jswb3-staging 的 Individual Workers Editor。它能修改使用现有绑定的程序，仍须严格审核代码。先确认令牌实际生效，再由用户录入。
- 两个 D1 环境分别使用各自的 STAGING_D1_TOKEN。verify 仅需查询历史的只读授权，apply 需要迁移授权。仅 apply 需要独立 STAGING_ANALYTICS_TOKEN 读取账户当日用量。未证明资源边界前不得授予共享账户的广泛 D1 权限。若平台不能按库限定，保留人工检查或采用独立预发账户。禁止为通过测试临时扩大原令牌。
- 已部署 0029 的历史文件在 scripts/staging-schema.mjs 中固定摘要，新迁移仅追加。D1 记录提供名称和顺序，不能证明历史 SQL 字节相同。审核每次新增 SQL 的兼容性及影响，禁止覆写已应用文件。

## 只读权限预检

在 Cloudflare 独立核对账户令牌状态、到期时间与单 Worker 授权，再由持有人写入 staging-worker 的 STAGING_WORKER_TOKEN。手动运行 JSwb3 staging access check，选择 main 并输入当前已审查的完整提交 SHA。该作业无仓库权限、不签出代码，仅 GET 预发 Worker 身份、部署及版本列表。成功只证明这些接口可读，不证明写权限或排他性。失败时检查令牌状态和资源选择，不要扩大为全账户授权。

原 staging 环境与历史工作流仍可能被旧引用使用，需由维护者核查分支保护和旧运行重试权限。新流程不撤销旧令牌。

## 操作顺序（仅供未来获授权时使用）

1. 记录 main 完整 SHA 和同一提交的 node scripts/staging-schema.mjs 输出。独立 D1 工作流默认 verify，先在本地重复迁移，再查固定库 d1_migrations。缺表、缺项、顺序变化、多余记录均阻止出具验收记录。
2. 仅有待执行增量且获批准时，重新手动选择 apply，填写 MIGRATE jswb3-staging 和已验证的恢复点引用。核对备份和恢复方案，人工审查写入估算、索引放大及共享预留。恢复引用只是声明，代码不验证备份可恢复性。
3. 审批前在 apply 环境提供共享预算已预留的 STAGING_D1_RESERVATION，格式为 {"sha":"完整提交","run":"工作流运行编号","at":毫秒时间戳,"rows":本次预留行数,"other":其他已预留行数}。时效 60 秒，跨 UTC 日无效。缺失或过期重新核对，禁止刷新时间冒用旧预留。实际计数加预留达到 5 万提前停止，7 万停演练规则不变。预留是人工核准的估算，不是数据库硬上限。只执行一次 apply，随后只读复查；出错先核实实际历史，不自动重试。
4. 核对成功作业输出 Verified staging schema 后的非敏感记录，由审批人写入 staging-worker 环境变量 STAGING_SCHEMA_RECEIPT。记录绑定账户、库、提交、迁移清单摘要和毫秒时间戳，1 小时内有效。它依赖 GitHub 变量写入者可信，非加密证明。发生回滚、迁移、外部变动或验收完毕后清除，重新核对。若无法提供独立只读凭据，保持发布关闭。
5. 手动运行应用工作流，输入相同 SHA。脚本核对记录、Worker 版本、流量、绑定和预发回调后才上传。不会直接调用远端 D1 迁移。部署后沿用原验证步骤。远端验证涉及页面访问，须单独确认写入预算和存量影响。

隔离验证仅在临时目录运行 npm ci、两次构建比对、两次 npm run migrate:local 及 npm test。模拟部署使用合成凭据和进程内模拟响应，未验证 Cloudflare 实际授权、GitHub 审批或网络执行。
