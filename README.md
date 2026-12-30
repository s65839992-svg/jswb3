# JSwb3

> 2026-12-31 更新 · PRD v0.39 · S1 已上线，第 17 批 8 项验收全部收口。参见[上线与验收记录](docs/s1-release-20261230.md)和[S2 准备清单](docs/s2-readiness.md)。下文各轮状态按当时记录保留。交易和资金功能仍关闭。

JSwb3 是中英文 Web/H5 应用信息市场。S1 首发范围包括注册、个人中心、浏览、搜索、发布与撤销。真实撮合、下单、担保和资金功能留待 S2 单独放行。

## 第 17 批交付

[PR #18](https://github.com/s65839992-svg/jswb3/pull/18) · [PRD v0.38](https://docs.google.com/document/d/16hqOaYqm-qsgNS_hKEsItfpFpzUTinci/edit) · [预发部署](https://github.com/s65839992-svg/jswb3/actions/runs/52545869116) · [交互图册](prototype/gallery.html) · [原型下载](https://drive.google.com/file/d/143e0hJo1QtiE9eqxqIc-wNAt-94eGghC/view)

**仅限 staging，尚未放行生产。** 预发运行 504fbff，与 750db43 文件树一致，D1 已迁移至 0029。共享预发保留 sandbox 阶段以兼容存量测试，不能用它证明 S1 资金入口已关闭。

|范围|本批变化及验收|
|---|---|
|账号与通知|Apple ID 关联原账号、订单 #27 交付和确认放款已验。完善双语登录邮件、付款通知队列、重试及回执处理。|
|Web/H5|补齐历史链接、异常状态、弱网和图片上传提示。[用户协议](https://jswb3-staging.bitmorgan.workers.dev/terms)、[隐私政策](https://jswb3-staging.bitmorgan.workers.dev/privacy)和[投诉客服](https://jswb3-staging.bitmorgan.workers.dev/support)已可访问。|
|S1 与权限|新用户验证身份后分别确认协议及隐私已阅，版本与会话原子记录。阶段控制、独立复核、紧急停用、撤权及审计已实现。第 17 批部署为 0.1。本地双语审核稿 0.5 未生效，计划全球首发，对外运营方名称为 JSwb3 官方社区，法定名称、联系地址和生效日期待定。|
|可靠性|增加 D1 账户预算、隔离压测、告警重试、恢复验证和对账演练。托管、签名和联合恢复的模拟结果不能替代 S2 真体验收。|

[预发首页](https://jswb3-staging.bitmorgan.workers.dev/) · [登录](https://jswb3-staging.bitmorgan.workers.dev/login) · [管理后台](https://jswb3-staging.bitmorgan.workers.dev/admin/) · [健康检查](https://jswb3-staging.bitmorgan.workers.dev/api/health)

隔离全量测试 168 项通过。部署后 Chrome 实测 80 个双语布局组合、20 次触屏模拟切换及 13 个匿名访问检查通过，未做真机 Safari 验收。冻结的 8 项已关 3 项，剩余真实岗位、协议审批、客服回复、密钥隔离证据、独立公网告警连续性。

[收口清单](docs/s1-closeout.md) · [正式验收报告](docs/batch-17-acceptance.md) · [分阶段决策](docs/launch-policy.md)

<details>
<summary>第 16 批及此前版本记录</summary>

> [PRD v0.35](https://docs.google.com/document/d/1halS1VJ9Qd8mTYWAXRKBDivELLdtx0wX/edit) · 0023 新增快捷登录关联已有账户。适用条件及验收见 docs/batch-16-staging.md。仅限 staging。

> [PRD v0.34](https://docs.google.com/document/d/1h1iBpv8pTP_isqWP6b14PYiJFqYWlt-l/edit) · Apple ID 共享已验证邮箱可登录原账户。隐藏邮箱不推断真实地址。旧版空账户仅在重新授权后按严格条件迁移登录关联，保留记录并撤销旧会话。Google 规则不变。


> [PRD v0.33](https://docs.google.com/document/d/1o1czi49poFslm0yoDFKp1vgpi7d4OWs9/edit) · 快捷登录依次为 Google、Apple ID、Telegram、GitHub、X。Apple ID 使用服务端 ES256 自动签名。Google 已验证的 Gmail 或同域 Workspace 邮箱可匹配已有账户。用户本人完成真实授权，勿记录授权码或密钥。


> [PRD v0.32](https://docs.google.com/document/d/1CE6V0uevgu_Wijr-txlmKHlMAbWuhBC9/edit) · 0021 预发人工补单验收。仅指定 staging 域名、预发构建、BSC Testnet、新出售开发者账户订单 B16-MANUAL。超级管理员在付款前逐单启用，标题本身不切换自动核销。挂单 #43、订单 #27、流水 #30 已完成测试网付款和两步补单，进入待交付。


> [PRD v0.31](https://docs.google.com/document/d/1y3kzd2Z1X2E-Ayh-t0NlOetwRosdBUyG/edit) · 0020 异常款处置。提现审核员逐笔申请，超级管理员审批。可提现余额入账、原路退款、人工补单互斥。仅预发，订单 #26 三笔异常款分岗审批及余额入账验收通过，合计 149.25 USDT。流水 #29 原路退款 2.50 USDT 已核销。人工补单预发结果见 0021。


> [PRD v0.30](https://docs.google.com/document/d/1-J4pwaB37-W_TxBvoFpTe3FQnbyBRujg/edit) · 0018 出款异常处理。原哈希跨轮次隔离，提现审核员提交依据，超级管理员独立复核。回流未核清前保持预留，禁止补转或补单。

> [PRD v0.29](https://docs.google.com/document/d/1cmZJzzyfDwxkrqGJdqt66NUWwd-o-Fs4/edit) · 提现审核人与领取人必须是不同账号。超级管理员可审核、可最终复核，审核后不可领取同一申请。

> [PRD v0.28](https://docs.google.com/document/d/1MZmc4KXpDKAvNNqil4e1N5EH_hQQ_a90/edit) · 后台显示登录身份、角色及权限。提现领取前提示同人审核及例外复核缺员风险。切换账号后须刷新旧的资金操作页面。

> 第 16 批更新 · [PRD v0.27](https://docs.google.com/document/d/1MdQRVIsEEPZgb16AOJt59lhCTd3SR3DP/edit)。独立提现 #4 已在 BSC Testnet 结清。0017 增加多钱包与双人复核，建议钱包不限制核销，实际以转账事件为准。见[验收与限制](docs/batch-16-staging.md)。

</details>

JSwb3 提供 APP 交易市场、需求大厅和担保交易，覆盖发布、撮合、履约、售后及资金管理，支持中英文 Web 和 H5。

## 第 16 批进展（历史）


本批需求基线为 [PRD v0.26](https://docs.google.com/document/d/11PULYyXWcmvRM8QmwA6O7XX29G1aMTCj/edit)。开发或部署前，请在 [Google Drive 原目录](https://drive.google.com/drive/folders/0AEoT2715R2asUk9PVA) 确认并读取最新版本。

| 版本 | 使用变化 | 原型示例 |
| --- | --- | --- |
| v0.26 | 新发布标题最多 80 字，购买 APP 按小时，购买账户预算为整数，求购协商价最多两位小数。分配付款金额时排除已观察的同链、代币和地址入账金额。 | [Web 报价](prototype/web-quote.png) · [H5 购买 APP](prototype/h5-publish-demand-app.png) |
| v0.21 | 我的订单用绿色和灰色区分选中与未选中项。上架地区默认显示 8 个，展开后仍为每行 4 个。提现记录突出净到账金额，担保最低金额提示移到本金输入框下方。 | [订单](prototype/web-orders.png) |
| v0.22 | 担保邀请和挂单交易分别按每页 10 条分页，翻页保留筛选条件。担保交易、个人中心和订单列表统一邀请卡片。商品与需求详情共用客服布局。 | [担保邀请](prototype/h5-invitations.png) |
| v0.23 | 官方客服使用浅绿底、双列布局，提供复制和联系操作。可直达的渠道生成链接，其余显示联系指引。统一前后台下拉箭头内边距和按钮间距，修复个人余额对比度与后台余额卡片边框。 | [资金中心](prototype/h5-wallet.png) |
| v0.24 | 16 种业务通知和中英文登录、绑定验证码邮件统一使用 JSwb3 发件人显示名，保留原发件地址及纯文本版本。业务通知按事件提供操作入口。 | [余额通知](prototype/mail-balance.png) · [验证码](prototype/mail-code.png) |
| v0.25 | 移除自填账户标识的展示、编辑、搜索及接口读写。用户卡片标明 UID、用户名、邮箱、注册时间、注册方式、密码状态和账号状态。发布、订单、资金、权限和审计记录补充字段名。 | [后台用户](prototype/web-admin-users.png) · [H5 用户](prototype/h5-admin-users.png) · [个人中心](prototype/h5-profile.png) |

### 登录与账户

- GitHub 和 Telegram 已通过预发真实登录。第三方账号未绑定邮箱时，发布前仍须验证邮箱。
- X 已配置预发客户端，尚未调用可能计费的用户资料接口，真实登录待验收。Apple ID 和 Google 已恢复预发验收。
- QQ 和微信的登录入口、授权和回调已移除，客服渠道保留。系统 UID、第三方绑定关系及历史数据库列保留。注册方式表示创建账号时使用的渠道。

### 验收范围

[第 15 批预发记录](docs/batch-15-staging.md) 覆盖 v0.21～v0.23。[v0.25 预发流水线](https://github.com/s65839992-svg/jswb3/actions/runs/50955189567) 的构建、部署和验证均通过。6 项本地测试通过。浏览器加载预发脚本，结合本地测试页面和模拟用户，完成 6 类页面、2 种语言、4 档宽度共 48 组检查。

预发管理员已只读复核新版用户列表、角色、参数、资金、入账和审计。求购取消闭环已通过，五封业务通知获服务商投递确认，买家 Gmail 实收两封。仍需核对商家收件与客户端正文渲染，并在实体手机验证客服客户端跳转。邮件样例和浏览器预览仅覆盖模板展示。

## 仓库目录

正式开发代码、数据库迁移及部署配置统一提交到本仓库，在根目录下按项目结构组织。`prototype/` 专用于原型图、交互演示和原型使用说明。入口见 [原型说明](prototype/README.md)。

## 生产部署链路（规划，尚未放行）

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

## 历史全功能上线检查清单（按阶段适用）

- [ ] 确认订单状态、费用结算、退款仲裁、身份权限和异常入账规则。逐项记录触发人、时限、可执行操作、资金变化和审计字段。
- [ ] 在现有[预发流水线](.github/workflows/staging.yml)基础上完善生产审批流程。PR 执行类型检查、构建和交易测试。先部署预发并跑冒烟测试，再经审批发布生产。按环境配置最小权限部署凭证，将运行密钥存入 Cloudflare Secrets。 [GitHub Actions 部署 Workers](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/)
- [ ] 隔离预发与生产的 Worker、D1、R2、Queues、OAuth 回调、邮件配置和托管账户。预发使用测试网或托管沙箱。核对生产 HTTPS、后台 Access 策略及其他后台访问入口。
- [ ] 验证邮箱验证码、OAuth 首次注册、邮箱绑定和身份冲突处理。核对邮件域名与投递。测试订单外用户的文件访问会被拒绝。启用 Drive 自动归档时检查目录权限、归档失败重试和告警。
- [ ] 核对各链代币合约、精度、托管限额、签名策略、回调鉴权及独立查询能力。每日对账核对链上收支、托管余额、平台账本和用户负债。配置扫链积压、异常入账、长时间未确认、提现积压及对账差异告警。
- [ ] 端到端跑通商品、需求和担保三条交易路线。覆盖第 44 分钟入块且第 46 分钟确认、旧单迟付遇到新单同金额、重复扫链、回调丢失、投诉与自动放款并发、提现广播超时后核查原交易。核对订单状态、资金流水和托管余额。
- [ ] 演练恢复。记录 Worker 版本、数据库迁移版本、D1 恢复点、区块游标及待处理提现。分别演练代码回滚和数据恢复。发生资金事故时暂停出金，核对已广播交易及已入账记录后再恢复处理与补扫。 [Workers 回滚](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/) · [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)
- [ ] 分阶段开放。先开放发布、撮合和后台，再开测试网交易。完成托管及商品范围审查后，主网首期开一条链，使用小额度和人工审核提现。支付归属可追溯、账链对平并通过恢复演练后再扩展到第二条链。
