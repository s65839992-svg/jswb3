# JSwb3 原型

需求来源为 [Google Drive 上的 PRD v0.12](https://docs.google.com/document/d/1KVtfmtCX7RJkoYD-prE0eHrgUmubOk_O/edit)。

- 打开 `index.html` 进入可点击原型。首页底部可以切换管理后台。
- 打开 `gallery.html` 按页面查看桌面 Web（1440px）和移动 H5（390px）原图。
- 前台提供商品、求购、担保、发布、邮箱登录、个人中心、发布记录、订单和资金中心。后台提供用户、挂单、交易、仲裁、异常入账、提现、敏感词、客服、站点链接和操作记录。
- 前台可用 lin@example.test 登录现有演示账号。获取验证码后输入 `123456`。后台使用登录页展示的管理员用户名、密码和演示动态码。支付与最终确认、关单及自动放款使用显式的模拟动作。页面资料保存在当前浏览器的本地存储。新建无痕窗口可重新体验初始数据。
- 地区选择器中的 177 个地区为界面示例。正式地区清单以各应用商店实际支持范围为准。验证码、授权、凭证存储、链上处理及财务资金均为演示。


## 生产部署链路

GitHub 管理源码和发布。Cloudflare 运行正式前台、管理后台与交易服务。Google Drive 保存 PRD、运营资料及获授权的脱敏归档。链上节点或索引服务提供交易数据，托管签名服务负责收款地址、签名与广播。以下是部署规划。

| 链路 | 服务和职责 |
| --- | --- |
| 用户 → Cloudflare → 前台与 API | 使用 `jswb3.dev` 作为生产域名。前台绑定 `app.jswb3.dev`，由 Worker Static Assets 提供 Web／H5，同域 `/api/*` 处理登录、发布、订单及售后。后台绑定 `admin.jswb3.dev` 和独立 Worker，入口使用 Cloudflare Access，后台 API 另行校验管理员角色。 [静态资源](https://developers.cloudflare.com/workers/static-assets/) · [自定义域名](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) · [Cloudflare Access](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) |
| 交易 Worker → D1 | 保存用户、挂单、报价、订单、链上事件、仲裁、资金流水和任务发件箱。首期使用单一主账本，通过唯一约束、状态条件更新及原子批处理确保重复请求、并发扣款和账本更新的一致性。按预计订单量、扫链吞吐和峰值写入压测后确认生产容量。 [D1 数据库 API](https://developers.cloudflare.com/d1/worker-api/d1-database/) |
| 用户上传 → 私有 R2 | 仲裁截图和交付凭证写入私有桶。D1 保存对象标识、订单归属和权限。上传限制数量、大小和文件类型，下载校验订单权限后签发短时链接。 [R2 预签名链接](https://developers.cloudflare.com/r2/api/s3/presigned-urls/) |
| Cron → 后台 Worker → Queues | Cron 触发扫链、关单、放款和对账，按区块游标断点续扫。账本更新与待投递任务同批提交，后台补发漏投任务。队列消费者按业务事件幂等处理通知及异步任务，多次失败进入死信队列。 [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/) · [Queues 投递保证](https://developers.cloudflare.com/queues/reference/delivery-guarantees/) |
| 节点或索引 → 支付 Worker → 账本 | 校验网络、白名单代币合约、实际收款地址、金额、转账成功状态及最终确认。以「链 + 交易哈希 + 事件索引」逐条去重，再匹配支付意图。TRON 使用已固化的交易结果，BSC 使用节点商支持的最终性接口。共用地址和金额存在新旧订单归属歧义时进入异常台账，暂缓自动入账。 [TRON 确认语义](https://developers.tron.network/docs/confirmation-semantics) · [BNB Smart Chain 文档](https://docs.bnbchain.org/bnb-smart-chain/introduction/) |
| 提现申请 → 人工审批 → 托管签名 → 链上确认 | 应用生成幂等提现单并预留余额，客服审核后交托管方签名和广播。记录原交易并查询确认结果，按结果结算或释放预留。广播结果未查明期间保留预留，通过原交易核查后决定后续操作。生产私钥保存在托管方或隔离签名服务内。 |
| OAuth、事务邮件与 Google Drive | 接入实际启用的 OAuth 提供商。通过事务邮件服务发送注册登录、邮箱绑定验证码以及订单和售后通知。Google 登录与 Drive 授权分别配置。Drive 存放 PRD、运营文档及脱敏归档，线上订单和仲裁材料由 D1／R2 提供。自动归档可使用策略允许的 Shared Drive 服务账号或授权用户 OAuth。 [Drive API](https://developers.google.com/workspace/drive/api/guides/about-sdk) · [Shared Drive](https://developers.google.com/workspace/drive/api/guides/about-shareddrives) |

## 上线检查清单

- [ ] 确认订单状态、费用结算、退款仲裁、身份权限和异常入账规则。逐项记录触发人、时限、可执行操作、资金变化和审计字段。
- [ ] 建立 GitHub Actions 发布流程。PR 执行类型检查、构建和交易测试。先部署预发并跑冒烟测试，再经审批发布生产。按环境配置最小权限部署凭证，将运行密钥存入 Cloudflare Secrets。 [GitHub Actions 部署 Workers](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/)
- [ ] 隔离预发与生产的 Worker、D1、R2、Queues、OAuth 回调、邮件配置和托管账户。预发使用测试网或托管沙箱。核对生产 HTTPS、后台 Access 策略及其他后台访问入口。
- [ ] 验证邮箱验证码、OAuth 首次注册、邮箱绑定和身份冲突处理。核对邮件域名与投递。测试订单外用户的文件访问会被拒绝。启用 Drive 自动归档时检查目录权限、归档失败重试和告警。
- [ ] 核对各链代币合约、精度、托管限额、签名策略、回调鉴权及独立查询能力。每日对账核对链上收支、托管余额、平台账本和用户负债。配置扫链积压、异常入账、长时间未确认、提现积压及对账差异告警。
- [ ] 端到端跑通商品、需求和担保三条交易路线。覆盖第 44 分钟入块且第 46 分钟确认、旧单迟付遇到新单同金额、重复扫链、回调丢失、投诉与自动放款并发、提现广播超时后核查原交易。核对订单状态、资金流水和托管余额。
- [ ] 演练恢复。记录 Worker 版本、数据库迁移版本、D1 恢复点、区块游标及待处理提现。分别演练代码回滚和数据恢复。发生资金事故时暂停出金，核对已广播交易及已入账记录后再恢复处理与补扫。 [Workers 回滚](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/) · [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)
- [ ] 分阶段开放。先开放发布、撮合和后台，再开测试网交易。完成托管及商品范围审查后，主网首期开一条链，使用小额度和人工审核提现。支付归属可追溯、账链对平并通过恢复演练后再扩展到第二条链。
