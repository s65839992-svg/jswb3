import { payoutPolicy } from "./payout-policy.js";
import { financeAuthority } from "./authority.js";
import { sessionDigest } from "../worker/auth/http.js";
import { clean,json,requireCondition } from "../worker/auth/http.js";
import { checkFinanceActor,requireAdmin } from "../worker/auth/admin.js";
import { configurations,payoutReceipt,payoutFailure } from "../orders/chain.js";
import { listingId } from "../listings/service.js";
import { wallets } from "./wallets.js";

export const remedies=new Map([
  ["returned","retry"],["external","retry"],["failed","retry"],
  ["short","supplement"],["excess","excess"]
]);
export const correctableHash=new Set(["external","short","excess","mismatch","failed","unavailable","unauthorized"]);
const noConflict=condition=>requireCondition(condition,409,"withdraw_conflict");
const eligible=`w.status='checking' AND w.tx IS NOT NULL AND w.handler<>?2
  AND w.tx=?3 AND w.attempt=?4 AND w.note=?5
  AND NOT EXISTS(SELECT 1 FROM payout_reviews p WHERE p.withdrawal=w.id AND p.tx=w.tx)`;
const linked=`(?5<>'returned' OR EXISTS(SELECT 1 FROM payout_return_events e WHERE e.withdrawal=w.id))`;

// Never approve a payout based solely on a note or the evidence submitted by a browser.
async function verify(env,db,row,proposal) {
  const config=configurations(env).find(c=>c.network===row.network&&c.token===row.token);
  requireCondition(config,409,"payout_config");
  const list=await wallets(db,config);
  const replace=proposal.resolution==="replace";
  let result;
  try {
    result=await payoutReceipt(config,replace?{...row,tx:proposal.replacement,confirmed_block:null}:row,list,true);
  } catch(error) {
    console.warn("payout check approval "+config.network+" "+payoutFailure(error));
    const code=/ HTTP 429$/.test(payoutFailure(error))?"payout_limit":"payout_rpc";
    requireCondition(false,503,code);
  }
  requireCondition(result!=="configuration",409,"payout_config");
  requireCondition(result!=="waiting",409,"payout_waiting");
  if(replace){
    noConflict(typeof result==="object"&&!result.issue&&result.sender!==row.recipient);
    return; // Registration only. Normal finality and wallet checks still run.
  }
  if(row.note==="failed") return noConflict(result==="failed");
  requireCondition(typeof result==="object"&&result.issue===row.note&&result.height===row.confirmed_block&&
    result.sender===row.actual_sender&&result.recipient===row.actual_recipient&&
    result.micros===row.actual_micros&&result.index===row.transfer_index,409,"payout_evidence");
}

export async function recover(context,body) {
  const {db,env}=context;
  const request=body.action==="request";
  requireCondition(request||["approve","reject"].includes(body.action),400,"invalid");
  const actor=await requireAdmin(context,request?"withdrawals.review":"owner");
  await requireAdmin(context,"finance.read");
  checkFinanceActor(actor,body);
  const reason=clean(body.reason,500);
  requireCondition(reason&&body.verified==="yes",400,"invalid");
  const id=listingId(body.id);
  const row=await db.prepare("SELECT * FROM withdrawals WHERE id=? AND status='checking' AND tx IS NOT NULL").bind(id).first();
  noConflict(row&&row.tx===body.tx&&row.note===body.kind&&String(row.attempt)===body.attempt);
  requireCondition(actor.id!==row.handler,403,"forbidden");
  const args=[id,actor.id,row.tx,row.attempt,row.note];
  let changed;
  if(request){
    requireCondition(!actor.owner,403,"forbidden");
    const replace=body.resolution==="replace";
    const replacement=replace?clean(body.replacement,66).toLowerCase().replace(/^(?!0x)/,"0x"):null;
    requireCondition(replace?correctableHash.has(row.note)&&/^0x[0-9a-f]{64}$/.test(replacement)&&replacement!==row.tx:
      remedies.has(row.note)&&body.resolution===remedies.get(row.note),400,"invalid");
    changed=await db.prepare(`INSERT INTO payout_cases(withdrawal,attempt,network,tx,block,sender,recipient,micros,event_index,
      handler,started,expected,kind,resolution,replacement,evidence,reviewer)
      SELECT id,attempt,network,tx,confirmed_block,actual_sender,actual_recipient,actual_micros,transfer_index,
        handler,started,amount-fee-delivered,note,?6,?7,?8,?2 FROM withdrawals w
      WHERE w.id=?1 AND ${financeAuthority("withdrawals.review",9,{reviewerOnly:true})} AND ${eligible} AND ${linked}
        AND NOT EXISTS(SELECT 1 FROM deposit_actions d WHERE d.network=w.network AND
          (d.refund_tx=?7 OR (d.tx=?7 AND d.state<>'rejected')))
        AND NOT EXISTS(SELECT 1 FROM withdrawals x WHERE x.network=w.network AND x.tx=?7)
        AND NOT EXISTS(SELECT 1 FROM payout_cases c WHERE c.network=w.network AND c.tx=?7 AND c.decision='approve')
      ON CONFLICT DO NOTHING RETURNING id`).bind(...args,body.resolution,replacement,reason,await sessionDigest(context.request,"admin")).first();
  } else {
    const proposal=await db.prepare("SELECT * FROM payout_cases WHERE id=? AND withdrawal=? AND attempt=? AND decision IS NULL")
      .bind(listingId(body.caseId),id,row.attempt).first();
    noConflict(proposal&&proposal.reviewer!==actor.id);
    if(body.action==="approve") await verify(env,db,row,proposal);
    changed=await db.prepare(`UPDATE payout_cases SET decision=?6,approver=?2,explanation=?7,decided=unixepoch()
      WHERE id=?8 AND ${financeAuthority("owner",9)} AND withdrawal=?1 AND reviewer<>?2 AND decision IS NULL
      AND EXISTS(SELECT 1 FROM withdrawals w WHERE w.id=?1 AND ${eligible}
        AND (?6='reject' OR (${linked} AND w.confirmed_block IS payout_cases.block
          AND (payout_cases.resolution NOT IN ('retry','supplement') OR ${payoutPolicy("w")})
          AND w.actual_sender IS payout_cases.sender AND w.actual_recipient IS payout_cases.recipient
          AND w.actual_micros IS payout_cases.micros AND w.transfer_index IS payout_cases.event_index
          AND NOT EXISTS(SELECT 1 FROM withdrawals x WHERE x.network=w.network AND x.tx=payout_cases.replacement)
          AND NOT EXISTS(SELECT 1 FROM payout_cases x WHERE x.network=w.network AND x.tx=payout_cases.replacement AND x.decision='approve')
          AND NOT EXISTS(SELECT 1 FROM deposit_actions d WHERE d.network=w.network AND d.refund_tx=payout_cases.replacement)
          AND NOT EXISTS(SELECT 1 FROM chain_events x WHERE x.network=w.network AND x.tx=payout_cases.replacement))))
      RETURNING id`).bind(...args,body.action,reason,proposal.id,await sessionDigest(context.request,"admin")).first();
  }
  noConflict(changed);
  return json({ok:true,destination:"/admin/withdrawals?id="+id});
}
