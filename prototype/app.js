const app = document.querySelector('#app');
const money = n => Number(n).toLocaleString('en-US',{useGrouping:false,minimumFractionDigits:2,maximumFractionDigits:6});
const safe = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const demo = {
  market:[
    {id:'m1',name:'效率工具 · iOS 白包',type:'APP出售',platform:'App Store',price:500,term:'48 小时',seller:'北岸应用工作室',note:'支持 H5 链接更换、状态栏颜色调整与 AD 埋点。质保 14 天。',icon:'A'},
    {id:'m2',name:'Google Play APP代上架',type:'APP代上架',platform:'Google Play',price:360,term:'7 天',seller:'远山开发团队',note:'支持定制应用名称、Logo、简介和展示图。交付包含提交记录。',icon:'G'},
    {id:'m3',name:'企业开发者账号',type:'出售开发者账户',platform:'App Store',price:820,term:'72 小时',seller:'海盐数字',note:'交付内容及适用条件以双方确认的交易条款为准。',icon:'ID'},
    {id:'m4',name:'生活实用 · Android 功能包',type:'APP出售',platform:'Google Play',price:420,term:'72 小时',seller:'北岸应用工作室',note:'支持内部与外部跳转、AF 埋点。',icon:'P'},
    {id:'m5',name:'iOS 白包上架协作',type:'APP代上架',platform:'App Store',price:680,term:'10 天',seller:'海盐数字',note:'服务范围包括上架材料协作和交付凭证。',icon:'S'},
    {id:'m6',name:'带功能包账号',type:'出售开发者账户',platform:'Google Play',price:950,term:'96 小时',seller:'远山开发团队',note:'交付前确认账号类型、交付范围和验收凭证。',icon:'ID'}
  ],
  demand:[
    {id:'d1',name:'求购 iOS 工具类白包',type:'购买APP',platform:'App Store',low:300,high:500,term:'72 小时',seller:'需求方 · Lin',note:'支持更换 H5 链接与 AD 埋点，希望覆盖日韩及东南亚。',icon:'求'},
    {id:'d2',name:'求购企业开发者账号',type:'购买开发者账户',platform:'Google Play',low:500,high:900,term:'96 小时',seller:'需求方 · Mint',note:'企业注册类型，交付范围与期限由双方确认。',icon:'企'},
    {id:'d3',name:'求购生活工具功能包',type:'购买APP',platform:'Google Play',low:260,high:460,term:'48 小时',seller:'需求方 · Chen',note:'需要外部跳转能力，支持 AF 埋点。',icon:'求'}
  ],
  orders:[],
  cases:[{id:'C-082',order:'O-1204',title:'交付投诉',previous:'待验收',status:'待裁决',reason:'商家提交了交付说明，买家尚未收到约定材料。',contact:'Telegram · @buyer_demo',other:'Wechat · seller_demo',paid:549.50}],
  ledger:[{id:'X-041',type:'归属不明',chain:'TRC20',amount:549.50,note:'相同地址及金额对应旧订单与新订单。',status:'待核对'},{id:'X-042',type:'迟付',chain:'BEP20',amount:529.50,note:'链上入块时间超过付款截止。',status:'待核对'},{id:'X-043',type:'少付',chain:'TRC20',amount:359,note:'实收金额小于应付金额。',status:'待核对'},{id:'X-044',type:'多付',chain:'BEP20',amount:555,note:'实收金额大于应付金额。',status:'待核对'},{id:'X-045',type:'重复付款',chain:'TRC20',amount:549.50,note:'订单已有一条成功核销记录。',status:'待核对'}],
  transfers:[{id:'W-027',amount:20,chain:'TRC20',address:'原型收款地址',status:'广播结果待核查',note:'原交易状态未返回，继续预留 20.00 USDT。'}],
  users:[{id:'U-109',name:'Lin',role:'普通用户',status:'正常'},{id:'U-221',name:'北岸应用工作室',role:'商家',status:'正常'},{id:'U-338',name:'海盐数字',role:'商家',status:'冻结'}],
  words:['站外收款','保证过审'],
  links:[{name:'jsweb3.dev',url:'https://jsweb3.dev'}],
  contacts:{QQ:'80000000',微信:'JSwb3Demo',邮箱:'support@jswb3.example',Telegram:'@jswb3_support_demo',WhatsApp:'+00 000 0000'},
  audit:[{message:'保存客服配置',time:'2026-12-10T09:30:00+08:00',adminId:'A-001',adminName:'运营管理员'}],
  free:100
};
let state;
try { state = JSON.parse(localStorage.getItem('jswb3-prototype-v1')) || structuredClone(demo); } catch { state = structuredClone(demo); }
const previousListingTypes = {'上架应用':'APP出售','上架服务':'APP代上架','出售开发者账户':'出售开发者账户','求购应用':'购买APP','求购账号':'购买开发者账户','购买账户':'购买开发者账户'};
for (const entry of [...state.market, ...state.demand]) {
  entry.type = previousListingTypes[entry.type] || entry.type;
}
const DEMO_ADMIN_PASSWORD = 'Demo-Admin-10';
const DEMO_ADMIN_CODE = '654321';
let adminSession = '';
let adminReturn = '/admin';
try { adminSession = sessionStorage.getItem('jswb3-demo-admin') || ''; } catch {}
const currentAdmin = () => state.admins.find(admin => admin.id===adminSession && admin.status==='启用');
async function passwordDigest(password,salt){
 const bytes=new TextEncoder().encode(salt+'|'+password);
 const hash=await crypto.subtle.digest('SHA-256',bytes);
 return [...new Uint8Array(hash)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
}
let demoActorId='';
let loginReturn='/my';
let profileReturn='';
const emailCodes=new Set();
const oauthProviders=['Google','Apple ID','Telegram','GitHub','X'];
try { demoActorId=sessionStorage.getItem('jswb3-demo-actor')||demoActorId; } catch {}
const demoActor=()=>state.users.find(x=>x.id===demoActorId&&x.status==='正常');
let pendingDemo;
function signIn(account){
 if(account.pendingDraft){
  pendingDemo=account;route('/register/confirm');return;
 }
 demoActorId=account.id;
 sessionStorage.setItem('jswb3-demo-actor',demoActorId);
 save();
 const destination=loginReturn;loginReturn='/my';
 if(location.hash==='#'+destination)render();else route(destination);
}
const normalizedEmail=value=>String(value||'').trim().toLowerCase();
const nextUserId=()=> 'U'+String(Math.max(144,...state.users.map(x=>/^U\d{5,}$/.test(x.id)?Number(x.id.slice(1)):0))+1).padStart(5,'0');
const newest=items=>[...items].sort((a,b)=>(Date.parse(b.createdAt||b.time)||0)-(Date.parse(a.createdAt||a.time)||0)||String(b.id||'').localeCompare(String(a.id||'')));
const canCancelDemand=o=>o?.type==='需求订单'&&o.buyerId===demoActor()?.id&&!o.paidAt&&!o.paymentObservedAt&&['待报价','待商家确认价格','待付款'].includes(o.status);
function orderMail(order,uid,message){
 const email=userRecord(uid)?.email;
 if(email)audit('邮件通知（演示） · '+order.id+' · '+email+' · '+message,null);
}
const listingIsMine=item=>Boolean(demoActor()&&item.userId===demoActor().id);
const activeListing=item=>!item.hidden&&!item.cancelledAt&&!statusById(item);
const DEMO_TIME = '2026-12-10T09:30:00+08:00';
const permissionModules = ['系统参数','账号安全','订单改价','用户与商家','发布管理','交易订单','退款与仲裁','异常入账','入账记录','提现处理','敏感词','客服与链接','管理员管理','人工补单','操作记录'];
state.admins ??= [{id:'A-001',name:'运营管理员',email:'ops@example.test',roleId:'R-001',status:'启用'}];
state.roles ??= [{id:'R-001',name:'超级管理员',permissions:permissionModules},{id:'R-002',name:'客服',permissions:['退款与仲裁','异常入账','提现处理']}];
const rootRole=state.roles.find(x=>x.id==='R-001');
if(!state.params){
 state.params={marketRate:10,escrowRate:3,minimum:30,fee:2.5,marketMin:0.01,escrowMin:0.01,marketDiscount:'否',escrowDiscount:'否',withdraw:'是'};
 if(rootRole&&!rootRole.permissions.includes('系统参数'))rootRole.permissions.push('系统参数');
}
const cfg=state.params;
const percent=(n,rate)=>Math.round(n*100)*Math.round(rate*100)/1e6;
function systemParameters(){
 const number=(label,key,max='999999999.99',step='0.01',min='0')=>field(label,key,`required min="${min}" max="${max}" step="${step}" value="${cfg[key]}"`,'number');
 const toggle=(label,key)=>select(label,key,['是','否'],cfg[key]);
 return title('系统参数','新参数适用于新订单、邀请和提现申请。')+panel('',form('parameters',
 number('挂单担保费率（%）','marketRate',100)+number('独立担保费用（%）','escrowRate',100)+
 number('最低费用（独立担保，USDT）','minimum')+number('单笔提现手续费（USDT）','fee','999999999.999999','0.000001')+
 number('挂单交易发布最低金额（USDT）','marketMin',undefined,undefined,'0.01')+number('担保交易发布最低金额（USDT）','escrowMin',undefined,undefined,'0.01')+
 toggle('挂单交易结算商家金额是否扣除平台优惠','marketDiscount')+toggle('担保交易结算商家金额是否扣除平台优惠','escrowDiscount')+
 toggle('提现开关','withdraw'),'保存系统参数'));
}
if(rootRole?.permissions.includes('角色管理')){
 rootRole.name='超级管理员';
 rootRole.permissions=[...new Set([...rootRole.permissions.filter(x=>x!=='角色管理'),'人工补单'])];
}
state.deposits ??= [{id:'D-015',userId:'U-109',chain:'TRC20',amount:549.50,hash:'DEMO-TX-015',status:'已核销',createdAt:DEMO_TIME},{id:'D-016',userId:'U-221',chain:'BEP20',amount:395.50,hash:'DEMO-TX-016',status:'待核销',createdAt:DEMO_TIME}];
for (const [index,user] of state.users.entries()){
  user.email ??= ['lin@example.test','north@example.test','salt@example.test'][index] || '';
  user.registration ??= '注册';
  user.loginType ??= index===0?'授权登入':'邮箱注册登入';
  user.createdAt ??= DEMO_TIME;
}
for (const item of [...state.market,...state.demand]){
 item.userId ??= item.id.startsWith('d')?'U-109':item.seller==='海盐数字'?'U-338':'U-221';
 item.createdAt ??= DEMO_TIME;
 if(demo.market.some(x=>x.id===item.id)||demo.demand.some(x=>x.id===item.id)){
  item.contactChannel ??= item.id.startsWith('d')?'邮箱':'Telegram';
  item.contact ??= item.id.startsWith('d')?'lin@example.test':'@north_demo';
 }

}
for (const item of [...state.cases,...state.transfers,...state.ledger]){
 item.createdAt ??= DEMO_TIME;
}
const previousDefaultLink = state.links.find(item => item.name === 'jsweb3.com' && item.url === 'https://jsweb3.com');
if (previousDefaultLink) {
  Object.assign(previousDefaultLink, demo.links[0]);
  try { save(); } catch {}
}
const sample = (id,title,status,more={}) => ({id,title,status,buyerId:'U-109',sellerId:'U-221',createdAt:DEMO_TIME,listingAt:DEMO_TIME,paidAt:['仲裁中','待验收','履约中','已放款','已退款'].includes(status)?'2026-12-10T09:45:00+08:00':null,type:'商品订单',listingType:'APP出售',price:500,fee:50,side:'买家',discount:.5,chain:'TRC20',term:'48 小时',...more});
const samples = {
  'O-1208':sample('O-1208','求购生活工具功能包','待付款',{type:'需求订单',listingRef:'d3',listingType:'购买APP',price:350,fee:35}),
  'O-1201':sample('O-1201','效率工具 · iOS 白包','待付款',{listingRef:'m1'}),
  'O-1202':sample('O-1202','求购 iOS 工具类白包','待报价',{type:'需求订单',listingType:'购买APP',price:550.25,fee:55.025}),
  'O-1203':sample('O-1203','Google Play 上架担保','待对方确认',{type:'担保订单',listingType:'担保订单',buyerId:'U-109',sellerId:'U-221',initiatorId:'U-109',invitedId:'U-221',buyerEmail:'lin@example.test',sellerEmail:'north@example.test',price:500,fee:30,term:'7 天',terms:'交付上架信息、提交记录与验收材料。'}),
  'O-1204':sample('O-1204','效率工具 · iOS 白包','仲裁中'),
  'O-1205':sample('O-1205','iOS 白包上架协作','待验收',{listingType:'APP代上架',proof:'提交记录、交付清单与验收说明'}),
  'O-1206':sample('O-1206','效率工具 · iOS 白包','待链上确认'),
  'O-1207':sample('O-1207','Google Play APP代上架','履约中',{listingType:'APP代上架',price:360,fee:36,term:'7 天'})
};
function save(){localStorage.setItem('jswb3-prototype-v1',JSON.stringify(state));}
function route(path){location.hash = path;}
function flash(msg){
  const t=document.querySelector('#toast');
  t.textContent=translated(msg);t.style.display='block';
  clearTimeout(flash.timeout);flash.timeout=setTimeout(()=>t.style.display='none',2700);
}
function audit(message,actor=location.hash.startsWith('#/admin')?currentAdmin():null){
 state.audit.unshift({message,time:new Date().toISOString(),adminId:actor?.id||'',adminName:actor?.name||'系统'});
}
function link(path,label,cl=''){return `<a href="#${path}" class="${cl}">${label}</a>`;}
const btn=(label,action,cl='')=>`<button type="button" data-act="${safe(action)}" class="${cl}">${label}</button>`;
const pill=(x)=>`<span class="badge ${/待|异常|冻结|仲裁|预留/.test(x)?'warn':''}">${safe(x)}</span>`;
const languageButton = () => btn(language==='en'?'中文':'EN','language', 'subtle');
const brand = (path = '/', onDark = false) => link(
  path,
  `<span class="mark"><img src="logo-${onDark ? 'light' : 'dark'}.png" alt="" width="56" height="38"></span> JSwb3`,
  'brand'
);
const notice=()=>`<div class="notice"><strong>交易安全提示</strong><br>如果未经平台下单完成交易，私底下交易将失去所有售后保障和合法权益，所有风险由用户本身承担。</div>`;
const title=(heading,desc='',controls='')=>`<div class="pagehead"><div><h1>${heading}</h1>${desc?`<p class="muted">${desc}</p>`:''}</div>${controls}</div>`;
const panel=(heading,body)=>`<section class="panel">${heading?`<h2>${heading}</h2>`:''}${body}</section>`;
const rows=(kv)=>`<div class="rows">${kv.map(([k,v])=>`<div><span class="muted">${k}</span><b>${v}</b></div>`).join('')}</div>`;
const back=(path,label='返回')=>link(path,'← '+label,'back');
const options=(items,selected)=>items.map(x=>`<option ${x===selected?'selected':''}>${safe(x)}</option>`).join('');
const field=(label,name,attr='',type='text')=>`<label>${label}<input name="${name}" type="${type}" ${attr}></label>`;
const select=(label,name,values,sel)=>`<label>${label}<select name="${name}">${options(values,sel)}</select></label>`;
const warrantyFields = (days = 0) => select('质保','warranty',['无质保','有质保'],days?'有质保':'无质保')+
  `<div data-warranty-days ${days?'':'hidden'}>${field('质保天数','days',`min="1" step="1" ${days?`required value="${Number(days)}"`:'disabled'}`,'number')}</div>`;
const warrantyValue = (days = 0) => days ? `${Number(days)} 天` : '无质保';
const area=(label,name,attr='')=>`<label class="full">${label}<textarea name="${name}" ${attr}></textarea></label>`;
const checks=(values,name)=>`<div class="checks">${values.map(x=>`<label class="checkrow"><input type="checkbox" name="${name}" value="${safe(x)}"><span>${safe(x)}</span></label>`).join('')}</div>`;
const form=(action,body,label,id='')=>`<form class="stack" data-form="${action}" data-id="${id}"><div class="fields">${body}</div><div class="actions"><button class="primary">${label}</button></div></form>`;
const mainNav=[['/','首页'],['/market','APP应用市场'],['/demand','需求大厅'],['/escrow','担保交易'],['/my','我的']];
const adminNav=[['/admin','工作台'],['/admin/users','用户与商家'],['/admin/listings','发布管理'],['/admin/orders','交易订单'],['/admin/cases','退款与仲裁'],['/admin/ledger','异常入账'],['/admin/deposits','入账记录'],['/admin/transfers','资金与提现'],['/admin/risk','敏感词'],['/admin/parameters','系统参数'],['/admin/settings','客服与链接'],['/admin/admins','管理员管理'],['/admin/roles','角色管理'],['/admin/audit','操作记录']];
function nav(items,path){return items.map(([p,n])=>link(p,n,p===path || (p!=='/'&&p!=='/admin'&&path.startsWith(p+'/'))?'active':'')).join('');}
function accountNav(path){
 const active=path==='/my'||myNav.some(([url])=>path===url||path.startsWith(url+'/'))||path.startsWith('/order/');
 if(!demoActor())return link('/my','我的 <span aria-hidden="true">▾</span>',active?'active':'');
 return `<button type="button" class="account-toggle ${active?'active':''}" popovertarget="account-menu">我的 <span aria-hidden="true">▾</span></button>
 <div id="account-menu" class="account-menu" popover aria-label="我的">${nav(myNav,path)}</div>`;
}
function positionAccountMenu(){
 const toggle=app.querySelector('.account-toggle');
 const menu=app.querySelector('#account-menu');
 if(!menu?.matches(':popover-open'))return;
 const bounds=toggle.getBoundingClientRect();
 const left=Math.max(8,Math.min(bounds.right-menu.offsetWidth,innerWidth-menu.offsetWidth-8));
 menu.style.left=left+'px';
 menu.style.top=(bounds.bottom+6)+'px';
}
function operatorDemo(){
 const a=currentAdmin();
 if(!a)return '';
 const role=state.roles.find(item=>item.id===a.roleId);
 return '<section class="operator-demo"><strong>'+safe(a.name)+' · '+safe(a.id)+'</strong> <span>'+safe(role?.name||'—')+'</span><details><summary>当前账号权限</summary>'+ (role?.permissions||[]).map(safe).join(' · ')+'</details></section>';
}
function shell(path,body){
  if(path.startsWith('/admin'))return `<div class="wrap admin"><aside class="rail">${brand('/admin', true)}<span class="eyebrow">管理后台</span>${currentAdmin()?nav(adminNav.filter(([,name])=>roleAccess(name)),path):''}</aside><main class="adminmain"><div class="adminbar"><div>${brand('/admin')} <small>管理后台 · 演示</small></div>${operatorDemo()}<div class="actions">${currentAdmin()?btn('退出后台','admin-logout'):''}${languageButton()}${link('/','返回前台','btn')}</div></div><nav class="adminnav" aria-label="后台导航">${currentAdmin()?nav(adminNav.filter(([,name])=>roleAccess(name)),path):''}</nav>${body}</main></div>`;
  return `<header class="top"><div class="top-inner">${brand()}<nav class="nav" aria-label="前台导航">${nav(mainNav.slice(0,-1),path)}${accountNav(path)}</nav><div class="actions">${languageButton()}${demoActor()?'':link('/login','登录','btn subtle')}${link('/publish','发布','btn primary')}</div></div></header><main class="wrap">${body}</main><footer class="foot"><div class="top-inner"><nav class="nav">${link('/sitemap','网站地图')}${link('/support','投诉与客服')}${draftLinks()}${link('/admin','管理后台')}<a href="launch.html">S1 / S2</a></nav><div class="nav">${state.links.filter(x=>/^https?:\/\//i.test(x.url)).map(x=>`<a href="${safe(x.url)}" target="_blank" rel="noopener">${safe(x.name)} ↗</a>`).join('')}</div><small>交互原型 · 请勿转账</small></div></footer>`;
}
const statusById = item => getOrders().find(o=>o.source===item.id && o.status!=='已关闭');
function getOrders(){return [...state.orders,...Object.values(samples).filter(x=>!state.orders.some(y=>y.id===x.id))];}
const getOrder=id=>getOrders().find(x=>x.id===id);
const getItem=(id)=>[...state.market,...state.demand].find(x=>x.id===id);
function itemCard(x, demand=false){
  return `<article class="card"><div class="tile"><div class="tile-icon ${x.icon==='ID'?'gold':x.platform==='Google Play'?'blue':''}">${safe(x.icon)}</div><div><strong>${safe(x.name)}</strong><br><small>${safe(x.seller)}</small></div></div><p class="tags">${pill(x.type)} ${pill(x.platform)}</p><div class="between divider"><div><span class="deal">${demand?safe(x.low)+'–'+safe(x.high):safe(x.price)}</span> <small>USDT</small></div>${link((demand?'/demand/':'/market/')+x.id,'查看详情 →','btn')}</div></article>`;
}
function home(){
 const featured=[state.market.find(x=>x.type==='APP出售'&&activeListing(x)),state.market.find(x=>x.type==='APP代上架'&&activeListing(x)),state.market.find(x=>x.type==='出售开发者账户'&&activeListing(x))].filter(Boolean);
 return `<section class="hero"><div><div class="eyebrow">APP STORE / GOOGLE PLAY</div><h1>AppStore&amp;Google play<wbr>应用上架需求发布<wbr>与交易担保平台</h1><p>发布上架需求，求购苹果&amp;谷歌应用商店APP/开发者账户，在这里一应俱全</p><div class="actions">${link('/market','浏览商品 →','btn lime')}${link('/demand','查看需求','btn')}</div></div><div class="hero-art"><div class="art-card"><div class="between"><b>担保订单</b><span style="border:0;padding:0">↗</span></div><strong>529.50 <small>USDT</small></strong><span>拒绝欺骗，让每一笔交易都有保障</span></div></div></section>
 <section class="section"><div class="between"><h2>APP应用市场</h2>${link('/market','查看全部 →','btn subtle')}</div><div class="grid">${featured.map(x=>itemCard(x)).join('')}</div></section>
 <section class="section"><div class="between"><h2>最新求购需求</h2>${link('/demand','进入需求大厅 →','btn subtle')}</div><div class="grid">${state.demand.filter(x=>activeListing(x)).slice(0,3).map(x=>itemCard(x,true)).join('')}</div></section>`;
}
function listing(demand){
 const path=demand?'/demand':'/market';
 const list=(demand?state.demand:state.market).filter(x=>activeListing(x));
 return title(demand?'需求大厅':'APP应用市场',demand?'浏览需求与参考预算，拍下后与买家确认成交价。':'浏览应用、APP代上架与开发者资源。',link(demand?'/publish/demand-app':'/publish/app',demand?'+ 发布需求':'+ 发布商品','btn primary'))+
 `<div class="search"><input aria-label="搜索标题" id="list-search" placeholder="搜索标题或分类" type="search"><select aria-label="筛选平台" id="list-platform">${options(['全部平台','App Store','Google Play','其他'])}</select><select aria-label="筛选类型" id="list-type">${options(demand?['全部类型','购买APP','购买开发者账户']:['全部类型','APP出售','APP代上架','出售开发者账户'])}</select></div><div id="list-output" class="grid"></div>`;
}
function hydrateList(demand){
 const target=document.querySelector('#list-output');
 const draw=()=>{
   const query=document.querySelector('#list-search').value.trim().toLowerCase();
   const platform=document.querySelector('#list-platform').value;
   const type=document.querySelector('#list-type').value;
   const found=(demand?state.demand:state.market).filter(x=>activeListing(x)&&(x.name+x.type).toLowerCase().includes(query)&&(platform==='全部平台'||x.platform===platform)&&(type==='全部类型'||x.type===type));
   target.innerHTML=found.length?found.map(x=>itemCard(x,demand)).join(''):'<div class="panel empty">没有匹配的挂单</div>';
   localize(target);
 };
 document.querySelector('.search').addEventListener('input',draw);draw();
}
function iconContactPanel(item){
 const channel=item.contactChannel||item.fields?.contactChannel;
 const value=item.contact||item.fields?.contact;
 const contact=value?contactLine(channel||'其他',value):'<p class="muted">该旧挂单未填写联系方式。</p>';
 return panel('交易对方联系方式',contact)+`<section class="panel support-panel"><div class="actions"><span class="badge">官方客服</span><h2>平台客服联系方式</h2></div>${supportLinks()}</section>`;
}
function detail(x){
 if(!x)return title('未找到挂单');
 const d=x.id.startsWith('d'), locked=statusById(x);
 const mine=listingIsMine(x);
 const status=x.cancelledAt?'已取消':locked?'已锁定':x.hidden?'已下架':'可交易';
 const action=locked?link('/order/'+locked.id,'查看订单','btn'):!activeListing(x)?''
   :mine?btn('取消未匹配挂单','listing-cancel|'+x.id)
   :(demoActor()?'<label>联系方式类型<select name="matchType"><option value="">请选择</option>'+options(['Telegram','WhatsApp','Wechat','QQ'])+'</select></label>'+field('联系方式（必填）','matchContact','disabled required maxlength="120"'):'')+btn(d?'商家拍下需求':'买家拍下商品','buy|'+x.id,'primary');
 return back(d?'/demand':'/market',d?'需求大厅':'APP应用市场')+title(safe(x.name),safe(x.seller),orderBadge(status))+
 `<div class="split"><div class="stack">${notice()}${panel('交易内容',`<p>${safe(x.note)}</p>`+rows([['平台',safe(x.platform)],['类型',safe(x.type)],['交付周期',safe(x.term)],['质保',warrantyValue(x.warrantyDays)],['担保费','成交价的 '+cfg.marketRate+'%'],['担保费承担方',safe(x.side||'买家')]])+listingSpecs(x))}${iconContactPanel(x)}</div>
 ${panel(d?'参考预算':'商品售价',`<div class="amount">${d?safe(x.low)+'–'+safe(x.high):money(x.price)}</div><p class="muted">USDT</p><p>${d?'预算供参考，最终金额由双方协商。':'拍下后锁定商品，并生成 45 分钟付款窗口。'}</p>${action}`)}</div>`;
}
const platform=['App Store','Google Play'];
const allPlatforms=[...platform,'其他'];
const trackingChoices=['不支持','AD','AF','AD&AF'];
const accountTypes=['新开发者账户','老开发者账户','带白包账号','带功能包账号'];
const escrowTypes=['APP交易','APP代上架','开发者账户交易'];
const classes=['金融','游戏','财务','工具','社交','娱乐','购物/电商','效率办公','健康医疗','教育','生活实用','摄影与录像','新闻资讯','出行导航','其他'];
const features=['任意更换 H5 链接','AB面开关','状态栏颜色调整','内外部跳转','内部跳转','外部跳转','热更新'];
const regionMap={"CN":["中国","China"],"HK":["中国香港特别行政区","Hong Kong SAR China"],"TW":["台湾","Taiwan"],"JP":["日本","Japan"],"KR":["韩国","South Korea"],"SG":["新加坡","Singapore"],"MY":["马来西亚","Malaysia"],"US":["美国","United States"],"GB":["英国","United Kingdom"],"DE":["德国","Germany"],"FR":["法国","France"],"AC":["阿森松岛","Ascension Island"],"AD":["安道尔","Andorra"],"AE":["阿拉伯联合酋长国","United Arab Emirates"],"AF":["阿富汗","Afghanistan"],"AG":["安提瓜和巴布达","Antigua & Barbuda"],"AI":["安圭拉","Anguilla"],"AL":["阿尔巴尼亚","Albania"],"AM":["亚美尼亚","Armenia"],"AN":["库拉索","Curaçao"],"AO":["安哥拉","Angola"],"AQ":["南极洲","Antarctica"],"AR":["阿根廷","Argentina"],"AS":["美属萨摩亚","American Samoa"],"AT":["奥地利","Austria"],"AU":["澳大利亚","Australia"],"AW":["阿鲁巴","Aruba"],"AX":["奥兰群岛","Åland Islands"],"AZ":["阿塞拜疆","Azerbaijan"],"BA":["波斯尼亚和黑塞哥维那","Bosnia & Herzegovina"],"BB":["巴巴多斯","Barbados"],"BD":["孟加拉国","Bangladesh"],"BE":["比利时","Belgium"],"BF":["布基纳法索","Burkina Faso"],"BG":["保加利亚","Bulgaria"],"BH":["巴林","Bahrain"],"BI":["布隆迪","Burundi"],"BJ":["贝宁","Benin"],"BL":["圣巴泰勒米","St. Barthélemy"],"BM":["百慕大","Bermuda"],"BN":["文莱","Brunei"],"BO":["玻利维亚","Bolivia"],"BQ":["荷属加勒比区","Caribbean Netherlands"],"BR":["巴西","Brazil"],"BS":["巴哈马","Bahamas"],"BT":["不丹","Bhutan"],"BU":["缅甸","Myanmar (Burma)"],"BV":["布韦岛","Bouvet Island"],"BW":["博茨瓦纳","Botswana"],"BY":["白俄罗斯","Belarus"],"BZ":["伯利兹","Belize"],"CA":["加拿大","Canada"],"CC":["科科斯（基林）群岛","Cocos (Keeling) Islands"],"CD":["刚果（金）","Congo - Kinshasa"],"CF":["中非共和国","Central African Republic"],"CG":["刚果（布）","Congo - Brazzaville"],"CH":["瑞士","Switzerland"],"CI":["科特迪瓦","Côte d’Ivoire"],"CK":["库克群岛","Cook Islands"],"CL":["智利","Chile"],"CM":["喀麦隆","Cameroon"],"CO":["哥伦比亚","Colombia"],"CP":["克利珀顿岛","Clipperton Island"],"CQ":["萨克岛","Sark"],"CR":["哥斯达黎加","Costa Rica"],"CS":["塞尔维亚","Serbia"],"CU":["古巴","Cuba"],"CV":["佛得角","Cape Verde"],"CX":["圣诞岛","Christmas Island"],"CY":["塞浦路斯","Cyprus"],"CZ":["捷克","Czechia"],"DG":["迪戈加西亚岛","Diego Garcia"],"DJ":["吉布提","Djibouti"],"DK":["丹麦","Denmark"],"DM":["多米尼克","Dominica"],"DO":["多米尼加共和国","Dominican Republic"],"DZ":["阿尔及利亚","Algeria"],"EA":["休达及梅利利亚","Ceuta & Melilla"],"EC":["厄瓜多尔","Ecuador"],"EE":["爱沙尼亚","Estonia"],"EG":["埃及","Egypt"],"EH":["西撒哈拉","Western Sahara"],"ER":["厄立特里亚","Eritrea"],"ES":["西班牙","Spain"],"ET":["埃塞俄比亚","Ethiopia"],"EU":["欧盟","European Union"],"EZ":["欧元区","Eurozone"],"FI":["芬兰","Finland"],"FJ":["斐济","Fiji"],"FK":["福克兰群岛","Falkland Islands"],"FM":["密克罗尼西亚","Micronesia"],"FO":["法罗群岛","Faroe Islands"],"GA":["加蓬","Gabon"],"GD":["格林纳达","Grenada"],"GE":["格鲁吉亚","Georgia"],"GF":["法属圭亚那","French Guiana"],"GG":["根西岛","Guernsey"],"GH":["加纳","Ghana"],"GI":["直布罗陀","Gibraltar"],"GL":["格陵兰","Greenland"],"GM":["冈比亚","Gambia"],"GN":["几内亚","Guinea"],"GP":["瓜德罗普","Guadeloupe"],"GQ":["赤道几内亚","Equatorial Guinea"],"GR":["希腊","Greece"],"GS":["南乔治亚和南桑威奇群岛","South Georgia & South Sandwich Islands"],"GT":["危地马拉","Guatemala"],"GU":["关岛","Guam"],"GW":["几内亚比绍","Guinea-Bissau"],"GY":["圭亚那","Guyana"],"HM":["赫德岛和麦克唐纳群岛","Heard & McDonald Islands"],"HN":["洪都拉斯","Honduras"],"HR":["克罗地亚","Croatia"],"HT":["海地","Haiti"],"HU":["匈牙利","Hungary"],"IC":["加纳利群岛","Canary Islands"],"ID":["印度尼西亚","Indonesia"],"IE":["爱尔兰","Ireland"],"IL":["以色列","Israel"],"IM":["马恩岛","Isle of Man"],"IN":["印度","India"],"IO":["英属印度洋领地","British Indian Ocean Territory"],"IQ":["伊拉克","Iraq"],"IR":["伊朗","Iran"],"IS":["冰岛","Iceland"],"IT":["意大利","Italy"],"JE":["泽西岛","Jersey"],"JM":["牙买加","Jamaica"],"JO":["约旦","Jordan"],"KE":["肯尼亚","Kenya"],"KG":["吉尔吉斯斯坦","Kyrgyzstan"],"KH":["柬埔寨","Cambodia"],"KI":["基里巴斯","Kiribati"],"KM":["科摩罗","Comoros"],"KN":["圣基茨和尼维斯","St. Kitts & Nevis"],"KP":["朝鲜","North Korea"],"KW":["科威特","Kuwait"],"KY":["开曼群岛","Cayman Islands"],"KZ":["哈萨克斯坦","Kazakhstan"],"LA":["老挝","Laos"],"LB":["黎巴嫩","Lebanon"],"LC":["圣卢西亚","St. Lucia"],"LI":["列支敦士登","Liechtenstein"],"LK":["斯里兰卡","Sri Lanka"],"LR":["利比里亚","Liberia"],"LS":["莱索托","Lesotho"],"LT":["立陶宛","Lithuania"],"LU":["卢森堡","Luxembourg"],"LV":["拉脱维亚","Latvia"],"LY":["利比亚","Libya"],"MA":["摩洛哥","Morocco"],"MC":["摩纳哥","Monaco"],"MD":["摩尔多瓦","Moldova"],"ME":["黑山","Montenegro"],"MF":["法属圣马丁","St. Martin"],"MG":["马达加斯加","Madagascar"],"MH":["马绍尔群岛","Marshall Islands"],"MK":["北马其顿","North Macedonia"],"ML":["马里","Mali"],"MN":["蒙古","Mongolia"],"MO":["中国澳门特别行政区","Macao SAR China"],"MP":["北马里亚纳群岛","Northern Mariana Islands"],"MQ":["马提尼克","Martinique"],"MR":["毛里塔尼亚","Mauritania"],"MS":["蒙特塞拉特","Montserrat"],"MT":["马耳他","Malta"],"MU":["毛里求斯","Mauritius"],"MV":["马尔代夫","Maldives"],"MW":["马拉维","Malawi"],"MX":["墨西哥","Mexico"],"MZ":["莫桑比克","Mozambique"],"NA":["纳米比亚","Namibia"],"NC":["新喀里多尼亚","New Caledonia"],"NE":["尼日尔","Niger"],"NF":["诺福克岛","Norfolk Island"],"NG":["尼日利亚","Nigeria"],"NH":["瓦努阿图","Vanuatu"]};
const countryCode=new Map(Object.entries(regionMap).map(([code,[name,en]])=>{
 regionEnglish.set(name,en);return [name,code];
}));
const regions=()=>Array.from(countryCode.keys());
const countries=()=>`<div class="full"><div class="between"><strong>上架地区（至少选择一个）</strong><small data-region-count aria-live="polite">已选择 0 个地区</small></div><label>搜索国家或地区<input type="search" data-country-filter placeholder="中文、英文或地区代码"></label><small data-matches role="status"></small><div class="actions" style="margin:6px 0">${btn('全选','regions|all')}${btn('反选','regions|invert')}${btn('清空','regions|none')}</div>${checks(regions(),'regions')}</div>`;
const publishTypes=[['app','APP出售'],['service','APP代上架'],['account','出售开发者账户'],['demand-app','购买APP'],['demand-account','购买开发者账户']];
const myNav=[['/my/profile','个人中心'],['/publish/mine','我的发布'],['/orders','我的订单'],['/wallet','资金中心']];
function myHub(){
 return activityHub();
}
function linkExistingDemo(account){
 if(!account||account.email||!['Apple ID','GitHub','Telegram','X'].includes(account.demoProvider))return '';
 return panel('关联已有账户','<p>'+safe(account.demoProvider)+' · '+(language==='en'?'Use the linking code in this same session. Keep your UID, orders and balance. Sessions on the empty account will close. Demo only.':'请在同一登录会话中输入关联验证码。保留原 UID、订单和余额，空账户的所有会话将退出。仅演示，不会发送邮件。')+'</p>'+
 form('profile-link',field('原账户邮箱','email','required','email')+codeInput()+
 '<div class="full">'+btn('获取演示验证码','otp')+'</div><label class="full"><input type="checkbox" required name="confirm">'+(language==='en'?'Allow this sign-in method':'允许当前登录方式访问原账户')+'</label>','验证并关联已有账户'));
}
function profile(){
 const account=demoActor();
 return back('/my','我的')+title('个人中心','',btn('退出登录','logout','subtle'))+activityCards()+linkExistingDemo(account)+`<div class="grid profile-grid">${panel('设置用户名',form('profile-name',field('用户名','name',`required maxlength="40" value="${safe(account.name)}"`),'保存用户名'))}${panel(account.passwordHash?'修改密码':'设置密码',form('profile-password',(account.passwordHash?field('当前密码','current','required autocomplete="current-password"','password'):'')+field('新密码','password','required minlength="8" autocomplete="new-password"','password')+field('确认新密码','repeat','required minlength="8" autocomplete="new-password"','password'),'保存密码'))}${panel('绑定邮箱号',account.email?`<p>${safe(account.email)} · 已验证</p>`:form('profile-email',field('邮箱','email','required','email')+codeInput()+`<div class="full">${btn('获取演示验证码','otp')}</div>`,'验证并绑定')+(profileReturn?`<p class="notice">绑定邮箱后即可发布。</p>`:''))}</div>`;
}
const publicationStatus=item=>item.cancelledAt?'已取消':statusById(item)?'已锁定':item.hidden?'已下架':'可交易';
function listingResults(query='',status='全部状态'){
 const listings=[...state.market,...state.demand].filter(item=>listingIsMine(item)&&[item.id,item.name].some(value=>value.toLowerCase().includes(query.trim().toLowerCase()))&&(status==='全部状态'||publicationStatus(item)===status));
 return listings.map(item=>work(item.id,item.name,item.type,publicationStatus(item),(item.id.startsWith('d')?'/demand/':'/market/')+item.id)).join('')||'<p class="muted">暂无匹配发布。</p>';
}
function myListings(){
 return back('/my','我的')+title('我的发布','仅可取消尚未匹配的挂单。',link('/publish','返回发布中心','btn'))+
 panel('',`<div class="search"><input id="publication-search" type="search" aria-label="搜索订单编号或标题" placeholder="搜索订单编号或标题"><select id="publication-status" aria-label="状态筛查">${options(['全部状态','可交易','已锁定','已下架','已取消'])}</select></div><div id="publication-results">${listingResults()}</div>`);
}
function roleNotice(kind){
 const options={
  app:['我是商家','如果你是买家，请发布购买APP申请。','demand-app','购买APP发布'],
  service:['我是商家','如果你是买家，请发布购买APP申请。','demand-app','购买APP发布'],
  account:['我是商家','如果你是买家，请发布购买开发者账户申请。','demand-account','购买开发者账户发布'],
  'demand-app':['我是买家','如果你是商家，请发布APP出售申请。','app','APP出售发布'],
  'demand-account':['我是买家','如果你是商家，请发布出售开发者账户申请。','account','出售开发者账户发布']
 };
 const [role,hint,path,label]=options[kind];
 return `<div class="notice full"><div class="actions"><span class="badge">${role}</span><span>${hint}</span>${link('/publish/'+path,label,'btn')}</div></div>`;
}
function publish(kind){
 if(!kind)return title('发布中心','选择发布类型或发起担保交易。',link('/publish/mine','我的发布','btn'))+`<div class="grid">${publishTypes.map(([p,n])=>link('/publish/'+p,`<h3>${n}</h3><p class="muted">填写发布信息 →</p>`,'card')).join('')}${link('/escrow/new','<h3>担保交易</h3><p class="muted">发起担保交易 →</p>','card')}</div>`;
 if(kind==='mine')return myListings();
 const name=kind==='demand-account'?'购买开发者账户':publishTypes.find(x=>x[0]===kind)?.[1];
 if(!name)return publish('');
 const demand=kind.startsWith('demand'), pkg=kind==='app'||kind==='demand-app';
 let f=roleNotice(kind)+field('标题（最多 80 字）','name','required maxlength="80"')+select('平台','platform',kind==='demand-app'?platform:allPlatforms);
 if(pkg) f+=select('包类型','package',['白包','功能包','现包'])+select('应用分类','category',classes)+countries()+`<div class="full"><div class="between"><strong>功能要求</strong><small data-feature-count aria-live="polite">已选择 0 项功能</small></div>${checks(features,'features')}</div>`+select('埋点','tracking',trackingChoices);
 if(kind==='service') f+=select('上架方式','package',['马甲包','白包','功能包','AB 包'])+countries()+`<div class="full"><div class="between"><strong>定制功能</strong><small data-feature-count aria-live="polite">已选择 0 项功能</small></div><p class="muted">定制功能可不选。任意更换 H5 链接与原生包上架最多选一项。</p>${checks(['Logo','APP 名称','应用类型','应用简介','应用展示图',features[0],'原生包上架',...features.slice(1)],'features')}</div>`+select('埋点','tracking',trackingChoices);
 if(kind.includes('account')) f+=select('账户类型','account',accountTypes)+(demand?select('注册类型','entity',['企业','个人']):'');
 f+='<div class="full"><h2>交付与担保 <button type="button" class="help" aria-expanded="false" aria-controls="rules" aria-label="担保交易说明">!</button></h2><div class="notice" id="rules" hidden>'+escrowRules()+'</div></div>'+warrantyFields();
 f+=(demand?field('最低预算（整数 USDT）','low','required min="1" step="1"','number')+field('最高预算（整数 USDT）','high','required min="1" step="1"','number'):field('价格（USDT）','price','required min="1" step="'+(kind==='app'?'1':'0.01')+'"','number'));
 f+=field(['app','service'].includes(kind)?'交付周期（天）':'交付周期（小时）','term','required min="1" step="1"','number')+select('担保费承担方','side',['买家','商家'])+area('交付或需求说明','note','required maxlength="600"');
 f+=select('联系方式渠道','contactChannel',[...contactChannels,'其他'])+field('联系方式','contact','required maxlength="120"')+`<p class="muted full">交易对方仅凭此联系方式与你咨询沟通，请认真填写。</p>`;
 return back('/publish','发布中心')+title(name+'发布','填写交易信息，提交前核对担保费承担方。')+panel('',form('publish',f,'提交发布',kind));
}
const codeInput=()=>field('邮箱验证码','code','inputmode="numeric" maxlength="6" pattern="[0-9]{6}" required placeholder="演示验证码 123456"');
function draftLinks(){
 return link('/terms',language==='en'?'Terms of Use':'用户协议')+' · '+link('/privacy',language==='en'?'Privacy Notice':'隐私政策');
}
function draftPage(key){
 const en=language==='en',draft=window.s1Drafts[key];
 return title(key==='privacy'?(en?'Privacy Notice':'隐私政策'):(en?'Terms of Use':'用户协议'),draft.version)+
  panel(en?'Staging draft 0.6 · Not in effect':'预发审核稿 0.6 · 尚未生效',draft.rows.map(([tag,zh,english])=>'<'+tag+'>'+safe(en?english:zh)+'</'+tag+'>').join(''))+
  link(pendingDemo?'/register/confirm':'/login',en?'Back':'返回','btn');
}
function draftConfirmation(){
 const en=language==='en';
 return title(en?'Confirm registration':'确认注册',en?'Staging draft 0.6 · Test only':'预发审核稿 0.6 · 仅供测试')+panel('',draftLinks()+
  form('draft-confirm','<label class="full"><input type="checkbox" required name="terms">'+(en?'I agree to the Terms of Use':'我同意用户协议')+'</label><label class="full"><input type="checkbox" required name="privacy">'+(en?'I have read the Privacy Notice':'我已阅读隐私政策')+'</label>',en?'Confirm and register':'确认并完成注册'));
}
function authPage(){
 const inputs=field('邮箱','email','required','email')+`<div class="actions full" role="group" aria-label="邮箱验证">${btn('邮箱验证码','login-mode|code','primary')}${btn('密码','login-mode|password')}</div><div class="stack full" data-credential="code">${codeInput()}<div>${btn('获取演示验证码','otp')}</div></div><div class="full" data-credential="password" hidden>${field('密码','password','disabled autocomplete="current-password"','password')}</div>`;
 return `<div class="center">${title('邮箱登录 / 注册','Apple ID 共享的已验证邮箱、Gmail 或同域 Google Workspace 邮箱可登录已有账户。隐藏邮箱不会匹配真实地址。')}${panel('',form('login',inputs,'继续')+`<div class="divider"><div class="actions">${oauthProviders.map(x=>btn(x,'oauth|'+x)).join('')}</div><small>第三方授权为演示操作。</small></div>`)}</div>`;
}
const invalidEscrowEmail='您输入的买家/商家邮箱不存在，请输入正确的邮箱。';
function escrowPerson(email=''){
 const normalized=String(email).trim().toLowerCase();
 return normalized?state.users.find(x=>x.email?.trim().toLowerCase()===normalized&&x.registration==='注册'&&x.status==='正常'):undefined;
}
function escrowParties(order){
 const buyerId=order.buyerId||escrowPerson(order.buyerEmail)?.id;
 const sellerId=order.sellerId||escrowPerson(order.sellerEmail)?.id;
 const initiatorId=order.initiatorId||buyerId;
 const invitedId=order.invitedId||(initiatorId===buyerId?sellerId:buyerId);
 return {buyerId,sellerId,initiatorId,invitedId};
}
function escrowIsParticipant(order){
 const p=escrowParties(order), actor=demoActor()?.id;
 return !!actor&&(actor===p.buyerId||actor===p.sellerId);
}
function scenarioActor(){
 if(!demoActor())return '';
 const accounts=state.users.filter(x=>x.registration==='注册'&&x.status==='正常'&&x.email);
 return panel('原型演示账号',`<label class="formfield">当前登录账号<select data-actor-select>${accounts.map(x=>`<option value="${safe(x.id)}" ${x.id===demoActor()?.id?'selected':''}>${safe(x.name)} · ${safe(x.email)}</option>`).join('')}</select></label><p class="muted divider">切换演示账号可体验另一方的操作。</p>`);
}
function escrow(){
 return title('担保交易','双方确认条款后付款，凭证验收后放款。',link('/escrow/new','+ 发起担保','btn primary'))+
 `<div class="split">${panel('我的担保订单与邀请',tradePages(getOrders().filter(x=>x.type==='担保订单'&&escrowIsParticipant(x)),invitationCard))}<div class="stack">${scenarioActor()}${panel('费用规则',rows([['担保费率',cfg.escrowRate+'%'],['最低担保费',cfg.minimum+' USDT'],['担保交易发布最低金额',cfg.escrowMin+' USDT'],['邀请确认','60 分钟'],['付款时限','45 分钟']]))}</div></div>`;
}
function escrowEmailField(label,name,value=''){
 return `<label>${label}<input name="${name}" type="email" required value="${safe(value)}" data-escrow-email><small data-email-feedback aria-live="polite"></small></label>`;
}
function escrowNew(){
 return back('/escrow','担保交易')+title('发起担保交易','对方须在 60 分钟内确认同一份条款。')+`<div class="stack">${scenarioActor()}${panel('',form('escrow',
  select('确认发起角色','initiatorRole',['我是买家','我是商家'])+select('服务类型','service',escrowTypes)+select('平台','platform',allPlatforms)+
  `<label>担保本金（USDT）<input name="price" type="number" required min="0.01" step="0.01"><small class="escrow-floor">${language==='en'?'Minimum escrow principal':'担保交易发布最低金额'} ${safe(cfg.escrowMin)} USDT</small></label>`+select('费用承担方','side',['买家','商家'])+
  escrowEmailField('买家邮箱号','buyerEmail',demoActor()?.email)+escrowEmailField('商家邮箱号','sellerEmail')+
  field('买家联系方式','buyer','required')+field('商家联系方式','seller','required')+field('交付期限','term','required placeholder="例如 7 天"')+
  warrantyFields()+area('担保条款','terms','required')+notice(),'发送担保邀请'))}</div>`;
}
function checkEscrowEmail(input){
 input.removeAttribute("aria-invalid");
 const value=input.value.trim();
 const user=escrowPerson(value);
 const message=value?(user?'已找到平台账号':invalidEscrowEmail):'';
 input.setCustomValidity(value&&!user?translated(invalidEscrowEmail):'');
 const status=input.parentElement.querySelector('[data-email-feedback]');
 status.textContent=translated(message);
 status.classList.toggle('invalid-feedback',!!value&&!user);
 return user;
}
function orderContact(order){
 if(order.matcherContact&&getItem(order.source)?.userId===demoActor()?.id){
  const other=order.buyerId===demoActor().id?order.sellerId:order.buyerId;
  return {email:userRecord(other)?.email,value:order.matcherContact};
 }
 if(order.counterparty)return order.counterparty;
 if(order.type==='担保订单'){
  const p=escrowParties(order);
  const isSeller=demoActor()?.id===p.sellerId;
  const value=isSeller?order.buyer:order.seller;
  return {email:(isSeller?order.buyerEmail:order.sellerEmail)||'',value,channel:guessChannel(value)};
 }
 const item=getItem(order.source);
 const {sellerId,buyerId}=orderPeople(order);
 const otherId=demoActor()?.id===buyerId?sellerId:buyerId;
 const person=userRecord(otherId);
 if(item&&item.userId===otherId)return {email:item.email||person?.email,value:item.contact||item.fields?.contact,channel:item.contactChannel||item.fields?.contactChannel};
 return {email:person?.email};
}
function orderMetadata(order){
 const person=orderContact(order);
 return [
  ['订单发布时间',displayTime(order.listingAt||getItem(order.source)?.createdAt||(order.type==='担保订单'?order.createdAt:null))],
  ['订单创建时间',displayTime(order.createdAt)],['订单支付时间',order.paidAt?displayTime(order.paidAt):'未支付'],
  ['交易对方邮箱号',person.email||'—'],['对方联系方式',person.value?[person.channel,person.value].filter(Boolean).join(' · '):'—']
 ];
}
function orderBadge(status){
 const tone=({'待对方确认':'ready','待付款':'pay','待链上确认':'pending','履约中':'paid','待验收':'accept','仲裁中':'review','待裁决':'review','已放款':'confirmed','已退款':'refund','驳回':'reject','已驳回':'reject','已处理':'handled','已取消':'cancelled','待报价':'settling','待商家确认价格':'pending'})[status]||'closed';
 return `<strong class="state-tag" data-tone="${tone}">${safe(status)}</strong>`;
}
function caseCard(c){
 return `<article class="record-card"><div class="between"><strong>${safe(c.title)} · ${safe(c.id)}</strong>${orderBadge(c.status)}</div><div class="detail-text">${rows([['提交时间',displayTime(c.createdAt)]])}<small>申请理由</small><p class="narrative">${safe(c.reason)}</p></div>${link('/order/'+c.order,'查看订单 '+safe(c.order),'btn')}</article>`;
}
function invitationCard(o){
 return `<article class="record-card detail-text invitation"><div class="between"><strong>${safe(o.id)} · ${safe(o.title)}</strong>${orderBadge(o.redelivery&&o.status==='履约中'?'订单从新交付':o.status)}</div><div class="between invite-price"><span>担保本金</span><strong>${money(o.price)} USDT</strong></div><h3>时间信息</h3>${rows(orderMetadata(o).map(([k,v])=>[k,safe(v)]))}<h3>担保条款</h3>${rows([['交付期限',safe(o.term)],['质保',warrantyValue(o.warrantyDays)]])}<p class="narrative">${safe(o.terms||'—')}</p>${link('/order/'+o.id,'查看订单 '+safe(o.id),'btn')}</article>`;
}
let orderTab='挂单交易';
const publishedType=o=>o.type==='担保订单'?'担保交易':getItem(o.source)?.type||o.listingType;
const sourceId=o=>o.source||o.listingRef||({'O-1202':'d1','O-1204':'m1','O-1205':'m5','O-1206':'m1','O-1207':'m2'})[o.id]||'—';
function visibleOrders(){
 return myOrders().filter(o=>(o.type==='担保订单')===(orderTab==='担保邀请'))
   .sort((a,b)=>Date.parse(b.changedAt||b.createdAt)-Date.parse(a.changedAt||a.createdAt));
}
function orderRow(o){
 const payment=canCancelDemand(o)&&o.status==='待付款'&&(!o.deadline||o.deadline>Date.now());
 return `<article class="record-card"><div class="workrow"><div><strong>${safe(o.title)}</strong><br><small>${safe(o.id)}</small></div><div class="work-meta">${safe(o.type)}</div><div>${orderBadge(o.redelivery&&o.status==='履约中'?'订单从新交付':o.status)}</div>${link('/order/'+o.id,'查看','btn')}</div><dl class="record-summary">${orderMetadata(o).map(([label,value])=>`<div><dt>${label}</dt><dd>${safe(value)}</dd></div>`).join('')}</dl>${payment?'<div class="actions">'+btn('取消求购并下架','cancel-demand|'+o.id)+link('/order/'+o.id,'去付款','btn primary')+'</div>':''}</article>`;
}
function myOrders(){return getOrders().filter(o=>[o.buyerId,o.sellerId].includes(demoActor()?.id));}
function orderList(){
 return title('我的订单','查看付款、履约、售后与结算进度。')+
 panel('',`<div class="order-tabs">${['担保邀请','挂单交易'].map(t=>'<button data-tab="'+t+'" aria-pressed="'+(t===orderTab)+'">'+t+'</button>').join('')}</div><div class="search"><input id="order-search"  type="search" placeholder="搜索订单编号或标题" aria-label="搜索订单"><select id="order-status" aria-label="订单状态">${options(['全部状态',...new Set(myOrders().map(o=>o.status))])}</select></div><div id="order-results">${tradePages(visibleOrders())}</div>`);
}
function figures(o){
 const base=o.price+(o.side==='买家'?o.fee:0);
 const net=Math.max(0,o.price-(o.side==='商家'?o.fee:0)-(o.deduct?o.discount:0));
 return {base,pay:base-o.discount,net,income:base-o.discount-net};
}
function timeLabel(o){
 if(!o.deadline) return {'待对方确认':'60:00','待报价':'45:00','待商家确认价格':'45:00','待付款':'45:00','待验收':'24:00:00'}[o.status]||'';
 const secs=Math.max(0,Math.ceil((o.deadline-Date.now())/1000));
 const mm=String(Math.floor(secs/60)%60).padStart(2,'0'),ss=String(secs%60).padStart(2,'0');
 return secs>=3600?String(Math.floor(secs/3600)).padStart(2,'0')+':'+mm+':'+ss:mm+':'+ss;
}
function orderPage(o){
 if(!o)return title('未找到订单');
 const escrowOrder=o.type==='担保订单';
 if(escrowOrder&&!escrowIsParticipant(o))return title('该账号无权查看此担保订单')+scenarioActor();
 const parties=escrowOrder?escrowParties(o):o;
 const isBuyer=demoActor()?.id===parties.buyerId;
 const isSeller=demoActor()?.id===parties.sellerId;
 const {base,pay,net,income}=figures(o);
 const status=o.status, clock=timeLabel(o);
 const stages=['确认条款','支付核验','交付验收','结算'];
 const active=['待对方确认','待报价','待商家确认价格'].includes(status)?0:['待付款','待链上确认'].includes(status)?1:['履约中','待验收','仲裁中'].includes(status)?2:3;
 const extras=rows([...orderMetadata(o).map(([k,v])=>[k,safe(v)]),['订单编号',safe(o.id)],['发布类型',safe(publishedType(o))],['订单类型',safe(o.type)],['交付期限',safe(o.term)],['质保',warrantyValue(o.warrantyDays)],['担保费承担方',safe(o.side)],['成交价 / 担保本金',money(o.price)+' USDT'],['担保费',money(o.fee)+' USDT'],['原应付',money(base)+' USDT'],['平台优惠','−'+money(o.discount)+' USDT'],['实付金额',money(pay)+' USDT'],['正常履约商家应收',money(net)+' USDT'],['正常履约平台收入',money(income)+' USDT']]);
 let box='';
 if(status==='待对方确认'){
   const mayConfirm=demoActor()?.id===parties.invitedId;
   box=panel('确认担保条款',`<p class="narrative">${safe(o.terms)}</p>${rows([
    ['发起角色',parties.initiatorId===parties.buyerId?'买家':'商家'],['买家邮箱号',safe(o.buyerEmail||'—')],['商家邮箱号',safe(o.sellerEmail||'—')],
    ['担保本金',money(o.price)+' USDT'],['期限',safe(o.term)],['质保',warrantyValue(o.warrantyDays)]
   ])}<div class="actions divider">${mayConfirm?btn('确认条款','advance|'+o.id+'|待付款','primary'):'<p class="muted">邀请已发送，等待被邀请方确认。</p>'}</div>`);
 } else if(status==='待报价'||status==='待商家确认价格'){
   box=panel('需求成交报价',`<p>双方在报价截止前确认同一金额。修改报价后须重新确认，原报价时限继续计算。</p>${isBuyer?form('quote',field('买家协商价（USDT，最多两位小数）','price','required min="0.01" step="0.01" value="'+safe(o.price)+'"','number'),'买家提交报价',o.id):status==='待报价'?'<p>等待买家提交报价</p>':''}<div class="actions divider">${isSeller&&status==='待商家确认价格'?btn('确认需求 · '+money(o.price)+' USDT','advance|'+o.id+'|待付款','primary'):''}</div>`);
 } else if(['待付款','待链上确认'].includes(status)&&!isBuyer){
   box=panel('等待买家付款','<p>买家付款并经平台核验后，商家可提交交付。</p>');
 } else if(status==='待付款'||status==='待链上确认'){
   box=panel(status==='待付款'?'链上付款':'等待链上确认',`<div class="amount">${money(pay)}</div><p class="muted">应付金额 · USDT</p><div class="notice">请按页面显示的网络和金额转账。当前为原型，示意地址无法收款。</div><div class="actions divider">${['TRC20','BEP20'].map(x=>btn(x,'chain|'+o.id+'|'+x,x===o.chain?'primary':'')).join('')}</div><p class="address">${safe(o.chain)} · DEMO-ADDRESS-DO-NOT-TRANSFER</p><div class="actions">${btn('复制示意地址','copy|DEMO-ADDRESS-DO-NOT-TRANSFER')}${status==='待付款'?btn('模拟截止前入块','advance|'+o.id+'|待链上确认','primary')+btn('模拟无付款关单','advance|'+o.id+'|已关闭'):btn('模拟最终确认','advance|'+o.id+'|履约中','primary')}</div>`);
 } else if(status==='履约中'&&!isSeller){
   box=panel('等待商家交付','<p>商家提交完工及交付凭证后，开始 24 小时验收。</p>');
 } else if(status==='履约中'){
   box=panel('商家交付',form('deliver',area('交付说明与验收凭证','proof','required placeholder="填写交付清单和凭证说明"')+field('凭证文件（演示）','file','','file'),'商家提交完工',o.id)+`<div class="divider">${link('/order/'+o.id+'/case','申请退款 / 投诉','btn')}</div>`);
 } else if(status==='待验收'){
   box=panel('验收与放款',`<p>${safe(o.proof||'商家已提交交付说明与凭证。')}</p><p class="notice">提交交付凭证后开始 24 小时验收。有退款或投诉时暂停放款。</p><div class="actions">${isBuyer?btn('付款方确认放款','advance|'+o.id+'|已放款','primary')+link('/order/'+o.id+'/case','申请退款 / 投诉','btn'):''}</div>`);
 } else{
  const copy={'已放款':'款项已结算至商家可提现余额。','已退款':'买家实际支付金额已转入买家可提现余额。','已关闭':'订单关闭。迟到款项由客服核对。','已取消':'需求发布方已取消订单。','仲裁中':'平台正在审核交付情况。放款已暂停。'};
  box=panel('订单结果',`<p>${copy[status]||safe(status)}</p>${status==='已放款'&&isBuyer?link('/order/'+o.id+'/case','提交质保投诉','btn'):''}${status==='仲裁中'?link('/admin/cases','查看后台仲裁','btn'):''}`);
 }
 return back('/orders','我的订单')+title(safe(o.title),safe(o.id)+' · '+safe(o.type),orderBadge(o.redelivery&&status==='履约中'?'订单从新交付':status))+`<div class="stepbar ${escrowOrder?'escrow-progress':''}">${stages.map((x,i)=>`<span class="${i===active?'current':''}">${x}</span>`).join('')}</div><div class="split ${escrowOrder||personalCases().some(c=>c.order===o.id)?'detail-text':''}"><div class="stack">${scenarioActor()}${escrowOrder?notice():''}${canCancelDemand(o)?btn('取消需求订单','cancel-demand|'+o.id):''}${clock?panel('',`<div class="between"><div><small>${status==='待验收'?'验收剩余':status==='待付款'?'付款剩余':status==='待对方确认'?'邀请确认剩余':'报价确认剩余'}</small><div class="deal" id="countdown" data-id="${o.id}">${clock}</div></div>${orderBadge(status)}</div>`):''}${box}</div>${panel('交易快照',extras+(escrowOrder?'':listingSpecs(getItem(sourceId(o))||{})))}</div><div class="stack">${personalCases().filter(c=>c.order===o.id).map(caseCard).join('')}</div>`;
}
function typedField(label,name){
 return '<div class="case-contact"><label>'+label+'类型<select name="'+name+'Type"><option value="">请选择</option>'+options(['Telegram','WhatsApp','Wechat','QQ'])+'</select></label>'+field(label,name,'required')+'</div>';
}
function casePage(o){
 if(!o) return title('订单不存在');
 if((o.buyerId!==demoActor()?.id||!['履约中','待验收','已放款'].includes(o.status)))return title('仅买家可提交退款或投诉');
 const warranty=o.status==='已放款';
 return back('/order/'+o.id,'订单详情')+title(warranty?'提交质保投诉':'申请退款 / 投诉',warranty?'放款后的质保投诉不触发资金赔付。':'平台审核交付情况，批准退款时按实付金额全额退回。')+
 panel('',form('case',select('申请类型','type',warranty?['质保投诉']:['退款','投诉'])+typedField('本人联系方式','contact')+typedField('商家联系方式','other')+
 area('申请理由','reason','required maxlength="800"')+`<label class="full">证明截图（0–10 张，每张不超过 5 MB）<input type="file" name="proofs" accept="image/*" multiple></label>`,'提交申请',o.id));
}
const accountBalance=(uid=demoActor()?.id)=>uid==='U-109'?state.free:state.accountBalances?.[uid]||0;
function adjustBalance(uid,amount){
 if(!uid)return;
 if(uid==='U-109')state.free=Math.round((state.free+amount)*100)/100;
 else {
  state.accountBalances??={};
  state.accountBalances[uid]=Math.round((accountBalance(uid)+amount)*100)/100;
 }
}
function releaseFunds(order){
 const sellerId=order.sellerId;
 adjustBalance(sellerId,figures(order).net);
}
function activityPanel(transfers){
 const entries=[];
 for(const o of myOrders()){
  if(o.status==='已退款'&&o.buyerId===demoActor().id)entries.push([o.id,'全额退款',figures(o).pay,0]);
  if(o.status==='已放款'&&o.sellerId===demoActor().id)entries.push([o.id,'订单放款',figures(o).net,0]);
 }
 for(const t of transfers){
  if(t.status==='已确认')entries.push([t.id,'提现结清',0,-t.amount]);
  if(t.status==='已释放')entries.push([t.id,'预留释放',t.amount,-t.amount]);
  entries.push([t.id,'提现预留',-t.amount,t.amount]);
 }
 const signed=n=>(n>0?'+':'')+money(n)+' USDT';
 return panel('资金明细',`<div class="search"><input id="flow-ref" type="search" placeholder="订单号或提现申请号"><select id="flow-kind">${options(['全部类型','订单放款','全额退款','提现预留','预留释放','提现结清'])}</select></div>`+
 entries.map(([ref,kind,amount,held])=>`<div class="record-card" data-flow="${safe(ref)}" data-kind="${kind}"><div class="between"><b>${kind}</b><small>${safe(ref)}</small></div>${rows([['可提现变动',signed(amount)],['预留变动',signed(held)]])}</div>`).join('')+'<p id="empty-flow">暂无资金变动</p>');
}
function balanceHolders(){
 const people=state.users.filter(u=>accountBalance(u.id)>0).sort((a,b)=>accountBalance(b.id)-accountBalance(a.id));
 return '<details class="balance-holders"><summary>可提现余额 · '+money(people.reduce((s,u)=>s+accountBalance(u.id),0))+' USDT</summary>'+
 rows(people.map(u=>[safe([u.id,u.name,u.email].filter(Boolean).join(' · ')),money(accountBalance(u.id))+' USDT']))+'</details>';
}
function wallet(){
 const transfers=state.transfers.filter(x=>(x.userId||'U-109')===demoActor()?.id);
 const held=transfers.filter(x=>!['已确认','已释放'].includes(x.status)).reduce((sum,x)=>sum+x.amount,0);
 return title('资金中心','查看余额、预留与提现处理进度。',cfg.withdraw==='是'?link('/wallet/withdraw','申请提现','btn primary'):'提现申请已暂停')+
 `<div class="grid metrics wallet-totals">${[['可提现余额',accountBalance()],['提现预留',held],['资金托管中',getOrders().filter(x=>(x.type!=='担保订单'||escrowIsParticipant(x))&&['履约中','待验收','仲裁中'].includes(x.status)).reduce((s,x)=>s+figures(x).pay,0)]].map(([k,v])=>panel('',`<small>${k}</small><div class="metric">${money(v)}</div><small>USDT</small>`)).join('')}</div><section class="section">${activityPanel(transfers)}${panel('提现记录',transfers.map(x=>work(x.id,money(x.amount)+' USDT',x.chain,x.status,'/wallet/transfer/'+x.id)).join(''))}</section>`;
}
function withdraw(){
 if(cfg.withdraw!=='是')return title('提现申请已暂停');
 return back('/wallet','资金中心')+title('申请提现','所有申请由平台客服处理，提交后预留整笔申请金额。')+
 `<div class="split">${panel('',form('withdraw',field('申请金额（USDT）','amount',`required min="${(cfg.fee+0.000001).toFixed(6)}" max="${money(accountBalance())}" step="0.000001"`,'number')+select('网络','chain',['TRC20','BEP20'])+`<label class="full">收款地址<input required name="address" placeholder="填写演示收款地址"></label>`,'提交提现'))}${panel('到账预估',rows([['当前可提现',money(accountBalance())+' USDT'],['固定手续费',money(cfg.fee)+' USDT'],['预计到账','<span id="net">—</span>']]))}</div>`;
}
const work=(id,label,meta,status,path)=>`<div class="workrow"><div><b>${safe(label)}</b><br><small>${safe(id)}</small></div><div class="work-meta">${safe(meta)}</div><div>${orderBadge(status)}</div>${link(path,'查看','btn')}</div>`;
function userRecord(id){return state.users.find(user=>user.id===id);}
const userName=id=>userRecord(id)?.name||'—';
const displayTime=value=>value?new Intl.DateTimeFormat(language==='en'?'en-GB':'zh-CN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Shanghai'}).format(new Date(value)):'—';
function orderPeople(order){
 if(!order) return {};
 const item=getItem(order.source);
 return {buyerId:order.buyerId||'U-109',sellerId:order.sellerId||item?.userId||'U-221'};
}
function partyEmailFields(order,fallbackBuyer=''){
 const {buyerId,sellerId}=orderPeople(order);
 const listing=getItem(order?.source);
 return [
  ['买家邮箱号',order?.buyerEmail||(order?.type==='需求订单'?listing?.email:null)||userRecord(buyerId)?.email||fallbackBuyer||'—'],
  ['商家邮箱号',order?.sellerEmail||(order?.type==='商品订单'?listing?.email:null)||userRecord(sellerId)?.email||'—']
 ];
}
function recordFields(key,row){
 const userId=row.userId||'U-109';
 const person=userRecord(userId);
 const people=key==='orders'?orderPeople(row):orderPeople(getOrder(row.order));
 const peopleFields=[
  ['买家用户名',userName(people.buyerId)],['买家 UID',people.buyerId||'—'],
  ['商家用户名',userName(people.sellerId)],['商家 UID',people.sellerId||'—']
 ];
 if(key==='users')return [['UID',row.id],['用户名',row.name||'未设置'],['邮箱',row.email||'未绑定'],['注册时间',displayTime(row.createdAt)],['注册方式',row.demoProvider||(row.loginType==='授权登入'?'第三方授权':'邮箱验证码')],['密码状态',row.passwordHash?'已设密码':'未设密码'],['账号状态',row.status]];
 if(key==='listings')return [['用户名',userName(row.userId)],['UID',row.userId],['邮箱号',row.email||person?.email],['发布时间',displayTime(row.createdAt)]];
 if(key==='orders')return [['关联发布订单号',sourceId(row)],['发布类型',publishedType(row)],...peopleFields,...partyEmailFields(row),['创建时间',displayTime(row.createdAt||DEMO_TIME)]];
 if(key==='cases')return [...peopleFields,...partyEmailFields(getOrder(row.order),row.contact),['提交时间',displayTime(row.createdAt)]];
 if(key==='ledger')return [['邮箱号',row.email||userRecord(row.userId)?.email||userRecord(orderPeople(getOrder(row.order)).buyerId)?.email||'—'],['记录时间',displayTime(row.createdAt)]];
 if(key==='deposits')return [['用户名',userName(row.userId)],['UID',row.userId],['邮箱号',person?.email],['网络',row.chain],['入账金额',money(row.amount)+' USDT'],['入账哈希值',row.hash],['核销状态',row.status],['入账时间',displayTime(row.createdAt)]];
 if(key==='transfers')return [...peopleFields,...partyEmailFields(getOrder(row.order)),['邮箱号',person?.email],['提现申请人',userName(userId)],['申请人 UID',userId],['创建时间',displayTime(row.createdAt)]];
 return [];
}
const adminLists={
 users:{label:'用户与商家',source:()=>state.users,display:x=>[x.name,x.role,x.status]},
 listings:{label:'发布管理',source:()=>[...state.market,...state.demand],display:x=>[x.name,x.type,x.cancelledAt?'已取消':x.hidden?'已下架':statusById(x)?'已锁定':'展示中']},
 orders:{label:'交易订单',source:getOrders,display:x=>[x.title,x.type,x.status]},
 cases:{label:'退款与仲裁',source:()=>state.cases,display:x=>[x.title,x.order,x.status]},
 ledger:{label:'异常入账',source:()=>state.ledger,display:x=>[x.type,x.chain+' · '+money(x.amount)+' USDT',x.status]},
 transfers:{label:'资金与提现',source:()=>state.transfers,display:x=>[money(x.amount)+' USDT',x.chain,x.status]},
 deposits:{label:'入账记录',source:()=>state.deposits,display:x=>[userName(x.userId),x.chain+' · '+money(x.amount)+' USDT',x.status]},
 admins:{label:'管理员管理',source:()=>state.admins,display:x=>[x.name,state.roles.find(r=>r.id===x.roleId)?.name||'—',x.status]},
 roles:{label:'角色管理',source:()=>state.roles,display:x=>[x.name,x.permissions.length+' 项权限','启用']}
};
function adminDashboard(){
 const stats=[
  ['待裁决',state.cases.filter(x=>x.status==='待裁决').length,'/admin/cases'],
  ['待核对入账',state.ledger.filter(x=>x.status==='待核对').length,'/admin/ledger'],
  ['待处理提现',state.transfers.filter(x=>!['已确认','已释放'].includes(x.status)).length,'/admin/transfers']
 ];
 return title('运营工作台','查看待办、订单进度和资金异常。',pill('演示工作区'))+
 `<div class="grid metrics">${stats.map(([k,v,path])=>link(path,`<small>${k}</small><div class="metric">${String(v).padStart(2,'0')}</div><small>查看队列 →</small>`,'card')).join('')}</div><div class="split section">${panel('优先处理',paged([
 ...newest(state.cases).map(x=>[x.id,x.title,x.order,x.status,'/admin/cases/'+x.id]),
 ...newest(state.ledger).map(x=>[x.id,x.type,x.chain,x.status,'/admin/ledger/'+x.id]),
 ...newest(state.transfers).map(x=>[x.id,'提现核查',x.chain,x.status,'/admin/transfers/'+x.id])
 ],args=>work(...args)))}
 ${panel('资金概况',rows([['链上付款网络','TRC20 / BEP20'],['异常队列',String(state.ledger.length)],['提现固定费',money(cfg.fee)+' USDT'],['放款窗口','24 小时']])+ `<div class="divider">${link('/admin/audit','操作记录 →','btn')}</div>`)}</div>`;
}
const adminPageSize=4;
function tradePages(items,draw=orderTab==='担保邀请'?invitationCard:orderRow){
 return paged(items,draw,'暂无匹配订单。',10);
}
function paged(items,draw,empty='没有匹配记录。',size=adminPageSize){
 const total=Math.max(1,Math.ceil(items.length/size));
 return `<div data-paged><div>${items.length?items.map((item,index)=>`<div data-page-item="${Math.floor(index/size)+1}" ${index>=size?'hidden':''}>${draw(item,index)}</div>`).join(''):`<p class="muted">${empty}</p>`}</div><div class="actions divider pager" aria-label="分页"><button type="button" data-act="page|prev" disabled>上一页</button>${size===10?`<small>${language==="en"?items.length+" records":"共 "+items.length+" 条"}</small>`:""}<small data-page-count data-page="1" data-total="${total}">1 / ${total}</small><button type="button" data-act="page|next" ${total===1?'disabled':''}>下一页</button></div></div>`;
}
const filterableAdminLists=['listings','orders','cases','ledger','deposits','transfers'];
function payoutWalletDemo(){
 const list=state.payoutWallets||['Nile · A','Nile · B','BSC Testnet · A'];
 const edit=currentAdmin()?.roleId==='R-001'?form('payoutDemo',select('网络','network',['Nile','BSC Testnet'])+field('演示钱包代号','alias','required maxlength="12"')+select('操作','change',['授权','设为默认','撤销授权']),'保存演示配置'):'';
 return panel('出款钱包管理',rows(['Nile','BSC Testnet'].map(n=>[n,list.filter(v=>v.startsWith(n+' · ')).map(safe).join(' / ')]))+'<p>每组首项为默认钱包。同网络、同代币任一有效授权钱包均可出款。</p>'+edit);
}
function adminList(key){
 const def=adminLists[key];
 const placeholder=key==='users'?'搜索 UID、用户名、邮箱号':'搜索编号、UID、用户名或邮箱号';
 const filter=filterableAdminLists.includes(key)?`<select id="admin-status" aria-label="${['ledger','deposits'].includes(key)?'核销状态筛查':'状态筛查'}">${options(['全部状态',...new Set(def.source().map(x=>def.display(x)[2]))])}</select>`:'';
 const choices=publishTypes.map(([,label])=>label);
 const type=['listings','orders'].includes(key)?`<select id="admin-type" aria-label="订单类型">${options(['全部类型',...new Set([...choices,...(key==='orders'?['担保订单']:[]),...def.source().map(row=>adminOrderType(key,row))])])}</select>`:'';
 const create=key==='admins' ||key==='roles'?link('/admin/'+key+'/new','+ 新增','btn primary'):'';
 return title(def.label,'',create)+(key==='orders'?link('/admin/orders/manual','预发人工补单验收','btn'):'')+(key==='transfers'?link('/admin/transfers/deposits','异常款处置演示','btn')+link('/admin/transfers/recovery','出款异常处理演示','btn')+balanceHolders()+payoutWalletDemo()+(currentAdmin()?.roleId==='R-001'?'<p class="operator-caution">超级管理员和提现审核员均可审核。审核人不能领取本单，异常出款由超级管理员最终复核。</p>':''):'')+panel('',`<div class="search"><input id="admin-search" type="search" aria-label="搜索记录" placeholder="${placeholder}">${filter}${type}</div><div id="admin-results">${adminRows(key,'')}</div>`);
}
const adminOrderType=(key,row)=>key==='orders'?(getItem(row.source)?.type||row.listingType||row.type):row.type;
function adminRows(key,query,status='全部状态',type='全部类型'){
 const def=adminLists[key];
 const entries=newest(def.source()).filter(row=>{
  const meta=recordFields(key,row);
  const emails=meta.filter(([k])=>k.includes('UID')).map(([,uid])=>userRecord(uid)?.email);
  const haystack=key==='users'?[row.id,row.name,row.email].join(' ').toLowerCase():[row.id,row.email,row.contact,...def.display(row),...meta.map(([,v])=>v),...emails].join(' ').toLowerCase();
  return haystack.includes(query.trim().toLowerCase())&&(status==='全部状态'||def.display(row)[2]===status)&&(type==='全部类型'||adminOrderType(key,row)===type);
 });
 return paged(entries,x=>{
  const data=recordFields(key,x);
  return work(x.id,...def.display(x),'/admin/'+key+'/'+x.id)+(data.length?`<dl class="record-summary">${data.map(([label,value])=>`<div><dt>${label}</dt><dd>${safe(value||'—')}</dd></div>`).join('')}</dl>`:'');
 });
}
function roleAccess(name){
 if(name==="资金与提现")name="提现处理";
 if(name==='工作台')return true;
 if(name==='角色管理')return currentAdmin()?.roleId==='R-001';
 return mayEdit(name);
}
function adminAccessForm(key,id){
 const isAdmin=key==='admins';
 if(isAdmin && id==='A-001')return back('/admin/admins','管理员管理')+title('超级管理员')+
   panel('角色权限',rows([['编号',id],['角色','超级管理员'],['状态','启用']])+
    '<div class="actions divider">'+link('/admin/roles/R-001','编辑超级管理员权限','btn primary')+'</div>');
 const entry=adminLists[key].source().find(x=>x.id===id);
 if(id!=='new'&&!entry)return title('记录不存在');
 let fields=field(isAdmin?'管理员用户名':'角色名称','name','required value="'+safe(entry?.name||'')+'"');
 if(isAdmin){
  fields+=field('邮箱号','email','required value="'+safe(entry?.email||'')+'"','email')+
   `<label>角色<select name="roleId" required>${state.roles.filter(x=>x.id!=='R-001').map(x=>`<option value="${x.id}" ${x.id===entry?.roleId?'selected':''}>${safe(x.name)}</option>`).join('')}</select></label>`+
   select('状态','status',['启用','停用'],entry?.status)+
   field('设置密码','newPassword',`minlength="8" autocomplete="new-password" ${entry?'placeholder="留空保留现有密码"':'required'}`,'password')+
   field('设置 Google 验证器','setupCode',`inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="演示绑定码 654321" ${entry?'':'required'}`)+
   `<p class="muted full">原型使用演示动态码，不会绑定真实验证器。${entry?.otpConfigured?' 已完成演示绑定。':''}</p>`;
 }else{
  if(id==='R-001'){
   fields=fields.replace('required value=', 'readonly required value=');
   fields+='<p class="full notice">超级管理员可编辑自身权限。角色管理始终保留，管理员管理与人工补单不可授予普通角色。</p>';
  }
  fields+=`<div class="full"><strong>模块权限</strong><div class="checks permissions">${permissionModules.filter(name=>id==="R-001"||!["管理员管理","人工补单"].includes(name)).map(name=>`<label class="checkrow"><input type="checkbox" name="permissions" value="${name}" ${entry?.permissions.includes(name)?'checked':''}><span>${name}</span></label>`).join('')}</div></div>`;
 }
 return back('/admin/'+key,adminLists[key].label)+title(entry?'编辑资料':isAdmin?'新增管理员':'新增角色')+panel('',form(isAdmin?'admin-member':'admin-role',fields,'保存',id));
}
function mayEdit(name){
 const role=currentAdmin()?.roleId;
 if(['人工补单','管理员管理'].includes(name)&&role!=='R-001')return false;
 return state.roles.some(x=>x.id===role&&x.permissions.includes(name));
}
const adjustable=o=>o&&o.status==='待付款'&&!o.paidAt&&!o.paymentEvidence&&(!o.deadline||o.deadline>Date.now());
function adminDetail(key,id){
 if(key==='admins'||key==='roles')return adminAccessForm(key,id);
 const section=adminLists[key];
 const x=section.source().find(row=>row.id===id);
 if(!x)return title('记录不存在');
 const [label,meta,status]=section.display(x);
 let body='';
 if(key==='users'){
  body=panel('账户资料',form('user',field('用户名','name','required value="'+safe(x.name)+'"')+select('用户角色','role',['普通用户','商家'],x.role),'保存资料',id)+`<div class="actions divider">${btn(x.status==='冻结'?'解冻账号':'冻结账号','user-status|'+id,'primary')}</div>`);
  if(mayEdit('账号安全'))body+=panel('账号安全',form('security',
   field('邮箱号','email','required value="'+safe(x.email)+'"','email')+
   field('新密码（留空不修改）','password','autocomplete="new-password" minlength="12" maxlength="128"','password')+
   '<p class="muted full">保存后将撤销登录和验证码。请勿输入真实密码。</p>','保存账号安全设置',id));
 }else if(key==='listings'){
  body=panel('发布资料',rows([['标题',safe(x.name)],['平台',safe(x.platform)],['类型',safe(x.type)],['说明',safe(x.note)]])+`<div class="actions divider">${link((x.id.startsWith('d')?'/demand/':'/market/')+x.id,'查看前台','btn')}${btn(x.hidden?'恢复展示':'下架','listing-status|'+id)}</div>`);
 }else if(key==='orders'){
  const f=figures(x);
  body=panel('订单核对',rows([['关联发布订单号',safe(sourceId(x))],['发布类型',safe(publishedType(x))],['订单类型',safe(x.type)],['原应付',money(f.base)+' USDT'],['优惠',money(x.discount)+' USDT'],['应付',money(f.pay)+' USDT'],['交付期限',safe(x.term)],['当前状态',pill(x.status)]])+`<div class="actions divider">${link('/order/'+id,'查看前台订单','btn')}${link('/admin/cases','退款与仲裁','btn')}${link('/admin/ledger','异常入账','btn')}</div>`);
  if(mayEdit('订单改价'))body+=panel('订单改价',adjustable(x)?form('reprice',
    field('本金（USDT）','principal','required inputmode="decimal" value="'+x.price+'"')+
    field('费用（USDT）','fee','required inputmode="decimal" value="'+x.fee+'"')+
    area('改价原因','reason','required maxlength="300"')+
    '<p class="muted full">费用承担方 · '+safe(x.side)+'。原付款金额将作废，截止时间不变。</p>','确认改价',id):'<p>当前状态不可改价。</p>');
  for(const change of x.changes||[])body+=panel('改价记录',rows([['本金',change.principal],['费用',change.fee],['原因',safe(change.reason)],['操作时间',displayTime(change.at)]]));
 }else if(key==='cases'){
  body=`<div class="split">${panel('申请与凭证',rows([['关联订单',link('/admin/orders/'+x.order,safe(x.order))],['申请理由',safe(x.reason)],['买家联系方式',safe(x.contact)],['商家联系方式',safe(x.other||'—')],['凭证',safe((x.proofs||[]).join('、')||'无截图')]]))}${panel('裁决',`<p>${x.warranty?'质保投诉，处理结果不包含资金赔付。':'批准退款金额为实际支付全额，退款进入买家可提现余额。'}</p>`+rows([['核对金额',money(x.paid)+' USDT'],['状态',pill(x.status)]])+(x.status==='待裁决'?form('decide',select('裁决结果','decision',x.warranty?['质保已处理']:['批准全额退款','驳回申请',...(x.previous==='待验收'?['订单从新交付']:[])])+area('裁决说明','note','required'),'提交裁决',id):`<p class="divider">${safe(x.note||'已处理')}</p>`))}</div>`;
 }else if(key==='ledger'){
  body=`<div class="split">${panel('链上事件',rows([['网络',safe(x.chain)],['实收金额',money(x.amount)+' USDT'],['异常类型',safe(x.type)],['匹配结果',safe(x.note)],['核销状态',pill(x.status)]]))}${panel('人工核对',`<p>归属不明确时继续保留在异常台账。只有核验唯一归属后才可作关联记录。</p>`+form('ledger',select('处理结果','choice',['保留待核对','核验后记录归属','已联系付款方'])+field('关联订单号','order','placeholder="仅确认归属后填写"')+area('核验依据','note','required'),'保存处理记录',id))}</div>`;
 }else if(key==='transfers'){
  body=transferDetail(x,true);
 }
 const details=recordFields(key,x);
 if(details.length)body=`<div class="stack">${panel('记录信息',rows(details.map(([label,value])=>[label,safe(value||'—')]))) }${body}</div>`;
 return back('/admin/'+key,section.label)+title(label,safe(id)+' · '+safe(meta),orderBadge(status))+body;
}
function transferDetail(x,admin=false){
 if(!x)return title('提现记录不存在');
 const released=x.status==='已释放',fee=released?0:(x.fee??2.5);
 const netLabel=released?'已释放':x.status==='已确认'?'链上确认到账':'预计净到账';
 const details=panel('提现明细',rows([
  ['申请额',money(x.amount)+' USDT'],['手续费',money(fee)+' USDT'],
  [netLabel,money(x.amount-fee)+' USDT'],['网络',safe(x.chain)],['收款地址',safe(x.address)],
  ...(x.tx?[['交易哈希',safe(x.tx)]]:[]),['预留状态',pill(x.status)],['客服处理记录',safe(x.note||'等待客服处理')]
 ]));
 const transitions={
  '待客服处理':['审核通过','确认未转出且原交易无法执行'],
  '已审核待领取':['领取出款任务'],
  '待广播':['记录已广播','记录广播结果待核查','确认未转出且原交易无法执行'],
  '已广播':['确认链上成功','记录广播结果待核查'],
  '广播结果待核查':['确认链上成功','确认未转出且原交易无法执行','记录广播结果待核查']
 };
 if(admin&&x.status==='已审核待领取'&&x.approver===currentAdmin()?.id)return details+'<p class="operator-caution">你是本单审核人，不能领取。请由其他有出款权限的管理员领取。</p>';
 if(admin&&transitions[x.status]) return `<div class="split">${details}${panel('客服处理',`<p>审核与领取必须由不同账号完成。异常出款先由提现审核员核查，再由超级管理员最终复核。</p><p>未授权地址继续预留，须由出款人以外的两人核查、复核并重新查链。</p>`+form('transfer',select('处理结果','choice',transitions[x.status])+field('原交易哈希 / 托管单号','tx','value="'+safe(x.tx||'')+'"')+area('处理依据','note','required'),'记录处理结果',x.id))}</div>`;
 return '<div class="payout-detail">'+orderBadge(x.status)+'<h2>'+safe(x.id)+' · '+money(x.amount)+' USDT</h2>'+details+'</div>';
}
const contactChannels=['QQ','微信','邮箱','Telegram','WhatsApp'];
function guessChannel(value=''){
 if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))return '邮箱';
 if(/^@[a-z0-9_]+$/i.test(value))return 'Telegram';
 return '其他';
}
function contactLine(channel,value,official=false){
 const text=String(value??'').trim();
 if(!text)return '';
 let url='';
 if(channel==='邮箱'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text))url='mailto:'+encodeURIComponent(text).replace('%40','@');
 if(channel==='Telegram'&&/^@?[a-z0-9_]+$/i.test(text))url='https://t.me/'+text.replace(/^@/,'');
 if(channel==='WhatsApp'&&/^\+?[0-9 ()-]{7,20}$/.test(text))url='https://wa.me/'+text.replace(/\D/g,'');
 if(channel==='QQ'&&/^\d{5,12}$/.test(text))url='https://wpa.qq.com/msgrd?v=3&uin='+text+'&site=qq&menu=yes';
 if(official){
  if(channel==='微信'&&/^https:\/\/(?:work\.weixin\.qq\.com\/kf|weixin\.qq\.com\/r)\/[a-zA-Z0-9_-]+$/.test(text))url=text;
  if(channel==='WhatsApp'&&!/^\+?[1-9]\d{6,14}$/.test(text))url='';
  if(channel==='Telegram'&&!/^@?[a-z0-9_]{5,32}$/i.test(text))url='';
 }
 return `<div class="contact-line actions"><span>${official?`<small>${safe(channel)}</small><b>${safe(text)}</b>`:safe(channel)+' · '+safe(text)}</span><button type="button" data-act="copy-contact" data-copy="${safe(text)}">复制</button>${url?`<a class="btn" href="${safe(url)}" target="_blank" rel="noopener">${official?'联系':'一键联系'}</a>`:official?btn('联系','support-help|'+channel):''}</div>`;
}
function contactGroups(){
 if(state.supportContacts)return state.supportContacts;
 const channels=Object.fromEntries(contactChannels.map(k=>[k,Array.isArray(state.contacts[k])?state.contacts[k]:String(state.contacts[k]||'').split(/\r?\n/).filter(Boolean)]));
 return Array.from({length:Math.max(1,...Object.values(channels).map(x=>x.length))},(_,i)=>Object.fromEntries(contactChannels.map(k=>[k,channels[k][i]||''])));
}
function supportLinks(){
 return contactGroups().map((group,i)=>{
  const links=contactChannels.map(channel=>contactLine(channel,group[channel],true)).join('');
  return links?`<div class="support-group"><strong>平台客服 ${i+1}</strong><div class="support-grid">${links}</div></div>`:'';
 }).join('')||'<p class="muted">暂无平台客服配置。</p>';
}
function contactGroupFields(group={},i=0){
 return `<fieldset class="contact-editor"><legend>平台客服 ${i+1}</legend><div class="fields">${contactChannels.map(k=>field(k,'support-'+i+'-'+k,`maxlength="120" value="${safe(group[k]||'')}"`,k==='邮箱'?'email':'text')).join('')}</div></fieldset>`;
}
function adminSettings(){
 const contacts=form('contacts',`<div id="contact-groups" class="full stack">${paged(contactGroups(),contactGroupFields)}</div>`,'保存客服配置')
  .replace('</button></div></form>',`</button>${btn('+ 新增客服','contact-add')}</div></form>`);
 return title('客服与站点链接')+`<div class="split">${panel('平台客服','<p class="muted">按客服分组保存，可为同一位客服配置多个渠道。</p>'+contacts)}${panel('友情链接',paged(state.links,(x,i)=>`<div class="between divider"><span>${safe(x.name)}</span>${btn('删除','link-remove|'+i)}</div>`)+`<div class="divider">${form('link',field('链接名称','name','required')+field('链接地址','url','required placeholder="https://"','url'),'添加链接')}</div>`)}</div>`;
}
function adminLogin(){
 return `<div class="center">${title('管理后台登录','管理员须同时验证用户名、密码和 Google 验证器动态码。')}${panel('',form('admin-login',
  `<div class="notice full">演示账户：运营管理员<br>演示密码：${DEMO_ADMIN_PASSWORD}<br>演示动态码：${DEMO_ADMIN_CODE}</div>`+
  field('管理员用户名','adminName','required autocomplete="username"')+
  field('密码','password','required autocomplete="current-password"','password')+
  field('Google 验证器动态码','otp','required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code"'),
  '登录管理后台'))}</div>`;
}
function adminRisk(){
 return title('敏感词管理')+`<div class="split">${panel('词条',paged(state.words,(x,i)=>`<div class="between divider"><span>${safe(x)}</span><div class="actions">${btn('编辑','word-edit|'+i)}${btn('删除','word-remove|'+i)}</div></div>`))}${panel('维护词条',form('risk',field('敏感词','word','required maxlength="80"')+'<input name="index" type="hidden" value="">','保存词条'))}</div>`;
}
function sitemap(){
 return title('网站地图')+`<div class="grid">${[...mainNav,['/publish','发布中心'],['/support','投诉与客服'],['/terms','用户协议'],['/privacy','隐私政策'],['/admin','管理后台']].map(([p,n])=>link(p,'<h3>'+n+' →</h3>','card')).join('')}</div>`;
}
function render(){
 applyEscrowDeadlines();
 const path=location.hash.slice(1)||'/';
 const [,first,second,third]=path.split('/');
 const publishing=first==='publish'&&second&&second!=='mine'||path==='/escrow/new';
 const requiresLogin=publishing||['my','orders','order','wallet'].includes(first)||path==='/publish/mine';
 if(requiresLogin&&!demoActor()){
  loginReturn=path;route('/login');return;
 }
 if(publishing&&!demoActor()?.email){
  profileReturn=path;route('/my/profile');return;
 }
 const privateOrder=first==='order'&&getOrder(second);
 if(privateOrder&&![privateOrder.buyerId,privateOrder.sellerId].includes(demoActor()?.id)){route('/orders');return;}
 if(first==='admin'&&second!=='login' &&!currentAdmin()){
  adminReturn=path;
  route('/admin/login');
  return;
 }
 if(first==='admin'&&second&&second!=='login'){
  const target=adminNav.find(([url])=>url==='/admin/'+second);
  if(target&&!roleAccess(target[1])){route('/admin');return;}
 }
 let html='';
 if(path==='/')html=home();
 else if(path==='/market'||path==='/demand')html=listing(first==='demand');
 else if(first==='market'||first==='demand')html=detail(getItem(second));
 else if(first==='publish')html=publish(second);
 else if(first==='login')html=authPage()+draftLinks();
 else if(path==='/terms'||path==='/privacy')html=draftPage(first);
 else if(path==='/register/confirm')html=draftConfirmation();
 else if(path==='/my')html=myHub();
 else if(path==='/my/profile')html=profile();
 else if(path==='/my/invitations')html=back('/my','个人中心')+title('担保邀请','',link('/escrow/new','+ 发起担保','btn primary'))+tradePages(myOrders().filter(x=>x.type==='担保订单'),invitationCard);
 else if(path==='/my/cases')html=title('售后记录')+panel('',personalCases().map(caseCard).join('')||'暂无记录');
 else if(path==='/escrow')html=escrow();
 else if(path==='/escrow/new')html=escrowNew();
 else if(path==='/orders')html=orderList();
 else if(first==='order'&&third==='case')html=casePage(getOrder(second));
 else if(first==='order')html=orderPage(getOrder(second));
 else if(path==='/wallet')html=wallet();
 else if(path==='/wallet/withdraw')html=withdraw();
 else if(path.startsWith('/wallet/transfer/'))html=back('/wallet','资金中心')+title('提现处理进度')+transferDetail(state.transfers.find(x=>x.id===third&&(x.userId||'U-109')===demoActor()?.id));
 else if(path==='/admin/login')html=adminLogin();
 else if(path==='/admin')html=adminDashboard();
 else if(path==='/admin/orders/manual')html=manualDemo();
 else if(path==='/admin/transfers/deposits')html=depositDemo();
 else if(path==='/admin/transfers/recovery')html=recoveryDemo();
 else if(first==='admin'&&adminLists[second])html=third?adminDetail(second,third):adminList(second);
 else if(path==='/admin/settings')html=adminSettings();
 else if(path==='/admin/parameters')html=systemParameters();
 else if(path==='/admin/risk')html=adminRisk();
 else if(path==='/admin/audit')html=title('操作记录')+panel('',paged(newest(state.audit),x=>`<div class="between divider"><span>${safe(x.message)}</span><small><span>${safe(x.adminName||'系统')}</span> · ${safe(x.adminId||'—')} · ${safe(/^\d{4}-/.test(x.time)?displayTime(x.time):x.time)}</small></div>`));
 else if(path==='/support')html=title('投诉与客服')+panel('官方客服','<p>请说明问题、发生时间及相关发布编号。请勿发送密码、验证码或私钥。</p>'+supportLinks());
 else if(path==='/sitemap')html=sitemap();
 else html=title('未找到页面','',link('/','返回首页','btn primary'));
 app.innerHTML=shell(path,html);
 const channel=app.querySelector('[name=matchType]');
 if(channel)channel.onchange=()=>{app.querySelector('[name=matchContact]').disabled=!channel.value;};
 for(const el of app.querySelectorAll('.case-contact')){
  const kind=el.closest('form').elements.type, channel=el.querySelector('select');
  const sync=()=>{
   const enabled=kind.value.includes('投诉');
   channel.closest('label').hidden=!enabled;channel.disabled=!enabled;channel.required=enabled;
   el.querySelector('input').disabled=enabled&&!channel.value;
  };
  kind.addEventListener('change',sync);channel.onchange=sync;sync();
 }
 const flow=app.querySelector('#flow-ref'),kind=app.querySelector('#flow-kind');
 if(flow){
  const filterFlows=()=>{
   let hits=0;
   for(const row of app.querySelectorAll('[data-flow]')){
    row.hidden=!row.dataset.flow.toLowerCase().includes(flow.value.trim().toLowerCase())||(kind.selectedIndex>0&&row.dataset.kind!==kind.value);
    if(!row.hidden)hits++;
   }
   app.querySelector('#empty-flow').hidden=!!hits;
  };
  flow.oninput=kind.onchange=filterFlows;filterFlows();
 }
 const menu=app.querySelector('#account-menu');
 if(menu){
  menu.addEventListener('beforetoggle',event=>{
   if(event.newState==='open')requestAnimationFrame(positionAccountMenu);
  });
  menu.addEventListener('click',event=>{
   if(event.target.closest('a'))menu.hidePopover();
  });
 }
 if(path==='/market'||path==='/demand')hydrateList(first==='demand');
 if(path==='/publish/mine'){
  const search=document.querySelector('#publication-search'),status=document.querySelector('#publication-status');
  const update=()=>{const result=document.querySelector('#publication-results');result.innerHTML=listingResults(search.value,status.value);localize(result);};
  search.oninput=update;status.onchange=update;
 }
 if(path==='/orders'){
  const input=document.querySelector('#order-search');
  const filter=document.querySelector('#order-status');
  const draw=()=>document.querySelector('#order-results').innerHTML=tradePages(visibleOrders().filter(x=>(x.title+x.id).toLowerCase().includes(input.value.toLowerCase())&&(filter.value==='全部状态'||filter.value===x.status)));
  const update=()=>{draw();localize(document.querySelector('#order-results'));};
  input.oninput=update;filter.oninput=update;
  for(const tab of app.querySelectorAll('[data-tab]'))tab.onclick=()=>{
   orderTab=tab.dataset.tab;
   for(const t of app.querySelectorAll('[data-tab]'))t.setAttribute('aria-pressed',t===tab);
   update();
  };
 }
 if(first==='admin'&&adminLists[second]&&!third){
  const search=document.querySelector('#admin-search'),filter=document.querySelector('#admin-status'),type=document.querySelector('#admin-type');
  const draw=()=>{const result=document.querySelector('#admin-results');result.innerHTML=adminRows(second,search.value,filter?.value,type?.value);localize(result);};
  search.oninput=draw;
  if(filter)filter.onchange=draw;
  if(type)type.onchange=draw;
 }
 document.documentElement.lang=language;
 document.title=language==='en'?'JSwb3 · App Marketplace':'JSwb3 · 应用交易市场';
 localize(app);
 prepareTradeForm();
 updateSelectionCounts();
 if(path==='/wallet/withdraw'&&cfg.withdraw==='是')document.querySelector('[name=amount]').oninput=e=>document.querySelector('#net').textContent=Number(e.target.value)>cfg.fee?money(Number(e.target.value)-cfg.fee)+' USDT':'—';
}
function storeOrder(o){o.changedAt=new Date().toISOString();o.createdAt??=new Date().toISOString();const index=state.orders.findIndex(x=>x.id===o.id);if(index<0)state.orders.unshift(o);else state.orders[index]=o;save();}
const idFor=prefix=>prefix+'-'+Date.now().toString().slice(-8);
const setOrder=(id,changes)=>{const o=getOrder(id);if(o)storeOrder({...o,...changes});};
function advance(id,status){
 const o=getOrder(id);if(!o)return;
 const allowed={'待对方确认':['待付款','已关闭'],'待报价':['已关闭'],'待商家确认价格':['待付款','已关闭'],'待付款':['待链上确认','已关闭'],'待链上确认':['履约中'],'待验收':['已放款']};
 if(!allowed[o.status]?.includes(status)){flash('当前状态不能执行该操作');return;}
 const actor=demoActor()?.id;
 const permitted=o.status==='待对方确认'?o.invitedId:o.status==='待商家确认价格'?o.sellerId:o.buyerId;
 if(!actor||actor!==permitted){flash('当前账号不能执行该订单操作');return;}
 if(o.status==='待验收'&&state.cases.some(c=>c.order===id&&c.status==='待裁决'))return;
 if(o.status==='待付款'&&o.deadline&&Date.now()>=o.deadline&&status==='待链上确认'){flash('付款已超时');return;}
 if(o.deadline&&Date.now()>=o.deadline&&['待对方确认','待商家确认价格'].includes(o.status)&&status==='待付款'){flash('确认已超时');return;}
 if(status==='已放款')releaseFunds(o);
 const timestamp=new Date().toISOString();
 setOrder(id,{status,...(o.type==='需求订单'&&status==='待付款'?{fee:percent(o.price,cfg.marketRate),deduct:cfg.marketDiscount==='是'}:{}),deadline:status==='待付款'?Date.now()+45*60000:null,
  paymentObservedAt:status==='待链上确认'?timestamp:o.paymentObservedAt,
  paidAt:status==='履约中'?(o.paymentObservedAt||timestamp):o.paidAt});

 if(o.status==='待链上确认'&&status==='履约中'&&!state.deposits.some(x=>x.order===id)){
  state.deposits.unshift({id:idFor('D'),order:id,userId:orderPeople(o).buyerId,chain:o.chain,amount:figures(o).pay,hash:'DEMO-TX-'+id,status:'已核销',createdAt:new Date().toISOString()});
 }
 if(o.type==='需求订单'&&status==='待付款')orderMail(o,o.buyerId,'商家已确认需求，请付款');
 if(o.type==='商品订单'&&status==='履约中')orderMail(o,o.sellerId,'订单已支付，请完成交付');
 audit(id+' → '+status);save();render();flash(status);
}
app.addEventListener('click',async e=>{
 const button=e.target.closest('[data-act]');
 if(!button)return;
 const [action,id,value]=button.dataset.act.split('|');
 if(action==='page'){
  const group=button.closest('[data-paged]'),count=group.querySelector('[data-page-count]');
  const total=Number(count.dataset.total),page=Math.min(total,Math.max(1,Number(count.dataset.page)+(id==='next'?1:-1)));
  count.dataset.page=page;count.textContent=page+' / '+total;
  for(const entry of group.querySelectorAll('[data-page-item]'))entry.hidden=Number(entry.dataset.pageItem)!==page;
  group.querySelector('[data-act="page|prev"]').disabled=page===1;
  group.querySelector('[data-act="page|next"]').disabled=page===total;
 }else if(action==='language'){
  language=language==='en'?'zh-CN':'en';
  try{localStorage.setItem('jswb3-language',language);}catch{}
  render();
 }else if(action==='support-help'){
  flash(id==='微信'?(language==='en'?'Copy the ID and search in WeChat.':'请复制微信号，在微信中搜索添加。'):(language==='en'?'Verify the account or use another channel.':'此账号无法直接跳转，请核对账号或使用其他客服渠道。'));
 }else if(action==='copy'||action==='copy-contact'){
  const valueToCopy=button.dataset.copy||id;
  try{await navigator.clipboard.writeText(valueToCopy);flash('已复制');}
  catch{const field=document.createElement('textarea');field.value=valueToCopy;document.body.append(field);field.select();const ok=document.execCommand('copy');field.remove();flash(ok?'已复制':'复制失败：'+valueToCopy);}
 }else if(action==='contact-add'){
  const group=document.querySelector('#contact-groups');
  const list=group.querySelector('[data-paged]>div'),index=list.children.length;
  const page=Math.floor(index/adminPageSize)+1;
  list.insertAdjacentHTML('beforeend',`<div data-page-item="${page}">${contactGroupFields({},index)}</div>`);
  const count=group.querySelector('[data-page-count]');
  count.dataset.total=page;count.dataset.page=page;count.textContent=page+' / '+page;
  for(const entry of list.children)entry.hidden=Number(entry.dataset.pageItem)!==page;
  group.querySelector('[data-act="page|prev"]').disabled=page===1;
  group.querySelector('[data-act="page|next"]').disabled=true;
  localize(list.lastElementChild);
 }else if(action==='admin-logout'){
  audit('退出后台');save();adminSession='';
  try{sessionStorage.removeItem('jswb3-demo-admin');}catch{}
  adminReturn='/admin';route('/admin/login');
 }else if(action==='listing-cancel'){
  const item=getItem(id);
  if(!item||!listingIsMine(item)||!activeListing(item)){flash('仅发布者可取消未匹配挂单');return;}
  item.cancelledAt=new Date().toISOString();save();render();flash('挂单已取消');
 }else if(action==='logout'){
  demoActorId='';sessionStorage.removeItem('jswb3-demo-actor');loginReturn='/my';profileReturn='';route('/login');
 }else if(action==='cancel-demand'){
  const order=getOrder(id);if(!canCancelDemand(order))return;
  const listing=getItem(order.source);if(listing)listing.cancelledAt=new Date().toISOString();
  setOrder(id,{status:'已取消',deadline:null});audit(id+' → 已取消');save();render();
 }else if(action==='buy'){
  if(!demoActor()){loginReturn='/'+(id.startsWith('d')?'demand':'market')+'/'+id;route('/login');return;}
  const x=getItem(id);
  if(!x||!activeListing(x)||listingIsMine(x)){flash('此挂单已不可用');return;}
  const contact=document.querySelector('[name=matchContact]');
  const channel=app.querySelector('[name=matchType]');
  if(!channel.value){channel.focus();flash('请先选择联系方式类型');return;}
  if(!contact?.value.trim()){contact?.focus();flash('请填写联系方式');return;}
  const demand=id.startsWith('d'),price=Number(demand?x.low:x.price);
  const o=sample(idFor('O'),x.name,demand?'待报价':'待付款',{type:demand?'需求订单':'商品订单',buyerId:demand?x.userId:demoActor().id,sellerId:demand?demoActor().id:x.userId,price,fee:percent(price,cfg.marketRate),deduct:cfg.marketDiscount==='是',source:id,matcherContact:channel.value+' · '+contact.value.trim(),createdAt:new Date().toISOString(),listingAt:x.createdAt,side:x.side||'买家',term:x.term,warrantyDays:x.warrantyDays,counterparty:{email:x.email||userRecord(x.userId)?.email,value:x.contact||x.fields?.contact,channel:x.contactChannel||x.fields?.contactChannel},deadline:Date.now()+45*60000});
  storeOrder(o);orderMail(o,demand?o.buyerId:o.sellerId,demand?'需求已匹配，请提交报价':'商品订单已被拍下，请跟进');save();route('/order/'+o.id);
 }else if(action==='advance')advance(id,value);
 else if(action==='chain'){const o=getOrder(id);if(!o||o.buyerId!==demoActor()?.id||o.status!=='待付款')return;setOrder(id,{chain:value});render();}
 else if(action==='otp'){
  const form=button.closest('form'),field=form.elements.email;
  if(!field.reportValidity())return;
  emailCodes.add(form.dataset.form+'|'+normalizedEmail(field.value));
  flash('演示验证码为 123456');
 }
 else if(action==='login-mode'){
  const scope=button.closest('form');
  for(const pane of scope.querySelectorAll('[data-credential]')){
   const active=pane.dataset.credential===id;
   pane.hidden=!active;
   const input=pane.querySelector('input');
   input.disabled=!active;
   input.required=active;
  }
  for(const choice of scope.querySelectorAll('[data-act^="login-mode|"]')){
   const active=choice===button;
   choice.classList.toggle('primary',active);
   choice.setAttribute('aria-pressed',String(active));
  }
 }
 else if(action==='oauth'){
  if(!oauthProviders.includes(id))return;
  let account=state.users.find(x=>x.demoProvider===id||x.linkedProviders?.includes(id));
  if(!account){
   account={id:nextUserId(),name:id+' 演示用户',role:'普通用户',status:'正常',registration:'注册',loginType:'授权登入',demoProvider:id,email:'',createdAt:new Date().toISOString()};
   account.pendingDraft=true;state.users.push(account);
  }
  if(account.status!=='正常'){flash('账号已冻结');return;}
  signIn(account);
 }
 else if(action==='regions'){
  for(const el of document.querySelectorAll('[name=regions]'))if(!el.closest('label').hidden)el.checked=id==='all'||(id==='invert'&&!el.checked);
  updateSelectionCounts();
 }else if(action==='user-status'){
  const x=state.users.find(u=>u.id===id);x.status=x.status==='冻结'?'正常':'冻结';audit(id+' → '+x.status);save();render();
 }else if(action==='listing-status'){
  const x=getItem(id);x.hidden=!x.hidden;audit(id+' → '+(x.hidden?'已下架':'恢复展示'));save();render();
 }else if(action==='link-remove'){state.links.splice(Number(id),1);audit('删除友情链接');save();render();}
 else if(action==='word-remove'){state.words.splice(Number(id),1);audit('删除敏感词');save();render();}
 else if(action==='word-edit'){
  const form=document.querySelector('[data-form=risk]');form.elements.word.value=state.words[Number(id)];form.elements.index.value=id;form.elements.word.focus();
 }
});
function updateSelectionCounts(){
 const count=document.querySelector('[data-region-count]');
 if(count){const n=document.querySelectorAll('[name=regions]:checked').length;count.textContent=language==='en'?n+' regions selected':'已选择 '+n+' 个地区';}
 const featuresCount=document.querySelector('[data-feature-count]');
 if(featuresCount){const n=document.querySelectorAll('[name=features]:checked').length;featuresCount.textContent=language==='en'?n+' features selected':'已选择 '+n+' 项功能';}
}
app.addEventListener('change', event => {
 const input=event.target;
 if(input.matches('[data-actor-select]')){
  demoActorId=input.value;
  try{sessionStorage.setItem('jswb3-demo-actor',demoActorId);}catch{}
  render();return;
 }
 if(input.name==='initiatorRole'){
  const own=input.form.elements[input.value==='我是买家'?'buyerEmail':'sellerEmail'];
  const other=input.form.elements[input.value==='我是买家'?'sellerEmail':'buyerEmail'];
  if(other.value===demoActor().email){other.value='';checkEscrowEmail(other);}
  own.value=demoActor().email;checkEscrowEmail(own);
 }
 if(input.name==='regions')updateSelectionCounts();
 if(input.name==='warranty'){
  const box=input.form.querySelector('[data-warranty-days]');
  const days=box.querySelector('input');
  const enabled=input.value==='有质保';
  box.hidden=!enabled;
  days.disabled=!enabled;
  days.required=enabled;
  if(!enabled) days.value='';
 }
 if(input.checked && input.name==='features' && ['任意更换 H5 链接','原生包上架'].includes(input.value)){
  for(const other of input.form.querySelectorAll('[name=features]')){
   if(other!==input && ['任意更换 H5 链接','原生包上架'].includes(other.value))other.checked=false;
  }
 }
 if(input.name==='features')updateSelectionCounts();
});
app.addEventListener('input',e=>{if(e.target.matches('[data-escrow-email]'))checkEscrowEmail(e.target);});
function personalCases(){
 return state.cases.filter(c=>myOrders().some(o=>o.id===c.order));
}
function activityCards(){
 const orders=myOrders(),cases=personalCases(),list=[...state.market,...state.demand].filter(listingIsMine);
 const transfers=state.transfers.filter(x=>(x.userId||'U-109')===demoActor().id);
 const credits=orders.filter(o=>(o.status==='已放款'&&o.sellerId===demoActor().id)||(o.status==='已退款'&&o.buyerId===demoActor().id));
 const trades=orders.filter(o=>o.type!=='担保订单'||!['待对方确认','已关闭'].includes(o.status)||o.acceptedAt);
 const invites=orders.filter(o=>o.type==='担保订单');
 const counts=[
  ['/publish/mine','我的发布',list.filter(activeListing).length,list.length],
  ['/wallet','资金中心',transfers.filter(x=>!['已确认','已释放'].includes(x.status)).length,transfers.length+credits.length],
  ['/orders','我的订单',trades.filter(o=>!['已取消','已关闭','已放款','已退款'].includes(o.status)).length,trades.length],
  ['/my/invitations','担保邀请',invites.filter(o=>o.status==='待对方确认').length,invites.length],
  ['/my/cases','售后记录',cases.filter(c=>c.status==='待裁决').length,cases.length]
 ];
 return '<p class="muted">待处理 / 总条数</p><div class="activity">'+counts.map(([url,label,a,b])=>link(url,'<small>'+label+'</small><strong>'+a+'/'+b+'</strong>','card')).join('')+'</div>';
}
function activityHub(){
 return title('我的','',link('/my/profile','个人中心','btn'))+activityCards();
}
function listingSpecs(x){
 const sample=['m1','m4','d1'].includes(x.id);
 const fields=x.fields||(sample?{regions:['中国','日本','美国','新加坡','英国','韩国','德国','法国','加拿大','意大利','澳大利亚','西班牙'],features:['内部跳转','外部跳转'],tracking:'AF'}:{});
 const params=Object.entries({category:'应用分类',package:'包类型或上架方式',tracking:'埋点',features:'功能',account:'账户类型',entity:'注册类型'})
  .filter(([key])=>fields[key]?.length).map(([key,label])=>[label,safe([fields[key]].flat().join(' · '))]);
 const list=fields.regions||[];
 const grid=items=>'<div class="country-grid">'+items.map(name=>'<span><b>'+safe(countryCode.get(name)||'')+'</b><span>'+safe(name)+'</span></span>').join('')+'</div>';
 const more=list.length>8?'<details class="more-regions"><summary><span>'+(language==='en'?'Show more':'查看更多')+' (+'+(list.length-8)+')</span><span>'+(language==='en'?'Show less':'收起')+'</span></summary>'+grid(list.slice(8))+'</details>':'';
 return (list.length?'<h3>'+(language==="en"?"Regions":"上架地区")+' · '+list.length+'</h3>'+grid(list.slice(0,8))+more:'')+(params.length?rows(params):'');
}
function escrowRules(){
 return language==='en'?'Marketplace trades charge '+cfg.marketRate+'% to the selected party. Standalone escrow costs '+cfg.escrowRate+'%, minimum '+cfg.minimum+' USDT. Quotes and confirmation share 45 minutes. Invitations expire in 60 minutes. Pay within 45 minutes of confirmation or receiving instructions. Delivery starts a 24-hour review. Open disputes pause release. Warranty complaints do not pay compensation.':
 '商品与求购担保费为成交价的 '+cfg.marketRate+'%，由指定方承担。独立担保费为本金的 '+cfg.escrowRate+'%，最低 '+cfg.minimum+' USDT。报价与确认共用 45 分钟，担保邀请 60 分钟内有效。生成付款信息、确认求购或接受邀请后须在 45 分钟内付款。交付后 24 小时内可主动验收，无争议到期自动放款。争议暂停放款，质保投诉不赔付。';
}
function clearTradeError(f){
 f.querySelector('.field-error')?.remove();
 const field=f.querySelector('[aria-invalid=true]');
 if(field){field.removeAttribute('aria-invalid');field.removeAttribute('aria-describedby');}
}
function prepareTradeForm(){
 const f=app.querySelector('[data-form=publish],[data-form=escrow]');
 if(!f)return;
 f.noValidate=true;
 f.addEventListener('input',()=>clearTradeError(f));
 const help=f.querySelector('.help');
 if(help)help.onclick=()=>{
  const rules=f.querySelector('#rules');rules.hidden=!rules.hidden;
  help.setAttribute('aria-expanded',String(!rules.hidden));
 };
 const search=f.querySelector('[data-country-filter]');
 if(!search)return;
 search.onkeydown=e=>{if(e.key==='Enter')e.preventDefault();};
 search.oninput=()=>{
  const q=search.value.trim().toLowerCase();
  let n=0;
  for(const box of f.querySelectorAll('[name=regions]')){
   const match=box.value.includes(q)||regionEnglish.get(box.value).toLowerCase().includes(q)||countryCode.get(box.value).toLowerCase()===q;
   box.closest('label').hidden=!match;if(match)n++;
  }
  f.querySelector('[data-matches]').textContent=q?(language==='en'?'Matches: '+n+'. Bulk actions affect matches only.':'匹配 '+n+' 项，批量操作仅影响匹配项'):'';
 };
}
function tradeProblem(field,message){
 const el=document.createElement('span');el.className='field-error';el.id='field-problem';el.setAttribute('role','alert');el.textContent=message;
 field.after(el);field.setAttribute('aria-invalid','true');field.focus();field.scrollIntoView({block:'center'});
}
function checkTradeForm(f){
 clearTradeError(f);
 const search=f.querySelector('[data-country-filter]');
 for(const field of f.elements){
  const region=field===search;
  if(region?f.querySelector('[name=regions]:checked'):(!field.willValidate||field.validity.valid&&(!field.required||field.value.trim())))continue;
  if(field.matches('[data-escrow-email]')&&field.value.trim()){
   checkEscrowEmail(field);
   field.setAttribute('aria-invalid','true');
   field.focus({preventScroll:true});field.scrollIntoView({block:'center'});return false;
  }
  const error=document.createElement('span');error.className='field-error';error.id='field-problem';error.setAttribute('role','alert');
  error.textContent=language==='en'?(region?'Select at least one region.':'Complete this field correctly.'):(region?'请至少选择一个上架地区。':'请填写此项并检查格式。');
  field.after(error);field.setAttribute('aria-invalid','true');field.setAttribute('aria-describedby',error.id);
  field.focus({preventScroll:true});field.scrollIntoView({block:'center'});return false;
 }
 return true;
}

app.addEventListener('submit',async e=>{
 const f=e.target;
 if(!f.matches('[data-form]'))return;
 e.preventDefault();
 if(f.matches('[data-form=publish],[data-form=escrow]')&&!checkTradeForm(f))return;
 const data=new FormData(f),v=Object.fromEntries(data),id=f.dataset.id,action=f.dataset.form;
 const o=getOrder(id);
 const warrantyDays=v.warranty==='有质保'?Number(v.days):0;
 if(v.warranty==='有质保'&&(!Number.isSafeInteger(warrantyDays)||warrantyDays<1)){flash('质保天数须为正整数');return;}
 if(action==='parameters'){
  if(!mayEdit('系统参数')||!confirm('确认保存系统参数？'))return;
  for(const k of Object.keys(cfg))cfg[k]=typeof cfg[k]==='number'?Number(v[k]):v[k];
  audit('修改系统参数');save();render();flash('系统参数已保存');return;
 }
 if(action==='draft-confirm'){
  if(!pendingDemo){route('/login');return;}
  if(!v.terms||!v.privacy)return;
  const user=pendingDemo;pendingDemo=null;
  delete user.pendingDraft;
  user.demoConfirmation={terms:window.s1Drafts.terms.version,privacy:window.s1Drafts.privacy.version,at:new Date().toISOString()};
  signIn(user);return;
 }
 if(action==='admin-login'){
  const account=state.admins.find(x=>x.name===v.adminName.trim()&&x.status==='启用');
  const passwordOk=account?.passwordHash?await passwordDigest(v.password,account.passwordSalt)===account.passwordHash
   :account?.id==='A-001'&&v.password===DEMO_ADMIN_PASSWORD;
  if(!account||!passwordOk||v.otp!==DEMO_ADMIN_CODE||(!account.otpConfigured&&account.id!=='A-001')){flash('管理员凭证不匹配');return;}
  adminSession=account.id;
  try{sessionStorage.setItem('jswb3-demo-admin',adminSession);}catch{}
  audit('登录管理后台',account);save();route(adminReturn);return;
 }
 if(action==='publish'){
  if(!demoActor()?.email){render();return;}
  const demand=id.startsWith('demand');
  if(!v.contact.trim()){flash('请填写联系方式');return;}
  if(Number(demand?v.low:v.price)<cfg.marketMin){flash('挂单交易发布最低金额 '+cfg.marketMin+' USDT');return;}
  if(demand&&Number(v.low)>Number(v.high)){flash('最高预算须大于或等于最低预算');return;}
  if(f.querySelector('[name=regions]')&&!data.getAll('regions').length){flash('请选择至少一个上架地区');return;}
  if(state.words.some(word=>(v.name+v.note).includes(word))){flash('发布信息含有受限词条');return;}
  const x={id:idFor(demand?'d':'m'),userId:demoActor().id,publisherRole:demand?'买家':'商家',email:demoActor().email,contact:v.contact.trim(),contactChannel:v.contactChannel,createdAt:new Date().toISOString(),name:v.name,platform:v.platform,type:publishTypes.find(x=>x[0]===id)[1],seller:demoActor().name,price:Number(v.price),low:Number(v.low),high:Number(v.high),term:v.term+(['app','service'].includes(id)?' 天':' 小时'),side:v.side,warrantyDays,note:v.note,icon:demand?'求':'新',fields:{...v,features:data.getAll('features'),regions:data.getAll('regions')}};
  state[demand?'demand':'market'].unshift(x);save();route((demand?'/demand/':'/market/')+x.id);flash('已提交演示发布');
 }else if(action==='login'){
  const email=normalizedEmail(v.email);
  let account=state.users.find(x=>normalizedEmail(x.email)===email);
  if(account&&account.status!=='正常'){flash('账号已冻结');return;}
  if('password' in v){
   if(!account?.passwordHash||await passwordDigest(v.password,account.passwordSalt)!==account.passwordHash){flash('请输入有效演示凭证');return;}
  }else{
   if(v.code!=='123456'||!emailCodes.delete('login|'+email)){flash('请先获取并填写有效邮箱验证码');return;}
   if(!account){
    account={id:nextUserId(),name:email.split('@')[0],email,role:'普通用户',status:'正常',registration:'注册',loginType:'邮箱注册登入',createdAt:new Date().toISOString()};
    account.pendingDraft=true;state.users.push(account);
   }
  }
  signIn(account);
 }else if(action.startsWith('profile-')){
  const account=demoActor();
  if(!account){render();return;}
  if(action==='profile-name'){
   if(!v.name.trim()){flash('请输入用户名');return;}
   account.name=v.name.trim();
  }else if(action==='profile-password'){
   if(v.password!==v.repeat){flash('两次密码不一致');return;}
   if(account.passwordHash&&await passwordDigest(v.current,account.passwordSalt)!==account.passwordHash){flash('当前密码错误');return;}
   account.passwordSalt=crypto.randomUUID();
   account.passwordHash=await passwordDigest(v.password,account.passwordSalt);
  }else if(action==='profile-link'){
   const email=normalizedEmail(v.email),target=state.users.find(x=>normalizedEmail(x.email)===email);
   const provider=account.demoProvider;
   if(!linkExistingDemo(account)||!v.confirm||v.code!=='123456'||!emailCodes.delete('profile-link|'+email)||!target||target.status!=='正常'||target===account||target.linkedProviders?.includes(provider)){
    flash(language==='en'?'Cannot link this account':'无法关联此账户');return;
   }
   (target.linkedProviders??=[]).push(provider);
   delete account.demoProvider;
   signIn(target);return;
  }else if(action==='profile-email'){
   const email=normalizedEmail(v.email);
   if(account.email||state.users.some(x=>normalizedEmail(x.email)===email)){flash('邮箱已绑定');return;}
   if(v.code!=='123456'||!emailCodes.delete('profile-email|'+email)){flash('请先获取并填写有效邮箱验证码');return;}
   account.email=email;
   if(profileReturn){const destination=profileReturn;profileReturn='';save();route(destination);return;}
  }
  save();render();flash('资料已保存');
 }else if(action==='escrow'){
  const buyer=checkEscrowEmail(f.elements.buyerEmail), seller=checkEscrowEmail(f.elements.sellerEmail);
  if(!buyer||!seller){const field=!buyer?f.elements.buyerEmail:f.elements.sellerEmail;field.focus();field.scrollIntoView({block:'center'});flash(invalidEscrowEmail);return;}
  if(buyer.id===seller.id){tradeProblem(f.elements[v.initiatorRole==='我是买家'?'sellerEmail':'buyerEmail'],'请检查买家/商家邮箱是否正确，请输入正确的邮箱。');return;}
  const isBuyer=v.initiatorRole==='我是买家';
  const initiator=isBuyer?buyer:seller, invited=isBuyer?seller:buyer;
  if(initiator.id!==demoActor()?.id){flash('所选角色的邮箱必须是当前登录账号的绑定邮箱');return;}
  const price=Number(v.price);
  if(v.side==='商家'&&price<cfg.minimum){tradeProblem(f.elements.price,'如果担保费承担方选择商家承担，担保本金不能<'+cfg.minimum);return;}
  if(price<cfg.escrowMin){tradeProblem(f.elements.price,'担保交易发布最低金额 '+cfg.escrowMin+' USDT');return;}
  const now=new Date().toISOString();
  const row=sample(idFor('O'),v.platform+' '+v.service+'担保','待对方确认',{
   type:'担保订单',price,fee:Math.max(percent(price,cfg.escrowRate),cfg.minimum),deduct:cfg.escrowDiscount==='是',side:v.side,term:v.term,warrantyDays,terms:v.terms,
   buyer:v.buyer,seller:v.seller,buyerEmail:buyer.email,sellerEmail:seller.email,buyerId:buyer.id,sellerId:seller.id,
   initiatorId:initiator.id,invitedId:invited.id,listingAt:now,createdAt:now,deadline:Date.now()+60*60000
  });
  storeOrder(row);route('/order/'+row.id);flash('担保邀请已发出');
 }else if(action==='quote'&&['待报价','待商家确认价格'].includes(o?.status)){
  if(o.type!=='需求订单'||o.buyerId!==demoActor()?.id)return;
  if(o.deadline&&Date.now()>=o.deadline){flash('报价已超时');return;}
  if(!/^(0|[1-9][0-9]{0,8})([.][0-9]{1,2})?$/.test(v.price)||Number(v.price)<=0){flash('请输入有效报价');return;}
  const price=Number(v.price);setOrder(id,{price,fee:percent(price,cfg.marketRate),status:'待商家确认价格'});orderMail(o,o.sellerId,'买家已提交报价，请确认需求');save();render();flash('报价已提交，等待商家确认');
 }else if(action==='deliver'&&o?.status==='履约中'){
  if(o.sellerId!==demoActor()?.id){flash('仅商家可提交完工及交付凭证');return;}
  setOrder(id,{proof:v.proof+(v.file?.name?' · '+v.file.name:''),status:'待验收',deadline:Date.now()+24*3600000});render();flash('已开始 24 小时验收');
 }else if(action==='case'&&o){
  if((o.buyerId!==demoActor()?.id||!['履约中','待验收','已放款'].includes(o.status))){flash('仅买家可提交退款或投诉');return;}
  const proofs=data.getAll('proofs').filter(x=>x.name);
  if(proofs.length>10||proofs.some(x=>x.size>5*1024*1024||!x.type.startsWith('image/'))){flash('最多 10 张图片，每张不超过 5 MB');return;}
  if(state.cases.some(x=>x.order===o.id&&x.status==='待裁决')){flash('该订单已有待处理申请');return;}
  const warranty=o.status==='已放款';
  state.cases.unshift({id:idFor('C'),createdAt:new Date().toISOString(),order:o.id,title:v.type,status:'待裁决',reason:v.reason,contact:(v.contactType?v.contactType+' · ':'')+v.contact,other:(v.otherType?v.otherType+' · ':'')+v.other,proofs:proofs.map(x=>x.name),paid:figures(o).pay,warranty,previous:o.status});
  if(!warranty)setOrder(o.id,{status:'仲裁中'});save();route('/order/'+o.id);flash('已提交平台审核');
 }else if(action==='withdraw'){
  const amount=Number(v.amount);
  if(cfg.withdraw!=='是'||!(amount>cfg.fee&&amount<=accountBalance())){flash('金额须大于 '+cfg.fee+' USDT 且不超过可用余额');return;}
  const userId=demoActor().id;adjustBalance(userId,-amount);const x={id:idFor('W'),fee:cfg.fee,userId,createdAt:new Date().toISOString(),amount,chain:v.chain,address:v.address,status:'待客服处理'};
  state.transfers.unshift(x);audit(x.id+' 预留 '+money(amount)+' USDT');save();route('/wallet/transfer/'+x.id);flash('申请已提交，金额已预留');
 }else if(action==='decide'){
  const x=state.cases.find(c=>c.id===id);
  if(!x||x.status!=='待裁决')return;
  x.status=v.decision;x.note=v.note;
  const target=getOrder(x.order);
  if(target&&!x.warranty){
   if(v.decision==='批准全额退款'){adjustBalance(target.buyerId,x.paid);setOrder(target.id,{status:'已退款'});}
   else if(v.decision==='订单从新交付'&&x.previous==='待验收'){
    x.oldProof=target.proof;setOrder(target.id,{status:'履约中',redelivery:true,deadline:null,proof:''});
   }
   else{setOrder(target.id,{status:x.previous||'履约中'});}
  }
  audit(id+' → '+x.status);save();render();flash('裁决已记录');
 }else if(action==='payoutDemo'){
  if(currentAdmin()?.roleId!=='R-001'||!v.alias.trim())return;
  const list=state.payoutWallets||['Nile · A','Nile · B','BSC Testnet · A'];
  const item=v.network+' · '+v.alias.trim();
  if(v.change==='授权'&&!list.includes(item))list.push(item);
  if(v.change==='设为默认'&&list.includes(item))list.unshift(...list.splice(list.indexOf(item),1));
  if(v.change==='撤销授权'&&list.includes(item)&&v.alias.trim()!=='A')list.splice(list.indexOf(item),1);
  state.payoutWallets=list;save();render();
 }else if(action==='transfer'){
  const x=state.transfers.find(w=>w.id===id);
  if(!x||['已确认','已释放'].includes(x.status))return;
  if(v.choice==='审核通过'&&x.status==='待客服处理')x.approver=currentAdmin().id;
  if(v.choice==='领取出款任务'&&(x.status!=='已审核待领取'||x.approver===currentAdmin().id))return;
  const map={'审核通过':'已审核待领取','领取出款任务':'待广播','记录已广播':'已广播','记录广播结果待核查':'广播结果待核查','确认链上成功':'已确认','确认未转出且原交易无法执行':'已释放'};
  if(['记录已广播','确认链上成功'].includes(v.choice)&&!v.tx.trim()){flash('请填写原交易哈希或托管单号');return;}
  x.status=map[v.choice];x.note=v.note;x.tx=v.tx;
  if(x.status==='已释放')adjustBalance(x.userId||'U-109',x.amount);
  audit(id+' → '+x.status);save();render();flash('提现处理已记录');
 }else if(action==='ledger'){
  const x=state.ledger.find(y=>y.id===id);
  if(v.choice==='核验后记录归属'&&!getOrder(v.order)){flash('请输入存在的订单编号');return;}
  x.status=v.choice==='保留待核对'?'待核对':v.choice;x.order=v.choice==='核验后记录归属'?v.order:x.order;x.note=v.note+(v.order?' · '+v.order:'');
  audit(id+' → '+x.status);save();render();flash('记录已保存');
 }else if(action==='security'){
  if(!mayEdit('账号安全'))return;
  const x=userRecord(id),email=v.email.trim().toLowerCase();
  if(state.users.some(y=>y.id!==id&&y.email?.toLowerCase()===email)){flash('邮箱号已被使用');return;}
  if(email===x.email&&!v.password){flash('请修改邮箱或填写新密码');return;}
  if(!confirm('确认修改账号安全信息？'))return;
  if(v.password){x.passwordSalt=crypto.randomUUID();x.passwordHash=await passwordDigest(v.password,x.passwordSalt);}
  x.email=email;emailCodes.clear();
  if(demoActorId===id){demoActorId='';sessionStorage.removeItem('jswb3-demo-actor');}
  audit(id+' 修改账号安全设置');save();render();
 }else if(action==='reprice'){
  if(!mayEdit('订单改价')||!adjustable(o))return;
  const price=Number(v.principal),fee=Number(v.fee);
  if(![v.principal,v.fee].every(x=>/^(0|[1-9]\d{0,8})(\.\d{1,6})?$/.test(x))||price<=0||!v.reason.trim()||o.side==='商家'&&fee>price||price===o.price&&fee===o.fee){flash('请核对本金、费用和改价原因');return;}
  const total=price+(o.side==='买家'?fee:0);
  const retired=[...(o.retired||[]),money(figures(o).pay)];
  const discount=Array.from({length:100},(_,i)=>i/100).find(d=>total>d&&!retired.includes(money(total-d)));
  if(discount===undefined){flash('暂无可用付款金额');return;}
  if(!confirm('确认改价并作废原付款金额？'))return;
  const change={principal:o.price+' → '+price,fee:o.fee+' → '+fee,reason:v.reason.trim(),at:new Date().toISOString()};
  setOrder(id,{price,fee,discount,retired,changes:[change,...(o.changes||[])]});
  audit(id+' 订单改价 · '+change.principal+' / '+change.fee+' · '+change.reason);save();render();
 }else if(action==='user'){
  const x=state.users.find(u=>u.id===id);x.name=v.name;x.role=v.role;audit(id+' 修改资料');save();render();
 }else if(action==='risk'){
  if(v.index==='')state.words.push(v.word);else state.words[Number(v.index)]=v.word;
  save();render();
 }else if(action==='contacts'){
  state.supportContacts=[...f.querySelectorAll('.contact-editor')].map((_,i)=>Object.fromEntries(contactChannels.map(k=>[k,String(v['support-'+i+'-'+k]||'').trim()]))).filter(group=>Object.values(group).some(Boolean));
  audit('保存客服配置');save();render();flash('客服配置已保存');
 }else if(action==='admin-member'||action==='admin-role'){
  const isAdmin=action==='admin-member';
  const collection=isAdmin?state.admins:state.roles;
  const updatedId=id==='new'?idFor(isAdmin?'A':'R'):id;
  const old=collection.find(x=>x.id===id);
  let updated={id:updatedId,name:v.name.trim(),permissions:data.getAll('permissions')};
  if(!isAdmin && currentAdmin()?.roleId!=='R-001'){flash('仅超级管理员可分配权限');return;}
  if(!isAdmin&&id==='R-001'&&!confirm('确认修改超级管理员权限？角色管理始终保留。'))return;
  if(!isAdmin && [['人工补单','入账记录'],['账号安全','用户与商家'],['订单改价','交易订单']].some(([right,view])=>updated.permissions.includes(right)&&!updated.permissions.includes(view))){flash('请同时勾选相应查看权限');return;}
  if(isAdmin){
   const name=v.name.trim();
   if(!name||state.admins.some(a=>a.id!==id&&a.name===name)){flash('管理员用户名必须唯一');return;}
   if((v.setupCode||!old)&&v.setupCode!==DEMO_ADMIN_CODE){flash('请输入正确的演示绑定码');return;}
   const salt=v.newPassword?crypto.randomUUID():old?.passwordSalt;
   updated={id:updatedId,name,email:v.email,roleId:v.roleId,status:v.status,
    otpConfigured:Boolean(v.setupCode||old?.otpConfigured||old?.id==='A-001'),
    passwordSalt:salt,passwordHash:v.newPassword?await passwordDigest(v.newPassword,salt):old?.passwordHash};
  }
  if(isAdmin&&state.admins.filter(a=>a.id!==id&&a.status==='启用').length===0&&updated.status==='停用'){flash('至少保留一个启用的管理员');return;}
  const index=collection.findIndex(x=>x.id===id);
  if(index<0)collection.push(updated);else collection[index]=updated;
  audit((isAdmin?'保存管理员 ':'保存角色 ')+updatedId);save();route('/admin/'+(isAdmin?'admins':'roles'));flash('已保存');
 }
 else if(action==='link'){
  if(!/^https?:\/\//i.test(v.url)){flash('请填写 HTTP 或 HTTPS 链接');return;}
  state.links.push(v);audit('添加友情链接');save();render();
 }
});
window.addEventListener('hashchange',()=>{render();window.scrollTo(0,0);});
function applyEscrowDeadlines(){
 let changed=false;
 const now=Date.now();
 for(const o of state.orders){
  if(!o.deadline||now<o.deadline)continue;
  if(['待对方确认','待报价','待商家确认价格'].includes(o.status)){
   o.status='已关闭';o.deadline=null;audit(o.id+' → '+o.status,null);changed=true;
  }else if(o.status==='待验收'&&!state.cases.some(c=>c.order===o.id&&c.status==='待裁决')){
   o.status='已放款';o.deadline=null;releaseFunds(o);audit(o.id+' → '+o.status,null);changed=true;
  }
 }
 if(changed)save();
 return changed;
}
setInterval(()=>{if(applyEscrowDeadlines()){render();return;}const clock=document.querySelector('#countdown');if(clock){const o=getOrder(clock.dataset.id);if(o)clock.textContent=timeLabel(o);}},1000);
render();

window.addEventListener('resize',positionAccountMenu);
window.addEventListener('scroll',positionAccountMenu,true);
