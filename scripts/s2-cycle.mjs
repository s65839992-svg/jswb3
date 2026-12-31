// Explicit test harness only. No scheduled export, transport, credentials or public route.
import {profile} from "./s2-mock-chain.mjs";
import {scan,expireUnreserved} from "../apps/orders/chain.js";
import {expireQuotes} from "../apps/matching/store.js";
import {settleDue} from "../apps/orders/fulfillment.js";
import {reconcile} from "../apps/finance/service.js";
import {reconcileRefunds} from "../apps/finance/deposits.js";

const titles={
  warranty_open:["质保投诉已登记","Warranty complaint recorded"],
  warranty_closed:["质保投诉已处理，请查看结果","Warranty complaint resolved. Check the outcome"],
  paid:["订单已付款，请核对履约进度","Payment recorded. Check order progress"],
  delivery:["商家已交付，请及时验收","Delivery submitted. Review promptly"],
  refund:["退款已计入买方余额","Refund credited to the buyer balance"],
  settled:["订单已结算","Order settled"],
  withdraw_pending:["提现申请已预留资金","Withdrawal funds reserved"],
  withdraw_checking:["提现异常，正在核查，请勿重复申请","Withdrawal under review. Do not retry"],
  withdraw_paid:["提现已核销","Withdrawal verified"],
  withdraw_released:["提现预留已释放","Withdrawal reservation released"]
};
export function previewMail(row){
  const [zh,en]=titles[row.kind];
  const type=row.kind.startsWith("withdraw_")?["提现","Withdrawal"]:["订单","Order"];
  if(!Number.isSafeInteger(row.ref)||row.ref<1)throw Error("mail_reference");
  const warning="仅限模拟资金，请勿转账。付款只能在平台内操作。 / Test funds only. Do not transfer. Pay only on platform.";
  const destination=row.kind.startsWith("withdraw_")?"/s2/statement":"/s2/history#order-"+row.ref;
  const html=`<main style="background:#f1f5f9;padding:20px"><header style="background:linear-gradient(115deg,#1849bc,#6139b6);padding:16px;color:white"><strong>JSwb3</strong><h1>${zh} / ${en}</h1></header>
    <section style="background:white;padding:16px">${type[0]} / ${type[1]} #${row.ref}
    <p><a href="${destination}">登录个人中心核对 / Check your account</a></p></section><footer>${warning}</footer></main>`;
  return {key:"fixture-"+row.id,account:row.account,fromName:"JSwb3",html,subject:"[JSwb3] "+zh+" / "+en,
    text:type[0]+" #"+row.ref+" · "+zh+"。请登录个人中心核对，切勿向他人提供验证码。\n"+
      type[1]+" #"+row.ref+" · "+en+". Check your account. Never share verification codes.\n"+warning};
}
const isolated="EXISTS(SELECT 1 FROM app_metadata WHERE key='environment' AND value='s2-isolated')";
export async function cycle(db,adapter,inbox,{pages=3,mailFaults=new Map(),continuous=false}={}){
  if(!Number.isInteger(pages)||pages<1||pages>10||!(mailFaults instanceof Map))throw Error("limits");
  if(!(inbox instanceof Map)||typeof adapter?.read?.mock?.callCount!=="function"||globalThis.fetch!==adapter.read||
     !await db.prepare("SELECT 1 WHERE "+isolated).first())throw Error("isolated_only");
  const lease=crypto.randomUUID();
  const lock=await db.prepare(`INSERT INTO s2_runner VALUES(1,?,unixepoch()+180)
    ON CONFLICT(id) DO UPDATE SET lease=excluded.lease,expires=excluded.expires
    WHERE expires<=unixepoch() RETURNING lease`).bind(lease).first();
  if(!lock)return {busy:true};
  try{
    const policy=()=>db.prepare(`SELECT revision,stage,stopped AS stops,
      EXISTS(SELECT 1 FROM launch_stops WHERE operation IN ('credit','BEP20')) stopped
      FROM launch_current WHERE ${isolated} AND EXISTS(SELECT 1 FROM s2_runner WHERE lease=? AND expires>unixepoch())
      AND EXISTS(SELECT 1 FROM launch_history WHERE stage='S2')`).bind(lease).first();
    const initial=await policy();
    if(!initial)return {idle:true};
    const check=async()=>{
      const current=await policy();
      if(current?.revision!==initial.revision||globalThis.fetch!==adapter.read)throw Error("cycle_changed");
    };
    const observe=initial.stage!=="S2"||initial.stopped===1;
    const env={DB:db,BEP20_RPC:profile.rpc,BEP20_ADDRESS:profile.address,BEP20_TOKEN:profile.token,BEP20_START_BLOCK:String(profile.start)};
    const save=async event=>{
      if(!event.final)return;
      await check();
      const saved=await db.prepare(`INSERT INTO s2_observed(tx,idx,height,raw,decimals,block_time) VALUES(?,?,?,?,?,?)
        ON CONFLICT(tx,idx) DO UPDATE SET tx=excluded.tx WHERE height=excluded.height AND raw=excluded.raw
        AND decimals=excluded.decimals AND block_time=excluded.block_time RETURNING idx`)
        .bind(event.tx,event.index,event.height,event.raw,event.decimals,event.time).first();
      if(!saved)throw Error("observation_conflict");
    };
    // During recovery, compare the observed page before allowing financial processing.
    const count=async table=>(await db.prepare("SELECT count(*) n FROM "+table).first()).n;
    const stops=JSON.parse(initial.stops);
    const paused=await db.prepare("SELECT * FROM s2_forks WHERE cleared IS NULL").first();
    if((paused||initial.stage==="S1")&&await count("s2_inflight")){
      if(!adapter.dual||!adapter.peer)throw Error("inflight_dual_required");
      await check();
      await adapter.dual(async()=>{
        // Only existing broadcasts. Unknown receipts stay frozen and cannot be reclaimed.
        await reconcile(env);
        await check();
        await reconcileRefunds(env);
      },paused?.height??null);
      if(paused&&await count("s2_inflight"))throw Error("inflight_review");
    }
    if(paused){
      const proposal=await db.prepare(`SELECT q.id FROM s2_fork_requests q JOIN s2_investigations i ON i.request=q.id
        JOIN s2_fork_ready r ON r.incident=q.incident WHERE q.incident=? AND q.id=(SELECT max(id) FROM s2_fork_requests WHERE incident=q.incident)`).bind(paused.id).first();
      if(proposal){
        if(!adapter.dual||!adapter.peer)throw Error("peer_required");
        await adapter.dual(async()=>{
          const rpc=async(method,params)=>{
            const response=await adapter.read(profile.rpc,{method:"POST",body:JSON.stringify({method,params,jsonrpc:"2.0",id:1})});
            return (await response.json()).result;
          };
          const height="0x"+paused.height.toString(16);
          const header=await rpc("eth_getBlockByNumber",[height,false]);
          const final=await rpc("eth_getBlockByNumber",["finalized",false]);
          const logs=await rpc("eth_getLogs",[{address:profile.token,fromBlock:height,toBlock:"0x"+Number(final.number).toString(16)}]);
          const anchor=await db.prepare("SELECT hash FROM s2_checkpoints WHERE height=?").bind(paused.height).first();
          if(Number(header.number)!==paused.height||header.hash!==paused.observed||anchor?.hash!==paused.expected||
            !Number.isSafeInteger(Number(final.number))||Number(final.number)<paused.height||
            Number(final.number)-paused.height>=2000||!Array.isArray(logs)||logs.length)throw Error("impact_review");
          await check();
          await db.batch([
            db.prepare("INSERT INTO s2_reanchors(incident,request,height,hash) VALUES(?,?,?,?)")
              .bind(paused.id,proposal.id,paused.height,paused.observed),
            db.prepare("UPDATE s2_forks SET cleared=unixepoch() WHERE id=? AND cleared IS NULL").bind(paused.id)
          ]);
        });
        return {reanchored:paused.height,processed:0};
      }
    }
    // Cross-check the last finalized checkpoint and the full event set before writes.
    let verifiedIncident;
    const verifyPage=async({prior,finalHeight,block,logs,filter})=>{
      await check();
      const anchor=await db.prepare("SELECT * FROM s2_checkpoints WHERE height<=? ORDER BY height DESC LIMIT 1").bind(prior).first();
      const incident=await db.prepare("SELECT * FROM s2_forks WHERE cleared IS NULL").first();
      if(incident&&!await db.prepare("SELECT 1 FROM s2_fork_ready WHERE incident=?").bind(incident.id).first())throw Error("review_required");
      if(!adapter.peer&&!anchor&&!incident&&!continuous)return;
      if(!adapter.peer)throw Error("peer_required");
      const hex=n=>"0x"+n.toString(16);
      let current;
      for(const height of new Set([incident?.height??prior,anchor?.height??prior,finalHeight])){
        const [a,b]=await Promise.all([block(hex(height)),adapter.peer("eth_getBlockByNumber",[hex(height),false])]);
        if(height===finalHeight)current=a;
        const expected=incident?.height===height?incident.expected:anchor?.height===height?anchor.hash:a?.hash;
        if(/^0x[0-9a-f]{64}$/.test(expected)&&[a,b].every(x=>Number(x?.number)===height&&/^0x[0-9a-f]{64}$/.test(x.hash))
          &&(a.hash!==expected||b.hash!==expected)){
          if(!incident)await db.prepare("INSERT OR IGNORE INTO s2_forks(height,expected,observed) VALUES(?,?,?)")
            .bind(height,expected,a.hash!==expected?a.hash:b.hash).run();
          throw Error("fork_conflict");
        }
        if(Number(a?.number)!==height||Number(b?.number)!==height||!/^0x[0-9a-f]{64}$/.test(a?.hash)||
          a.hash!==b.hash||a.timestamp!==b.timestamp||anchor?.height===height&&anchor.hash!==a.hash)throw Error("fork_conflict");
      }
      if(continuous){
        // Verify even empty blocks before accepting a new cursor. No fallback on a missing header.
        let previous;
        for(let height=prior;height<=finalHeight;height++){
          const tag=hex(height);
          const [a,b]=await Promise.all([block(tag),adapter.peer("eth_getBlockByNumber",[tag,false])]);
          if(!a||!b||Number(a.number)!==height||a.number!==b.number||a.timestamp!==b.timestamp||
            !/^0x[0-9a-f]{64}$/.test(a.hash)||a.hash!==b.hash||a.parentHash!==b.parentHash||
            (previous&&a.parentHash!==previous))throw Error("header_gap");
          if(height===prior&&anchor?.height===prior&&a.hash!==anchor.hash)throw Error("fork_conflict");
          previous=a.hash;
        }
        if(previous!==current.hash)throw Error("fork_conflict");
      }
      const solid=await adapter.peer("eth_getBlockByNumber",["finalized",false]);
      if(!Number.isSafeInteger(Number(solid?.number))||Number(solid.number)<finalHeight)throw Error("peer_behind");
      const other=await adapter.peer("eth_getLogs",[filter]);
      const canonical=rows=>JSON.stringify(rows.map(l=>[l.transactionHash,l.logIndex,l.blockHash,l.blockNumber,
        l.address,l.topics,l.data,!!l.removed]).sort());
      if(!Array.isArray(other)||canonical(other)!==canonical(logs))throw Error("node_gap");
      await check();
      if(incident){
        if(!anchor||incident.height>finalHeight||incident.expected!==(
          await db.prepare("SELECT hash FROM s2_checkpoints WHERE height=?").bind(incident.height).first())?.hash)
          throw Error("unanchored_conflict");
        verifiedIncident=incident.id;
      }
      if(!await db.prepare(`INSERT INTO s2_anchors VALUES(?,?) ON CONFLICT(height) DO NOTHING RETURNING height`)
        .bind(finalHeight,current.hash).first()){
        const priorHash=await db.prepare("SELECT hash FROM s2_checkpoints WHERE height=?").bind(finalHeight).first();
        if(priorHash.hash!==current.hash)throw Error("fork_conflict");
      }
    };
    let page,processed=0;
    const beforeApply=async(events,{finalHeight,more})=>{
      await check();
      const due=await db.prepare("SELECT * FROM s2_unreplayed WHERE height<=? OR ?=0")
        .bind(finalHeight,Number(more)).all();
      const seen=new Map(events.filter(e=>e.final).map(e=>[e.tx+"/"+e.index,e]));
      for(const row of due.results){
        const event=seen.get(row.tx+"/"+row.idx);
        if(!event||event.raw!==row.raw||event.height!==row.height||event.time!==row.block_time||
          event.decimals!==row.decimals)throw Error("replay_gap");
      }
    };
    do{
      await check();
      if(observe){
        const cursor=await db.prepare("SELECT height FROM s2_watch_cursor").first();
        page=await scan(db,profile,{verifyPage,observe:save,watchHeight:cursor?.height});
        await check();
        await db.prepare(`INSERT INTO s2_watch_cursor VALUES(1,?)
          ON CONFLICT(id) DO UPDATE SET height=max(height,excluded.height)`).bind(page.finalHeight).run();
      }else{
        page=await scan(db,profile,{verifyPage,beforeApply});
        if(await db.prepare("SELECT 1 FROM s2_unreplayed WHERE height<=? LIMIT 1").bind(page.finalHeight).first())
          throw Error("replay_gap");
      }
      if(verifiedIncident){
        await check();
        if(!await db.prepare("UPDATE s2_forks SET cleared=unixepoch() WHERE id=? AND cleared IS NULL RETURNING id").bind(verifiedIncident).first())
          throw Error("incident_changed");
        verifiedIncident=null;
      }
      processed++;
    }while(page.more&&processed<pages);
    if(initial.stage==="S2"){
      // A payout stop prevents new claims. Existing broadcasts still require proof.
      const tasks=[()=>reconcile(env),()=>reconcileRefunds(env)];
      if(!observe&&!page.more){
        if(!stops.includes("order"))tasks.push(()=>expireUnreserved(db));
        if(!stops.includes("quote"))tasks.push(()=>expireQuotes(db,Math.floor(Date.now()/1000)));
        if(!stops.includes("settle"))tasks.push(()=>settleDue(db));
      }
      for(const task of tasks){await check();await task();}
    }
    await check();
    const pending=await db.prepare("SELECT * FROM s2_retry_queue ORDER BY id LIMIT 50").all();
    for(const row of pending.results){
      await check();
      const mail=previewMail(row);
      let outcome=mailFaults.get(row.id)??"accepted";
      if(!["temporary","timeout","bounce","accepted"].includes(outcome))throw Error("fault");
      // A timeout models acceptance followed by a lost acknowledgement.
      if(await db.prepare("SELECT 1 FROM s2_local_accept WHERE mail=?").bind(row.id).first())outcome="accepted";
      else if(inbox.has(mail.key)){
        if(JSON.stringify(inbox.get(mail.key))!==JSON.stringify(mail))throw Error("receipt_conflict");
        outcome="accepted";
      }
      if(outcome==="accepted"||outcome==="timeout"){
        const claimed=await db.prepare("INSERT OR IGNORE INTO s2_local_accept(mail) VALUES(?) RETURNING mail").bind(row.id).first();
        if(claimed&&!inbox.has(mail.key))inbox.set(mail.key,mail);
      }
      if(row.state==="review"){
        await db.prepare(`INSERT INTO s2_retry_results SELECT a.id,? FROM s2_adjustments a
          JOIN s2_signoffs s ON a.id=s.adjustment WHERE a.target=? AND a.kind='redeliver' AND s.verdict='approve'
          AND NOT EXISTS(SELECT 1 FROM s2_retry_results x WHERE x.adjustment=a.id) ORDER BY a.id LIMIT 1`)
          .bind(outcome==="accepted"?"accepted":"failed",row.id).run();
        continue;
      }
      await db.prepare(`INSERT INTO s2_mail_attempts(mail,attempt,outcome,created,next_try)
        SELECT id,attempts+1,?1,unixepoch(),CASE WHEN attempts<3 AND ?1 IN ('temporary','timeout')
        THEN unixepoch()+30*(1<<attempts) END FROM s2_delivery_state
        WHERE id=?2 AND state='pending' AND attempts=?3 AND coalesce(next_try,0)<=unixepoch()
        AND EXISTS(SELECT 1 FROM s2_runner WHERE lease=?4 AND expires>unixepoch())`)
        .bind(outcome,row.id,row.attempts,lease).run();
    }
    return {observe,processed,more:page.more,height:page.finalHeight,
      unreplayed:await count("s2_unreplayed"),inflight:await count("s2_inflight"),
      openLosses:await count("s2_loss_ledger WHERE remaining>0"),exceptions:await count("s2_exceptions"),gaps:await count("s2_balances WHERE mismatch=1"),
      pendingMail:await count("s2_delivery_state WHERE state='pending'"),
      reviewMail:await count("s2_delivery_state WHERE state='review'")};
  }finally{
    await db.prepare("DELETE FROM s2_runner WHERE lease=?").bind(lease).run();
  }
}
