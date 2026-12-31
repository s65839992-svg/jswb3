# JSwb3 全球首发准备 · 第 77 轮

> 2026-12-31 更新 · PRD v0.39 · S1 已上线，第 17 批 8 项验收全部收口。参见[上线与验收记录](s1-release-20261230.md)和[S2 准备清单](s2-readiness.md)。下文各轮状态按当时记录保留。交易和资金功能仍关闭。

2026-12-30。期初 3，关闭 0，新增 0，剩余 3。全球为目标市场。正式域名为 https://jswb3.dev 。业务范围遵循 PRD v0.38 的 S1，资金与交易留在 S2。当前不开放流量，不创建收费资源。

## 已有证据

- 本地主线 e4b33d6 加未提交工作。Drive PRD v0.38 与本地 MD5 一致。中英文用户协议和隐私政策已生成审核稿 0.3，应用和交互原型使用相同正文。之前的静态截图仍是 0.2，不能作为本版审批证据。
- [隔离计划](../production/plan.json) 不绑定账户或 D1，不启用域名、workers.dev、预览或定时任务。该文件仅供离线核对，Cloudflare 不会自动执行。禁用交易的计划值尚未应用到云端。
- 运行 `node scripts/production-rehearsal.mjs` 只创建内存 SQLite。核验 29 个迁移的历史摘要，在内存中跳过 0009 的另一域名 jsweb3.dev 链接，将 0027 初始阶段改为 S0，拦截测试入账、测试纠错和不允许的阶段，检查业务表为空、外键与完整性。退出后销毁。未改写历史迁移。S1 能力由模拟策略检查，未执行真实阶段切换。
- 临时目录离线 npm ci，预发构建两次输出的 4 个文件摘要一致，本地迁移两次，177 项测试全部通过。预发构建不可作为生产包。无线上 D1 写入。

## 下一步和放行条件

1. **03 文本与身份**　补全实际运营者的法定名称、联系地址、适用地区限制和生效日期。核验 support@jswb3.dev 与 privacy@jswb3.dev 可收发，复核中英文文本。正式版本单独审批，禁止沿用预发同意记录。
2. **05 隔离**　先确定生产账户。优先选旧令牌无权访问的独立账户，核对账户成员、历史令牌可见范围和免费额度。任何费用提示均暂停。保留旧令牌。仅在获准后创建空库 jswb3-production，核实资源 ID、无共享绑定、无公开入口。禁止导入预发用户、订单、凭证或测试数据。
3. **05 构建与密钥**　单独实现生产迁移、只读核验和应用部署，分别使用受保护的 GitHub 环境及专用凭据。密钥只在平台录入。独立签发管理员初始化、TOTP、验证码、邮件、OAuth 凭据。禁止继承测试支付、钱包或 RPC 绑定。应用启动时核验环境、域名、库标记和阶段，异常拒绝服务。未授权正式发布前保持所有外部入口关闭。
4. **05 发布包**　生产构建必须移除预发健康标识、邮件链接与幂等键前缀、测试登录和纠错入口。核实 Google 等回调严格匹配正式域名，禁用未配置渠道。不可复用现有 scheduled 处理器，它包含付款扫描、结算和对账。将演练中的保护措施转化为经审查的新库初始化方案后，仍须在独立环境验证，包括后台越权、禁用资金入口与恢复演练。
5. **06 监控**　安排独立公网探测和真实收件方，验证告警、确认、恢复以及漏报补发。当前监测 Worker 仅支持预发，保留至观察完成。生产首发前保留关闭入口方案、迁移前恢复点和审计记录。首次上线无上一版本时撤回入口，保护已有数据，禁止回指 staging。
6. 正式上线须另行确认。DNS、域名绑定、流量、正式文本生效与 S1 阶段切换均未执行。正式启用后也不自动开放 S2。

## 第 78 轮 · 同账户资源预留

期初 3，关闭 0，新增 0，剩余 3。以下决定更新第 77 轮的账户选择。用户接受同账户权限风险。沿用预发所在 Cloudflare 账户，分开 Worker、D1 和密钥。旧令牌权限可能覆盖两个环境。资源名称隔离不能限制该令牌。未签发生产密钥，不把现有预发凭据注入生产。

|对象|资源编号|创建后只读核对|
|---|---|---|
|Worker jswb3-production|0c0d5dedc91f4049a163224e73672ce8|未部署，版本、定时任务、自定义域名均为 0，workers.dev 和预览均关闭|
|D1 jswb3-production|a167cb4e-0193-49ac-83eb-25206707c137|0 张表，未迁移，未绑定|

编号仅用于核对。production/plan.json 保持离线、无绑定。尚未配置生产 DNS、生产工作流或应用版本。新库没有策略表，S0 仅为本地演练结果。正式上线继续暂停。不得运行 staging 迁移脚本初始化该库。

03 更新双语审核稿 0.4。指定 JSwb3 官方社区（Telegram https://t.me/jswb3dev）作为拟议后续担保责任方，留待 S2 单独审议。S1 仅记录社区联络方式，不承诺担保。运营者法定名称和联系地址仍待确认。最近输入的邮箱含两个 @，沿用此前核定的 support@jswb3.dev 作为草稿地址，须复核收件。协议未生效。

## 第 79 轮 · 生产密钥准备

03 对外运营方名称确认为 JSwb3 官方社区（JSwb3 Official Community），法定名称、联系地址和生效日期待定。中英文审核稿 0.5 未生效，三个相关离线测试通过。
05 本机登录钥匙串新增两个独立的 32 字节随机值，使用无填充 Base64URL。服务名为 JSwb3 Production · jswb3.dev，账户名分别为 ADMIN_TOTP_KEY 和 AUTH_CODE_KEY。仅验证条目元数据。前者用于管理员 TOTP 加密，启用前须验证加密备份与恢复。不要在另一台机器重新生成替代既有值。ADMIN_BOOTSTRAP_TOKEN 留待首次初始化前限时使用。
生产 Worker 版本数 0，脚本密钥清单接口返回 404。尚未写入云端。禁止用立即部署方式写入。独立生产版本准备完成后再由持有人注入，核验名称、版本与无流量状态。
Resend 的 jswb3.dev 和 notify.jswb3.dev 已验证且可发信。拟使用 JSwb3-Production-Send，仅允许 notify.jswb3.dev 发信。发信域名验证不能代替客服与隐私邮箱收件测试。未发送邮件。06 独立告警与恢复仍待验收。
期初 3，关闭 0，新增 0，剩余 3。

## 第 80 轮 · 生产邮件密钥核验

Resend 详情已核实 JSwb3-Production-Send 为 Sending access，限 notify.jswb3.dev，核对时尚无使用记录。仅核对元数据，未读取或验证持有人保存的值。保留既有密钥。拟用 no-reply@notify.jswb3.dev 发送验证码。未发信，未验证实际投递。
[生产绑定清单](../production/bindings.json) 仅列资源编号、预期密钥名称、发件配置和禁止部署标记。未接入部署流程。中英文登录、绑定邮箱、关联账号六种邮件样本离线检查通过，相关测试共 7 项通过。
登录钥匙串服务 JSwb3 Production · jswb3.dev 两项应用密钥存在，尚未找到同服务下的 RESEND_API_KEY。该结果不涉及其他存储位置。生产 Worker 版本 0、无部署、公开子域和预览关闭，生产 D1 表数 0。云端密钥列表未能取得，不能认定绑定完成。发布前另需核对密钥备份和恢复，以及旧账户令牌的跨环境权限。

## 第 81 轮 · 绑定预检

用户已保存邮件密钥。本机执行 `node scripts/production-binding-check.mjs`，按登录钥匙串通用密码的服务名和账户名查存在状态，不请求密码数据。ADMIN_TOTP_KEY、AUTH_CODE_KEY 存在。RESEND_API_KEY 未匹配，预检退出码 1。指定的互联网密码和标签查询也未匹配，不能推断其他存储位置或密钥本身是否有效。不重建或撤销原密钥。待核对保存类别及非敏感字段后复查。三项匹配也不等于云端验证通过。
生产 Worker 未部署，版本和定时任务均为 0，workers.dev 和预览关闭。密钥列表 HTTP 404，无法确认绑定。生产 D1 表数 0。8 项本地测试通过，未实际发信。

## 第 82 轮 · 密码 App 手动交接

用户提供的掩码截图显示 Apple「密码」条目 JSwb3 Production · jswb3.dev，用户名 RESEND_API_KEY。只确认保存位置和条目标识，不验证值或与签发记录的对应关系。无需重复保存或重新签发。
登录钥匙串仅匹配另两项。绑定预检将邮件密钥列入 manualHandoff，退出码仍为 1，保留自动绑定阻断。8 项相关测试通过。将来准备好无流量版本后，由持有人从「密码」直接填入生产专用密钥输入框，避免在聊天、日志或配置文件传递。未执行云端写入、部署或发信。

## 第 83 轮 · 零流量绑定准备版本

使用 Cloudflare Workers 版本接口创建 jswb3-production 第 1 版 f69645a0-e549-49d2-9eb4-c68efa7e0970，未创建部署。仅有 production/closed.mjs，SHA-256 为 59c6718f5f002af7a7e0b60402c25eee8430364e0e92cf64cc959cbcbe0a3856。上传后通过模块接口逐字节比对一致。仅有非敏感 AUTH_EMAIL_FROM 变量，无密钥、D1 绑定、定时处理器或业务入口。所有请求返回空白 503，禁止缓存。9 项相关离线测试通过。
上传后 deployed_on 为空，workers.dev 与预览关闭，自定义域名和定时任务为零。此版本仅用于后续密钥准备，不可用作 S1 正式业务版本。只允许另存未部署版本，禁止 Deploy、Save and deploy 或普通 secret put。由持有人输入三个 Secret 后仅核对名称、类型、代码摘要与未部署状态。

## 第 84 轮 · 密钥替换前复核

Cloudflare 已有部署，2026-12-30 06:17:38 UTC，版本 d3f8c803-ae7b-4034-ad3f-8d57a7bde0c3 获分配 100%。仅有与第 1 版逐字节一致的关闭模块。workers.dev、预览均关，绑定自定义域名、jswb3.dev 所属区匹配路由和定时任务均为 0。不能再称为未部署。仅有 AUTH_EMAIL_FROM 和加密的 RESEND_API_KEY，均保留。未读取密钥值。
用户决定弃用登录钥匙串两项旧值。新值由持有人在本机生成并存入 Mac「密码」。旧条目在替换完成前保留，不再作为准备就绪的依据。不得删除整个钥匙串。仅在新值已保存后精确删除旧服务下的 ADMIN_TOTP_KEY 和 AUTH_CODE_KEY，不动 RESEND_API_KEY。旧生成脚本不再使用。

## 第 85 轮 · 旧密钥删除与新绑定交接

持有人确认两项新值已保存于 Mac「密码」。仅删除登录钥匙串服务 JSwb3 Production · jswb3.dev 下账户名和原标签完全匹配的 ADMIN_TOTP_KEY、AUTH_CODE_KEY，逐条复查均不存在。旧钥匙串预检不再代表当前存储状态，不得据此重新生成。生产版本 2 仍分配 100%，关闭模块比对一致，公开子域、预览、自定义域名和定时任务均未开启。保留原 AUTH_EMAIL_FROM 与 RESEND_API_KEY（secret_text）。新两项仅以密钥类型添加至未部署版本，需持有人操作后复查。未读取密钥原文。

## 第 86 轮 · 绑定类型异常

2026-12-30 06:32:03 UTC，生产第 4 版 83a8fc95-0a51-4704-891c-12cc73f2a56b 已部署并分配 100%。关闭模块逐字节一致，公开子域和预览关闭，jswb3.dev 区域匹配路由、绑定自定义域名和定时任务均为 0。仅核对名称和类型。ADMIN_TOTP_KEY 与 RESEND_API_KEY 为 secret_text，AUTH_CODE_KEY 为 plain_text。05 未通过。旧值按可能暴露处理，禁止复用或将版本 4 用作正式回滚目标。待持有人以新值和 secret_text 类型另存版本，核验后再决定关闭版本切换。未修改云端。

## 第 87 轮 · 密钥类型复核

2026-12-30 06:34:34 UTC，最新及当前部署均为第 6 版 6a03239a-f854-4c43-b3dd-1fde9a75332a，分配 100%。ADMIN_TOTP_KEY、AUTH_CODE_KEY、RESEND_API_KEY 均为 secret_text，AUTH_EMAIL_FROM 为普通发件地址配置。未核验值或实际有效性。第 5 版缺 AUTH_CODE_KEY，第 4 版曾为普通文本，两者均不作为回滚候选。
仅有关闭模块且与第 1 版逐字节一致，无业务和 D1 绑定。workers.dev 和预览关闭，自定义域名、jswb3.dev 区域匹配路由、定时任务均为零。本轮云端只读。三项加密类型通过，不能据此关闭整体环境隔离验收。

## 第 88 轮 · S0 空库初始化

2026-12-30 UTC。仅操作生产 D1 a167cb4e-0193-49ac-83eb-25206707c137，核对名称、编号、表数和空 schema 后执行。账户当日写入采样 369，预留 1000，D1 返回 180 条语句成功，计写 330 行。随后账户汇总尚未反映本次消耗，预算需保留该差额。
由 scripts/production-baseline.mjs 在内存中编译已审查的 29 个迁移，输出 SQL SHA-256 为 53cf08fbe321e9c86d920ae1d1c1987bda3e5fe10e897956998ed243fd1c5b5c。只写入结构、系统元数据、角色、参数、用户编号初始序列和 S0 策略。未导入预发数据。独立基线不使用预发迁移历史，不得重放 0001–0029。后续只允许审查后的增量。
远程复核 49 表、31 索引、16 视图、77 触发器，44 张非配置表合计 0 行。外键检查无异常，quick_check 为 ok。production 标记、S0 revision 0、空成员、trc=0 和四个生产保护触发器存在。production_s0_lock 禁止继续插入阶段记录。正式切换前须单独评审解锁迁移，禁止直接切换。生产关闭版本 6 未绑定 D1，三个密钥类型保持不变。
生产权限方案为账户级独立令牌 JSwb3-Production-Worker，仅 Individual Workers Editor、仅 jswb3-production。不得复用预发令牌。GitHub 环境 production-worker 限 main，密钥 JSWB3_PRODUCTION_WORKER_TOKEN。只读预检工作流仅在本地，手动触发、无仓库权限、无部署和数据库调用。成功读取目标不证明权限范围，仍需核对令牌策略。数据库权限不进入该环境。

## 第 89 轮 · 独立令牌核验

账户令牌 JSwb3-Production-Worker 为 active，唯一 allow 策略为 Individual Workers Editor，限定 jswb3-production 的 Worker ID 0c0d5dedc91f4049a163224e73672ce8。没有独立 D1、DNS 或其他 Worker 的授权。签发时间 2026-12-30 06:56:30 UTC，到期 2027-03-30 23:59:59 UTC（北京时间次日 07:59:59）。核查时未见最后使用时间。
GitHub production-worker 已显示 JSWB3_PRODUCTION_WORKER_TOKEN，仅 main，0 个标签。未读取值，不能凭名称确认内容匹配。远端 main e4b33d6 尚无 production-access-check.yml，工作流仅在本地，未触发 Actions 或部署。S0 revision 0 锁存在，关闭版本 6 保持 100% 分配，公开子域和预览关闭。旧账户级宽权限风险仍需独立管理。

## 第 90 轮 · 只读预检

main 8e5acdc 仅新增权限预检工作流。[手动运行](https://github.com/s65839992-svg/jswb3/actions/runs/52699472356) 使用 production-worker 中的凭据成功读取目标 Worker 元数据。范围依据第 89 轮策略记录，未验证写权限，未比对令牌原文。

## 第 91 轮 · 登录、邮件与监控离线演练

运行 `node scripts/production-channels.mjs` 和 `node --test test/production-channels.test.js`。生产仍使用 closed.mjs。只读复查最新版本 6，workers.dev 和预览关闭，自定义域与定时任务均为零。本轮未核验 DNS、区域路由或公网可达性。

### 回调登记草案

production/callbacks.json 仅供核对，未加载到 Worker。各服务使用独立生产应用，保留预发登记。按以下顺序逐个登记并核对，禁止通配符、额外参数及尾斜线。X 保持关闭。

| 服务 | 回调 | 待配项（名称） |
|---|---|---|
| Google | GET https://jswb3.dev/auth/google/callback | GOOGLE_CLIENT_ID、GOOGLE_CLIENT_SECRET，GOOGLE_OAUTH_ENABLED 保持关闭 |
| Apple | POST https://jswb3.dev/auth/apple/callback | APPLE_CLIENT_ID、APPLE_TEAM_ID、APPLE_KEY_ID、APPLE_PRIVATE_KEY |
| GitHub | GET https://jswb3.dev/auth/github/callback | GITHUB_CLIENT_ID、GITHUB_CLIENT_SECRET |
| Telegram | GET https://jswb3.dev/auth/telegram/callback | TELEGRAM_CLIENT_ID、TELEGRAM_CLIENT_SECRET |

后面三项由完整配置触发，S0 不向业务模块注入。测试只调用本地授权起点，使用模拟存储和临时测试材料。真实授权、拒绝授权、回调换码与重复回调留待允许访问后核验。

### 邮件

仅演练 JSwb3 <no-reply@notify.jswb3.dev> 的登录、绑定邮箱、关联已有账户中英文验证码。逐份检查正文、有效期、发件人及预发链接。不得启用带预发链接的交易通知。真实试送需持有人指定测试收件人并授权，先确认免费额度，用非有效测试码单发一封，分别记录服务接受、投递和收件确认，禁止记录验证码或收件地址。

### 独立告警

建议由独立账户的外部执行器每分钟采样，另设心跳检查。observeS0 输入为毫秒时间戳、生产 Worker 当前生效版本、公开入口开关、区域路由数、自定义域数、定时任务数和独立公网探测结论。禁止复用部署令牌、预发任务或业务发信通道。无权获取任一项时留空。仅确认无 DNS 记录且控制面完全符合基线时才确认关闭，任何 HTTP 响应（包括 503）均需排查。超时、采样超过三分钟或版本变化标记未知，不能报恢复。事件按同一事故编号关联，外部执行器须持久化事件并在收件确认前重试。采集、调度、投递、回执均未接通。

S1 前必须消除 apps/worker/index.js 健康接口固定 staging 标识，确认生产身份和阶段后另切换可用性规则。不得以预发健康响应或本地模拟作为上线依据。

持有人已选择独立外部邮箱，地址稍后提供，不写入仓库。隔离目录两次构建的 4 个产物哈希一致，两次本地迁移成功，188 项测试全部通过。

## 第 92 轮 · Google 登录凭据绑定前检查

持有人报告已自行创建并保存生产客户端。Cloudflare 最新版本 6 未含 Google 绑定，原三项 secret_text 仍在，公开子域、预览关闭，自定义域、调度均为零。仅在 jswb3-production 添加 GOOGLE_CLIENT_ID、GOOGLE_CLIENT_SECRET 两项 Secret。GOOGLE_REDIRECT_URI 文本严格等于 https://jswb3.dev/auth/google/callback，GOOGLE_OAUTH_ENABLED 文本为 false。禁止复用预发客户端。使用模拟值核验开关缺省及 false 时启动和回调均拒绝。待核实 Google 实际登记和 Cloudflare 新版绑定。版本变更后须重新核对关闭模块及监控版本基线。

## 第 93 轮 · Google 生产绑定
Cloudflare 版本 7 分配 100%，脚本 ETag 与关闭版 6 一致，无 D1 绑定，子域与预览关闭，自定义域与调度均为零。Google 两项凭据为 secret_text，开关为文本 false，回调与第 92 轮一致。已同步离线监控版本。Google 客户端在另一账户，测试状态与登记地址待核实。

## 第 94 轮 · Google 回调与测试状态

原截图可见 Web 客户端 JSwb3 Production OAuth、来源 https://jswb3.dev 和外部受众。原图显示切换前的正式版，回调被遮挡。持有人随后确认已返回测试版，回调为 https://jswb3.dev/auth/google/callback。两项依据持有人确认，未取得更新截图。Cloudflare 只读复核第 7 版关闭模块仍占 100%，客户端两项均为 secret_text，回调与本地清单及持有人确认一致，开关为文本 false。公开子域、预览关闭，无自定义域、调度和 D1 绑定。未验证凭据配对或真实登录，未操作浏览器。

## 第 95 轮 · Apple 登录准备

持有人确认回调已配置且生产 .p8 已保存。截图可见 Web Services ID 为 dev.jswb3.production.web，回调及主应用关联未独立读回。绑定前只读核对 jswb3-production 仍运行关闭版 7，未绑定 Apple 或 D1，公开子域和预览关闭，无自定义域、调度。

仅在 jswb3-production 配置以下六项。先设置文本 APPLE_OAUTH_ENABLED 为 false，文本 APPLE_REDIRECT_URI 为 https://jswb3.dev/auth/apple/callback。再用四个独立 Secret 录入 APPLE_CLIENT_ID（dev.jswb3.production.web）、APPLE_TEAM_ID、APPLE_KEY_ID、APPLE_PRIVATE_KEY（生产登录密钥完整 PKCS#8 PEM）。不得用 Bundle ID 代替 Services ID。优先合并为一次配置变更，保留既有绑定和关闭代码。保存后核对最新与生效版本、脚本 ETag、公开入口、调度和绑定类型，再更新监控基线。只核对元数据不能证明签名有效。

本地业务模块仅在生产源、生产 Services ID、精确回调、开关为字符串 true 且凭据就绪时允许 Apple 登录。仅原预发域允许缺省开关沿用原行为。开关控制登录选项、授权起点和回调，未发布到云端。不开启真实授权，不调整 S0。

隔离副本两次构建的 4 个文件哈希一致，两次本地迁移成功，190 项测试通过。

## 第 96 轮 · Apple 生产绑定复核

Cloudflare 只读核验 jswb3-production 最新第 8 版 46699c73-6988-41d1-af00-074166926b34 为唯一生效版本（100%），脚本 ETag 与第 7 版关闭模块相同。workers.dev 与预览关闭，无自定义域、定时任务或 D1 绑定。APPLE_CLIENT_ID、APPLE_TEAM_ID、APPLE_KEY_ID、APPLE_PRIVATE_KEY 类型均为 secret_text。APPLE_REDIRECT_URI 文本与 https://jswb3.dev/auth/apple/callback 完全一致，APPLE_OAUTH_ENABLED 文本为 false。Google 开关仍为 false，回调一致。已同步本地监控版本基线。未读取密钥、执行签名、验证凭据配对或真实登录。未部署业务模块。

## 第 97 轮 · GitHub 登录隔离及绑定复核

持有人报告生产客户端已创建并保存。只读检查发现 jswb3-production 已配置四项，无需重复录入。GITHUB_CLIENT_ID 与 GITHUB_CLIENT_SECRET 为 secret_text，GITHUB_OAUTH_ENABLED 文本为 false，GITHUB_REDIRECT_URI 文本为 https://jswb3.dev/auth/github/callback。未读取凭据，未核对 GitHub 后台登记或执行真实授权。

第 9 版 ab6eb90b-487d-4403-81aa-fc65c4d81f26 为唯一生效版本，脚本 ETag 与关闭版 8 相同。公开子域和预览关闭，无自定义域、调度或 D1 绑定。Google 和 Apple 开关仍为 false。已同步本地监控版本。仅本地业务模块增加 GitHub 独立开关，生产必须显式设置字符串 true 才可继续检查凭据及精确回调。原预发域兼容开关缺省。未推送、未发布。

隔离副本两次构建的 4 个文件哈希一致，两次本地迁移成功，192 项测试通过。

## 第 98 轮 · Telegram 登录隔离与绑定

持有人确认生产机器人、回调及凭据已准备。Cloudflare 只读核对 jswb3-production 第 10 版 b2f7cd20-e851-4114-a6cf-f8dd443ae87d 为唯一生效版本，脚本 ETag 与第 9 版关闭模块相同。公开子域和预览关闭，无自定义域、定时任务、D1 绑定。TELEGRAM_CLIENT_ID、TELEGRAM_CLIENT_SECRET 均为 secret_text，TELEGRAM_REDIRECT_URI 与 https://jswb3.dev/auth/telegram/callback 一致，Telegram、GitHub、Google、Apple 开关均为文本 false。无需录入 Bot Token。未验证 BotFather 后台、凭据配对或真实授权。

本地业务代码新增 Telegram 独立开关。生产仅接受显式字符串 true，缺省兼容仅适用于原预发域。隔离测试覆盖其他开关开启时 Telegram 仍关闭、拒绝跨环境及错误回调、授权范围仅 openid、PKCE。已同步离线监控版本基线，未推送或部署。

隔离副本两次构建的 4 个文件哈希一致，两次本地迁移成功，194 项测试通过。

## 第 99 轮 · 生产发信域独立试送

持有人授权各发一封。2026-12-30 10:40 UTC 通过已连接的 Resend 从 no-reply@notify.jswb3.dev 向指定 Gmail 试送中英文各一封，发前日用量 3/100，月用量 288/3000。复用 codeMail 登录模板，标注投递测试，使用无效占位码，未生成登录挑战。中英文 Resend 回执尾号分别为 8188088、a373db8。两封均 delivered，Gmail 消息 ID 与发信回执的 Message-ID 匹配，均为 INBOX、UNREAD，均含 jswb3.png 内嵌图片和无需操作提示。SPF、DKIM 均 pass，Gmail 未列 DMARC，Cloudflare 未查到 _dmarc.notify.jswb3.dev 或 _dmarc.jswb3.dev 的 TXT。未修改 DNS。

本轮不验证 Worker 内的生产密钥、实际验证码链路或客户端视觉排版。保留 S0。监控告警拟使用同一外部邮箱，地址不入库，独立发送通道和告警演练未授权，未发送告警。

## 第 100 轮 · DMARC 与独立公网监测草案

授权新增 _dmarc.jswb3.dev TXT，v=DMARC1; p=none，TTL 300。Google DNS 与 Cloudflare DNS 已返回相同策略。发信子域未另设策略。未配置 rua，不会收到汇总报告，未重发验收邮件，Gmail 对新邮件的 DMARC 判定待验。

修订第 91 轮公网假设。主域存在代理记录，GET / 为 200 的已有双语静态介绍页，/api/health 为 404，未访问独立隐私页。域内 Worker 路由为零，生产第 10 版关闭模块未变，四个登录开关均关闭。仅静态页匹配且健康路径 404 才允许标记 static-only，缺失 DNS、超时、页面变化不算恢复。

production/s0-public-watch.yml 位于工作流目录外，未激活。拟使用 GitHub Actions 每 10 分钟检查公网、Healthchecks.io 监视失联（间隔 10 分钟，宽限 20 分钟），失败上报 /fail。仅上报状态，不传响应正文。环境 production-monitor 限 main，仅配置 S0_HEARTBEAT_URL，禁止复用部署令牌。远程启用前确认免费方案、独立邮件渠道、自动告警授权与手动测试。公网检查不覆盖控制面漂移，不取代独立控制面采集和人工收件确认。未注册第三方账号、未推送、未发送告警。YAML 解析和 26 项本地生产测试通过。

## 第 101 轮 · 生产公网监控启用

[单文件提交 95183b4](https://github.com/s65839992-svg/jswb3/commit/95183b42f99c92c858b794e7dfb6c1bd624b6704) 只新增 .github/workflows/s0-public-watch.yml。production-monitor 仅允许 main 分支，无标签。工作流 active，按 UTC 每小时 03、13、23、33、43、53 分调度，无仓库权限、不检出代码。持有人录入 S0_HEARTBEAT_URL，凭据仅由运行器使用。避免在日志中打印地址或响应原文。

[首次推送触发](https://github.com/s65839992-svg/jswb3/actions/runs/52736481552) 的 probe 日志显示首页哈希及健康接口 404 均符合预期，2026-12-30 11:03:24 UTC Healthchecks 返回 HTTP 200 且正文为 OK。拒绝 not found 或 rate limited 伪成功。工作流 9 项模拟测试，生产相关合计 28 项通过。未验证后续定时连续性、Healthchecks 通知策略及实际告警与恢复邮件。仅公网监测，未启用控制面采集。第 10 版 S0 关闭脚本及四项登录关闭状态保持不变。

## 第 102 轮 · 独立告警演练及实际失联

2026-12-30，时间为北京时间。持有人确认 Up 且仅指定邮箱接收故障和恢复通知。[单次演练](https://github.com/s65839992-svg/jswb3/actions/runs/52740050222) 前后静态首页摘要、健康路径 404 均符合基线。19:25:31 Healthchecks 接受模拟故障，19:26:37 接受恢复。Gmail 在 19:25:33 和 19:26:38 各实收一封 DOWN 和 UP，均为 INBOX。临时工作流 556f7b5 已由 297a22f 移除，代码树与 95183b4 一致，未重放。预发部署跳过，Pages 自动任务完成。

19:56:39 Gmail 另收到一封真实失联 DOWN，距演练恢复约 30 分钟。21:19:54 GitHub 公开仓库及工作流记录均显示工作流 active 但 schedule 零次，仅首次 push。21:20 本机只读公网复核两项正常，未补发心跳。GitHub 官方 runner group 更新延迟事件起于 20:13，无法据此归因为本次失联。不可用手动运行替代连续性证据。待恢复后核对至少两次连续定时执行的有效回执、间隔和恢复邮件。未变更 S0、业务数据或付费服务。

## 第 103 轮 · 03、05、06 分项复核

- 03 双语 0.5 审核稿重新生成到内存，协议 22 组、隐私 29 组，与应用 JSON 及原型 JS 一致。Cloudflare Email Routing ready，support 规则已启用，未发现 privacy 专用规则，兜底关闭。Gmail 仅查收件索引，客服历史 2 条、隐私 0 条，不能证明双向可用。未发送邮件或批准正文。
- 05 生产与预发 D1 标识不同，预发 DB 未指向生产，生产 Worker 无 D1 绑定，13 项 Secret 类型与四项回调核对通过。生产库只读查询 stage=S0、revision=0、production_s0_lock 存在，写入 0 行。第 10 版关闭模块，区域路由、自定义域和定时任务均为零。业务代码仍含 staging 健康标识、预发纠错接口和资金调度，不作为生产发布包。
- 06 2026-12-30 21:26 北京时间，main 297a22f，监控仍仅 push 一次，未见失联后 UP。保留原工作流。新增 test/production-restore.test.js，用隔离 S0 基线创建快照、模拟源库丢失锁、恢复至新库，逐表核对数据和结构，完整性、外键、阶段锁与注册拦截通过。未对云端做恢复。离线安装依赖，两次构建 4 个文件哈希一致，两次本地迁移成功，204 项测试通过。

## 第 104 轮 · 2026-12-30 北京时间 · S1 候选版本

- 03 已批准保留现有中英文条款，统一运营方展示名称为 JSwb3 官方社区，客服与隐私联系均为 support@jswb3.dev。法定名称及地址未提供，保存期限及跨境安排尚未核实。仅当 12 月 30 日实际开放 S1 时同步生效。逾期不自动生效，须重新审批并重新构建。测试确认不可继承。
- 05 生产 D1 只读核查 S0 revision 0，锁在，无超级管理员、独立复核人及待审申请。两位独立人员分工已确认，邮箱不入库到 Git 仓库。Cloudflare Access 组织接口返回 403 / access.api.error.not_enabled。待账户持有人完成免费团队创建。拟用 admin.jswb3.dev，须先完成受保护应用及默认拒绝策略，再配置入口。禁止直接暴露后台。
- 本地 production/admin-access.mjs 仅验证边缘身份，尚未接入后台。首次开户、TOTP、应用会话与身份绑定、岗位限制、停用撤权须在受保护入口实测。超级管理员申请，另一个非超级管理员仅持 launch.review，30 分钟内复核。不得直接手填审核记录。production/s1-review.sql 仅用于离线测试，禁止直接在生产执行。真实变更前核对恢复点、双人资格、审批链与回退方式。
- 公网候选包只提供邮箱登录和信息服务。社交登录、后台、资金与交易未开放。干净副本两次构建 5 个文件哈希相同，S1 SHA-256 为 717ffc83419077a88b3439a6b3de2cfe944ac7081bd8756a08272cf8abdaaa41，本地迁移第二遍为空。未推送业务代码或变更域名。切流前须验证原站、隐私页保留及回退，核对实际发信和开放时间。
- 06 [原监控错峰修复](https://github.com/s65839992-svg/jswb3/commit/2c1d401d7477ccddfd862ef65a0a8c681cc599ea) 已推送，保留 Healthchecks，移除 push 触发。21:39 尚无 schedule 记录，19:56 DOWN 后未见新 UP。须核验连续定时运行及恢复实收。production/s1-public-watch.yml 仅为离线候选，切换时替换原检查，不能并行向同一检查发送矛盾心跳。回退时恢复原 S0 站点与哈希检查。
最终干净副本 214 项测试全部通过，含 S1 监控模拟与后台身份门禁单元测试。尚未验证真实 Access 登录。

## 第 105 轮 · 2026-12-30 生产后台专用入口

- 已查询当前团队并创建仅含两名独立邮箱的 Access 应用，限定邮箱 PIN、30 分钟会话，启用 HTTP-only 与绑定 Cookie，禁止预检绕行。应用代码独立验证签名、团队、受众、有效期、邮箱、岗位和应用会话。名单不写入 Git。仅新增后台角色 3 Production launch reviewer，权限数组仅有 launch.review。写入前账户当日 D1 写入 1088，新增岗位报告 3 行写入。
- 用户授权第 11 版 100% 切换且仅绑定 admin.jswb3.dev，保留 S0 锁。版本 2744f0db-85e2-4ba1-98ff-8225ba0fb4c2，部署 5156233b-3805-4507-a746-a8f0031e6847。单模块 SHA-256 500dc83a3e5097a084d4cdaeb4fa1aee8f5db42ebae734ef558751e8712420db，线上字节与本地产物一致。原 13 项加密绑定保留。异常回退至第 10 版 b2f7cd20-e851-4114-a6cf-f8dd443ae87d，保留 Access 防护和数据库。匿名访问 / 和 /setup 均 302 至团队登录。仅支持开户、登录及注销，不能审批或交易。
- 主域名仍由 jswb3-public-policy 提供，/privacy 307，/privacy/ 200。切换前须保留独立隐私站原路径和恢复方案，不覆盖原 Worker。原监控方式连续三次首页摘要匹配，健康接口 404。第 11 版未绑定主域。
- [监控显式分钟列表](https://github.com/s65839992-svg/jswb3/commit/618cfa2866e56dc6e5fe0563783c391671509cc3) 仅修改一行，未改收件人和原有心跳地址。普通构建不能证明 schedule 恢复。不得补发手动心跳替代证据。
- 仅本地运行 node scripts/build-s1.mjs --review 可生成双域候选包。干净副本双次构建 7 项一致，第二次本地迁移为空，216 项测试通过。审批包未上传，禁止未获授权解锁。仍须实测两个登录会话、关闭首次绑定、核验恢复点和上线监控、在批准日内完成双人复核。

为保留原 /privacy 及 /privacy/，本地 S1 注册页、页脚和网站地图使用 /legal/privacy。预发地址保持不变。切流前核实 /privacy* 继续由独立服务处理，检查域名下其他既有路径，不移除现有自定义域名。若通过路由接入，回退时撤销新增业务路由恢复原站，不能只回退数据库阶段后保留 503 覆盖原首页。

## 第 106 轮 · 2026-12-30 22:04 北京时间

两位均已绑定且启用，岗位身份正确。角色 1 不含 launch.review，角色 3 只有 launch.review。使用与限流模块一致的摘要键核对，各有一次登录请求。用户确认二人均看到成功提示后主动退出，与应用会话为零一致。首次登录通过，不代表阶段审批完成。S0 revision 0，锁存在，未发现待审申请。
监控 [更名提交](https://github.com/s65839992-svg/jswb3/commit/e436f4c6474a1b99a17c55313a68b7d9e8214fb9) 仅更名为 .github/workflows/production-public-watch.yml，R100，唯一 active 编号 474424219。无手动补发。
本地候选开启只读锁状态显示，锁存在时拒绝申请和复核。干净副本 216 项测试通过，7 项构建摘要双次一致，第二次本地迁移为空。

第 12 版 07d6466b-4a86-41f3-b879-01d1d83c906d 已按授权部署 100%，部署号 622d8589-5237-48aa-9657-c11e38331721。模块 SHA-256 686bed90cbb1a11475f9dfe8b57317e52a704abe7eb9474d68c25b077406d33e，云端逐字节匹配。保留既有 13 项加密绑定，ENROLLMENT=closed，S1_PUBLIC=false。仅绑定 admin.jswb3.dev。22:06 只读核验 S0 revision 0 仍锁定。匿名请求 / 与 /setup 均跳转到原 Access 团队。公众首页按监控客户端三次摘要一致，健康路径 404。第 12 版真实岗位页面尚待本人核对。未在生产提交审批、替换数据库锁或接管主域。

## 第 107 轮 · 2026-12-30 22:19 北京时间

- 22:14 复核人重新登录成功，两位独立管理员各有一个有效应用会话。超级管理员无复核权限，复核人仅有 launch.review。用户接受监控缺口并安排人工值守，授权第 13 版和主域路由、以双人审批保护替换 S0 锁。实际审批仍由两位本人执行。
- 干净副本 216 项通过，双次构建 7 个文件一致，第二次本地迁移为空。第 13 版 c2934422-a6e6-4932-a857-9747350f7872，部署 98121bdf-b258-4e1f-a537-02e15136c38f 100%，发布包 SHA-256 0be0d33bafaf4e7fb1ef5c70fd4bb9d5e8dd5317a95aa97bb397a19ffa869d25，云端字节一致。仅启用 S1_PUBLIC，首次开户保持关闭，原有 13 个加密绑定保留。
- 路由 4a80dee8707140b58c901dd7215eec6f 仅匹配 https://jswb3.dev/*。原站自定义域名保留，隐私路径及 S0 首页透传至原站，不转发身份凭据。22:18:09 D1 可读取恢复点。三轮匿名无缓存核验和正式路径复核均通过。先安装 production_review_guard，逐字核对后才撤销 production_s0_lock。原有阶段限制、审核和历史不可变保护保留。22:19 S0，原站首页及隐私页可访问，健康接口 404，登录、公开后台及余额路径 503。未代替两人申请或复核。
- 异常时先撤销新增主域路由并核对原站，保留受保护后台和数据库。若已切换 S1，使用独立双人申请复核回到 S0。不得用旧快照覆盖新增用户数据。S1 实际开放后切换独立监控基线，保持原 Healthchecks 与人工值守。22:19 未见定时运行或新 UP。

## 第 108 轮 · S1 正式开放 · 北京时间 2026-12-30 22:21:28

- 生产 launch_history revision 1，角色 1 提交，角色 3 独立复核，两人不同，19 秒后 approve。TRC 关闭，成员为空，无待审申请。22:21:48 公网确认首页与登录 200。健康接口返回 production、S1、ok。市场、需求和客服 200，主域 /admin/、/escrow、/my/orders、/my/balance 404。未创建真实用户或发起交易。
- 按批准条件同步生效。/terms 版本 s1-1.0-04d5ae689d75f50a，/legal/privacy 版本 s1-1.0-dd45c4c16b5488fc。中英文四页逐段匹配本地批准内容，语言标记正确，客服与隐私邮箱统一，登录页链接核对通过。/privacy/ 原站内容摘要未变。此结论仅针对上线和文本版本，法定主体、地址、保存期限及跨境安排仍需另行核实。
- 第 13 版 100%，仅生产 D1，13 个加密绑定，未见资金、钱包、签名或 RPC 相关绑定，四项社交登录开关关闭，无定时业务任务。仅核验元数据，不能由此证明所有历史凭据独立签发。
- [S1 监控基线](https://github.com/s65839992-svg/jswb3/commit/ec43cb632f1b76cd59ddfecf0e58289f0696292a) 仅更新原工作流。原 S0 检查保留于 production/s0-public-watch.yml。15 项模拟通过，直接执行公网探测四项均符合预期，未使用手动心跳。22:23 尚无 schedule 记录，19:56 的 DOWN 后未查到新 UP。保持人工值守，若回退 S0 必须同步恢复 S0 监控基线。
