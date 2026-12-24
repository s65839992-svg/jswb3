let recoveryStep=0;
function recoveryDemo(){
 const t=(zh,en)=>language==='en'?en:zh;
 const stages=[
  t('提现审核员 · 核实款项归属','Reviewer · Verify ownership'),
  t('超级管理员 · 独立复核','Super admin · Review evidence'),
  t('出款管理员 · 重新领取','Payout operator · Claim again'),
  t('等待新交易确认','Awaiting new confirmation'),
  t('已结清 · 原交易保留','Settled · Original evidence retained')
 ];
 const actions=[t('申请重新出款','Request retry'),t('批准重新出款','Approve retry'),t('重新领取','Claim again'),t('模拟正确到账','Simulate payment'),t('重置演示','Reset demo')];
 return title(t('出款异常回流','Returned payout'),t('R-018 · 模拟数据，操作不影响资金','R-018 · Simulation only'),link('/admin/transfers',t('提现队列','Withdrawals'),'btn'))+
 panel(t('原交易 · 已隔离','Original transaction · Isolated'),rows([
 [t('实际资金流向','Actual transfer'),t('非授权 C → 平台 A','Unauthorized C → Platform A')],
 [t('应收地址','Intended recipient'),'U'],
 [t('关联入账流水','Linked deposit'),'IN-018 · 2.50 USDT'],
 [t('入账限制','Restrictions'),t('禁止认领、补单或计入收入','No claims, order credits or revenue')]
 ]))+panel(stages[recoveryStep],rows([
 [t('预留金额','On hold'),recoveryStep===4?'0 USDT':'5.00 USDT'],
 [t('手续费 · 仅一次','Fee · Once'),'2.50 USDT'],
 [t('尚需支付','Outstanding'),recoveryStep===4?'0 USDT':'2.50 USDT']
 ])+'<p>'+t('核实 C 的资金归属、入账凭证及 U 未收款，排除在途重复付款。有疑问时保持冻结。','Verify ownership of C’s funds, the deposit and non-payment to U. Keep on hold if another transfer may be pending.')+'</p>'+
 '<button class="btn primary" data-recovery-next>'+actions[recoveryStep]+'</button>');
}
document.addEventListener('click',event=>{
 if(event.target.closest('[data-recovery-next]')){
  recoveryStep=(recoveryStep+1)%5;
  render();
 }
});
