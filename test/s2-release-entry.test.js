import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {digest} from "../apps/worker/auth/crypto.js";
import {reviewBuild} from "../scripts/build-s2-review.mjs";
import {tick} from "../candidate/release/test97-worker.js";

const release=await import("data:text/javascript;base64,"+Buffer.from(await reviewBuild()).toString("base64")).then(m=>m.default);
function fixture(t){
  const sql=new DatabaseSync(":memory:");
  t.after(()=>sql.close());
  for(const batch of JSON.parse(execFileSync(process.execPath,["scripts/s2-preview-schema.mjs"])))sql.exec(batch);
  const DB={prepare(q){
    const s=sql.prepare(q);
    let args=[];
    return {bind(...a){args=/\?1/.test(q)?[Object.fromEntries(a.map((v,i)=>[i+1,v]))]:a;return this},
      first:()=>s.get(...args),run:()=>s.run(...args)};
  },batch:items=>items.map(s=>s.run())};
  return {sql,DB};
}
const seed=readFileSync("candidate/release/test97-seed.sql","utf8");
const order=readFileSync("candidate/release/test97-order.sql","utf8");

test("review entry stays closed on S1, isolated databases and expired or frozen sessions",async t=>{
  const {sql,DB}=fixture(t);
  const key="A".repeat(43);
  const get=(path,method="GET")=>release.fetch(new Request("https://jswb3.dev"+path,
    {method,headers:{cookie:"jswb3_user="+key}}),{DB,S1_PUBLIC:"true"});
  assert.equal((await get("/my/balance")).status,404);
  await release.scheduled({}, {DB});
  sql.exec(seed);
  sql.prepare("INSERT INTO sessions VALUES(?,'user',1,unixepoch()+600)").run(await digest(key));
  assert.equal((await get("/my/balance")).status,404);
  // Synthetic projection of the release schema, only in a volatile test connection.
  sql.exec("ALTER TABLE s2_install RENAME TO fixture_marker; UPDATE app_metadata SET value='production' WHERE key='environment'");
  const page=await get("/my/balance?lang=en");
  assert.equal(page.status,200);
  assert.match(await page.text(),/0.000000 USDT/);
  assert.equal(page.headers.get("cache-control"),"no-store");
  assert.equal((await get("/api/my/balance?user=2")).status,404);
  assert.equal((await get("/my/balance","POST")).status,404);
  assert.equal((await get("/api/my/balance")).status,200);
  await release.scheduled({}, {DB});
  sql.exec("UPDATE users SET frozen=1 WHERE id=1");
  assert.equal((await get("/api/my/balance")).status,404);
  sql.exec("UPDATE users SET frozen=0 WHERE id=1; DELETE FROM sessions");
  assert.equal((await get("/my/balance")).status,404);
});
test("test97 order requires a fresh scan, expires and refuses duplicate creation",async t=>{
  const {sql,DB}=fixture(t);
  sql.exec(seed);
  sql.exec(order);
  assert.equal(sql.prepare("SELECT count(*) n FROM orders").get().n,0);
  sql.exec("UPDATE test97_window SET last_ok=unixepoch(); INSERT INTO scan_progress VALUES('BEP20','0xc41dccd9e632e1cca2b992c9301e5447ad5122e2','0xc9ef170c1a5ed1012ca1ffec7bf61ef9c92bcae0',151667566,unixepoch())");
  sql.exec(order);
  assert.equal(sql.prepare("SELECT payable_amount FROM orders WHERE state='pay' AND deadline-starts_at=2700").get()?.payable_amount,237641);
  assert.throws(()=>sql.exec(order),/UNIQUE/);
  sql.exec("UPDATE test97_window SET until_ts=unixepoch()-1");
  t.mock.method(globalThis,"fetch",()=>assert.fail("expired test scan"));
  await tick(DB);
});
