import { financeAuthority } from "./authority.js";
import { clean,json,requireCondition,uid,sessionDigest } from "../worker/auth/http.js";
import { checkFinanceActor,requireAdmin } from "../worker/auth/admin.js";
import { configurations,payoutFailure,payoutReceipt,verifyIncoming } from "../orders/chain.js";
import { listingId } from "../listings/service.js";
import { wallets } from "./wallets.js";

const guard=value=>requireCondition(value,409,"deposit_conflict");
const route=ref=>json({ok:true,destination:"/admin/deposits?id="+ref});
const verified=body=>requireCondition(body.verified==="yes",400,"invalid");
const sourceAllowed=`NOT EXISTS(SELECT 1 FROM payout_wallets p WHERE p.network=e.network
  AND p.token=e.token AND p.address=?5)`;

async function proof(context,event,kind){
  let result;
  try { result=await verifyIncoming(context.env,event,true); }
  catch(error){
    console.warn("deposit proof",event.network,payoutFailure(error));
    requireCondition(false,503,"deposit_rpc");
  }
  requireCondition(result && (kind!=="refund" || result.direct),409,"deposit_proof");
  return result.sender;
}

export async function depositAction(context,body){
  const {db}=context;
  const {action}=body;
  requireCondition(["request","approve","reject","claim","register"].includes(action),400,"invalid");
  const permission=action==="request"?"withdrawals.review":
    ["approve","reject"].includes(action)?"owner":"withdrawals.manage";
  async function authorize(){
    const actor=await requireAdmin(context,permission);
    await requireAdmin(context,"finance.read");
    checkFinanceActor(actor,body);
    return actor;
  }
  const actor=await authorize();
  const session=await sessionDigest(context.request,"admin");
  const ref=listingId(body.ref);
  const reason=clean(body.reason??"",500);
  verified(body);
  if(["request","approve","reject"].includes(action)) requireCondition(reason,400,"invalid");
  if(action==="request"){
    requireCondition(!actor.owner,403,"forbidden");
    requireCondition(/^\d+$/.test(body.previous)&&Number.isSafeInteger(Number(body.previous)),400,"invalid");
    const {kind}=body;
    requireCondition(["credit","refund"].includes(kind),400,"invalid");
    const event=await db.prepare("SELECT * FROM disposable_deposits WHERE ref=?").bind(ref).first();
    guard(event && event.tx===body.tx && String(event.event_index)===body.index);
    let beneficiary=null;
    if(kind==="credit"){
      beneficiary=Number(String(body.beneficiary).slice(1));
      requireCondition(Number.isSafeInteger(beneficiary)&&beneficiary>0&&uid(beneficiary)===body.beneficiary,400,"invalid");
    }
    const source=await proof(context,event,kind);
    await authorize();
    guard(await db.prepare(`INSERT INTO deposit_actions(network,tx,event_index,token,destination,source,height,micros,kind,beneficiary,applicant,evidence,state)
      SELECT e.network,e.tx,e.event_index,e.token,e.address,?5,e.block_height,e.final_micros,?6,?7,?8,?9,'pending'
      FROM disposable_deposits e WHERE ${financeAuthority(permission,15,{actor:8,reviewerOnly:true})} AND e.ref=?1 AND e.tx=?2 AND e.event_index=?3 AND e.final_micros=?4
        AND ${sourceAllowed} AND e.network=?10 AND e.token=?11 AND e.address=?12 AND e.block_height=?13
        AND coalesce((SELECT max(d.id) FROM deposit_actions d WHERE d.network=e.network AND d.tx=e.tx AND d.event_index=e.event_index),0)=?14
        AND (?7 IS NULL OR e.order_id IS NULL OR EXISTS(SELECT 1 FROM orders o WHERE o.id=e.order_id AND o.buyer=?7))
        AND (?7 IS NULL OR EXISTS(SELECT 1 FROM users u WHERE u.id=?7 AND u.frozen=0))
      ON CONFLICT DO NOTHING RETURNING id`).bind(ref,event.tx,event.event_index,event.final_micros,source,kind,
        beneficiary,actor.id,reason,event.network,event.token,event.address,event.block_height,Number(body.previous),session).first());
    return route(ref);
  }
  const id=listingId(body.id);
  const item=await db.prepare(`SELECT d.* FROM deposit_actions d JOIN chain_events e USING(network,tx,event_index)
    WHERE e.rowid=? AND d.id=?`).bind(ref,id).first();
  guard(item);
  requireCondition(item.applicant!==actor.id,403,"forbidden");
  let changed;
  if(action==="reject"){
    changed=await db.prepare(`UPDATE deposit_actions SET state='rejected',approver=?1,decision=?2,decided=unixepoch()
      WHERE id=?3 AND state='pending' AND ${financeAuthority(permission,4,{actor:1})} RETURNING id`).bind(actor.id,reason,id,session).first();
  } else if(action==="approve"){
    guard(item.state==="pending");
    const event=await db.prepare("SELECT * FROM disposable_deposits WHERE ref=?").bind(ref).first();
    guard(event && event.tx===item.tx && await proof(context,event,item.kind)===item.source);
    await authorize();
    changed=await db.prepare(`UPDATE deposit_actions SET approver=?2,decision=?3,decided=unixepoch(),
      state=CASE kind WHEN 'credit' THEN 'credited' ELSE 'approved' END,
      posted=CASE WHEN kind='credit' THEN unixepoch() END
      WHERE id=?1 AND ${financeAuthority(permission,6)} AND state='pending' AND applicant<>?2 AND source=?5
      AND (beneficiary IS NULL OR EXISTS(SELECT 1 FROM users WHERE id=beneficiary AND frozen=0))
      AND EXISTS(SELECT 1 FROM disposable_deposits e WHERE e.ref=?4 AND ${sourceAllowed}
        AND e.tx=deposit_actions.tx AND e.network=deposit_actions.network AND e.event_index=deposit_actions.event_index
        AND e.token=deposit_actions.token AND e.address=destination AND e.block_height=height AND e.final_micros=micros)
      RETURNING id`).bind(id,actor.id,reason,ref,item.source,session).first();
  } else {
    requireCondition(actor.id!==item.approver,403,"forbidden");
    if(action==="claim"){
      changed=await db.prepare(`UPDATE deposit_actions SET state='processing',handler=?1,started=unixepoch()
        WHERE id=?2 AND ${financeAuthority(permission,3,{actor:1})} AND state='approved' AND kind='refund' AND handler IS NULL
        AND NOT EXISTS(SELECT 1 FROM payout_wallets p WHERE p.address=source AND p.network=deposit_actions.network)
        RETURNING id`).bind(actor.id,id,session).first();
    } else {
      const hash=clean(body.hash,66)?.toLowerCase();
      requireCondition(/^0x[0-9a-f]{64}$/.test(hash),400,"invalid");
      changed=await db.prepare(`UPDATE deposit_actions SET state='broadcast',refund_tx=?3,issue=NULL
        WHERE id=?1 AND ${financeAuthority(permission,5)} AND handler=?2 AND kind='refund' AND state IN ('processing','checking') AND refund_tx IS NULL
        AND NOT EXISTS(SELECT 1 FROM withdrawals WHERE network=?4 AND tx=?3)
        AND NOT EXISTS(SELECT 1 FROM payout_cases WHERE network=?4 AND (tx=?3 OR replacement=?3))
        AND NOT EXISTS(SELECT 1 FROM chain_events WHERE network=?4 AND tx=?3)
        AND NOT EXISTS(SELECT 1 FROM deposit_actions WHERE network=?4 AND refund_tx=?3)
        RETURNING id`).bind(id,actor.id,hash,item.network,session).first();
    }
  }
  guard(changed);
  return route(ref);
}

export async function reconcileRefunds(env){
  const db=env.DB;
  await db.prepare("UPDATE deposit_actions SET state='checking',issue='timeout' WHERE state='processing' AND started<=unixepoch()-1800").run();
  const {results}=await db.prepare(`SELECT * FROM deposit_actions WHERE state IN ('broadcast','checking')
    AND refund_tx IS NOT NULL ORDER BY checked,id LIMIT 4`).all();
  for(const row of results){
    const config=configurations(env).find(c=>c.network===row.network&&c.token===row.token&&c.address===row.destination);
    let receipt="configuration";
    if(config){
      try {
        receipt=await payoutReceipt(config,{...row,tx:row.refund_tx,recipient:row.source,sender:row.destination,
          amount:row.micros,fee:0,delivered:0},await wallets(db,config));
      } catch {receipt="unavailable";}
    }
    const transfer=typeof receipt==="object"?receipt:null;
    const issue=transfer?(transfer.issue || (transfer.walletId===null?"unauthorized":null)):receipt;
    await db.prepare(`UPDATE deposit_actions SET state=CASE WHEN ?1 IS NULL THEN 'refunded' ELSE 'checking' END,
      checked=unixepoch(),issue=?1,actual_sender=?2,confirmed_block=?3,posted=CASE WHEN ?1 IS NULL THEN unixepoch() END
      WHERE id=?4 AND refund_tx=?5 AND state IN ('broadcast','checking')
      AND (?1 IS NOT NULL OR ((?2=destination OR EXISTS(SELECT 1 FROM payout_wallets p
        WHERE p.id=?6 AND p.address=?2 AND p.network=deposit_actions.network AND p.token=deposit_actions.token AND revoked IS NULL))
        AND NOT EXISTS(SELECT 1 FROM payout_wallets p WHERE p.address=source AND p.network=deposit_actions.network)
        AND NOT EXISTS(SELECT 1 FROM chain_events e WHERE e.network=deposit_actions.network AND e.tx=?5)))`)
      .bind(issue,transfer?.sender??null,transfer?.height??null,row.id,row.refund_tx,transfer?.walletId??null).run();
  }
}
