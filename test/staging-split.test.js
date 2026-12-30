import {execFileSync,spawnSync} from "node:child_process";
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {manifest,checkRelease,receipt,database} from "../scripts/staging-schema.mjs";
import {migrate} from "../scripts/staging-migrate.mjs";

const repo="s65839992-svg/jswb3",sha="a".repeat(40),now=Date.UTC(2026,11,29,12);
const plan=manifest();
const env=workflow=>({GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_RUN_ATTEMPT:"1",GITHUB_RUN_ID:"123",
  GITHUB_REF:"refs/heads/main",GITHUB_SHA:sha,APPROVED_SHA:sha,GITHUB_REPOSITORY:repo,
  GITHUB_WORKFLOW_REF:repo+"/.github/workflows/"+workflow+".yml@refs/heads/main"});
const app={...env("staging"),SCHEMA_RECEIPT:receipt(sha,plan,now)};
const db={...env("staging-d1"),MODE:"verify",APPROVED_DIGEST:plan.digest,D1_TOKEN:"fixture"};
const reservation={sha,run:"123",rows:40,other:100,at:now};
const write={...db,MODE:"apply",CONFIRM:"MIGRATE jswb3-staging",ANALYTICS_TOKEN:"stats",
  RECOVERY_REF:"local fixture",RESERVATION:JSON.stringify(reservation)};
const fixture={plan,clock:()=>now,usage:async()=>({at:now,used:4000}),
  history:async()=>plan.names.slice(0,-1),execute:()=>assert.fail("Unexpected execution")};

test("workflow credentials and remote commands are separated",()=>{
  const file=n=>readFileSync(".github/workflows/"+n+".yml","utf8");
  const deploy=file("staging"),migration=file("staging-d1");
  for(const yaml of [deploy,migration]){
    assert.doesNotMatch(yaml,/secrets\.CLOUDFLARE_API_TOKEN|--force|batch-17/);
    assert.match(yaml,/group: jswb3-staging-deployment/);
  }
  assert.doesNotMatch(deploy,/migrate:staging|STAGING_D1_TOKEN|ANALYTICS_TOKEN/);
  assert.match(deploy,/secrets\.STAGING_WORKER_TOKEN/);
  assert.doesNotMatch(migration,/deploy:staging|WORKER_TOKEN|push:|pull_request:/);
  assert.match(migration,/default: verify/);
});

test("manual app deployment requires matching recent schema evidence",()=>{
  checkRelease(app,now);
  for(const override of [{GITHUB_EVENT_NAME:"push"},{GITHUB_REF:"refs/heads/dev"},{GITHUB_RUN_ATTEMPT:"2"},
    {GITHUB_REPOSITORY:"other"},{APPROVED_SHA:"other"},{SCHEMA_RECEIPT:""},
    {SCHEMA_RECEIPT:app.SCHEMA_RECEIPT.replace(database,"another")},
    {SCHEMA_RECEIPT:receipt(sha,{digest:"changed"},now)}])
    assert.throws(()=>checkRelease({...app,...override},now));
  for(const time of [now-1,now+3600001])assert.throws(()=>checkRelease(app,time));
});

test("verify and repeat apply never write an up-to-date database",async()=>{
  for(const e of [db,write])assert.equal(await migrate(e,{...fixture,history:async()=>plan.names}),app.SCHEMA_RECEIPT);
  await assert.rejects(migrate(db,{...fixture,plan:{...plan,names:[...plan.names,"pending.sql"]},history:async()=>plan.names}),/Pending migrations/);
  await assert.rejects(migrate(db,{...fixture,history:async()=>[...plan.names,"extra.sql"]}));
  await assert.rejects(migrate(db,{...fixture,history:async()=>plan.names.toReversed()}));
});

test("pending migration fails closed without approval, recovery, telemetry or reservation",async()=>{
  const next={...plan,names:[...plan.names,"0030_fixture.sql"]};
  let calls=0;
  const f={...fixture,plan:next,history:async()=>plan.names,execute:()=>calls++};
  for(const patch of [{MODE:"verify"},{CONFIRM:""},{RECOVERY_REF:""},{APPROVED_DIGEST:"other"},
    {D1_TOKEN:""},{ANALYTICS_TOKEN:""},{GITHUB_EVENT_NAME:"push"},{RESERVATION:""}])
    await assert.rejects(migrate({...write,...patch},f));
  for(const patch of [{rows:0},{other:-1},{run:"999"},{sha:"bad"},{at:now-60001},{other:46000}])
    await assert.rejects(migrate({...write,RESERVATION:JSON.stringify({...reservation,...patch})},f));
  for(const stat of [{at:now-61000,used:0},{at:now+1,used:1},{at:now,used:49860},{at:now,used:70000},{}])
    await assert.rejects(migrate(write,{...f,usage:async()=>stat}));
  assert.equal(calls,0);
  await assert.rejects(migrate(write,f),/Incomplete migration/);
  assert.equal(calls,1);
});

test("isolated SQLite applies only pending fixture and rechecks history",async t=>{
  const sql=new DatabaseSync(":memory:");
  t.after(()=>sql.close());
  sql.exec("CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY,name TEXT UNIQUE)");
  for(const n of plan.names)sql.prepare("INSERT INTO d1_migrations(name) VALUES(?)").run(n);
  const next={names:[...plan.names,"fixture.sql"],digest:"fixture"};
  const f={...fixture,plan:next,history:async()=>sql.prepare("SELECT name FROM d1_migrations ORDER BY id").all().map(r=>r.name),
    execute:()=>sql.exec("CREATE TABLE demo(id INTEGER); INSERT INTO d1_migrations(name) VALUES('fixture.sql')")};
  for(let i=0;i<2;i++)assert.equal(await migrate({...write,APPROVED_DIGEST:next.digest},f),receipt(sha,next,now));
});

test("simulated Worker deployment targets only staging and never falls back to legacy credentials",()=>{
  const bindings=[{name:"DB",type:"d1"}];
  for(const name of ["ADMIN_BOOTSTRAP_TOKEN","ADMIN_TOTP_KEY","AUTH_CODE_KEY","RESEND_API_KEY",
    "APPLE_PRIVATE_KEY","GOOGLE_CLIENT_SECRET","TRC20_RPC","BEP20_RPC"])
    bindings.push({name,type:"secret_text"});
  for(const provider of ["GITHUB","TELEGRAM","X"])
    for(const field of ["CLIENT_ID","CLIENT_SECRET","REDIRECT_URI"])
      bindings.push({name:provider+"_"+field,type:"secret_text"});
  for(const name of ["APPLE_CLIENT_ID","APPLE_KEY_ID","APPLE_TEAM_ID","APPLE_REDIRECT_URI",
    "GOOGLE_OAUTH_ENABLED","GOOGLE_CLIENT_ID","GOOGLE_REDIRECT_URI","AUTH_EMAIL_FROM",
    "TRC20_ADDRESS","TRC20_TOKEN","TRC20_START_BLOCK","BEP20_ADDRESS","BEP20_TOKEN","BEP20_START_BLOCK"])
    bindings.push({name,type:"plain_text"});
  for(const provider of ["google","apple"]){
    const callback=bindings.find(b=>b.name===provider.toUpperCase()+"_REDIRECT_URI");
    callback.text="https://jswb3-staging.bitmorgan.workers.dev/auth/"+provider+"/callback";
  }
  bindings[0].id=database;
  const mock=`
    import assert from "node:assert/strict";
    const bindings=${JSON.stringify(bindings)};
    let active="old",posts=[];
    globalThis.fetch=async(url,options)=>{
      const base="https://api.cloudflare.com/client/v4/accounts/3f936d5e498e806fb6f514c7436dd091/workers/scripts/jswb3-staging/";
      assert.ok(url.startsWith(base));
      assert.equal(options.headers.Authorization,"Bearer scoped-fixture");
      const path=url.slice(base.length);
      if(options.method==="POST")posts.push(path);
      if(path==="deployments"&&options.method==="POST")active="new";
      const result={
        "deployments":{id:"fixture",deployments:[{versions:[{percentage:100,version_id:active}]}]},
        "versions":{items:[{id:active}]},"settings":{bindings},"versions?bindings_inherit=strict":{id:"new"}
      }[path];
      assert.ok(result);
      return Response.json({success:true,result});
    };
    await assert.rejects(import("./scripts/deploy-staging.mjs?legacy"),/Missing staging deployment context/);
    process.env.STAGING_WORKER_TOKEN="scoped-fixture";
    await import("./scripts/deploy-staging.mjs?scoped");
    assert.deepEqual(posts,["versions?bindings_inherit=strict","deployments"]);
  `;
  execFileSync(process.execPath,["--input-type=module","-e",mock],{
    env:{...app,SCHEMA_RECEIPT:receipt(sha,plan,Date.now()),CLOUDFLARE_API_TOKEN:"legacy-fixture"}
  });
});

test("staging preflight is isolated, manually gated and only reads Worker metadata",()=>{
  const read=name=>readFileSync(".github/workflows/"+name+".yml","utf8");
  const yaml=read("staging-access-check");
  for(const name of ["staging","staging-access-check","staging-d1"]){
    const file=read(name);
    assert.match(file,/inputs\.approved_sha == github\.sha/);
    assert.match(file,/github\.run_attempt == '1'/);
    assert.doesNotMatch(file,/secrets\.CLOUDFLARE_API_TOKEN|environment: staging\s/);
    if(name!=="staging-d1")assert.match(file,/environment: staging-worker\n/);
  }
  assert.match(yaml,/permissions: \{\}/);
  assert.doesNotMatch(yaml,/checkout|push:|pull_request:|production|\/d1\//);
  const code=yaml.split("<<'JS'\n")[1].split("\n          JS")[0];
  for(const mode of ["ok","wrong","missing","denied","draft"]){
    const result=spawnSync(process.execPath,["--input-type=module","-e",`
      const mode=${JSON.stringify(mode)};
      global.fetch=async(url,options)=>{
        if(options.method!=="GET"||options.redirect!=="error"||!url.startsWith("https://api.cloudflare.com/client/v4/accounts/3f936d5e498e806fb6f514c7436dd091/workers/"))throw Error("unsafe");
        const result=url.endsWith("/versions")?{items:[{id:mode==="draft"?"draft":"live"}]}:
          url.endsWith("/deployments")?{deployments:[{versions:[{version_id:"live",percentage:100}]}]}:
          {name:mode==="wrong"?"other":"jswb3-staging",id:"f2a9ef91723140a0bb72502b13deb555"};
        return Response.json({success:true,result},{status:mode==="denied"?403:200});
      };
      ${code}`],{env:mode==="missing"?{}:{WORKER_TOKEN:"local-fixture"}});
    assert.equal(result.status===0,mode==="ok",mode);
  }
});
