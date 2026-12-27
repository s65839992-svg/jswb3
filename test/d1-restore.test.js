import test from "node:test";
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { monitor } from "../apps/orders/monitor.js";

async function withStore(path,run){
  const runtime=new Miniflare({...convertV4MiniflareOptions({
    modules:true,script:"export default {fetch(){return new Response()}}",
    compatibilityDate:"2026-12-10",d1Databases:["DB"]
  }),resourcePersistencePath:path});
  try{return await run(await runtime.getD1Database("DB"));}
  finally{await runtime.dispose();}
}

test("stopped Miniflare D1 restores legacy and cent quotes, holds and monitor state",async t=>{
  const dir=await mkdtemp(tmpdir()+"/jswb3-d1-");
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const snapshot=async db=>Promise.all([
    "SELECT quote_usdt,quote_cents FROM listing_matches ORDER BY id",
    "SELECT available,reserved FROM funds WHERE id=1",
    "SELECT name,scheduled,incident FROM monitor_state ORDER BY name",
    "SELECT name,incident FROM monitor_transitions ORDER BY id",
    "SELECT withdrawal,status FROM withdrawal_events ORDER BY id"
  ].map(async sql=>(await db.prepare(sql).all()).results));
  const before=await withStore(dir+"/source",async db=>{
    for(const file of (await readdir("migrations")).sort().filter(f=>f.endsWith(".sql"))){
      const sql=await readFile("migrations/"+file,"utf8");
      const statements=sql.split(/(CREATE TRIGGER[\s\S]*?^END;)/gm).flatMap(s=>
        s.startsWith("CREATE TRIGGER")?[s]:s.split(";").map(x=>x.trim()).filter(Boolean));
      await db.batch(statements.map(s=>db.prepare(s)));
    }
    await db.batch([
      "INSERT INTO users(id,email,registration_method,created_at) VALUES(1,'delivered+jswb5-restore@resend.dev','email',1),(2,'two@example.test','email',1)",
      "INSERT INTO staging_credits(user_id,amount,reference) VALUES(1,10000000,'fixture')",
      "INSERT INTO withdrawals(applicant,submission,network,token,sender,recipient,amount,fee) VALUES(1,'sample','BEP20','fixture','base','target',5000000,2500000)",
      ...[1,2].map(n=>`INSERT INTO listings(owner_id,owner_email,owner_name,submission_key,kind,title,channel,contact,details,created_at,updated_at)
        VALUES(1,'one@example.test','demo','${n}','buy-app','demo','telegram','demo','{"hours":"48","payer":"buyer"}',1,1)`),
      "INSERT INTO listing_matches(listing_id,matcher_id,created_at,quote_deadline,quote_usdt,quote_cents,quote_revision) VALUES(1,2,1,2701,22,NULL,1),(2,2,1,2701,NULL,2215,1)"
    ].map(q=>db.prepare(q)));
    await monitor({DB:db},0,()=>{});
    return snapshot(db);
  });
  assert.deepEqual(before[1],[{available:5000000,reserved:5000000}]);
  assert.equal(before[2].length,9);
  assert.equal(before[3].length,2);
  const start=performance.now();
  await cp(dir+"/source",dir+"/restore",{recursive:true});
  await withStore(dir+"/restore",async db=>{
    assert.deepEqual(await snapshot(db),before);
    assert.equal(await db.prepare("PRAGMA quick_check").first("quick_check"),"ok");
    assert.deepEqual((await db.prepare("PRAGMA foreign_key_check").all()).results,[]);
    console.log("D1 cold restore and verification ms",(performance.now()-start).toFixed(2));
    await db.prepare("UPDATE listing_matches SET confirmed_at=10").run();
    assert.deepEqual((await db.prepare("SELECT principal FROM orders ORDER BY match_id").all()).results,
      [{principal:22000000},{principal:22150000}]);
  });
  await withStore(dir+"/source",async db=>assert.deepEqual(await snapshot(db),before));
});
