import { observedPayment } from "../orders/payment-slots.js";
import { requireAdmin } from "../worker/auth/admin.js";
import { clean, emailAddress, json, limit, requireCondition, uid } from "../worker/auth/http.js";
import { hashPassword, validPassword } from "../worker/auth/crypto.js";
import { listingId } from "../listings/service.js";

function audit(db,admin,action,target) {
  return db.prepare(`INSERT INTO admin_audit(occurred_at,action,target,admin_id,admin_username)
    SELECT unixepoch(),?,?,?,? WHERE changes()=1`).bind(action,target,admin.id,admin.username);
}

export async function security(context,body) {
  const admin=await requireAdmin(context,"users.security");
  const {db}=context;
  const {id,password=""}=body;
  const version=Number(body.version);
  requireCondition(String(version)===body.version,400,"invalid");
  requireCondition(Number.isSafeInteger(id)&&id>0&&Number.isSafeInteger(version)&&version>=0,400,"invalid");
  const user=await db.prepare("SELECT email,security_version FROM users WHERE id=?").bind(id).first();
  requireCondition(user && user.security_version===version && body.previousEmail===(user.email??""),409,"conflict");
  const email=body.email==="" && !user.email ? null : emailAddress(body.email);
  requireCondition(password==="" || validPassword(password),400,"password_length");
  requireCondition(password || email!==user.email,400,"invalid");
  await limit(context,"admin-security",admin.id,30,900);
  const hash=password?await hashPassword(password):null;
  const action=email===user.email?"user.password":password?"user.security":"user.email";
  const [,result]=await db.batch([
    db.prepare(`UPDATE users SET email=?1,password_hash=coalesce(?2,password_hash),security_version=security_version+1
      WHERE id=?3 AND security_version=?4 AND email IS ?5
        AND NOT EXISTS(SELECT 1 FROM users WHERE email=?1 AND id<>?3)`).bind(email,hash,id,version,user.email),
    audit(db,admin,action,uid(id)),
  ]);
  requireCondition(result.meta.changes===1,409,"conflict");
  return json({ok:true});
}

function micros(text) {
  requireCondition(typeof text==="string" && /^(0|[1-9]\d{0,8})(\.\d{1,6})?$/.test(text),400,"price_invalid");
  const [integer,decimal=""]=text.split(".");
  return Number(integer+decimal.padEnd(6,"0"));
}

export async function reprice(context,body) {
  const admin=await requireAdmin(context,"orders.reprice");
  const {db}=context;
  const id=listingId(body.id), version=Number(body.version);
  const principal=micros(body.principal),fee=micros(body.fee);
  const reason=clean(body.reason,300);
  requireCondition(reason && Number.isSafeInteger(version) && String(version)===body.version && version>=0,400,"invalid");
  const order=await db.prepare("SELECT * FROM repriceable WHERE id=? AND price_version=? AND state=?")
    .bind(id,version,body.state??"").first();
  requireCondition(order,409,"price_conflict");
  requireCondition(principal>0 && (order.payer==="buyer" || fee<=principal) &&
    (principal!==order.principal || fee!==order.fee),400,"price_invalid");
  const total=principal+(order.payer==="buyer"?fee:0);
  const amounts=(p,f)=>[p,f].map(value=>(value/1000000).toFixed(6)).join(" / ");
  const target="#"+id+" · "+amounts(order.principal,order.fee)+" → "+amounts(principal,fee)+" USDT · "+reason;
  // Select a fresh payment slot and retire the old one in the same write.
  for(const step of [10000,1]) {
    const slots=Math.floor(Math.min(total-1,990000)/step)+1;
    const seed=crypto.getRandomValues(new Uint32Array(1))[0];
    const statement=db.prepare(`
      INSERT INTO order_price_changes(order_id,version,admin_id,changed_at,reason,old_principal,old_fee,
        principal,fee,network,token,address,retired_amount,new_amount)
      WITH RECURSIVE choices(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM choices WHERE i+1<min(1000,?1)),
      amounts AS (SELECT ?2-((?3+i)%?1)*?4 amount FROM choices),
      candidate AS (SELECT amount FROM amounts WHERE
        NOT EXISTS(SELECT 1 FROM orders WHERE network=?5 AND token=?6 AND address=?7 AND payable_amount=amount)
        AND NOT EXISTS(SELECT 1 FROM order_price_changes WHERE network=?5 AND token=?6 AND address=?7 AND retired_amount=amount)
        AND NOT EXISTS (${observedPayment("?5","?6","?7","amounts.amount")})
        LIMIT 1)
      SELECT id,price_version+1,?8,unixepoch(),?9,principal,fee,?10,?11,network,token,address,payable_amount,
        CASE WHEN state='pay' THEN (SELECT amount FROM candidate) END
      FROM repriceable WHERE id=?12 AND NOT EXISTS(SELECT 1 FROM staging_corrections WHERE order_id=?12) AND price_version=?13 AND state=?14 AND network IS ?5 AND token IS ?6 AND address IS ?7
        AND (state='ready' OR EXISTS(SELECT 1 FROM candidate))
    `).bind(slots,total,seed,step,order.network,order.token,order.address,admin.id,reason,principal,fee,id,version,order.state);
    const [,record]=await db.batch([statement,audit(db,admin,"order.reprice",target)]);
    if(record.meta.changes===1) return json({ok:true});
  }
  requireCondition(false,409,"price_conflict");
}
