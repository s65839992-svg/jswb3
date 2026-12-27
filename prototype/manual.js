let manualStep=0;
function manualDemo(){
 const t=(zh,en)=>language==='en'?en:zh;
 const steps=[
 [t('超级管理员 · 付款前启用','Super admin · Before payment'),t('启用预发补单验收','Enable staging correction')],
 [t('买家 · 仅转账一次','Buyer · Pay once'),t('模拟测试网转账','Simulate test payment')],
 [t('已收到付款，勿重复支付','Payment detected. Do not resend.'),t('模拟链上最终确认','Simulate finality')],
 [t('超级管理员 · 核实付款归属','Super admin · Check ownership'),t('申请补单','Request correction')],
 [t('超级管理员 · 复验原交易','Super admin · Verify receipt again'),t('批准核销并开始交付','Approve and start delivery')],
 [t('已核销 · 待交付','Credited · Awaiting delivery'),t('重置演示','Reset demo')]
 ];
 return title(t('预发人工补单验收','Staging payment correction'),t('仅演示，勿转账','Demo only. Do not send funds.'),link('/admin/orders',t('交易订单','Orders'),'btn'))+
 panel('B16-MANUAL',rows([[t('类型','Type'),t('出售开发者账户','Developer account sale')],[t('网络','Network'),'BEP20 · BSC Testnet'],[t('模拟金额','Example amount'),'49.63 USDT'],[t('启用范围','Scope'),t('仅此订单','This order only')]]))+
 panel(steps[manualStep][0],'<p>'+t('付款前输入 B16-MANUAL 启用。申请与批准分别查链，批准后等待交付，余额不变。','Enable with B16-MANUAL before payment. Both steps verify the receipt. Approval starts delivery without changing balances.')+'</p>'+
 '<button class="btn primary" data-manual-step>'+steps[manualStep][1]+'</button>');
}
document.addEventListener('click',event=>{
 if(event.target.closest('[data-manual-step]')){manualStep=(manualStep+1)%6;render();}
});
