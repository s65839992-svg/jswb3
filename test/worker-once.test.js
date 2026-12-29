import {balanceModule} from "../scripts/isolated/balance-window.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {Miniflare,convertV4MiniflareOptions} from "miniflare";
import {onceModule} from "../scripts/isolated/worker-once.mjs";
import {readFileSync,readdirSync} from "node:fs";
test("single use complete worker fixture consumes a ticket once",async t=>{
  const gate="a".repeat(64);
  const mf=new Miniflare(convertV4MiniflareOptions({
    modules:[{type:"ESModule",path:"router.js",contents:`import once from "./once.js";import balance from "./balance.js";
      export default {fetch:(req,env)=>(new URL(req.url).pathname==="/once"?once:balance).fetch(req,env)}`},
      {type:"ESModule",path:"balance.js",contents:balanceModule(gate,Date.now()+120000)},
      {type:"ESModule",path:"once.js",contents:onceModule(gate,Date.now()+120000)},
      {type:"ESModule",path:"app.js",contents:readFileSync(".cloudflare/output/v1/workers/default/bundle/index.js","utf8")}],
    d1Databases:["DB"],compatibilityDate:"2026-12-10",compatibilityFlags:["nodejs_compat"],
    outboundService:()=>{throw Error("Unexpected outbound request");}
  }));
  t.after(()=>mf.dispose());
  const db=await mf.getD1Database("DB");
  for(const file of readdirSync("migrations").sort().filter(f=>f.endsWith(".sql")&&f<"0027")){
    const statements=readFileSync("migrations/"+file,"utf8").split(/(CREATE TRIGGER[\s\S]*?^END;)/gm)
      .flatMap(s=>s.startsWith("CREATE TRIGGER")?[s]:s.split(";").map(x=>x.trim()).filter(Boolean));
    await db.batch(statements.map(q=>db.prepare(q)));
  }
  await db.batch(["CREATE VIEW b17v37_launch_current AS SELECT 'S2' stage,0 trc",
    "CREATE VIEW launch_current AS SELECT stage,trc,'[]' stopped FROM b17v37_launch_current",
    "CREATE VIEW b17v37_launch_stops AS SELECT '' operation WHERE 0",
    "CREATE TABLE b17_worker_ticket AS SELECT unixepoch() started,180 reserved,0 spent"].map(q=>db.prepare(q)));
  const run=key=>mf.dispatchFetch("https://fixture.invalid/once",{method:"POST",headers:{"X-Drill":key}});
  assert.equal((await run("wrong")).status,404);
  const result=await (await run(gate)).json();
  assert.deepEqual(result.results.map(x=>x[1]).sort(),["accepted","launch_limit","launch_limit",true,true]);
  assert.deepEqual(result.totals,{daily:1000000000,held:5000000});
  assert.equal((await run(gate)).status,409);
  await db.prepare("CREATE TABLE b17_balance28c_budget AS SELECT unixepoch() started,40 reserved").run();
  const {personalFunds}=await import("../apps/finance/views.js");
  assert.deepEqual(await db.prepare(personalFunds).bind(170023).first(),
    await db.prepare("SELECT * FROM funds WHERE id=170023").first());
  const page=path=>mf.dispatchFetch("https://fixture.invalid/"+path,{method:path==="start"?"POST":"GET",headers:{"X-Sample":gate}});
  assert.equal((await page("other")).status,404);
  assert.equal((await (await page("start")).json()).ok,true);
  assert.equal((await (await page("start")).json()).ok,false);
  for(const view of ["credits","requests"]){
    const row=await (await page(view)).json();
    assert.ok(row.ok&&row.read>0&&row.read<1000,JSON.stringify(row));
  }
});

test("personal totals separate owners, credits, fees, paid, released and reserved amounts",async()=>{
  const {DatabaseSync}=await import("node:sqlite");
  const {personalFunds}=await import("../apps/finance/views.js");
  const db=new DatabaseSync(":memory:");
  try{
    db.exec(`CREATE TABLE settlements(beneficiary,credit);
      CREATE TABLE staging_credits(user_id,amount);
      CREATE TABLE deposit_actions(beneficiary,micros,state);
      CREATE TABLE withdrawals(applicant,status,amount,fee);
      INSERT INTO settlements VALUES(1,100),(2,500);
      INSERT INTO staging_credits VALUES(1,20),(2,80);
      INSERT INTO deposit_actions VALUES(1,30,'credited'),(1,40,'refunded'),(2,90,'credited');
      INSERT INTO withdrawals VALUES(1,'paid',40,3),(1,'released',12,1),(1,'pending',15,1),(2,'pending',10,2);`);
    const query=db.prepare(personalFunds);
    assert.deepEqual({...query.get({1:1})},{id:1,available:95,reserved:15,withdrawn:40,fees:3});
    assert.deepEqual({...query.get({1:3})},{id:3,available:0,reserved:0,withdrawn:0,fees:0});
  }finally{db.close();}
});
