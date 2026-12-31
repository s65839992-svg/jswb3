import { payoutPolicy } from "./payout-policy.js";
import { financeAuthority } from "./authority.js";
import { sessionDigest } from "../worker/auth/http.js";
import { clean,json,requireCondition } from "../worker/auth/http.js";
import { checkFinanceActor,requireAdmin } from "../worker/auth/admin.js";
import { listingId } from "../listings/service.js";
import { configurations,payoutReceipt,payoutFailure } from "../orders/chain.js";

import { destination } from "./destination.js";
import { wallets } from "./wallets.js";
export { destination };

export function micros(input,fee) {
  requireCondition(typeof input==="string" && /^(0|[1-9]\d{0,8})(\.\d{1,6})?$/.test(input),400,"amount_invalid");
  const [whole,fraction=""]=input.split(".");
  const amount=Number(whole+fraction.padEnd(6,"0"));
  requireCondition(amount>fee,400,"amount_invalid");
  return amount;
}

export async function apply(context,body) {
  const db=context.db;
  const session=await sessionDigest(context.request,"user");
  // One preflight read. The reservation below still checks mutable state atomically.
  const user=session && await db.prepare(`SELECT u.id,u.email,p.enabled,p.withdraw_fee
    FROM sessions s JOIN users u ON u.id=s.actor
    LEFT JOIN system_parameters p ON p.id=1
    WHERE s.digest=? AND s.kind='user' AND s.expires_at>unixepoch() AND u.frozen=0`)
    .bind(session).first();
  requireCondition(user,401,"login_required");
  requireCondition(user.email,403,"verify_email");
  const config=configurations(context.env).find(c=>c.network===body.network);
  requireCondition(config,503,"chain_unavailable");
  const {network,address,token}=config;
  const recipient=await destination(network,body.recipient);
  requireCondition(![address,token,"0x"+"0".repeat(40)].includes(recipient),400,"address_invalid");
  const policy=user;
  requireCondition(policy.enabled,409,"withdraw_paused");
  requireCondition(String(policy.withdraw_fee)===(body.fee??"2500000"),409,"parameters_changed");
  const amount=micros(body.amount,policy.withdraw_fee);
  const key=clean(body.submission,22);
  requireCondition(/^[\w-]{22}$/.test(key),400,"invalid");
  // Same ledger as funds.available, scoped before aggregation. Keep balance and
  // reservation in one statement so concurrent submissions cannot overspend.
  const row=await db.prepare(`INSERT INTO withdrawals(applicant,submission,network,token,sender,recipient,amount,fee)
    SELECT ?1,?2,?3,?4,?5,?6,?7,?8 FROM users u
    WHERE NOT EXISTS(SELECT 1 FROM payout_wallets WHERE network=?3 AND token=?4 AND address=?6 AND revoked IS NULL) AND u.id=?1 AND u.frozen=0
      AND u.email IS NOT NULL AND EXISTS(SELECT 1 FROM sessions WHERE digest=?9 AND kind='user' AND actor=?1 AND expires_at>unixepoch())
      AND (SELECT coalesce(sum(credit),0) FROM (
        SELECT credit FROM settlements WHERE beneficiary=?1
        UNION ALL SELECT amount FROM staging_credits WHERE user_id=?1
        UNION ALL SELECT micros FROM deposit_actions WHERE beneficiary=?1 AND state='credited'
      )) - (SELECT coalesce(sum(amount),0) FROM withdrawals WHERE applicant=?1 AND status<>'released') >= ?7
      AND EXISTS(SELECT 1 FROM system_parameters WHERE enabled=1 AND withdraw_fee=?8)
    ON CONFLICT(applicant,submission) DO NOTHING RETURNING id`)
    .bind(user.id,key,network,token,address,recipient,amount,policy.withdraw_fee,session).first();
  if (!row) {
    const prior=await db.prepare("SELECT id FROM withdrawals WHERE applicant=? AND submission=? AND network=? AND recipient=? AND amount=?")
      .bind(user.id,key,network,recipient,amount).first();
    requireCondition(prior,409,"balance_low");
  }
  return json({ok:true,destination:"/my/balance"});
}

const transitions={
  approve:["pending","approved"],reject:["pending","released"],
  claim:["approved","processing"],uncertain:["processing","checking"],
  register:["processing","broadcast"],resolve:["checking","released"]
};
export async function handle(context,body) {
  const action=body.action;
  requireCondition(typeof action==="string"&&Object.hasOwn(transitions,action),400,"invalid");
  const review=["approve","reject"].includes(action);
  const admin=await requireAdmin(context,review?"withdrawals.review":"withdrawals.manage");
  const [from,to]=transitions[action];
  let tx=null;
  const note=clean(body.note??"",500);
  if(["reject","uncertain","resolve"].includes(action)) requireCondition(note,400,"invalid");
  if(action==="resolve") requireCondition(body.final==="yes",400,"invalid");
  if(action==="register") {
    tx=clean(body.tx,66).toLowerCase().replace(/^(?!0x)/,"0x");
    requireCondition(/^0x[0-9a-f]{64}$/.test(tx),400,"invalid");
  }
  await requireAdmin(context,"finance.read");
  checkFinanceActor(admin,body);
  let suggested=null, walletId=null;
  if(action==="claim"){
    const request=await context.db.prepare("SELECT network,token,recipient,status,operator FROM withdrawals WHERE id=?").bind(listingId(body.id)).first();
    requireCondition(request?.status==="approved",409,"withdraw_conflict");
    requireCondition(request.operator!==admin.id,403,"withdraw_self_claim");
    const config=configurations(context.env).find(c=>c.network===request?.network&&c.token===request.token);
    requireCondition(config,409,"chain_unavailable");
    const choices=await wallets(context.db,config);
    suggested=body.suggested||choices[0].address;
    walletId=choices.find(w=>w.address===suggested)?.id;
    requireCondition(walletId!==undefined&&!choices.some(w=>w.address===request.recipient),409,"withdraw_conflict");
  }
  // Old forms may target attempt one only. Never apply one to an approved retry.
  const attempt=Number(body.attempt??1);
  requireCondition(Number.isSafeInteger(attempt)&&attempt>0,400,"invalid");
  const row=await context.db.prepare(`UPDATE withdrawals SET suggested=coalesce(?8,suggested),status=?1,operator=?2,note=?3,updated=unixepoch(),
      started=CASE WHEN ?1='processing' THEN unixepoch() ELSE started END,
      handler=CASE WHEN ?1='processing' THEN ?2 ELSE handler END,tx=coalesce(?4,tx),checked=0
    WHERE id=?5 AND ${financeAuthority(review?"withdrawals.review":"withdrawals.manage",11)} AND attempt=?10 AND (status=?6 OR (?7='register' AND status='checking' AND tx IS NULL))
      AND (?7!='claim' OR (operator<>?2 AND EXISTS(
        SELECT 1 FROM withdrawal_events e WHERE e.withdrawal=withdrawals.id
          AND e.status='approved' AND e.actor=withdrawals.operator)))
      AND (?9 IS NULL OR ?9=0 OR EXISTS(SELECT 1 FROM payout_wallets WHERE id=?9 AND revoked IS NULL AND address=?8))
      AND (?6!='processing' OR handler=?2)
      AND (?7!='resolve' OR (delivered=0 AND (tx IS NULL OR note='failed')))
      AND NOT EXISTS(SELECT 1 FROM payout_cases c WHERE c.withdrawal=withdrawals.id AND c.decision IS NULL)
      AND NOT EXISTS(SELECT 1 FROM payout_cases c WHERE c.network=withdrawals.network AND c.tx=?4 AND c.decision='approve')
      AND NOT EXISTS(SELECT 1 FROM deposit_actions d WHERE d.network=withdrawals.network AND
        (d.refund_tx=?4 OR (d.tx=?4 AND d.state<>'rejected')))
      AND NOT EXISTS(SELECT 1 FROM payment_corrections c WHERE c.network=withdrawals.network AND c.tx=?4)
      AND NOT EXISTS(SELECT 1 FROM chain_events e WHERE e.network=withdrawals.network AND e.tx=?4 AND e.order_id IS NOT NULL)
      AND (?1 NOT IN ('approved','processing') OR ${payoutPolicy("withdrawals")})
      AND (?1 NOT IN ('approved','processing') OR EXISTS(SELECT 1 FROM users WHERE id=applicant AND frozen=0))
      AND NOT EXISTS(SELECT 1 FROM withdrawals w WHERE w.network=withdrawals.network AND w.tx=?4)
    RETURNING id`).bind(to,admin.id,note,tx,listingId(body.id),from,action,suggested,walletId,attempt,await sessionDigest(context.request,"admin")).first();
  requireCondition(row,409,"withdraw_conflict");
  return json({ok:true,destination:"/admin/withdrawals"});
}

export async function reconcile(env) {
  const db=env.DB;
  await db.prepare(`UPDATE withdrawals SET status='checking',note='timeout',operator=NULL,updated=unixepoch()
    WHERE status='processing' AND started<=unixepoch()-1800`).run();
  // Open decisions freeze evidence. Only probe returned transfers in spare slots.
  const {results}=await db.prepare(`SELECT w.*,c.id IS NOT NULL AS pending_return
    FROM withdrawals w LEFT JOIN payout_cases c ON c.withdrawal=w.id
      AND c.attempt=w.attempt AND c.decision IS NULL
    WHERE w.status IN ('broadcast','checking') AND w.tx IS NOT NULL
      AND NOT (w.status='checking' AND w.note='failed')
      AND (c.id IS NULL OR c.kind='returned')
    ORDER BY pending_return,w.checked,w.id LIMIT 4`).all();
  for(const row of results) {
    const config=configurations(env).find(c=>c.network===row.network);
    let result="configuration";
    if(config) {
      try { result=await payoutReceipt(config,row,await wallets(db,config),false,!!row.pending_return); }
      catch(error) {
        console.warn("payout check scheduled "+config.network+" "+payoutFailure(error));
        result="unavailable";
      }
      if(row.note==="returned" && result!=="unavailable")
        console.log("payout check scheduled "+config.network+" "+(result?.issue==="returned"?"return verified":"changed"));
    }
    if(row.pending_return){
      await db.prepare(`UPDATE withdrawals SET checked=unixepoch() WHERE id=? AND attempt=? AND tx=?
        AND EXISTS(SELECT 1 FROM payout_cases c WHERE c.withdrawal=withdrawals.id AND c.decision IS NULL)`)
        .bind(row.id,row.attempt,row.tx).run();
      continue;
    }
    const receipt=typeof result==="object"?result:null;
    // A countersignature cannot override a wrong chain, token, recipient, amount or block.
    const exception=receipt?.walletId===null&&!receipt.issue;
    const reviewed=exception && await db.prepare(`SELECT 1 FROM payout_reviews
      WHERE withdrawal=? AND tx=? AND sender=? AND block=? AND stage='countersign'`)
      .bind(row.id,row.tx,receipt.sender,receipt.height).first();
    const paid=receipt&&!receipt.issue&&(!exception||reviewed);
    const state=paid?"paid":result==="waiting"&&row.status==="broadcast"&&row.updated>Math.floor(Date.now()/1000)-1800?"broadcast":"checking";
    const note=receipt?.issue??(paid?(exception?"reviewed":"confirmed"):exception?"unauthorized":result);
    // Check revocation again in the settlement statement, after the RPC round trip.
    await db.prepare(`UPDATE withdrawals SET status=?1,confirmed_block=CASE WHEN ?3='unavailable' THEN confirmed_block ELSE ?2 END,operator=NULL,note=?3,
      actual_sender=?4,verified_wallet=?5,actual_recipient=?9,actual_micros=?10,transfer_index=?11,updated=CASE WHEN status!=?1 THEN unixepoch() ELSE updated END,checked=unixepoch()
      WHERE id=?6 AND status=?7 AND tx=?8
      AND NOT EXISTS(SELECT 1 FROM payout_cases c WHERE c.withdrawal=withdrawals.id AND c.decision IS NULL)
      AND (?5 IS NULL OR EXISTS(
        SELECT 1 FROM payout_wallets WHERE id=?5 AND revoked IS NULL AND address=?4
          AND network=withdrawals.network AND token=withdrawals.token))`)
      .bind(state,receipt?.height??null,note,receipt?.sender??null,receipt?.walletId||null,row.id,row.status,row.tx,receipt?.recipient??null,receipt?.micros??null,receipt?.index??null).run();
  }
}
