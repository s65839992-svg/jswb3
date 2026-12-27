let depositStep=0,refundDemo=false;
function depositDemo(){
 const t=(zh,en)=>language==='en'?en:zh;
 const stages=[t('提现审核员 · 确认资金归属','Reviewer · Verify ownership'),t('超级管理员 · 独立审批','Super admin · Review'),t('出款管理员 · 待领取','Payout operator · Claim'),t('登记退款哈希','Register refund hash'),t('核对链上凭证','Check transfer receipt'),refundDemo?t('已原路退款','Refund confirmed'):t('已计入可提现余额','Balance credited')];
 const button=(step,label)=>'<button class="btn primary" data-deposit="'+step+'">'+label+'</button>';
 return title(t('异常款处置','Deposit actions'),t('模拟数据 · 不影响实际资金','Simulation only'),link('/admin/transfers',t('提现队列','Withdrawals'),'btn'))+
 panel(t('重复付款 · 已复核','Duplicate payment · Reviewed'),rows([
 [t('流水号','Deposit'),'IN-028'],[t('网络','Network'),'BSC Testnet'],[t('原金额','Amount'),'49.750000 USDT'],
 [t('原转出地址','Original sender'),t('模拟钱包 D','Demo wallet D')],[t('归属用户','Owner'),'U00999']
 ]))+panel(stages[depositStep],'<p>'+t('余额入账与原路退款互斥。核查期间请勿重复转账。','Choose one action. Do not resend while under review.')+'</p>'+
 (depositStep===0?'<div class="actions">'+button('credit',t('申请计入可提现余额','Request balance credit'))+button('refund',t('申请原路退款','Request refund'))+'</div>':
 rows([[t('处置方式','Action'),refundDemo?t('原路退回钱包 D','Return to wallet D'):t('计入 U00999 可提现余额','Credit U00999')]])+
 [null,button(refundDemo?2:5,t('批准并复验','Approve and verify'))+button(0,t('驳回','Reject')),button(3,t('领取退款','Claim refund')),button(4,t('模拟登记哈希','Simulate registration')),button(5,t('模拟链上核销','Simulate confirmation')),button(0,t('重置演示','Reset demo'))][depositStep]));
}
document.addEventListener('click',event=>{
 const el=event.target.closest('[data-deposit]');
 if(!el)return;
 const next=el.dataset.deposit;
 if(depositStep===0){refundDemo=next==='refund';depositStep=1;}
 else depositStep=Number(next);
 render();
});
