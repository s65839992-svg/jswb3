// Local Worker + disposable D1. Only the synthetic payment can leave the fixture
// through the supplied transport. No external network fallback.
import {Miniflare,convertV4MiniflareOptions} from "miniflare";
import {digest} from "../../apps/worker/auth/crypto.js";
import {readFileSync,readdirSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
import assert from "node:assert/strict";

export async function paymentDrill(transport,order=990052){
  assert.ok(Number.isSafeInteger(order)&&order>=990052&&order<1000000);
  const origin="https://jswb3-staging.bitmorgan.workers.dev";
  const token="z".repeat(43);
  let payments=0,started,dispatched,received,confirmed;
  const mf=new Miniflare(convertV4MiniflareOptions({
    modules:true,script:readFileSync(".cloudflare/output/v1/workers/default/bundle/index.js","utf8"),
    d1Databases:["DB"],compatibilityDate:"2026-12-10",compatibilityFlags:["nodejs_compat"],
    bindings:{AUTH_EMAIL_FROM:"verification@notify.jswb3.dev",RESEND_API_KEY:"fixture"},
    outboundService:async request=>{
      assert.equal(request.url,"https://api.resend.com/emails");
      const body=await request.json();
      if(body.to[0]==="seller@example.invalid")return Response.json({id:"fixture-invite"});
      assert.deepEqual(body.to,["buyer@example.invalid"]);
      assert.ok(body.text.includes(origin+"/orders/"+order+"\n")&&body.subject.startsWith("订单已生成，请查看当前状态"));
      assert.equal(++payments,1);
      dispatched=performance.now();
      const receipt=await transport(body,request.headers.get("Idempotency-Key"));
      received=performance.now();
      return receipt;
    }
  }));
  try{
    const db=await mf.getD1Database("DB");
    for(const file of readdirSync("migrations").filter(x=>x.endsWith(".sql")).sort()){
      const queries=readFileSync("migrations/"+file,"utf8").split(/(CREATE TRIGGER[\s\S]*?^END;)/gm)
        .flatMap(s=>s.startsWith("CREATE TRIGGER")?[s]:s.split(";").map(v=>v.trim()).filter(Boolean));
      await db.batch(queries.map(q=>db.prepare(q)));
    }
    await db.batch([
      db.prepare("INSERT INTO users(id,email,registration_method,created_at) VALUES(1,'buyer@example.invalid','email',1),(2,'seller@example.invalid','email',1)"),
      db.prepare("INSERT INTO sessions VALUES(?,'user',2,unixepoch()+900)").bind(await digest(token)),
      db.prepare("INSERT INTO invitations(creator,recipient,buyer,seller,submission,terms,principal,payer,created_at) VALUES(1,2,1,2,'sample','{}',50000000,'seller',unixepoch())")
    ]);
    // Seed a high rowid to keep the rendered link outside normal test order IDs.
    await db.batch([
      db.prepare("INSERT INTO invitations(creator,recipient,buyer,seller,submission,terms,principal,payer,created_at) VALUES(1,2,1,2,'seed','{}',50000000,'seller',unixepoch())"),
      db.prepare("UPDATE invitations SET accepted_at=unixepoch() WHERE id=2"),
      db.prepare("UPDATE orders SET id=? WHERE invitation_id=2").bind(order-1),
      db.prepare("UPDATE order_mail SET sent_at=unixepoch() WHERE event='payment' OR source_id=2")
    ]);
    const accept=()=>mf.dispatchFetch(origin+"/api/orders/accept",{method:"POST",
      headers:{Cookie:"jswb3_user="+token,Origin:origin,"Content-Type":"application/json"},body:JSON.stringify({id:"1"})});
    const check=()=>db.prepare("SELECT count(*) n,count(sent_at) sent FROM order_mail WHERE event='payment' AND recipient_id=1 AND source_id=?").bind(order).first();
    assert.equal((await check()).n,0);
    started=performance.now();
    assert.equal((await accept()).status,200);
    for(let i=0;i<110&&!(await check()).sent;i++)await delay(100);
    assert.deepEqual(await check(),{n:1,sent:1});
    confirmed=performance.now();
    assert.equal((await accept()).status,200);
    await delay(150);
    assert.deepEqual(await check(),{n:1,sent:1});
    assert.equal(payments,1);
    const timing=await db.prepare("SELECT attempted_at,sent_at FROM order_mail WHERE event='payment' AND source_id=?").bind(order).first();
    assert.ok(timing.attempted_at>0&&timing.sent_at>=timing.attempted_at);
    return {order,payments,dispatchMs:Math.round(dispatched-started),
      bridgeMs:Math.round(received-dispatched),observedAfterMs:Math.round(confirmed-received),ackSeconds:timing.sent_at-timing.attempted_at};
  }finally{await mf.dispose();}
}
