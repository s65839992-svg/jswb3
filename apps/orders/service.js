import { observedPayment } from "../orders/payment-slots.js";
import { parameters } from "../admin/parameters.js";
import { clean, emailAddress, json, now, requireCondition } from "../worker/auth/http.js";
import { currentUser } from "../worker/auth/users.js";
import { listingId } from "../listings/service.js";
import { configurations } from "./chain.js";

const success = () => json({ok:true,destination:"/my/orders"});

async function actor(context) {
  const user = await currentUser(context);
  requireCondition(user,401,"login_required");
  requireCondition(user.email,403,"verify_email");
  return user;
}

export async function invite(context, body) {
  const user = await actor(context);
  const buyer = emailAddress(body.buyer);
  const seller = emailAddress(body.seller);
  requireCondition(buyer !== seller,400,"invite_same");
  requireCondition([buyer,seller].includes(user.email),400,"invalid");
  requireCondition(["buyer","seller"].includes(body.role) && user.email===body[body.role].trim().toLowerCase(),403,"forbidden");
  requireCondition(["buyer","seller"].includes(body.payer) && ["app","service","account"].includes(body.kind)
    && ["apple","google","other"].includes(body.platform) && /^[\w-]{22}$/.test(body.submission),400,"invalid");
  const amount = clean(body.amount,12);
  requireCondition(/^(0|[1-9]\d{0,8})(\.\d{1,2})?$/.test(amount),400,"invalid");
  const [whole,fraction=""] = amount.split(".");
  const principal = Number(whole+fraction.padEnd(2,"0"))*10000;
  const config=await parameters(context.db);
  requireCondition(String(config.revision)===(body.revision??"0"),409,"parameters_changed");
  requireCondition(body.payer!=="seller"||principal>=config.escrow_fee,400,"invite_minimum");
  requireCondition(principal>=config.escrow_min,400,"escrow_min");
  const terms = {rate:config.escrow_rate/100,agreedFee:Math.max(config.escrow_fee,principal/10000*config.escrow_rate),sellerDiscount:config.escrow_discount,kind:body.kind,platform:body.platform,amount,payer:body.payer,buyer,seller};
  for (const name of ["buyerContact","sellerContact","delivery","conditions"]) {
    terms[name] = clean(body[name],name==="conditions"?1200:200);
    requireCondition(terms[name],400,"invalid");
  }
  const period=/^([1-9]\d{0,3})\s*(天|小时|days?|hours?|h|d)$/i.exec(terms.delivery);
  requireCondition(period,400,"delivery_period");
  terms.deliverySeconds=Number(period[1])*(/^(小时|h)/i.test(period[2])?3600:86400);
  requireCondition(["yes","no"].includes(body.warranty),400,"invalid");
  terms.warrantyDays = body.warranty==="yes"?clean(body.warrantyDays,5):"0";
  requireCondition(body.warranty==="no" || /^[1-9]\d*$/.test(terms.warrantyDays),400,"invalid");
  const snapshot = JSON.stringify(terms);
  const row = await context.db.prepare(`
    INSERT INTO invitations(creator,recipient,buyer,seller,submission,terms,principal,payer,created_at)
    SELECT ?1,CASE WHEN b.id=?1 THEN s.id ELSE b.id END,b.id,s.id,?2,?3,?4,?5,?6
    FROM users b JOIN users s ON s.email=?7 WHERE b.email=?8 AND b.frozen=0 AND s.frozen=0
      AND ?1 IN (b.id,s.id) AND EXISTS(SELECT 1 FROM system_parameters WHERE revision=?9)
    ON CONFLICT(creator,submission) DO UPDATE SET submission=excluded.submission WHERE terms=excluded.terms
    RETURNING id
  `).bind(user.id,body.submission,snapshot,principal,body.payer,now(),seller,buyer,config.revision).first();
  requireCondition(row,409,"invite_invalid");
  return success();
}

export async function accept(context,body) {
  const user = await actor(context);
  const row = await context.db.prepare(`
    UPDATE invitations SET accepted_at=coalesce(accepted_at,unixepoch())
    WHERE id=? AND recipient=? AND (accepted_at IS NOT NULL OR created_at+3600>unixepoch())
      AND NOT EXISTS (SELECT 1 FROM users WHERE id IN (buyer,seller) AND frozen=1)
    RETURNING id
  `).bind(listingId(body.id),user.id).first();
  requireCondition(row,409,"match_state");
  return success();
}

export async function paymentVersion(context) {
  const user=await actor(context);
  const id=listingId(context.url.searchParams.get("id"));
  const row=await context.db.prepare("SELECT price_version,EXISTS(SELECT 1 FROM staging_corrections s WHERE s.order_id=orders.id) AS armed,CASE WHEN state='pay' AND EXISTS(SELECT 1 FROM chain_events e WHERE e.order_id=orders.id AND e.status='manual') THEN 'pending' ELSE state END state FROM orders WHERE id=? AND ? IN (buyer,seller)")
    .bind(id,user.id).first();
  requireCondition(row,404,"not_found");
  return json(row);
}

export async function reserve(context,body) {
  const user = await actor(context);
  const id = listingId(body.id);
  const { db,env } = context;
  const order = await db.prepare("SELECT * FROM orders WHERE id=? AND buyer=?").bind(id,user.id).first();
  requireCondition(order,404,"not_found");
  requireCondition(!order.deadline || order.deadline>now(),409,"match_state");
  requireCondition(String(order.price_version)===(body.version??"0"),409,"price_conflict");
  if (order.network === body.network && order.state==="pay") return success();
  requireCondition(order.state==="ready",409,"match_state");
  const config = configurations(env).find(item=>item.network===body.network);
  requireCondition(config,503,"chain_unavailable");
  const {network,token,address} = config;
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  // First try cents, then extend precision, keeping the same lifetime reservation.
  for (const step of [10000,1]) {
    const slots = Math.floor(Math.min(order.original_amount-1,990000)/step)+1;
    const result = await db.prepare(`
      WITH RECURSIVE choices(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM choices WHERE i+1<min(1000,?1)),
      amounts AS (SELECT ((?2+i)%?1)*?3 AS discount FROM choices),
      available AS (SELECT discount FROM amounts WHERE NOT EXISTS (
        SELECT 1 FROM orders WHERE network=?4 AND token=?5 AND address=?6 AND payable_amount=?7-discount
      ) AND NOT EXISTS (
        SELECT 1 FROM order_price_changes WHERE network=?4 AND token=?5 AND address=?6 AND retired_amount=?7-discount
      ) AND NOT EXISTS (${observedPayment("?4","?5","?6","?7-amounts.discount")}) LIMIT 1)
      UPDATE orders SET coupon_discount=(SELECT discount FROM available),
        payable_amount=original_amount-(SELECT discount FROM available),
        network=?4,token=?5,address=?6,starts_at=unixepoch(),deadline=coalesce(deadline,unixepoch()+2700),state='pay'
      WHERE id=?8 AND buyer=?9 AND price_version=?10 AND original_amount=?7 AND state='ready' AND (deadline IS NULL OR deadline>unixepoch()) AND EXISTS(SELECT 1 FROM available)
        AND EXISTS(SELECT 1 FROM scan_progress WHERE network=?4 AND token=?5 AND address=?6
          AND covered_at BETWEEN unixepoch()-900 AND unixepoch())
        AND EXISTS(SELECT 1 FROM users WHERE id=?9 AND frozen=0)
      RETURNING id
    `).bind(slots,seed,step,network,token,address,order.original_amount,id,user.id,order.price_version).first();
    if (result) return success();
  }
  const existing = await db.prepare("SELECT id FROM orders WHERE id=? AND network=? AND state='pay' AND deadline>unixepoch()").bind(id,network).first();
  requireCondition(existing,503,"chain_unavailable");
  return success();
}

// A pre-migration match is only converted when its buyer explicitly requests an order.
export async function resume(context,body) {
  const user = await actor(context);
  const match = listingId(body.id);
  const row = await context.db.prepare(`
    INSERT INTO orders(match_id,buyer,seller,terms,created_at,principal,payer,rate_percent,fee,original_amount)
    SELECT match_id,buyer,seller,terms,unixepoch(),principal,payer,rate,charge,
      principal + CASE WHEN payer='buyer' THEN charge ELSE 0 END
    FROM market_terms WHERE match_id=? AND buyer=? AND principal BETWEEN 1 AND 999999999990000
      AND NOT EXISTS(SELECT 1 FROM listing_matches WHERE id=match_id AND payment_evidence_at IS NOT NULL)
    ON CONFLICT(match_id) DO UPDATE SET match_id=excluded.match_id RETURNING id
  `).bind(match,user.id).first();
  requireCondition(row,409,"match_state");
  return json({ok:true,destination:"/orders/"+row.id});
}
