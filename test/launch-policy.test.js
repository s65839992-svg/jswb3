import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {nextPolicy,operations,readLaunch} from "../apps/admin/launch.js";

const row={stage:"S1",revision:3,members:"[]",trc:0,stopped:'["order"]'};
const members=Array.from({length:20},(_,i)=>"U"+String(i+1).padStart(5,"0"));
const change={revision:3,reason:"offline",action:"configure",stage:"S2",approved:true,members,trc:false};
const next=(patch={},r=row)=>nextPolicy(r,{...change,...patch});
test("staging only, no automatic jump or return to sandbox",async()=>{
  await assert.rejects(readLaunch({url:new URL("https://example.invalid")}),/forbidden/);
  for(const stage of ["S3","S4","sandbox"]) assert.throws(()=>next({stage}));
  assert.throws(()=>next({}, {...row,stage:"S0"}));
  assert.throws(()=>next({revision:2}));
  assert.throws(()=>next({approved:false}));
  assert.deepEqual(next().stopped,["order"]);
});
test("canonical roster, distinct IDs, TRC requires separate review",()=>{
  for(const values of [members.slice(1),members.concat(members[0]),members.concat("U00000"),members.concat("U000021"),
    Array.from({length:51},(_,i)=>"U"+(10000+i))]) assert.throws(()=>next({members:values}));
  assert.equal(next().members[19],20);
  assert.throws(()=>next({trc:true,networkApproved:true}));
  assert.equal(next({trc:true,networkApproved:true},{...row,stage:"S2"}).trc,1);
});
test("stop preserves roster and resume needs reconciliation",()=>{
  const stop=next({action:"stop",operations});
  assert.equal(stop.stopped.length,11);
  assert.equal(stop.stage,"S1");
  assert.throws(()=>next({action:"stop",operations:["other"]}));
  assert.throws(()=>next({action:"resume",operations}));
  assert.deepEqual(next({action:"resume",operations,reconciled:true}).stopped,[]);
});

// Evaluate the migration's predicates as SELECTs on literal rows only. No schema or DML.
const sql=readFileSync("migrations/0027_launch_policy.sql","utf8");
const db=new DatabaseSync(":memory:",{readOnly:true});
function checks(name){
  const trigger=sql.split("CREATE TRIGGER launch_"+name+" ")[1].split("\nEND;")[0];
  return [...trigger.matchAll(/SELECT RAISE\(ABORT,'launch_\w+'\) WHERE ([^;]+);/g)].map(m=>m[1]);
}
function blocked(expr,rows,fields){
  const predicate=expr.replace(/NEW\.(\w+)/g,(_,k)=>":"+k);
  return db.prepare("WITH "+rows+" SELECT CASE WHEN "+predicate+" THEN 1 ELSE 0 END AS denied").get(fields).denied;
}
const base="launch_current(stage,trc) AS (VALUES('S2',0)),launch_stops(operation) AS (SELECT '' WHERE 0),launch_members(id) AS (VALUES(1),(2))";
test("actual payment predicate rejects either outsider, S1, withheld network or pause",()=>{
  const [gate,network,amount]=checks("payment");
  const pair={buyer:1,seller:2,terms:'{"kind":"app"}',network:"BEP20"};
  assert.equal(blocked(gate,base,pair),0);
  for(const patch of [{buyer:3},{seller:3},{network:"TRC20"},{terms:'{"kind":"account"}'}])
    assert.equal(blocked(gate,base,{...pair,...patch}),1);
  assert.equal(blocked(gate,base.replace("S2","S1"),pair),1);
  assert.equal(blocked(network,base.replace("SELECT '' WHERE 0","VALUES('BEP20')"),{network:"BEP20"}),1);
  for(const n of [500000000n,500000001n]) assert.equal(blocked(amount,base,{original_amount:n}),Number(n>500000000n));
});
test("actual daily totals at and one micro above each ceiling",()=>{
  const [expr]=checks("reserve");
  assert.deepEqual(checks("reprice"),[expr]);
  const evaluate=(personal,platform,exposure)=>blocked(expr,
    `launch_exposure(total) AS (VALUES(${exposure})),launch_usage(day,buyer,seller,amount) AS
    (VALUES(1,1,2,500000000),(1,3,1,${personal}),(1,4,5,${platform}),(0,1,2,500000000))`,
    {day:1,buyer:1,seller:2});
  assert.equal(evaluate(500000000,4000000000,10000000000),0);
  assert.equal(evaluate(500000001,0,0),1);
  assert.equal(evaluate(0,4500000001,0),1);
  assert.equal(evaluate(0,0,10000000001),1);
});
test("withdrawal total includes released requests",()=>{
  const expr=checks("withdraw")[1].replaceAll("unixepoch()","86400");
  for(const [amount,total,result] of [[500000000n,1000000000,0],[500000001n,500000001,1],[1n,1000000001,1]])
    assert.equal(blocked(expr,base+`,withdrawals(applicant,created,amount) AS (VALUES(1,86400,${total}),(1,86399,999999999))`,
      {amount,created:86400,applicant:1}),result);
});

import {launchPage,notice} from "../apps/admin/launch-page.js";
test("public banner never exposes IDs or reasons, owner controls escape reasons",()=>{
  const state={...row,stage:"S2",members:"[12345]",reason:"<script>internal</script>"};
  assert.doesNotMatch(notice(state),/12345|internal/);
  const html=launchPage(state,{uid:"A00001"}).content;
  assert.match(html,/U12345/);
  assert.doesNotMatch(html,/<script>/);
  assert.match(html,/name="expectedAdmin" value="A00001"/);
  for(const op of operations) assert.equal(html.split('value="'+op+'"').length,2);
});
test("actual match and invitation checks exclude developer accounts and frozen roster entries",()=>{
  const roster=sql.split("CREATE VIEW launch_members AS")[1].split(";")[0];
  const rows=`launch_current(stage,members) AS (VALUES('S2','[1,2,3]')),
    users(id,frozen) AS (VALUES(1,0),(2,0),(3,1)),launch_members AS (${roster}),
    launch_stops(operation) AS (SELECT '' WHERE 0),
    listings(id,owner_id,kind) AS (VALUES(10,1,'sell-app'),(11,1,'sell-account'))`;
  for(const action of ["match","quote"]){
    assert.equal(blocked(checks(action)[0],rows,{matcher_id:2,listing_id:10}),0);
    assert.equal(blocked(checks(action)[0],rows,{matcher_id:3,listing_id:10}),1);
    assert.equal(blocked(checks(action)[0],rows,{matcher_id:2,listing_id:11}),1);
  }
  assert.equal(blocked(checks("invite")[0],rows,{buyer:2,seller:1,terms:'{"kind":"account"}'}),1);
});

import {publishPage} from "../apps/listings/views.js";
import {homePage} from "../apps/web/home.js";
test("S1 hides developer listings and new escrow on home and publish pages",async()=>{
  const stage={accounts:false,orders:false};
  const cards=publishPage(null,{escrow_fee:0},stage).content;
  assert.doesNotMatch(cards,/sell-account|buy-account|\/escrow/);
  assert.match(cards,/sell-app/);
  const fake={prepare(sql){
    assert.match(sql,/kind NOT IN \('sell-account','buy-account'\)/);
    return {results:[],bind:()=>({results:[]})};
  },batch:async rows=>rows};
  const home=await homePage(fake,stage);
  assert.doesNotMatch(home.content,/href="\/escrow"|开发者账户/);
  assert.match(publishPage(null,{escrow_fee:0}).content,/sell-account/);
});
