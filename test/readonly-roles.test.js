import {test} from "node:test";
import assert from "node:assert/strict";
import {requireAdmin,checkFinanceActor} from "../apps/worker/auth/admin.js";
import {picture} from "../apps/orders/fulfillment.js";

// A SELECT-only double. No DB driver, migration, login or session creation.
function fixture({role=2,permissions=[],active=true,enabled=true,kind="admin"}={}){
  const request=new Request("https://fixture.invalid/",{
    headers:{Cookie:"jswb3_"+kind+"="+"A".repeat(43)}
  });
  let reads=0;
  const db={prepare(sql){
    assert.match(sql,/^\s*SELECT /);
    if(sql.includes("FROM system_parameters"))return {first:()=>({revision:7})};
    return {bind(...args){
      if(sql.includes("FROM sessions")){
        assert.equal(args[1],"admin");
        assert.match(sql,/expires_at > \?/);
        return {first:()=>active?{actor:7}:null};
      }
      if(sql.includes("FROM admins")){
        assert.match(sql,/a.enabled = 1/);
        assert.deepEqual(args,[7]);
        return {first:()=>enabled?{id:7,role_id:role,permissions:JSON.stringify(permissions)}:null};
      }
      if(sql.includes("FROM repriceable")){
        assert.match(sql,/price_version=\? AND state=\?/);
        return {first:()=>args[1]===4&&args[2]==="pay"?{payer:"seller",principal:5000000,fee:500000}:null};
      }
      if(sql.includes("FROM users WHERE"))return {first:()=>({security_version:5,email:"demo@example.invalid"})};
      assert.match(sql,/FROM evidence WHERE case_id=\? AND slot=\? ORDER BY part/);
      assert.deepEqual(args,[4,2]);
      reads++;
      return {all:()=>({results:["demo","-body"].map(s=>({mime:"image/png",data:Buffer.from(s).toString("base64")}))})};
    }};
  }};
  return {request,db,reads:()=>reads};
}

test("private evidence access checks session and role before reading parts",async()=>{
  for(const [opts,status] of [[{kind:"user"},401],[{active:false},401],[{enabled:false},401],
    [{permissions:["orders.read","finance.read","audit.read"]},403],[{permissions:["withdrawals.manage"]},403]]){
    const ctx=fixture(opts);
    await assert.rejects(picture(ctx,4,2),{status});
    assert.equal(ctx.reads(),0);
  }
  const response=await picture(fixture({permissions:["disputes.manage"]}),4,2);
  assert.equal(response.headers.get("Cache-Control"),"private, no-store");
  assert.equal(response.headers.get("X-Content-Type-Options"),"nosniff");
  assert.match(response.headers.get("Content-Security-Policy"),/sandbox/);
  assert.equal(await response.text(),"demo-body");
});

test("exclusive rights require owner and finance pages must match current actor",async()=>{
  for(const permission of ["admins.manage","payments.correct"]){
    await assert.rejects(requireAdmin(fixture({permissions:[permission]}),permission),{status:403});
    await assert.rejects(requireAdmin(fixture({role:1}),permission),{status:403});
    const owner=await requireAdmin(fixture({role:1,permissions:[permission]}),permission);
    assert.equal(owner.owner,true);
    assert.throws(()=>checkFinanceActor(owner,{expectedAdmin:"other"}),{status:409});
    checkFinanceActor(owner,{expectedAdmin:owner.uid});
  }
});

test("each admin module requires its own grant, including shared finance read access",async()=>{
  const {modules}=await import("../apps/admin/home.js");
  const expected={
    users:"users.read",listings:"listings.manage",orders:"orders.read",disputes:"disputes.manage",
    deposits:"finance.read",payments:"payments.read",withdrawals:"finance.read",
    words:"settings.manage",parameters:"parameters.manage",settings:"settings.manage",
    admins:"admins.manage",roles:"owner",audit:"audit.read"
  };
  assert.deepEqual(Object.keys(modules).filter(Boolean).sort(),Object.keys(expected).sort());
  for(const [key,required] of Object.entries(expected)){
    assert.equal(modules[key][0],required);
    for(const grant of new Set(["",...Object.values(expected),"withdrawals.review","withdrawals.manage"])){
      const access=requireAdmin(fixture({permissions:grant?[grant]:[]}),modules[key][0]);
      if(grant===required&&!["owner","admins.manage"].includes(required))await access;
      else await assert.rejects(access,{status:403});
    }
    await requireAdmin(fixture({role:1,permissions:[required]}),modules[key][0]);
  }
});

test("withdrawal amounts preserve exact micros and reject rounding or implicit coercion",async()=>{
  const {micros}=await import("../apps/finance/service.js");
  for(const [input,expected] of [["2.500001",2500001],["3",3000000],["10.01",10010000],
    ["999999999.999999",999999999999999]])assert.equal(micros(input,2500000),expected);
  for(const value of [null,3,"","0","2.499999","2.500000","2.5000009","03","3.","+3","-3",
    "3e1"," 3","3 ","3,000","３","1000000000","Infinity","NaN"])
    assert.throws(()=>micros(value,2500000),{status:400,message:"amount_invalid"});
});

test("finance actions deny the wrong role or stale actor before any business query",async()=>{
  const {handle}=await import("../apps/finance/service.js");
  const {manageWallet,reviewSender}=await import("../apps/finance/wallets.js");
  const {recover}=await import("../apps/finance/recovery.js");
  const reviewer=fixture({permissions:["finance.read","withdrawals.review"]});
  const operator=fixture({permissions:["finance.read","withdrawals.manage"]});
  const owner=fixture({role:1,permissions:["finance.read"]});
  for(const action of ["approve","reject"])
    await assert.rejects(handle(operator,{action}),{status:403});
  for(const action of ["claim","register","resolve","uncertain"])
    await assert.rejects(handle(reviewer,{action}),{status:403});
  for(const [handler,body] of [[reviewSender,{stage:"attest"}],[recover,{action:"request"}]]){
    await assert.rejects(handler(fixture({permissions:["withdrawals.review"]}),body),{status:403});
    await assert.rejects(handler(reviewer,{...body,expectedAdmin:"other"}),{status:409});
  }
  for(const [handler,body] of [[reviewSender,{stage:"countersign"}],[recover,{action:"approve"}],
    [recover,{action:"reject"}],[manageWallet,{}]]){
    await assert.rejects(handler(reviewer,body),{status:403});
    await assert.rejects(handler(owner,{...body,expectedAdmin:"other"}),{status:409});
  }
});

test("deposit exceptions require finance visibility, the action grant and current identity",async()=>{
  const {depositAction}=await import("../apps/finance/deposits.js");
  for(const [action,role,grant] of [
    ["request",2,"withdrawals.review"],["approve",1,null],["reject",1,null],
    ["claim",2,"withdrawals.manage"],["register",2,"withdrawals.manage"]
  ]){
    const grants=grant?[grant]:[];
    const full={role,permissions:["finance.read",...grants]};
    await assert.rejects(depositAction(fixture({permissions:["finance.read"]}),{action}),{status:403});
    await assert.rejects(depositAction(fixture({role,permissions:grants}),{action}),{status:403});
    await assert.rejects(depositAction(fixture(full),{action,expectedAdmin:"previous"}),{status:409});
    await assert.rejects(depositAction(fixture({...full,active:false}),{action}),{status:401});
  }
  const owner=fixture({role:1,permissions:["finance.read","withdrawals.review"]});
  await assert.rejects(depositAction(owner,{action:"request",expectedAdmin:"A00007",
    ref:"1",reason:"fixture",verified:"yes"}),{status:403});
});

test("payment review and correction grants do not substitute for each other",async()=>{
  const {review,correct}=await import("../apps/admin/operations.js");
  await assert.rejects(review(fixture({role:1,permissions:["payments.correct"]}),{}),{status:403});
  for(const permissions of [["payments.review","payments.read"],["payments.correct"]])
    await assert.rejects(correct(fixture({permissions}),{}),{status:403});
});

test("stale pricing, account and parameter forms stop before mutation",async()=>{
  const {security,reprice}=await import("../apps/admin/edits.js");
  const {saveParameters}=await import("../apps/admin/parameters.js");
  const perms=["orders.reprice","users.security","parameters.manage"];
  const ctx=fixture({permissions:perms});
  const price={id:"1",version:"4",state:"pay",principal:"5",fee:"0.5",reason:"fixture"};
  for(const patch of [{version:"3"},{state:"paid"}])
    await assert.rejects(reprice(ctx,{...price,...patch}),{status:409,message:"price_conflict"});
  for(const patch of [{},{fee:"5.000001"},{principal:"0"}])
    await assert.rejects(reprice(ctx,{...price,...patch}),{status:400,message:"price_invalid"});
  await assert.rejects(saveParameters(ctx,{revision:"6"}),{status:409,message:"parameters_changed"});
  await assert.rejects(security(ctx,{id:1,version:"4",previousEmail:"demo@example.invalid"}),{status:409});
  await assert.rejects(security(ctx,{id:1,version:"5",previousEmail:"old@example.invalid"}),{status:409});
  for(const handler of [security,reprice,saveParameters]){
    await assert.rejects(handler(fixture({permissions:["users.read","orders.read"]}),{}),{status:403});
    await assert.rejects(handler(fixture({permissions:perms,enabled:false}),{}),{status:401});
  }
});

test("the same session loses private evidence access on role revocation",async()=>{
  const permissions=["disputes.manage"];
  const context=fixture({permissions});
  assert.equal((await picture(context,4,2)).status,200);
  permissions.length=0;
  await assert.rejects(picture(context,4,2),{status:403});
  assert.equal(context.reads(),1);
});
