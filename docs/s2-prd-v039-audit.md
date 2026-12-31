# v0.39 与前十轮源码对照

基准 4a7c574，另列本轮 portal 增量。按 DOCX 主文档 XML 段落从 0 编号，含表格，略空行。标题继承分组状态。每行列为该条款定位的代码与缺口，同组共用结论，未逐字段实测。模拟仅指本地证据，部分表示未贯通，基线、排除均不计 S2 放行。

六项上限按单笔交易、用户日交易、平台日交易、平台未结、单笔提现、用户日提现排序。两章核对一致，单位 USDT。第 21.5 节要求按 UTC 和整数微单位计，超一微单位即拒绝。双方按优惠前金额累计，平台只计一次，提现含费，释放不返还日额度。

|段落|条款开头|状态|定位|结论与待验|
|---|---|---|---|---|
|0|JSwb3产品开发需求文档（PRD）|基线|[s1.mjs](../production/s1.mjs)|以第22至24章覆盖旧范围，正式包保持关闭|
|1|v0.39  ·  2026 年 12 月 31|基线|[s1.mjs](../production/s1.mjs)|以第22至24章覆盖旧范围，正式包保持关闭|
|3|S1 已正式上线|基线|[s1.mjs](../production/s1.mjs)|以第22至24章覆盖旧范围，正式包保持关闭|
|4|jswb3.dev   /   北京时间 202|基线|[s1.mjs](../production/s1.mjs)|以第22至24章覆盖旧范围，正式包保持关闭|
|5|第 17 批首发验收共 8 项，全部按批准范围关|基线|[s1.mjs](../production/s1.mjs)|以第22至24章覆盖旧范围，正式包保持关闭|
|6|当前用户可以做什么|基线|[s1.mjs](../production/s1.mjs)|以第22至24章覆盖旧范围，正式包保持关闭|
|7|范围|基线|[s1.mjs](../production/s1.mjs)|以第22至24章覆盖旧范围，正式包保持关闭|
|8|生产规则|基线|[s1.mjs](../production/s1.mjs)|以第22至24章覆盖旧范围，正式包保持关闭|
|9|账号|基线|[s1.mjs](../production/s1.mjs)|以第22至24章覆盖旧范围，正式包保持关闭|
|10|邮箱登录、注册确认及个人资料。第三方登录暂未开放|基线|[s1.mjs](../production/s1.mjs)|以第22至24章覆盖旧范围，正式包保持关闭|
|11|信息服务|基线|[s1.mjs](../production/s1.mjs)|以第22至24章覆盖旧范围，正式包保持关闭|
|12|浏览市场与需求，搜索、发布及撤销 APP 出售、|基线|[s1.mjs](../production/s1.mjs)|以第22至24章覆盖旧范围，正式包保持关闭|
|13|支持与隐私|基线|[s1.mjs](../production/s1.mjs)|以第22至24章覆盖旧范围，正式包保持关闭|
|14|中英文条款、投诉和隐私请求。联系 support|基线|[s1.mjs](../production/s1.mjs)|以第22至24章覆盖旧范围，正式包保持关闭|
|15|关闭功能|基线|[s1.mjs](../production/s1.mjs)|以第22至24章覆盖旧范围，正式包保持关闭|
|16|撮合、报价、下单、担保、收款、充值、余额、提现和|基线|[s1.mjs](../production/s1.mjs)|以第22至24章覆盖旧范围，正式包保持关闭|
|17|本版阅读顺序|基线|[s1.mjs](../production/s1.mjs)|以第22至24章覆盖旧范围，正式包保持关闭|
|18|第 22 章说明注册与条款。第 23 章记录生产|基线|[s1.mjs](../production/s1.mjs)|以第22至24章覆盖旧范围，正式包保持关闭|
|19|第 1～21 章保留产品全周期设计。早期原型、预|基线|[s1.mjs](../production/s1.mjs)|以第22至24章覆盖旧范围，正式包保持关闭|
|20|发布与代码版本|基线|[s1.mjs](../production/s1.mjs)|以第22至24章覆盖旧范围，正式包保持关闭|
|21|生产使用 Worker 第 13 版，预发使用第|基线|[s1.mjs](../production/s1.mjs)|以第22至24章覆盖旧范围，正式包保持关闭|
|22|1. 项目概述|部分|[user.js](../candidate/s2/user.js)|有站外风险提示，终端和真实支付未验|
|23|项目定位：面向 iOS / Google 应用生|部分|[user.js](../candidate/s2/user.js)|有站外风险提示，终端和真实支付未验|
|24|支持终端：Web 端、H5 移动端，配套独立管理|部分|[user.js](../candidate/s2/user.js)|有站外风险提示，终端和真实支付未验|
|25|核心交易与资金机制：支持 USDT（TRC20 |部分|[user.js](../candidate/s2/user.js)|有站外风险提示，终端和真实支付未验|
|26|S2 后续需求 · 交易安全提示（当前未开放）所|部分|[user.js](../candidate/s2/user.js)|有站外风险提示，终端和真实支付未验|
|27|2. 用户角色、账号与归属规则|部分|[portal.js](../candidate/s2/portal.js)|复用身份及会话，个人设置和第三方登录不接入|
|28|2.1 用户角色|部分|[portal.js](../candidate/s2/portal.js)|复用身份及会话，个人设置和第三方登录不接入|
|29|买家 / 普通用户：浏览商品/需求/担保信息、发|部分|[portal.js](../candidate/s2/portal.js)|复用身份及会话，个人设置和第三方登录不接入|
|30|商家：发布商品/服务/账号、浏览并联系需求发布者|部分|[portal.js](../candidate/s2/portal.js)|复用身份及会话，个人设置和第三方登录不接入|
|31|平台运营 / 管理员（后台）：查看/编辑/冻结用|部分|[portal.js](../candidate/s2/portal.js)|复用身份及会话，个人设置和第三方登录不接入|
|32|2.2 注册、登录与个人中心|部分|[portal.js](../candidate/s2/portal.js)|复用身份及会话，个人设置和第三方登录不接入|
|33|邮箱登录 / 注册：可选择邮箱验证码或密码，每次|部分|[portal.js](../candidate/s2/portal.js)|复用身份及会话，个人设置和第三方登录不接入|
|34|第三方快捷授权（OAuth）：提供 GitHub|部分|[portal.js](../candidate/s2/portal.js)|复用身份及会话，个人设置和第三方登录不接入|
|35|发布权限：五类商品或需求发布均要求登录且账号已绑|部分|[portal.js](../candidate/s2/portal.js)|复用身份及会话，个人设置和第三方登录不接入|
|36|个人中心：支持设置用户名、设置或修改密码、通过邮|部分|[portal.js](../candidate/s2/portal.js)|复用身份及会话，个人设置和第三方登录不接入|
|37|我的：顶部导航进入「我的」时校验登录状态，登录成|部分|[portal.js](../candidate/s2/portal.js)|复用身份及会话，个人设置和第三方登录不接入|
|38|3. 核心功能模块一：商家主动发布商品服务栏|部分|[service.js](../apps/orders/service.js)|匹配与撤销需联验正式发布入口及通知|
|39|详情页通用展示：APP应用市场和需求大厅的详情页|部分|[service.js](../apps/orders/service.js)|匹配与撤销需联验正式发布入口及通知|
|40|五类发布标题均限 1 至 80 字。已有长标题、|部分|[service.js](../apps/orders/service.js)|匹配与撤销需联验正式发布入口及通知|
|41|挂单取消与匹配锁定：APP出售、APP代上架、出|部分|[service.js](../apps/orders/service.js)|匹配与撤销需联验正式发布入口及通知|
|42|角色权限与邮件：购买APP、购买开发者账户由买家|部分|[service.js](../apps/orders/service.js)|匹配与撤销需联验正式发布入口及通知|
|43|五类发布表单移除发布方式、联系邮箱。提交时从已登|部分|[service.js](../apps/orders/service.js)|匹配与撤销需联验正式发布入口及通知|
|44|3.1 定价与担保费计算及结算规则|部分|[service.js](../apps/orders/service.js)|两类费率、最低费与承担方须用参数快照回放|
|45|业务场景|部分|[service.js](../apps/orders/service.js)|两类费率、最低费与承担方须用参数快照回放|
|46|费率标准|部分|[service.js](../apps/orders/service.js)|两类费率、最低费与承担方须用参数快照回放|
|47|买家承担时基准金额|部分|[service.js](../apps/orders/service.js)|两类费率、最低费与承担方须用参数快照回放|
|48|商家承担时基准金额与结算|部分|[service.js](../apps/orders/service.js)|两类费率、最低费与承担方须用参数快照回放|
|49|商品发布 / 需求成交|部分|[service.js](../apps/orders/service.js)|两类费率、最低费与承担方须用参数快照回放|
|50|价格的 10%|部分|[service.js](../apps/orders/service.js)|两类费率、最低费与承担方须用参数快照回放|
|51|基准金额 = 价格 × 1.1（担保费随订单支付|部分|[service.js](../apps/orders/service.js)|两类费率、最低费与承担方须用参数快照回放|
|52|基准金额＝价格。商家担保费于放款时扣除。|部分|[service.js](../apps/orders/service.js)|两类费率、最低费与承担方须用参数快照回放|
|53|担保交易板块|部分|[service.js](../apps/orders/service.js)|两类费率、最低费与承担方须用参数快照回放|
|54|担保金额的 3%（最低收费 30 USDT）|部分|[service.js](../apps/orders/service.js)|两类费率、最低费与承担方须用参数快照回放|
|55|若 3% ≥ 30U：基准金额 = 担保金额 ×|部分|[service.js](../apps/orders/service.js)|两类费率、最低费与承担方须用参数快照回放|
|56|基准金额＝担保本金。商家担保费于放款时扣除。|部分|[service.js](../apps/orders/service.js)|两类费率、最低费与承担方须用参数快照回放|
|58|三类订单结算：下单时保存本金、担保费率、担保费额|部分|[service.js](../apps/orders/service.js)|两类费率、最低费与承担方须用参数快照回放|
|59|结算示例：担保本金 500 USDT，最低担保费|部分|[service.js](../apps/orders/service.js)|两类费率、最低费与承担方须用参数快照回放|
|60|3.2 商品类型 1：APP出售|基线|[s1.mjs](../production/s1.mjs)|沿用发布，五类数据转换成订单仍需逐类联调|
|61|角色：商家。|基线|[s1.mjs](../production/s1.mjs)|沿用发布，五类数据转换成订单仍需逐类联调|
|62|APP出售发布：输入应用名称，平台可选 App |基线|[s1.mjs](../production/s1.mjs)|沿用发布，五类数据转换成订单仍需逐类联调|
|63|上架地区：支持全球 177 个地区。上架地区至少|基线|[s1.mjs](../production/s1.mjs)|沿用发布，五类数据转换成订单仍需逐类联调|
|64|应用类型（分类）：金融、游戏、财务、工具，以及常|基线|[s1.mjs](../production/s1.mjs)|沿用发布，五类数据转换成订单仍需逐类联调|
|65|包类型：白包 / 功能包 / 现包。|基线|[s1.mjs](../production/s1.mjs)|沿用发布，五类数据转换成订单仍需逐类联调|
|66|功能要求（多选）：任意更换 H5 链接、AB面开|基线|[s1.mjs](../production/s1.mjs)|沿用发布，五类数据转换成订单仍需逐类联调|
|67|埋点与质保：埋点可选 AD / AF / AD&|基线|[s1.mjs](../production/s1.mjs)|沿用发布，五类数据转换成订单仍需逐类联调|
|68|价格、交付与担保费：价格（输入整数 USDT）、|基线|[s1.mjs](../production/s1.mjs)|沿用发布，五类数据转换成订单仍需逐类联调|
|69|3.3 商品类型 2：APP代上架|基线|[s1.mjs](../production/s1.mjs)|沿用发布，五类数据转换成订单仍需逐类联调|
|70|角色：商家。|基线|[s1.mjs](../production/s1.mjs)|沿用发布，五类数据转换成订单仍需逐类联调|
|71|APP代上架发布：平台可选 App Store |基线|[s1.mjs](../production/s1.mjs)|沿用发布，五类数据转换成订单仍需逐类联调|
|72|定制功能（多选）：Logo、APP 名称、应用类|基线|[s1.mjs](../production/s1.mjs)|沿用发布，五类数据转换成订单仍需逐类联调|
|73|互斥约束：定制功能均为非必选，可以全部不选。任意|基线|[s1.mjs](../production/s1.mjs)|沿用发布，五类数据转换成订单仍需逐类联调|
|74|价格、交付与超期退款：填写上架价格（USDT）、|基线|[s1.mjs](../production/s1.mjs)|沿用发布，五类数据转换成订单仍需逐类联调|
|75|3.4 商品类型 3：出售开发者账户|基线|[s1.mjs](../production/s1.mjs)|沿用发布，五类数据转换成订单仍需逐类联调|
|76|角色：商家。|基线|[s1.mjs](../production/s1.mjs)|沿用发布，五类数据转换成订单仍需逐类联调|
|77|出售开发者账户发布：平台可选 App Store|基线|[s1.mjs](../production/s1.mjs)|沿用发布，五类数据转换成订单仍需逐类联调|
|78|4. 核心功能模块二：用户主动发布需求服务栏|基线|[s1.mjs](../production/s1.mjs)|沿用发布，五类数据转换成订单仍需逐类联调|
|79|4.1 需求类型 1：购买APP|基线|[s1.mjs](../production/s1.mjs)|沿用发布，五类数据转换成订单仍需逐类联调|
|80|角色：用户。|基线|[s1.mjs](../production/s1.mjs)|沿用发布，五类数据转换成订单仍需逐类联调|
|81|购买APP发布：平台可选 App Store /|基线|[s1.mjs](../production/s1.mjs)|沿用发布，五类数据转换成订单仍需逐类联调|
|82|4.2 需求类型 2：购买开发者账户|基线|[s1.mjs](../production/s1.mjs)|沿用发布，五类数据转换成订单仍需逐类联调|
|83|角色：用户。|基线|[s1.mjs](../production/s1.mjs)|沿用发布，五类数据转换成订单仍需逐类联调|
|84|购买开发者账户发布：平台可选 App Store|基线|[s1.mjs](../production/s1.mjs)|沿用发布，五类数据转换成订单仍需逐类联调|
|85|4.3 需求交易流转|部分|[service.js](../apps/orders/service.js)|需求锁单、报价和交付缺正式页面贯通|
|86|沟通与拍下：商家拍下后独占锁定需求，需求从市场列|部分|[service.js](../apps/orders/service.js)|需求锁单、报价和交付缺正式页面贯通|
|87|支付与售后：商家确认成交价后生成订单，保存需求内|部分|[service.js](../apps/orders/service.js)|需求锁单、报价和交付缺正式页面贯通|
|88|我的订单：列表和详情展示关联挂单的订单发布时间、|部分|[service.js](../apps/orders/service.js)|需求锁单、报价和交付缺正式页面贯通|
|89|交付与解冻：按第 7.4 节执行。商家提交完工及|部分|[service.js](../apps/orders/service.js)|需求锁单、报价和交付缺正式页面贯通|
|90|5. 核心功能模块三：担保交易板块|部分|[fulfillment.js](../apps/orders/fulfillment.js)|担保邀请及统一履约需补双方端到端|
|91|发起角色：用户或商家均可发起。发布中心增加「担保|部分|[fulfillment.js](../apps/orders/fulfillment.js)|担保邀请及统一履约需补双方端到端|
|92|发起担保交易：服务类型可选 APP交易 / AP|部分|[fulfillment.js](../apps/orders/fulfillment.js)|担保邀请及统一履约需补双方端到端|
|93|担保交易流转：买家或商家发起后，另一方须在 60|部分|[fulfillment.js](../apps/orders/fulfillment.js)|担保邀请及统一履约需补双方端到端|
|94|商品、需求、担保统一履约校验：买家查看付款指引并|部分|[fulfillment.js](../apps/orders/fulfillment.js)|担保邀请及统一履约需补双方端到端|
|95|6. 前台首页与导航模块|部分|[user.js](../candidate/s2/user.js)|双语导航已有，全站地图及移动端待验|
|96|导航与网站地图（Sitemap）：前台导航与列表|部分|[user.js](../candidate/s2/user.js)|双语导航已有，全站地图及移动端待验|
|97|友情链接：首页底部展示友情链接区域，点击新窗口打|部分|[user.js](../candidate/s2/user.js)|双语导航已有，全站地图及移动端待验|
|98|语言：前台与管理后台均支持简体中文和英语，初次访|部分|[user.js](../candidate/s2/user.js)|双语导航已有，全站地图及移动端待验|
|99|7. 交易、自动核验、超时、退款申诉与提现|部分|[payment-slots.js](../apps/orders/payment-slots.js)|优惠拆分和防撞需与正式收款配置联验|
|100|7.1 订单金额拆分与随机优惠券防撞单规则|部分|[payment-slots.js](../apps/orders/payment-slots.js)|优惠拆分和防撞需与正式收款配置联验|
|101|显式金额字段：订单表显式拆分为 original|部分|[payment-slots.js](../apps/orders/payment-slots.js)|优惠拆分和防撞需与正式收款配置联验|
|102|防撞单与精度扩展：继续使用平台共用收款地址。金额|部分|[payment-slots.js](../apps/orders/payment-slots.js)|优惠拆分和防撞需与正式收款配置联验|
|103|7.2 支付链、增量扫链与自动核验规则|模拟|[chain.js](../apps/orders/chain.js)|模拟扫描和重复事件，链参数与重组实测待办|
|104|支持网络：TRC20 / BEP20。|模拟|[chain.js](../apps/orders/chain.js)|模拟扫描和重复事件，链参数与重组实测待办|
|105|增量扫链机制：扫链任务采用游标（Last Pro|模拟|[chain.js](../apps/orders/chain.js)|模拟扫描和重复事件，链参数与重组实测待办|
|106|区块确认与核验标准：链上交易须执行成功，并校验网|模拟|[chain.js](../apps/orders/chain.js)|模拟扫描和重复事件，链参数与重组实测待办|
|107|防重复核销与异常入账：按网络、交易哈希和转账事件|模拟|[chain.js](../apps/orders/chain.js)|模拟扫描和重复事件，链参数与重组实测待办|
|108|7.3 报价、担保邀请与付款超时规则|部分|[order-window.test.js](../test/order-window.test.js)|三种时限须补调度、真实邮件及末块核查|
|109|订单类型|部分|[order-window.test.js](../test/order-window.test.js)|三种时限须补调度、真实邮件及末块核查|
|110|触发节点与邮件通知|部分|[order-window.test.js](../test/order-window.test.js)|三种时限须补调度、真实邮件及末块核查|
|111|阶段时限与超时处理|部分|[order-window.test.js](../test/order-window.test.js)|三种时限须补调度、真实邮件及末块核查|
|112|商品订单|部分|[order-window.test.js](../test/order-window.test.js)|三种时限须补调度、真实邮件及末块核查|
|113|用户拍下后发送邮件通知用户和商家|部分|[order-window.test.js](../test/order-window.test.js)|三种时限须补调度、真实邮件及末块核查|
|114|生成付款信息后 45 分钟付款。符合关单条件时恢|部分|[order-window.test.js](../test/order-window.test.js)|三种时限须补调度、真实邮件及末块核查|
|115|需求订单|部分|[order-window.test.js](../test/order-window.test.js)|三种时限须补调度、真实邮件及末块核查|
|116|商家拍下后发送邮件通知用户和商家|部分|[order-window.test.js](../test/order-window.test.js)|三种时限须补调度、真实邮件及末块核查|
|117|拍下后 45 分钟内买家填写成交价并由商家确认。|部分|[order-window.test.js](../test/order-window.test.js)|三种时限须补调度、真实邮件及末块核查|
|118|担保订单|部分|[order-window.test.js](../test/order-window.test.js)|三种时限须补调度、真实邮件及末块核查|
|119|发起邀请后等待另一方确认条款|部分|[order-window.test.js](../test/order-window.test.js)|三种时限须补调度、真实邮件及末块核查|
|120|邀请确认时限 60 分钟，超时关闭邀请。双方确认|部分|[order-window.test.js](../test/order-window.test.js)|三种时限须补调度、真实邮件及末块核查|
|122|付款截止处理：到期后保持订单锁定，待扫链确认已覆|部分|[order-window.test.js](../test/order-window.test.js)|三种时限须补调度、真实邮件及末块核查|
|123|7.4 退款、投诉与申诉仲裁|模拟|[aftercare.js](../candidate/s2/aftercare.js)|售后仲裁及结算需验证真实附件与质保期|
|124|适用与材料：所有商品订单、需求订单（及担保订单）|模拟|[aftercare.js](../candidate/s2/aftercare.js)|售后仲裁及结算需验证真实附件与质保期|
|125|裁决与资金划转：平台管理员审核交付和申请材料后裁|模拟|[aftercare.js](../candidate/s2/aftercare.js)|售后仲裁及结算需验证真实附件与质保期|
|126|统一验收与放款：商品订单（APP出售、APP代上|模拟|[aftercare.js](../candidate/s2/aftercare.js)|售后仲裁及结算需验证真实附件与质保期|
|127|超期与质保：三类订单超出约定交付期限时，买家可继|模拟|[aftercare.js](../candidate/s2/aftercare.js)|售后仲裁及结算需验证真实附件与质保期|
|128|7.5 余额提现规则|模拟|[service.js](../apps/finance/service.js)|核对净额、预留和人工核验，未接真实签名|
|129|提现限额与费率：单笔申请金额必须大于 2.5 U|模拟|[service.js](../apps/finance/service.js)|核对净额、预留和人工核验，未接真实签名|
|130|客服处理与余额预留：所有提现由平台客服处理。申请|模拟|[service.js](../apps/finance/service.js)|核对净额、预留和人工核验，未接真实签名|
|131|8. 管理后台（Admin）核心功能|部分|[admin.js](../apps/ui/admin.js)|正式管理域未整合用户、发布及统一分页|
|132|用户与商家管理：查看、编辑或冻结账号。记录 UI|部分|[admin.js](../apps/ui/admin.js)|正式管理域未整合用户、发布及统一分页|
|133|发布管理：管理所有发布，记录发布用户名、UID、|部分|[admin.js](../apps/ui/admin.js)|正式管理域未整合用户、发布及统一分页|
|134|后台分页：所有后台列表与重复记录区支持分页，含工|部分|[admin.js](../apps/ui/admin.js)|正式管理域未整合用户、发布及统一分页|
|135|退款/投诉仲裁：查看凭证截图（0–10 张）与双|部分|[view.js](../candidate/s2/view.js)|工单与凭证已有，正式入账明细和审批待联验|
|136|异常入账/人工补单台账：处理超时后打款、金额不符|部分|[view.js](../candidate/s2/view.js)|工单与凭证已有，正式入账明细和审批待联验|
|137|入账记录：展示用户名、UID、网络、入账金额、入|部分|[view.js](../candidate/s2/view.js)|工单与凭证已有，正式入账明细和审批待联验|
|138|风控与敏感词管理：支持后台添加/编辑/删除敏感词|基线|[admin.js](../apps/ui/admin.js)|站点和客服配置不随资金权限开放|
|139|平台客服配置：按平台客服 1、平台客服 2 等分|基线|[admin.js](../apps/ui/admin.js)|站点和客服配置不随资金权限开放|
|140|站点与友情链接管理：支持后台管理首页底部友情链接|基线|[admin.js](../apps/ui/admin.js)|站点和客服配置不随资金权限开放|
|141|资金与提现管理：客服处理全部提现申请，记录预留、|部分|[operations.js](../candidate/s2/operations.js)|复核与审计已有，正式岗位未配置|
|142|管理员与角色管理：支持建立及编辑管理员、设置启用|部分|[operations.js](../candidate/s2/operations.js)|复核与审计已有，正式岗位未配置|
|143|操作记录：记录时间、动作、对象、管理员用户名及 |部分|[operations.js](../candidate/s2/operations.js)|复核与审计已有，正式岗位未配置|
|144|9. 发布、交易与运营验收要求|部分|[web.js](../apps/ui/web.js)|需逐表单验错、地区和担保说明|
|145|v0.39  ·  分阶段产品需求  ·  交易|部分|[web.js](../apps/ui/web.js)|需逐表单验错、地区和担保说明|
|146|9.1  六类表单的错误定位|部分|[web.js](../apps/ui/web.js)|需逐表单验错、地区和担保说明|
|147|五类发布和发起担保交易共用必填校验。提交失败时保|部分|[web.js](../apps/ui/web.js)|需逐表单验错、地区和担保说明|
|148|质保天数仅在选择有质保时必填。邮箱格式、预算上下|部分|[web.js](../apps/ui/web.js)|需逐表单验错、地区和担保说明|
|149|9.2  地区、平台及担保规则|部分|[web.js](../apps/ui/web.js)|需逐表单验错、地区和担保说明|
|150|APP 出售、APP 代上架和购买 APP 支持|部分|[web.js](../apps/ui/web.js)|需逐表单验错、地区和担保说明|
|151|出售和购买开发者账户均增加“其他”平台。列表筛选|部分|[web.js](../apps/ui/web.js)|需逐表单验错、地区和担保说明|
|152|五类发布的“交付与担保”标题旁提供可展开的感叹号|部分|[web.js](../apps/ui/web.js)|需逐表单验错、地区和担保说明|
|153|9.3  交易详情与个人中心|部分|[user.js](../candidate/s2/user.js)|订单进度已有，邀请分组和详情待补|
|154|市场和需求详情默认展示全部已填交易参数。先列平台|部分|[user.js](../candidate/s2/user.js)|订单进度已有，邀请分组和详情待补|
|155|担保订单与邀请分组展示时间和条款，突出本金。标签|部分|[user.js](../candidate/s2/user.js)|订单进度已有，邀请分组和详情待补|
|156|顶部移除退出按钮，个人中心保留退出登录。五个入口|部分|[user.js](../candidate/s2/user.js)|订单进度已有，邀请分组和详情待补|
|157|售后记录区分订单进度与申请结果。待裁决用橙色，全|部分|[user.js](../candidate/s2/user.js)|订单进度已有，邀请分组和详情待补|
|158|9.4  运营权限与异常处理|模拟|[evidence.js](../candidate/s2/evidence.js)|证据防重复，补单和真实岗位需单独验证|
|159|工作台按权限展示仲裁、异常入账和提现待办并跳转对|模拟|[evidence.js](../candidate/s2/evidence.js)|证据防重复，补单和真实岗位需单独验证|
|160|仅超级管理员可申请和批准人工补单，允许同人两步执|模拟|[evidence.js](../candidate/s2/evidence.js)|证据防重复，补单和真实岗位需单独验证|
|161|查看资金、审核和出款分别授权。仅具审核权限的账号|模拟|[evidence.js](../candidate/s2/evidence.js)|证据防重复，补单和真实岗位需单独验证|
|162|同一上传批次同一位置只保留一份完整凭证。重复上传|模拟|[evidence.js](../candidate/s2/evidence.js)|证据防重复，补单和真实岗位需单独验证|
|163|10. 订单匹配、账号安全与订单改价|部分|[service.js](../apps/orders/service.js)|正式联系方式输入与隐私展示待联验|
|164|v0.39  ·  分阶段产品需求  ·  交易|部分|[service.js](../apps/orders/service.js)|正式联系方式输入与隐私展示待联验|
|165|10.1  匹配前填写联系方式|部分|[service.js](../apps/orders/service.js)|正式联系方式输入与隐私展示待联验|
|166|买家拍下商品、商家拍下需求时，须先选类型再填写本|部分|[service.js](../apps/orders/service.js)|正式联系方式输入与隐私展示待联验|
|167|10.2  超级管理员分配权限|部分|[admin.js](../apps/worker/auth/admin.js)|身份管理和改价权限需在正式角色表复核|
|168|「账号安全」与「订单改价」分别授权，可单独分配。|部分|[admin.js](../apps/worker/auth/admin.js)|身份管理和改价权限需在正式角色表复核|
|169|超级管理员可以编辑自身业务权限。角色管理始终保留|部分|[admin.js](../apps/worker/auth/admin.js)|身份管理和改价权限需在正式角色表复核|
|170|10.3  用户与商家|部分|[admin.js](../apps/worker/auth/admin.js)|身份管理和改价权限需在正式角色表复核|
|171|用户名沿用编辑用户权限。具有账号安全权限的管理员|部分|[admin.js](../apps/worker/auth/admin.js)|身份管理和改价权限需在正式角色表复核|
|172|10.4  交易订单|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|改价回滚已有，付款页实时刷新待测|
|173|仅允许修改未选网络或待付款、未过期且无付款线索的|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|改价回滚已有，付款页实时刷新待测|
|174|买家承担时，基准应付为本金加费用。商家承担时，基|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|改价回滚已有，付款页实时刷新待测|
|175|付款页重新显示及可见期间定期检查版本，变更后刷新|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|改价回滚已有，付款页实时刷新待测|
|176|11. 账户资料与字段展示|部分|[user.js](../candidate/s2/user.js)|需核订单来源及邀请入口|
|177|v0.39  ·  分阶段产品需求  ·  交易|部分|[user.js](../candidate/s2/user.js)|需核订单来源及邀请入口|
|178|11.1  订单来源与付款入口|部分|[user.js](../candidate/s2/user.js)|需核订单来源及邀请入口|
|179|「我的订单」并列显示「担保邀请」与「挂单交易」。|部分|[user.js](../candidate/s2/user.js)|需核订单来源及邀请入口|
|180|前后台订单详情显示发布类型，取值为 APP出售、|部分|[user.js](../candidate/s2/user.js)|需核订单来源及邀请入口|
|181|11.2  联系方式与仲裁退回|部分|[aftercare.js](../candidate/s2/aftercare.js)|模拟证据不能替代双方联系资料及重新交付验收|
|182|投诉及质保投诉须分别为本人和商家选择 Teleg|部分|[aftercare.js](../candidate/s2/aftercare.js)|模拟证据不能替代双方联系资料及重新交付验收|
|183|已交付、未结算的验收争议可裁决为「订单从新交付」|部分|[aftercare.js](../candidate/s2/aftercare.js)|模拟证据不能替代双方联系资料及重新交付验收|
|184|商家重新交付后开启新一轮 24 小时验收。旧页面|部分|[aftercare.js](../candidate/s2/aftercare.js)|模拟证据不能替代双方联系资料及重新交付验收|
|185|11.3  余额持有人与资金明细|模拟|[ledger.js](../candidate/s2/ledger.js)|账本追溯已有，余额持有人列表待联验|
|186|具有资金查看权限的管理员点击「可提现余额」可按余|模拟|[ledger.js](../candidate/s2/ledger.js)|账本追溯已有，余额持有人列表待联验|
|187|放款与退款增加可提现余额。申请提现时整笔转入预留|模拟|[ledger.js](../candidate/s2/ledger.js)|账本追溯已有，余额持有人列表待联验|
|188|12. 系统参数与资金规则|部分|[service.js](../apps/finance/service.js)|九项参数权限与生效点需逐项验收|
|189|v0.39  ·  分阶段产品需求  ·  交易|部分|[service.js](../apps/finance/service.js)|九项参数权限与生效点需逐项验收|
|190|12.1  权限与生效时间|部分|[service.js](../apps/finance/service.js)|九项参数权限与生效点需逐项验收|
|191|超级管理员在角色管理中分配独立的「系统参数」权限|部分|[service.js](../apps/finance/service.js)|九项参数权限与生效点需逐项验收|
|192|12.2  九项参数及初始值|部分|[service.js](../apps/finance/service.js)|九项参数权限与生效点需逐项验收|
|193|① 挂单担保费率默认 10%。② 独立担保费用默|部分|[service.js](../apps/finance/service.js)|九项参数权限与生效点需逐项验收|
|194|④ 单笔提现手续费默认 2.5 USDT，最多六|部分|[service.js](../apps/finance/service.js)|九项参数权限与生效点需逐项验收|
|195|⑦ 挂单交易和 ⑧ 担保交易分别设置商家结算时是|部分|[service.js](../apps/finance/service.js)|九项参数权限与生效点需逐项验收|
|196|12.3  结算和历史记录|部分|[fulfillment.js](../apps/orders/fulfillment.js)|历史费率及优惠分摊需独立复算|
|197|挂单生成订单时固定费率及优惠承担方式。独立担保发|部分|[fulfillment.js](../apps/orders/fulfillment.js)|历史费率及优惠分摊需独立复算|
|198|商家基础应收为本金减去商家承担的担保费。选择扣除|部分|[fulfillment.js](../apps/orders/fulfillment.js)|历史费率及优惠分摊需独立复算|
|199|13. 订单与资金页面|部分|[journey.js](../candidate/s2/journey.js)|重新交付、匹配与分组控件待真机验收|
|200|v0.39  ·  分阶段产品需求  ·  交易|部分|[journey.js](../candidate/s2/journey.js)|重新交付、匹配与分组控件待真机验收|
|201|13.1  订单从新交付|部分|[journey.js](../candidate/s2/journey.js)|重新交付、匹配与分组控件待真机验收|
|202|后台「退款与仲裁」的裁决选项和前台待再次交付状态|部分|[journey.js](../candidate/s2/journey.js)|重新交付、匹配与分组控件待真机验收|
|203|13.2  匹配与订单详情|部分|[journey.js](../candidate/s2/journey.js)|重新交付、匹配与分组控件待真机验收|
|204|APP 应用市场和需求大厅匹配时，先选 Tele|部分|[journey.js](../candidate/s2/journey.js)|重新交付、匹配与分组控件待真机验收|
|205|「我的订单」用两个等宽按钮切换担保邀请和挂单交易|部分|[journey.js](../candidate/s2/journey.js)|重新交付、匹配与分组控件待真机验收|
|206|13.3  担保邀请校验|部分|[service.js](../apps/orders/service.js)|最低费提示和本金限制需前后端联验|
|207|担保本金输入框下以 13 px 小字显示当前发布|部分|[service.js](../apps/orders/service.js)|最低费提示和本金限制需前后端联验|
|208|商家承担费用且本金低于独立担保最低费用时，定位至|部分|[service.js](../apps/orders/service.js)|最低费提示和本金限制需前后端联验|
|209|13.4  提现记录|模拟|[wallets.js](../apps/finance/wallets.js)|钱包授权和核销待链上证据|
|210|提现记录顶部显示编号和状态。申请时间与网络、金额|模拟|[wallets.js](../apps/finance/wallets.js)|钱包授权和核销待链上证据|
|211|后台显示登录账号、管理员编号、角色和可展开的权限|模拟|[wallets.js](../apps/finance/wallets.js)|钱包授权和核销待链上证据|
|212|超级管理员按网络、代币管理出款钱包。保留环境基础|模拟|[wallets.js](../apps/finance/wallets.js)|钱包授权和核销待链上证据|
|213|自动核销以链上代币转账事件为准。同网络、同代币任|模拟|[wallets.js](../apps/finance/wallets.js)|钱包授权和核销待链上证据|
|214|非授权地址出款继续预留，禁止重转。仅当其他条件均|模拟|[wallets.js](../apps/finance/wallets.js)|钱包授权和核销待链上证据|
|215|13.5  订单分页与担保邀请|部分|[user.js](../candidate/s2/user.js)|历史翻页已有，邀请筛选未贯通|
|216|担保邀请与挂单交易按筛选结果分别分页，每页 10|部分|[user.js](../candidate/s2/user.js)|历史翻页已有，邀请筛选未贯通|
|217|担保交易、担保邀请和我的订单共用邀请卡片。顶部显|部分|[user.js](../candidate/s2/user.js)|历史翻页已有，邀请筛选未贯通|
|218|13.6  平台客服|部分|[s2-mobile.test.js](../test/s2-mobile.test.js)|控件、客服链接和余额样式待实机|
|219|商品和需求详情共用浅绿色客服区，底色与官方客服标|部分|[s2-mobile.test.js](../test/s2-mobile.test.js)|控件、客服链接和余额样式待实机|
|220|有效的 QQ、邮箱、Telegram 和 Wha|部分|[s2-mobile.test.js](../test/s2-mobile.test.js)|控件、客服链接和余额样式待实机|
|221|13.7  前后台通用控件与余额|部分|[s2-mobile.test.js](../test/s2-mobile.test.js)|控件、客服链接和余额样式待实机|
|222|Web 与 H5 的单选下拉框统一使用右侧箭头，|部分|[s2-mobile.test.js](../test/s2-mobile.test.js)|控件、客服链接和余额样式待实机|
|223|个人资金中心的可提现余额使用深绿底白字。后台资金|部分|[s2-mobile.test.js](../test/s2-mobile.test.js)|控件、客服链接和余额样式待实机|
|224|13.8  系统邮件|待验|[s1.mjs](../production/s1.mjs)|资金通知须独立取实收证据|
|225|登录、绑定邮箱及所有业务通知统一使用发件人显示名|待验|[s1.mjs](../production/s1.mjs)|资金通知须独立取实收证据|
|226|业务通知保留中英文主题，正文说明事件、后续操作与|待验|[s1.mjs](../production/s1.mjs)|资金通知须独立取实收证据|
|227|登录与绑定验证码按请求语言显示，正文突出六位验证|待验|[s1.mjs](../production/s1.mjs)|资金通知须独立取实收证据|
|228|13.9  用户资料与字段展示|部分|[portal.js](../candidate/s2/portal.js)|复用UID，后台列表及脱敏仍需核查|
|229|个人中心和管理后台移除自填的账户标识。接口不返回|部分|[portal.js](../candidate/s2/portal.js)|复用UID，后台列表及脱敏仍需核查|
|230|用户与商家列表按 UID、用户名或邮箱搜索。卡片|部分|[portal.js](../candidate/s2/portal.js)|复用UID，后台列表及脱敏仍需核查|
|231|未填写用户名时显示“未设置”，未绑定邮箱时显示“|部分|[portal.js](../candidate/s2/portal.js)|复用UID，后台列表及脱敏仍需核查|
|232|发布、订单、资金、权限及审计记录应明确标注身份、|部分|[portal.js](../candidate/s2/portal.js)|复用UID，后台列表及脱敏仍需核查|
|233|14. 出款异常处理|模拟|[service.js](../apps/finance/service.js)|预留与错付阻断待实际流水比对|
|234|14.1  核验与预留|模拟|[service.js](../apps/finance/service.js)|预留与错付阻断待实际流水比对|
|235|同一提现只预留一次，手续费沿用申请时快照。每次登|模拟|[service.js](../apps/finance/service.js)|预留与错付阻断待实际流水比对|
|236|预期与实际收款地址、实际转出钱包、应付净额及实际|模拟|[service.js](../apps/finance/service.js)|预留与错付阻断待实际流水比对|
|237|14.2  异常分类与处置|部分|[recovery.js](../apps/finance/recovery.js)|三种异常需分别提交追偿或更正凭据|
|238|误入平台钱包　按网络、代币、交易哈希、事件序号、|部分|[recovery.js](../apps/finance/recovery.js)|三种异常需分别提交追偿或更正凭据|
|239|误入外部钱包　须调查实际损失及追索情况，记录是否|部分|[recovery.js](../apps/finance/recovery.js)|三种异常需分别提交追偿或更正凭据|
|240|登记错哈希　保留原记录，提交正确的既有交易哈希及|部分|[recovery.js](../apps/finance/recovery.js)|三种异常需分别提交追偿或更正凭据|
|241|14.3  双人审批与重新领取|模拟|[authority.js](../apps/finance/authority.js)|双审、历史哈希及重领需真人分岗复验|
|242|由独立提现审核员提交异常类型相应的核查依据，超级|模拟|[authority.js](../apps/finance/authority.js)|双审、历史哈希及重领需真人分岗复验|
|243|重付沿用原提现编号，原哈希归档且不可复用。新轮次|模拟|[authority.js](../apps/finance/authority.js)|双审、历史哈希及重领需真人分岗复验|
|244|15. 异常入账资金处置|模拟|[deposits.js](../apps/finance/deposits.js)|异常唯一性和归属仍需独立核查|
|245|15.1  归属与审批|模拟|[deposits.js](../apps/finance/deposits.js)|异常唯一性和归属仍需独立核查|
|246|少付、多付、重复或超时入账须先复核流水。复核本身|模拟|[deposits.js](../apps/finance/deposits.js)|异常唯一性和归属仍需独立核查|
|247|网络、交易哈希及事件序号共同标识一笔款项。余额入|模拟|[deposits.js](../apps/finance/deposits.js)|异常唯一性和归属仍需独立核查|
|248|15.2  计入可提现余额|基线|[deposits.js](../apps/finance/deposits.js)|旧预发入账不计本次验收|
|249|录入并核对用户 UID，批准后按流水原金额增加一|基线|[deposits.js](../apps/finance/deposits.js)|旧预发入账不计本次验收|
|250|预发验收　订单 #26 买家的 #25、#26、|基线|[deposits.js](../apps/finance/deposits.js)|旧预发入账不计本次验收|
|251|15.3  原路退款|模拟|[deposits.js](../apps/finance/deposits.js)|原路退款须核准地址和实收|
|252|核实原转出地址可直接收款，排除交易所、中转地址及|模拟|[deposits.js](../apps/finance/deposits.js)|原路退款须核准地址和实收|
|253|校验交易唯一性、授权出款钱包、收款地址、时间、金|模拟|[deposits.js](../apps/finance/deposits.js)|原路退款须核准地址和实收|
|254|16. 预发人工补单验收|排除|[staging.js](../apps/orders/staging.js)|预发补单路径禁止带入正式包|
|255|16.1  启用条件|排除|[staging.js](../apps/orders/staging.js)|预发补单路径禁止带入正式包|
|256|仅在预发构建和指定预发站点开放。使用独立新订单及|排除|[staging.js](../apps/orders/staging.js)|预发补单路径禁止带入正式包|
|257|商家发布标题为 B16-MANUAL 的出售开发|排除|[staging.js](../apps/orders/staging.js)|预发补单路径禁止带入正式包|
|258|订单须在一小时内创建、尚未改价、无付款线索，付款|排除|[staging.js](../apps/orders/staging.js)|预发补单路径禁止带入正式包|
|259|16.2  付款及补单|排除|[staging.js](../apps/orders/staging.js)|预发补单路径禁止带入正式包|
|260|确认启用后，买家在付款期内按页面金额直接转账一次|排除|[staging.js](../apps/orders/staging.js)|预发补单路径禁止带入正式包|
|261|最终确认后，超级管理员核实付款人及归属，提交补单|排除|[staging.js](../apps/orders/staging.js)|预发补单路径禁止带入正式包|
|262|16.3  验收结果要求|排除|[staging.js](../apps/orders/staging.js)|预发补单路径禁止带入正式包|
|263|批准后仅核销一次，订单进入待交付，只发出一条交付|排除|[staging.js](../apps/orders/staging.js)|预发补单路径禁止带入正式包|
|264|17. Apple ID 与 Google 快捷|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|265|17.1  登录入口|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|266|本节取代旧版 Apple ID、Google 暂|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|267|17.2  Apple ID 自动签名|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|268|服务器使用 Apple 服务标识、团队标识、密钥|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|269|回调核实浏览器绑定和一次性状态，验证 Apple|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|270|17.3  Google 同邮箱登录|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|271|优先识别已绑定的 Google 身份，禁止按邮箱|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|272|绑定与账户选择在同一数据库事务中完成。原 UID|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|273|新用户沿用原有注册和发布验证流程。验收需覆盖首次|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|274|18. Apple ID 同邮箱登录|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|275|18.1  授权与身份验证|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|276|本节更新第 17.2 节的邮箱匹配规则。Appl|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|277|18.2  登录已有账户|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|278|选择共享邮箱时，Apple 返回的已验证非中继邮|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|279|选择隐藏邮箱时不推断真实邮箱。没有可用邮箱时按 |排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|280|18.3  旧版空账户兼容|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|281|旧版仅通过 Apple 授权创建的空账户，在再次|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|282|只转移 Apple 登录关联，保留旧 UID 记|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|283|19. 快捷登录后关联已有账户|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|284|19.1  入口与使用条件|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|285|Apple ID 未提供可用邮箱或用户选择隐藏邮|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|286|仅未冻结、未绑定邮箱且只有当前快捷登录身份的空账|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|287|19.2  发送与验证|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|288|输入原账户邮箱并发送专用验证码。邮件显示当前渠道|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|289|重发后旧码失效，最多允许五次错误尝试。登录码、普|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|290|19.3  登录结果与验收|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|291|验证成功后，只把当前登录身份关联至原 UID，保|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|292|验收时核对原 UID、已有登录方式、余额、订单和|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|294|20  上线前监控与恢复验收|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|295|20.1  关联已有账户|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|296|在发送验证码前提示用户在同一登录会话中完成关联。|排除|[s1.mjs](../production/s1.mjs)|第三方登录和旧号关联继续关闭|
|297|20.2  预发资金告警|模拟|[monitor.js](../candidate/s2/monitor.js)|离线巡检不证明告警实收|
|298|沿用每五分钟一次的调度。逐条检查已配置测试网络的|模拟|[monitor.js](../candidate/s2/monitor.js)|离线巡检不证明告警实收|
|299|每个 UTC 整点核对已结算订单的实付额与入账额|模拟|[monitor.js](../candidate/s2/monitor.js)|离线巡检不证明告警实收|
|300|日志仅能证明检测已运行。上线前还须验证独立心跳、|模拟|[monitor.js](../candidate/s2/monitor.js)|离线巡检不证明告警实收|
|301|20.3  恢复与放行|模拟|[s2-recovery.test.js](../test/s2-recovery.test.js)|本地恢复未覆盖远端同点还原|
|302|暂停新增报价和资金写入，在隔离副本验证迁移至 0|模拟|[s2-recovery.test.js](../test/s2-recovery.test.js)|本地恢复未覆盖远端同点还原|
|303|本地模拟、预发只读核对、真实业务验收分别记录。测|模拟|[s2-recovery.test.js](../test/s2-recovery.test.js)|本地恢复未覆盖远端同点还原|
|305|21  首发范围与资金开放决策|基线|[release.mjs](../production/release.mjs)|已发布范围仅S1|
|306|2026 年 12 月 27 日批准 · PRD|基线|[release.mjs](../production/release.mjs)|已发布范围仅S1|
|307|本章确定产品范围与风险上限。当前仅限预发，未授权|基线|[release.mjs](../production/release.mjs)|已发布范围仅S1|
|308|21.1  八项已批准决策|基线|[release.mjs](../production/release.mjs)|已发布范围仅S1|
|309|1. 分阶段上线。完成 S0 发布准备后先开放 |基线|[release.mjs](../production/release.mjs)|已发布范围仅S1|
|310|2. S1 开放注册、个人中心、市场浏览、搜索、|基线|[release.mjs](../production/release.mjs)|已发布范围仅S1|
|311|3. S2 仅限首批 20～50 名白名单用户小|模拟|[s2-policy.test.js](../test/s2-policy.test.js)|19及51拒绝，20及50允许，实名单待批|
|312|4. 首选 BEP20，随后单独评估 TRC20|待验|[s2-mock-chain.mjs](../scripts/s2-mock-chain.mjs)|BEP20优先，TRC20另批|
|313|5. 托管优先采用独立设备及三方分持的 2/3 |模拟|[operations.js](../candidate/s2/operations.js)|保管人投票无法替代真实签名|
|314|6. 提现全部人工审核、人工签名。审核与领取分岗|模拟|[service.js](../apps/finance/service.js)|人工审核与禁止自动重转须实操|
|315|7. S2 执行下一页所列六项资金上限。S3 数|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|六项上限见下表|
|316|8. 正式上线前评估 Workers、D1、R2|待验|[review.mjs](../production/review.mjs)|费用、岗位分离和终端实测待确认|
|317|21.2  渠道与岗位|待验|[review.mjs](../production/review.mjs)|费用、岗位分离和终端实测待确认|
|318|Web 和 H5 同步提供中英文。邮箱、Goog|待验|[review.mjs](../production/review.mjs)|费用、岗位分离和终端实测待确认|
|320|21.3  资金上限与放行条件|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|仅取S2列，S3排除|
|321|金额单位为 USDT。S1 全部为零，S2 为批|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|仅取S2列，S3排除|
|322|指标|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|仅取S2列，S3排除|
|323|S2 白名单试运营|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|仅取S2列，S3排除|
|324|S3 待审批参考|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|仅取S2列，S3排除|
|325|单笔交易|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|仅取S2列，S3排除|
|326|500|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|仅取S2列，S3排除|
|327|2,000|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|仅取S2列，S3排除|
|328|单用户每日交易|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|仅取S2列，S3排除|
|329|1,000|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|仅取S2列，S3排除|
|330|5,000|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|仅取S2列，S3排除|
|331|平台每日交易|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|仅取S2列，S3排除|
|332|5,000|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|仅取S2列，S3排除|
|333|30,000|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|仅取S2列，S3排除|
|334|平台未结算资金|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|仅取S2列，S3排除|
|335|10,000|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|仅取S2列，S3排除|
|336|50,000|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|仅取S2列，S3排除|
|337|单笔提现|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|仅取S2列，S3排除|
|338|500|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|仅取S2列，S3排除|
|339|2,000|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|仅取S2列，S3排除|
|340|单用户每日提现|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|仅取S2列，S3排除|
|341|1,000|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|仅取S2列，S3排除|
|342|5,000|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|仅取S2列，S3排除|
|343|21.4  放行与停止|待验|[s2-readiness.md](../docs/s2-readiness.md)|放行证据仍缺，S3另议|
|344|S1 前验收账号、邮件实收、发布流程、后台权限、|待验|[s2-readiness.md](../docs/s2-readiness.md)|放行证据仍缺，S3另议|
|345|S2 前完成真实托管、独立签名、合规、网络核验、|待验|[s2-readiness.md](../docs/s2-readiness.md)|放行证据仍缺，S3另议|
|346|S3 前确认无未解释账差和未解决重大安全事件，复|待验|[s2-readiness.md](../docs/s2-readiness.md)|放行证据仍缺，S3另议|
|347|独立控制注册、发布、匹配、订单、报价、两网收款、|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|分项暂停、UTC、并发和幂等须在目标环境复核|
|348|21.5  预发实现口径（正式启用前复核）|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|分项暂停、UTC、并发和幂等须在目标环境复核|
|349|按 UTC 自然日、整数微单位核算，临界值允许，|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|分项暂停、UTC、并发和幂等须在目标环境复核|
|350|S0 只做隔离验证。预发既有测试通道与正式阶段分|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|分项暂停、UTC、并发和幂等须在目标环境复核|
|352|22  S1 注册确认与首发验收|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|353|v0.39  ·  2026 年 12 月 31|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|354|本章及第 23 章界定当前生产范围。第 1～21|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|355|22.1  注册与协议|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|356|登录页、网站地图和页脚提供中英文用户协议与隐私政|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|357|S1 新用户通过邮箱完成身份验证后，分别勾选同意|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|358|服务端同时写入账号关联、两份文本版本及确认时间并|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|359|22.2  投诉与客服|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|360|游客可从页脚或网站地图进入 /support。投|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|361|22.3  监控与环境隔离|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|362|Apps Script 每 5 分钟从公网核对首|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|363|22.4  冻结范围与验收结论|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|364|八项按首发约定范围全部关闭，证据见第 23 章。|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|365|23  S1 生产发布与验收结论|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|366|超级管理员提出申请，独立复核人于 19 秒后批准|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|367|23.1  第 17 批八项验收|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|368|编号与项目|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|369|关闭依据与适用范围|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|370|关闭轮次|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|371|01  发布流程|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|372|隔离测试覆盖三类发布、重复提交、搜索、详情和撤销|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|373|58|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|374|02  后台权限|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|375|预发真实岗位越权被拒。测试账号停用后旧会话失效，|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|376|71|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|377|03  协议隐私|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|378|四个中英文页面逐段核对，版本和入口一致，随 S1|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|379|108|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|380|04  客服回复|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|381|同一客服会话确认独立受理回复，验证范围为该邮箱链|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|382|68|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|383|05  环境隔离|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|384|Worker、D1 分离。生产三项在用凭据来源已|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|385|114|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|386|06  告警恢复|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|387|两次自动心跳间隔 299.894 秒。备用检查模|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|388|111|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|389|07  资金关闭|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|390|隔离测试拒绝九类受限请求。生产公开后台、余额、担|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|391|58|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|392|08  费用预算|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|393|完成成本与共享额度评估。D1 按 UTC 日计，|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|394|58|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|395|23.2  正式文本与持续风险|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|396|用户协议 /terms  ·  s1-1.0-0|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|397|原个人令牌按决定保留，历史权限依然存在。GitH|基线|[s1.mjs](../production/s1.mjs)|S1条款、监控和第17批不抵扣S2|
|398|24  S2 资金功能准备与放行条件|待验|[s2-readiness.md](../docs/s2-readiness.md)|主体、地址、地区和法律审查未定|
|399|当前状态  /  未授权开放。下列工作以隔离测试|待验|[s2-readiness.md](../docs/s2-readiness.md)|主体、地址、地区和法律审查未定|
|400|24.1  放行前应交付的证据|待验|[s2-readiness.md](../docs/s2-readiness.md)|主体、地址、地区和法律审查未定|
|401|责任岗位|待验|[s2-readiness.md](../docs/s2-readiness.md)|主体、地址、地区和法律审查未定|
|402|验收材料与通过条件|待验|[s2-readiness.md](../docs/s2-readiness.md)|主体、地址、地区和法律审查未定|
|403|产品与合规|待验|[s2-readiness.md](../docs/s2-readiness.md)|主体、地址、地区和法律审查未定|
|404|明确责任主体、联系地址、服务地区、用户资格、争议|待验|[s2-readiness.md](../docs/s2-readiness.md)|主体、地址、地区和法律审查未定|
|405|托管与审核|模拟|[operations.js](../candidate/s2/operations.js)|缺三账户和独立设备实证|
|406|收款、出款、储备分离。优先三方分持、独立设备 2|模拟|[operations.js](../candidate/s2/operations.js)|缺三账户和独立设备实证|
|407|网络与账务|模拟|[s2-mock-chain.mjs](../scripts/s2-mock-chain.mjs)|缺真实测试网和独立对账|
|408|先评估 BEP20，TRC20 单独审批。核对合|模拟|[s2-mock-chain.mjs](../scripts/s2-mock-chain.mjs)|缺真实测试网和独立对账|
|409|研发与测试|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|缺正式集成回归|
|410|验证并发限额、幂等、跨日改价、冻结和核销。提现人|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|缺正式集成回归|
|411|运维与复核|模拟|[s2-recovery.test.js](../test/s2-recovery.test.js)|缺告警实收及同点恢复|
|412|完成每日独立对账、告警实收、D1 与附件联合恢复|模拟|[s2-recovery.test.js](../test/s2-recovery.test.js)|缺告警实收及同点恢复|
|413|24.2  小额白名单上限|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|与21.3逐值比对|
|414|单位 USDT，依第 21.3 节。S1 六项均|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|与21.3逐值比对|
|415|交易指标|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|与21.3逐值比对|
|416|上限|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|与21.3逐值比对|
|417|资金与提现指标|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|与21.3逐值比对|
|418|上限|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|与21.3逐值比对|
|419|单笔交易|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|与21.3逐值比对|
|420|500|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|与21.3逐值比对|
|421|平台未结算资金|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|与21.3逐值比对|
|422|10,000|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|与21.3逐值比对|
|423|单用户每日交易|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|与21.3逐值比对|
|424|1,000|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|与21.3逐值比对|
|425|单笔提现|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|与21.3逐值比对|
|426|500|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|与21.3逐值比对|
|427|平台每日交易|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|与21.3逐值比对|
|428|5,000|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|与21.3逐值比对|
|429|单用户每日提现|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|与21.3逐值比对|
|430|1,000|模拟|[launch-writes.test.js](../test/launch-writes.test.js)|与21.3逐值比对|
|431|24.3  决策和回退|待验|[s1-review.sql](../production/s1-review.sql)|原审批限S0及S1，须另行放行|
|432|S2 须单独立项，验证生产阶段保护、审批、回退和|待验|[s1-review.sql](../production/s1-review.sql)|原审批限S0及S1，须另行放行|
