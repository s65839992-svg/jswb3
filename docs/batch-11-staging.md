# 第 11 批 · 个人中心、订单与资金

基于 main 18d1c66，应用代码 ab702d7，[草稿 PR #12](https://github.com/s65839992-svg/jswb3/pull/12)。开发及部署前核实 [Drive v0.13](https://docs.google.com/document/d/1NHXX1jDP4gMX8P0eMDikpJcZVvpLE0c7/edit)，修改时间 2026-12-10 15:54:41 UTC，MD5 为 4a25bce8736fdb2e6fbe44508cc11cc2，与本地一致。Figma 51-2 返回配额限制，采用仓库原型 app.js 及 web-profile、web-orders、web-quote、web-wallet 截图。未改 prototype、生产、OAuth 或数据库结构。

## 本地

- Node 24，连续两次构建产物一致，两次本地迁移无待应用项。Miniflare 使用模拟账号、邮件与链上回执。测试覆盖参与人权限、报价版本与取消、付款窗口、核销、验收、争议暂停、质保、预留与结清，新增筛选、匹配详情和到账文案断言。
- 独立无头 Chrome 加载本地 Worker 测试页面快照及前端脚本。个人中心、我的发布、订单、匹配、付款、详情、验收与资金共 8 类，简中和英文各测 1440、390、320 px，48 组无整页横向溢出。校验测试地址复制并读回、PNG 预览元素显示、申请 11.123456 扣费后为 8.623456。未逐像素比对，也未用真机。
- 订单页只显示对方联系信息，担保邀请接受前沿用双方条款。图片为本地提交前预览，已提交原图仍保留后台权限。提现记录独立于订单，收入与退款保留订单链接。

## 预发

- [ab702d7 分支部署](https://github.com/s65839992-svg/jswb3/actions/runs/50062415353) 和 [b74470e 最终预发](https://github.com/s65839992-svg/jswb3/actions/runs/50062692265) 的 build、deploy、verify 全部通过。两次应用代码一致，第二次提交仅更新文档。[首次 PR 检查](https://github.com/s65839992-svg/jswb3/actions/runs/50062450818) 和 [第二次 PR 检查](https://github.com/s65839992-svg/jswb3/actions/runs/50062703416) 仅构建，按设计跳过部署。
- 独立 Chrome 游客访问 [staging](https://jswb3-staging.bitmorgan.workers.dev/) 及 /admin/ 均为 200，健康接口返回 staging、ok、版本 1～8，前端脚本含图片预览逻辑。个人中心、我的发布、我的订单、资金、担保、订单详情均 303 回登录并保留目标。登录页双语各 320、390、1440 px 无横向溢出，未见 Google 登录入口。
- 工作流另验未授权后台用户接口及匹配请求均为 401，后台资金、争议及流水均重定向。游客检查未覆盖登录后的交易界面。

本批未进行真实账号交易、邮件收件、人工转账、签名或完整 24 小时自然放款。预发需使用双方账号补验报价、担保、Nile 和 BSC Testnet 付款、带图售后、仲裁和提现。验证码、转账及签名由用户操作。
