# JSwb3 开发约定

> 2026-12-29 · [第 17 批正式验收报告](docs/batch-17-acceptance.md) · [PRD v0.38](https://docs.google.com/document/d/16hqOaYqm-qsgNS_hKEsItfpFpzUTinci/edit) · [草稿 PR #18](https://github.com/s65839992-svg/jswb3/pull/18)。第 65 轮隔离回归 168 项通过，关闭 0、新增 0、剩余 5。仅同步分支，暂不合并或部署。

> [第十六轮账户写入额度保护](docs/batch-17-staging.md#第十六轮账户写入额度保护) · 2026-12-28 用户已恢复写入测试。仅限 staging 和隔离数据。业务复查与压测分开，先核实账户额度和共享预算，禁止挤占正常业务。暂不推送、部署或开通付费服务。

> 第 1～16 批已合并至 [PR #17](https://github.com/s65839992-svg/jswb3/pull/17)（a86bef9）。当前 [第 17 批验收](docs/batch-17-staging.md) · [PRD v0.38](https://docs.google.com/document/d/16hqOaYqm-qsgNS_hKEsItfpFpzUTinci/edit) · [首发决策](docs/launch-policy.md)。仅限 staging，暂不合并。

> [PRD v0.35](https://docs.google.com/document/d/1halS1VJ9Qd8mTYWAXRKBDivELLdtx0wX/edit) · 0023 新增快捷登录关联已有账户。适用条件及验收见 docs/batch-16-staging.md。仅限 staging。

> [PRD v0.34](https://docs.google.com/document/d/1h1iBpv8pTP_isqWP6b14PYiJFqYWlt-l/edit) · Apple ID 共享已验证邮箱可登录原账户。隐藏邮箱不推断真实地址。旧版空账户仅在重新授权后按严格条件迁移登录关联，保留记录并撤销旧会话。Google 规则不变。


> [PRD v0.33](https://docs.google.com/document/d/1o1czi49poFslm0yoDFKp1vgpi7d4OWs9/edit) · 快捷登录依次为 Google、Apple ID、Telegram、GitHub、X。Apple ID 使用服务端 ES256 自动签名。Google 已验证的 Gmail 或同域 Workspace 邮箱可匹配已有账户。用户本人完成真实授权，勿记录授权码或密钥。


> [PRD v0.32](https://docs.google.com/document/d/1CE6V0uevgu_Wijr-txlmKHlMAbWuhBC9/edit) · 0021 预发人工补单验收。仅指定 staging 域名、预发构建、BSC Testnet、新出售开发者账户订单 B16-MANUAL。超级管理员在付款前逐单启用，标题本身不切换自动核销。挂单 #43、订单 #27、流水 #30 已完成测试网付款和两步补单，进入待交付。


> [PRD v0.31](https://docs.google.com/document/d/1y3kzd2Z1X2E-Ayh-t0NlOetwRosdBUyG/edit) · 0020 异常款处置。提现审核员逐笔申请，超级管理员审批。可提现余额入账、原路退款、人工补单互斥。仅预发，订单 #26 三笔异常款分岗审批及余额入账验收通过，合计 149.25 USDT。流水 #29 原路退款 2.50 USDT 已核销。人工补单预发结果见 0021。


> [PRD v0.30](https://docs.google.com/document/d/1-J4pwaB37-W_TxBvoFpTe3FQnbyBRujg/edit) · 0018 出款异常处理。原哈希跨轮次隔离，提现审核员提交依据，超级管理员独立复核。回流未核清前保持预留，禁止补转或补单。

## 从这里开始

1. 确认 origin 为 [s65839992-svg/jswb3](https://github.com/s65839992-svg/jswb3)，检查当前分支、工作树和远端 main。保留已有改动。新分支通常用 `codex/` 前缀。
2. 先读 [项目进度](docs/PROJECT_STATUS.md) 的当前批次，再按需读 [路线图](docs/ROADMAP.md) 和 [差异清单](docs/DESIGN_AUDIT.md) 对应小节。历史证据查单批记录，无需每次加载全部日志或对话。
3. 开发、部署前到 [Drive 原目录](https://drive.google.com/drive/folders/0AEoT2715R2asUk9PVA) 确认最新版。核对版本、修改时间和内容校验值。相同文件可复用已核实全文，聚焦相关章节。遇到新版先查规则变化，并更新基线。无法核实时说明限制。
4. 业务规则、权限、订单状态按最新版 PRD 和用户明确确认的例外执行。交互看 Pages，布局看 Figma，订单优先看补充画面。冲突记入差异清单，尤其不要自行转换交付单位或修改金额精度。

## 第 16 批维护要点


- **报价与支付**　[PRD v0.26](https://docs.google.com/document/d/11PULYyXWcmvRM8QmwA6O7XX29G1aMTCj/edit) 规定新购买 APP 使用小时，购买账户预算用整数，标题最多 80 字。新报价使用整数 quote_cents，兼容旧 quote_usdt。部署须核对 quoteVersion 16。保留旧交付单位和预算。不得复用历史订单和异常款，独立提现 #4 经用户授权完成预发实测，禁止复用。多钱包按 PRD v0.27 执行，新增真实授权地址与签名由用户完成。
- **账户与权限**　用户列表按 UID、用户名或邮箱搜索。保留系统 UID 和第三方绑定，历史 `account_label` 列停用。检查个人中心、后台编辑、搜索与 API，防止旧客户端重新写入或返回自填标识。用户名为空显示“未设置”，邮箱为空显示“未绑定”。分别验证只读、资料编辑和账号安全权限。
- **快捷登录**　登录逻辑见 [认证目录](apps/worker/auth/)。维持 GitHub、Telegram 登录和发布前邮箱验证。X 暂不调用可能收费的接口。Apple ID 自动签名和 Google 同邮箱登录已获授权，仅限 staging。QQ 和微信仅移除登录功能，保留客服渠道。Google Drive 文档授权与 Google 登录分开处理。
- **页面与原型**　检查前后台中英文，覆盖 320、390、750 和 1440 像素宽度，关注长邮箱、哈希、空值和可见字段名。订单两类列表分别验证筛选、翻页和空结果。检查地区折叠与展开均为四列，客服两列及无法直达时的指引。改动交互时同步 [交互原型](prototype/app.js) 和 [Web／H5 图册](prototype/gallery.html)，截图使用演示数据。
- **系统邮件**　共用 [模板](apps/mail/template.js) 和 [事件文案](apps/mail/messages.js)。核对 JSwb3 显示名、收件语言、事件链接以及 HTML 和纯文本内容。验证码不得出现在主题或预览摘要。分别记录模拟发送、服务商投递和真实收件结果。

## 工作边界

- 正式功能在仓库根目录的 apps、migrations、test 和配套配置中开发。保持 prototype/ 独立，不覆盖原型。同步检查 Web、H5、中英文及不同角色。服务端负责权限、订单状态和金额校验。
- 只走 staging。Google OAuth 已恢复预发验收。不要发布生产应用、改变生产域名或改动独立隐私站点。测试链仅用 Nile 与 BSC Testnet。人工转账由用户操作，系统核验。不要将口令、验证码、令牌、钱包密钥或私人联络资料写进仓库、对话或日志。
- 交易时限以服务端为准。保护已有付款线索、链上最终性、幂等和余额预留。旧迁移已应用时用增量迁移，验证已有数据和重复运行。不要靠手改线上订单状态证明验收通过。

## 交付

按[部署说明](docs/PROJECT_STATUS.md#构建与预发)验证。提交前审查差异及测试结果。把版本、提交、Actions 链接、实测条件、未验证项及阻碍写入 docs/batch-N-staging.md，更新进度和对应差异。区分本地模拟、预发浏览器、服务商投递和真实收件。一般先开草稿 PR，按用户授权合并。归档或文档更新不需要触发应用部署。
