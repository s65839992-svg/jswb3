# 第 9 批 · 公共视觉与首页预发验收

2026-12-17，从 main fd97848 和交接文档 89c7be4 开始。[草稿 PR #10](https://github.com/s65839992-svg/jswb3/pull/10) 尚未合并。仅发布 jswb3-staging，Google OAuth 继续挂起。

- Drive v0.13 修改于 2026-12-10 15:54:41 UTC，MD5 4a25bce8736fdb2e6fbe44508cc11cc2，与本地一致。核对“我的”及 §6。Pages 的 home 函数与仓库一致。Figma Starter 配额耗尽，36:2 和 36:3 未返回画面，改用 prototype/web-home.png、h5-home.png 与样式对照。未加载订单画板。
- [4a24363 首次预发](https://github.com/s65839992-svg/jswb3/actions/runs/50008812925) 验证通过。截图发现担保箭头换行，修复并调整小屏留白。[083e9ca 最终预发](https://github.com/s65839992-svg/jswb3/actions/runs/50009153733) 与 [PR 构建](https://github.com/s65839992-svg/jswb3/actions/runs/50009161267) 均通过。最终 build、deploy、verify 成功，预发 Chrome 复测通过，担保箭头已同行。工作流仅允许 main 手动发布和本批指定分支发布，接管开关关闭。
- Node 24.23.0，npm ci、两次构建、两次本地迁移、npm test 通过。最终 Worker 两次 MD5 均为 a12b22de76bfe74ded4b6272b093f337。迁移至 0008 后再次运行为空。两个测试通过，覆盖空首页、五类真实数据库测试记录、标题转义、登录状态、市场旧链接和 XML。
- 本地 Chrome 通过 Miniflare 已登录测试会话检查中英文、切换语言、我的四项菜单与键盘关闭。1440、390、320px 导航高依次为 74、108、107px，无横向溢出。预发未使用真实登录账号。
- 预发 Chrome 游客默认中文，切换英语后跨页保持。两种语言在 1440×960、390×844、320×844 检查首页、市场、需求、登录及网站地图。首页商品与求购各一条，余位留空。担保卡片链接至 /escrow，省去演示金额。Enter 展开、Tab 到个人中心、Escape 收起。担保、发布及四个个人入口跳转登录并保留 next。友情链接默认新窗口打开 jsweb3.dev，配置管理留第 12 批。
