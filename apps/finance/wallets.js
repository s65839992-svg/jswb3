import { clean,json,requireCondition } from "../worker/auth/http.js";
import { checkFinanceActor,requireAdmin } from "../worker/auth/admin.js";
import { configurations } from "../orders/chain.js";
import { listingId } from "../listings/service.js";
import { destination } from "./destination.js";

export async function wallets(db,config) {
  const {network,token,address}=config;
  const {results}=await db.prepare("SELECT id,address,added,preferred FROM payout_wallets WHERE network=? AND token=? AND revoked IS NULL ORDER BY preferred DESC,id DESC").bind(network,token).all();
  const extra=results.filter(w=>w.address!==address);
  const base={id:0,address,added:0};
  return extra[0]?.preferred?[...extra,base]:[base,...extra];
}

const success=()=>json({ok:true,destination:"/admin/withdrawals"});
export async function manageWallet(context,body) {
  const admin=await requireAdmin(context,"owner");
  checkFinanceActor(admin,body);
  const {db,env}=context;
  const config=configurations(env).find(c=>c.network===body.network);
  requireCondition(config,400,"invalid");
  const {network,token,address}=config;
  const wallet=await destination(network,body.address);
  requireCondition(![address,token,"0x"+"0".repeat(40)].includes(wallet),400,"address_invalid");
  let changed;
  if(body.action==="add"){
    requireCondition(["0","1"].includes(body.preferred),400,"invalid");
    changed=await db.prepare(`INSERT INTO payout_wallets(network,token,address,preferred,creator)
      SELECT ?1,?2,?3,?4,?5 WHERE (SELECT count(*) FROM payout_wallets WHERE network=?1 AND token=?2 AND revoked IS NULL)<20
      AND NOT EXISTS(SELECT 1 FROM withdrawals WHERE network=?1 AND token=?2 AND recipient=?3 AND status NOT IN ('paid','released'))
      ON CONFLICT DO NOTHING RETURNING id`).bind(network,token,wallet,Number(body.preferred),admin.id).first();
  } else {
    requireCondition(body.action==="revoke",400,"invalid");
    changed=await db.prepare("UPDATE payout_wallets SET revoked=unixepoch(),revoker=? WHERE id=? AND network=? AND token=? AND address=? AND revoked IS NULL RETURNING id")
      .bind(admin.id,listingId(body.id),network,token,wallet).first();
  }
  requireCondition(changed,409,"withdraw_conflict");
  return success();
}

export async function reviewSender(context,body) {
  const first=body.stage==="attest";
  requireCondition(first||body.stage==="countersign",400,"invalid");
  const admin=await requireAdmin(context,first?"withdrawals.review":"owner");
  await requireAdmin(context,"finance.read");
  checkFinanceActor(admin,body);
  // Keep the approving owner available for the final countersignature.
  if(first&&admin.owner){
    const approved=await context.db.prepare("SELECT 1 FROM withdrawal_events WHERE withdrawal=? AND status='approved' AND actor=?")
      .bind(listingId(body.id),admin.id).first();
    requireCondition(!approved,403,"forbidden");
  }
  const reason=clean(body.reason,300);
  requireCondition(reason&&body.verified==="yes"&&[body.tx,body.sender,body.block].every(v=>typeof v==="string"),400,"invalid");
  const row=await context.db.prepare(`INSERT INTO payout_reviews(withdrawal,tx,sender,block,stage,actor,reason)
    SELECT id,tx,actual_sender,confirmed_block,?1,?2,?3 FROM withdrawals w
    WHERE id=?4 AND status='checking' AND note='unauthorized' AND tx=?5 AND actual_sender=?6 AND confirmed_block=?7
      AND NOT EXISTS(SELECT 1 FROM payout_cases c WHERE c.withdrawal=w.id AND c.decision IS NULL)
      AND handler<>?2 AND (?1='attest' OR EXISTS(SELECT 1 FROM payout_reviews r WHERE r.withdrawal=w.id
        AND r.tx=w.tx AND r.sender=w.actual_sender AND r.block=w.confirmed_block AND r.stage='attest' AND r.actor<>?2))
    ON CONFLICT DO NOTHING RETURNING withdrawal`).bind(body.stage,admin.id,reason,listingId(body.id),body.tx,body.sender,body.block).first();
  requireCondition(row,409,"withdraw_conflict");
  return success();
}
