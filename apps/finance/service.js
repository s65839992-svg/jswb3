import { parameters } from "../admin/parameters.js";
import { clean,json,requireCondition } from "../worker/auth/http.js";
import { currentUser } from "../worker/auth/users.js";
import { requireAdmin } from "../worker/auth/admin.js";
import { listingId } from "../listings/service.js";
import { configurations,displayAddress,payoutReceipt } from "../orders/chain.js";

export function micros(input,fee) {
  requireCondition(typeof input==="string" && /^(0|[1-9]\d{0,8})(\.\d{1,6})?$/.test(input),400,"amount_invalid");
  const [whole,fraction=""]=input.split(".");
  const amount=Number(whole+fraction.padEnd(6,"0"));
  requireCondition(amount>fee,400,"amount_invalid");
  return amount;
}

export async function destination(network,input) {
  const address=clean(input,64);
  if(network==="BEP20") {
    requireCondition(/^0x[\da-f]{40}$/i.test(address),400,"address_invalid");
    return address.toLowerCase();
  }
  const alphabet="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  requireCondition(/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address),400,"address_invalid");
  let value=0n;
  for(const char of address) value=value*58n+BigInt(alphabet.indexOf(char));
  const hex="0x"+value.toString(16).slice(2,-8);
  requireCondition(/^0x[\da-f]{40}$/.test(hex)&&await displayAddress(network,hex)===address,400,"address_invalid");
  return hex;
}

export async function apply(context,body) {
  const user=await currentUser(context);
  requireCondition(user,401,"login_required");
  requireCondition(user.email,403,"verify_email");
  const config=configurations(context.env).find(c=>c.network===body.network);
  requireCondition(config,503,"chain_unavailable");
  const {network,address,token}=config;
  const recipient=await destination(network,body.recipient);
  requireCondition(![address,token,"0x"+"0".repeat(40)].includes(recipient),400,"address_invalid");
  const policy=await parameters(context.db);
  requireCondition(policy.enabled,409,"withdraw_paused");
  requireCondition(String(policy.withdraw_fee)===(body.fee??"2500000"),409,"parameters_changed");
  const amount=micros(body.amount,policy.withdraw_fee);
  const key=clean(body.submission,22);
  requireCondition(/^[\w-]{22}$/.test(key),400,"invalid");
  const db=context.db;
  const row=await db.prepare(`INSERT INTO withdrawals(applicant,submission,network,token,sender,recipient,amount,fee)
    SELECT ?1,?2,?3,?4,?5,?6,?7,?8 FROM funds f JOIN users u ON f.id=u.id
    WHERE u.id=?1 AND u.frozen=0 AND f.available>=?7 AND EXISTS(SELECT 1 FROM system_parameters WHERE enabled=1 AND withdraw_fee=?8)
    ON CONFLICT(applicant,submission) DO NOTHING RETURNING id`)
    .bind(user.id,key,network,token,address,recipient,amount,policy.withdraw_fee).first();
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
  const row=await context.db.prepare(`UPDATE withdrawals SET status=?1,operator=?2,note=?3,updated=unixepoch(),
      started=CASE WHEN ?1='processing' THEN unixepoch() ELSE started END,
      handler=CASE WHEN ?1='processing' THEN ?2 ELSE handler END,tx=coalesce(?4,tx),checked=0
    WHERE id=?5 AND (status=?6 OR (?7='register' AND status='checking' AND tx IS NULL))
      AND (?6!='processing' OR handler=?2)
      AND (?7!='resolve' OR tx IS NULL OR note='failed')
      AND (?1 NOT IN ('approved','processing') OR EXISTS(SELECT 1 FROM users WHERE id=applicant AND frozen=0))
      AND NOT EXISTS(SELECT 1 FROM withdrawals w WHERE w.network=withdrawals.network AND w.tx=?4)
    RETURNING id`).bind(to,admin.id,note,tx,listingId(body.id),from,action).first();
  requireCondition(row,409,"withdraw_conflict");
  return json({ok:true,destination:"/admin/withdrawals"});
}

export async function reconcile(env) {
  const db=env.DB;
  await db.prepare(`UPDATE withdrawals SET status='checking',note='timeout',operator=NULL,updated=unixepoch()
    WHERE status='processing' AND started<=unixepoch()-1800`).run();
  const {results}=await db.prepare(`SELECT * FROM withdrawals WHERE status IN ('broadcast','checking')
    AND tx IS NOT NULL AND NOT (status='checking' AND note='failed') ORDER BY checked,id LIMIT 4`).all();
  for(const row of results) {
    const config=configurations(env).find(c=>c.network===row.network);
    let result="configuration";
    if(config) {
      try { result=await payoutReceipt(config,row); }
      catch { result="unavailable"; }
    }
    const paid=Number.isSafeInteger(result);
    const state=paid?"paid":result==="waiting"&&row.status==="broadcast"&&row.updated>Math.floor(Date.now()/1000)-1800?"broadcast":"checking";
    await db.prepare(`UPDATE withdrawals SET status=?1,confirmed_block=?2,operator=NULL,note=?3,
      updated=CASE WHEN status!=?1 THEN unixepoch() ELSE updated END,checked=unixepoch()
      WHERE id=?4 AND status=?5 AND tx=?6`).bind(state,paid?result:null,paid?"confirmed":result,row.id,row.status,row.tx).run();
  }
}
