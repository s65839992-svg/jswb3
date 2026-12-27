# JSwb3 项目进度

> 第 1～16 批已合并至 [PR #17](https://github.com/s65839992-svg/jswb3/pull/17)（a86bef9）。当前 [第 17 批验收](batch-17-staging.md) · [PRD v0.36](https://docs.google.com/document/d/1UXmo-wadKscODfYwr9BD8mPRLskt2ojD/edit)。仅限 staging，暂不合并。
> [第九轮独立验收](batch-17-staging.md#第九轮独立验收)完成模拟托管逐笔对账、远程简化三表混合读写与恢复、轮询中断检测。生产仍不放行。
>
> [第八轮独立验收](batch-17-staging.md#第八轮独立验收)完成本地双进程托管回执模拟、13.2 万次 HTTP 请求及 30 天加速告警回放。独立托管商与签名设备、真实长期值班和业务峰值容量待验。
>
> 第 17 批第七轮完成申请服务往返优化、预发绑定检查和隔离告警演练。详见[尾延迟和权限验证](batch-17-staging.md#第七轮独立验收--尾延迟告警积压与资金处理权限)。真实值班实收、独立签名托管及长期远程容量仍待验。


> [PRD v0.35](https://docs.google.com/document/d/1halS1VJ9Qd8mTYWAXRKBDivELLdtx0wX/edit) · 0023 新增快捷登录关联已有账户。适用条件及验收见 docs/batch-16-staging.md。仅限 staging。

> [PRD v0.34](https://docs.google.com/document/d/1h1iBpv8pTP_isqWP6b14PYiJFqYWlt-l/edit) · Apple ID 共享已验证邮箱可登录原账户。隐藏邮箱不推断真实地址。旧版空账户仅在重新授权后按严格条件迁移登录关联，保留记录并撤销旧会话。Google 规则不变。


> [PRD v0.33](https://docs.google.com/document/d/1o1czi49poFslm0yoDFKp1vgpi7d4OWs9/edit) · 快捷登录依次为 Google、Apple ID、Telegram、GitHub、X。Apple ID 使用服务端 ES256 自动签名。Google 已验证的 Gmail 或同域 Workspace 邮箱可匹配已有账户。用户本人完成真实授权，勿记录授权码或密钥。


> [PRD v0.32](https://docs.google.com/document/d/1CE6V0uevgu_Wijr-txlmKHlMAbWuhBC9/edit) · 0021 预发人工补单验收。仅指定 staging 域名、预发构建、BSC Testnet、新出售开发者账户订单 B16-MANUAL。超级管理员在付款前逐单启用，标题本身不切换自动核销。挂单 #43、订单 #27、流水 #30 已完成测试网付款和两步补单，进入待交付。


> [PRD v0.31](https://docs.google.com/document/d/1y3kzd2Z1X2E-Ayh-t0NlOetwRosdBUyG/edit) · 0020 异常款处置。提现审核员逐笔申请，超级管理员审批。可提现余额入账、原路退款、人工补单互斥。仅预发，订单 #26 三笔异常款分岗审批及余额入账验收通过，合计 149.25 USDT。流水 #29 原路退款 2.50 USDT 已核销。人工补单预发结果见 0021。


> 异常入账专项已补强。补单申请和批准分别实时核链，未知精度旧流水仅展示原始单位，预留及改价排除潜在冲突。后续已完成订单 #27 补单。 [验收记录](batch-16-staging.md)

> 0019 为预留与改价添加精确金额索引。修复待审批异常占满出款扫描队列和临时故障丢失复验区块。#11、#12 已结清。求购订单 #25 实付、重新交付、再次投诉及站内全额退款通过。禁止复用历史付款。 [验收记录](batch-16-staging.md)

> [PRD v0.30](https://docs.google.com/document/d/1-J4pwaB37-W_TxBvoFpTe3FQnbyBRujg/edit) · 0018 出款异常处理。原哈希跨轮次隔离，提现审核员提交依据，超级管理员独立复核。回流未核清前保持预留，禁止补转或补单。

> [PRD v0.29](https://docs.google.com/document/d/1cmZJzzyfDwxkrqGJdqt66NUWwd-o-Fs4/edit) · 提现审核人与领取人必须是不同账号。超级管理员可审核、可最终复核，审核后不可领取同一申请。

> [PRD v0.28](https://docs.google.com/document/d/1MZmc4KXpDKAvNNqil4e1N5EH_hQQ_a90/edit) · 后台显示登录身份、角色及权限。提现领取前提示同人审核及例外复核缺员风险。切换账号后须刷新旧的资金操作页面。

> 第 16 批更新 · [PRD v0.27](https://docs.google.com/document/d/1MdQRVIsEEPZgb16AOJt59lhCTd3SR3DP/edit)。独立提现 #4 已在 BSC Testnet 结清。0017 增加多钱包与双人复核，建议钱包不限制核销，实际以转账事件为准。见[验收与限制](batch-16-staging.md)。

> 第 1～15 批已合并至 d5815e9。第 16 批依据 [PRD v0.26](https://docs.google.com/document/d/11PULYyXWcmvRM8QmwA6O7XX29G1aMTCj/edit) 完成付款金额隔离、四项差异和增量迁移 0016，ab7d0a9 仅部署 staging。[验收结果及发布阻断项](batch-16-staging.md)优先于下方历史记录。


> PRD v0.23 已同步平台客服两列布局、联系入口、下拉框与资金卡片，见[第 15 批预发记录](batch-15-staging.md)。

> PRD v0.22 已同步客服、邀请卡片及两类订单分页，详见[第 15 批验收记录](batch-15-staging.md)。

> 第 14 批已合并至 85424a7。第 15 批按 PRD v0.21 完成四处前台 UI 调整，详见[预发验收记录](batch-15-staging.md)。以下为历史进度。

> 2026-12-19 第 14 批追加更新（PRD v0.18）。[最新验收范围](batch-14-staging.md#超级管理员权限编辑)取代下文旧版折叠方案和挂起安排。地区默认展示前 8 个，其余可展开，其他参数始终展示，订单 #8 已自然放款并完成两次只读对账。新匹配须填写联系方式，账号安全、订单改价分别授权，改价后原付款金额停用。超级管理员可编辑自身权限，角色管理始终保留。

第 1～13 批已合并。[PR #14](https://github.com/s65839992-svg/jswb3/pull/14) 合并于 df3c734。历史记录见[第 14 批截图、权限和页面验收](batch-14-staging.md)，截图修复 b4f13bc，初次页面调整 39ed135，挂单 16 与操作记录修订 9985aae，[草稿 PR #15](https://github.com/s65839992-svg/jswb3/pull/15) 待评审。只读身份本轮按用户选择保留本地证据。

以下是历史批次记录。第 12 批 [管理后台](batch-12-staging.md) 应用 8bffbc0 位于 [PR #13](https://github.com/s65839992-svg/jswb3/pull/13)，已合并于 127d432。第 9 批 [#10](https://github.com/s65839992-svg/jswb3/pull/10) 合并于 789d1c0，第 10 批 [#11](https://github.com/s65839992-svg/jswb3/pull/11) 合并于 18d1c66。[第 11 批个人中心、订单与资金](batch-11-staging.md) 代码 ab702d7，[预发 b74470e](https://github.com/s65839992-svg/jswb3/actions/runs/50062692265) 已通过，[PR #12](https://github.com/s65839992-svg/jswb3/pull/12) 已合并。Google OAuth 挂起，仅预发。

第 10 批复核的 [PRD v0.13](https://docs.google.com/document/d/1NHXX1jDP4gMX8P0eMDikpJcZVvpLE0c7/edit) 的 DOCX MD5 为 `4a25bce8736fdb2e6fbe44508cc11cc2`。后续先核对 [Drive 原目录](https://drive.google.com/drive/folders/0AEoT2715R2asUk9PVA)。[原型和差异](DESIGN_AUDIT.md) 与 [开发约定](../AGENTS.md) 分别记录界面和执行规则。

[第 13 批回归](batch-13-regression.md) 从 127d432 开始。dd3a7de 修复截图重复上传，[预发构建、部署和验证](https://github.com/s65839992-svg/jswb3/actions/runs/50258562060)通过。跨期争议、五类交易和补单为本地模拟，预发另验双账号订单 #9 带图投诉 #5、全额退款与双方流水。审核与出款角色已登录核对，独立提现实测按用户要求跳过。

## 已合并的成果

批次链接进入对应验收证据。早期记录反映当时实现，付款时限以第 8 批为准。

| 批次 | 交付和验证 | PR |
|---|---|---|
| [1](batch-1-staging.md) | 前后台、双语、Worker、D1、Actions，打通预发健康检查及重复构建迁移 | [#1](https://github.com/s65839992-svg/jswb3/pull/1) |
| [2](batch-2-staging.md) | 邮箱验证码、密码、个人中心、管理员 TOTP、角色和审计。已验证登录和只读查看 | [#2](https://github.com/s65839992-svg/jswb3/pull/2) |
| [3](batch-3-staging.md) | 五类发布、浏览、未匹配取消、后台下架恢复及跨账号限制 | [#3](https://github.com/s65839992-svg/jswb3/pull/3) |
| [4](batch-4-staging.md) | 双账号匹配、改价、确认、取消、超时释放，验证 Resend 送达及重试去重 | [#4](https://github.com/s65839992-svg/jswb3/pull/4) |
| [5](batch-5-staging.md) | 订单、担保邀请、付款指引、双链核销和入账记录。含重复扫描验证 | [#5](https://github.com/s65839992-svg/jswb3/pull/5) |
| [6](batch-6-staging.md) | 交付、验收、余额结算、退款投诉和裁决。订单 #1 放款，#3 全额退款 | [#6](https://github.com/s65839992-svg/jswb3/pull/6) |
| [7](batch-7-staging.md) | 资金中心、提现预留、后台审核、人工转账、双链核验及正常结清 | [#7](https://github.com/s65839992-svg/jswb3/pull/7) |
| [8](batch-8-staging.md) | 修正付款时限、联系人、待确认提示和 H5 长地址。订单 #4 未选链超时关闭，挂单 #23 恢复展示 | [#8](https://github.com/s65839992-svg/jswb3/pull/8) |
| [9](batch-9-staging.md) | 公共视觉、导航和首页 | [#10](https://github.com/s65839992-svg/jswb3/pull/10) |
| [10](batch-10-staging.md) | 市场、详情与五类发布 | [#11](https://github.com/s65839992-svg/jswb3/pull/11) |

## 技术架构

当前预发由同一个 Cloudflare Worker 承载。README 中规划的生产域名及独立服务不代表现网状态。

| 路径 | 职责 |
|---|---|
| [apps/worker/index.js](../apps/worker/index.js)、worker/auth | HTTP 页面和 API 路由、会话、身份、后台权限、定时任务 |
| [apps/ui](../apps/ui)、apps/web、apps/admin | 公共 HTML 布局与样式、浏览器脚本、用户与后台界面。核对实际路由后再定位页面 |
| [apps/listings](../apps/listings)、[apps/matching](../apps/matching) | 字段、发布、查询、撮合、报价、通知 |
| [apps/orders](../apps/orders)、[apps/finance](../apps/finance) | 订单、扫链、履约、仲裁、资金和提现核验 |
| [migrations](../migrations)、[test](../test) | 第 14 批分支 D1 0001～0013，含状态触发器、唯一约束和视图。Node 测试通过 Miniflare 运行 Worker |

[配置](../cloudflare.config.ts) 中每 5 分钟执行一次预发任务，覆盖报价过期、到期结算、未选链过期、支付扫描、提现核对和通知。邮件走 Resend。定时执行时间与付款截止时间可能不同。

## 交易规则速查

- 三类出售或服务由商家发布、买家匹配。两类求购由买家发布、商家匹配。未匹配时发布人可取消。匹配后按 PRD §3 已确认例外，仅求购买家在未付款且无付款线索时可取消。商家无此操作。
- 求购买家在匹配后 45 分钟内报价，商家在同一时限确认最新版本。改价不续时，可超出预算。担保邀请固定条款，仅被邀请人可在 60 分钟内接受。
- 求购确认或担保接受时另起 45 分钟，选链不重置。普通商品从生成付款信息计时。未选链到期关闭符合条件的订单，关联需求恢复。已选链须等待扫描覆盖截止时间，有付款线索不得直接释放。待链上确认时提示不要再次付款。
- 匹配方可提供联系方式，缺省用已验证邮箱。订单双方查看对方信息。支付时间取成功核销记录。普通交易担保费 10%，独立担保 3% 且最低 30 测试 USDT，按约定承担。
- 商家提交完工凭证后开始 24 小时验收。买家可提前确认放款，有未处理退款或投诉时暂停自动放款，等待平台裁决。
- 账本以百万分之一 USDT 整数记账。提现按账号余额申请，单笔大于 2.5，内扣 2.5。申请即预留，审核领取后人工转账并登记哈希，系统核验交易双方、合约、净额、回执及最终性。资金查看、审核、出款分权。

## 构建与预发

1. Node 24 环境在仓库根目录执行 npm ci、npm run build、npm run migrate:local、npm test。再次构建比对产物，再跑迁移确认无待应用项。变更数据库时核对旧数据兼容性。
2. 查阅 [staging.yml](../.github/workflows/staging.yml) 的实际条件。push 和 PR 会构建测试。已合并的 main 可手动运行 JSwb3 staging，使用 GitHub staging 环境凭证。保留接管开关默认关闭。合并本身不自动发布应用。
3. 本分支预发特例仅列出 codex/jswb3-batch-16。新批次如需合并前预发，先同步审查 deploy、脚本分支和 verify 条件。仅对明确允许的分支使用手动调度或提交标记 `[deploy staging]`。仅检查标记 `[verify staging]` 不发布。不要扩大到任意分支。
4. 工作流两次执行预发迁移，再部署 jswb3-staging。分支路径使用 [部署脚本](../scripts/deploy-staging.mjs) 核对版本并继承绑定。检查 [前台](https://jswb3-staging.bitmorgan.workers.dev/)、[后台](https://jswb3-staging.bitmorgan.workers.dev/admin/)、[健康接口](https://jswb3-staging.bitmorgan.workers.dev/api/health) 的 staging、ok 及各模块版本，第 12 批另验 adminSchemaVersion 11。检查登录跳转及未授权访问。
5. [第 10 批预发](https://github.com/s65839992-svg/jswb3/actions/runs/50016750564) 通过，未增加迁移。[第 9 批预发](https://github.com/s65839992-svg/jswb3/actions/runs/50009153733) 仍使用 windowSchemaVersion 8。[第 8 批预发](https://github.com/s65839992-svg/jswb3/actions/runs/49959016921) 已通过。[合并后构建](https://github.com/s65839992-svg/jswb3/actions/runs/49977517346) 的应用部署跳过。GitHub Pages 有独立发布流程。用户已人工完成隐私域名绑定，本批未复测。

## 仍需在线补验

- 第 11 批预发双账号已验订单 #5 发布、改价、BSC Testnet 核销、交付、主动验收及商家入账。订单 #6 已验独立担保、Nile 核销、带图退款及仲裁，买家站内余额增加 30.64 测试 USDT。订单 #5 质保投诉 #3 已核图并以“质保已处理”结案，说明不支持诉求，双方余额及流水不变。质保阶段无正式驳回选项。订单 #7 验收期带图投诉 #4 已正式驳回，恢复验收后买家确认放款，商家新增 2.70 测试 USDT。订单 #8 已自然放款并对账通过。真机剪贴板及提现到账仍待补验，详见[验收记录](batch-11-staging.md)。

- 第 10 批五类发布、取消、跨账号及后台上下架为本地验收。预发需补真实账号和设备剪贴板。

- 第 9 批登录态为本地 Chrome + Miniflare，预发仅用游客。Figma 配额恢复后可补核首页画板。

- 第 2～3 批只读写入拦截的部分场景只有本地测试。Google OAuth 客户端创建受阻，未验真实回跳。
- 第 5～7 批部分通知使用模拟收件地址，不能推定真实邮箱已收到。第 6 批的带图退款已在第 11 批补验，订单 #8 已自然放款并对账通过。
- 第 7 批只读提现拦截、异常核查与释放、重复提交和重复结清待实测。
- 第 8 批已证实自然超时释放，未采集精确关单时刻，未在线提交截止瞬间请求或新增转账。定时处理后旧页面需刷新。H5 付款宽度为本地浏览器测试。详见[后续计划](ROADMAP.md)。
