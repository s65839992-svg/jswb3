import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const draft=readFileSync(new URL("../production/s0-public-watch.yml",import.meta.url),"utf8");
const script=draft.split("node <<'JS'\n")[1].split("\n          JS")[0];
const target="https://hc-ping.com/00000000-0000-0000-0000-000000000000";
for(const mode of ["expected","changed","health200","redirect","timeout","invalid","lost","unknown-id","limited"]){
  test("S0 public heartbeat: "+mode,async()=>{
    const calls=[],proc={env:{PING:mode==="invalid"?"https://example.invalid":target},exitCode:0};
    const fetch=async(url,options)=>{
      calls.push(url);
      if(url.startsWith(target))return new Response(mode==="unknown-id"?"OK (not found)":mode==="limited"?"OK (rate limited)":"OK",{status:mode==="lost"?500:200});
      if(mode==="timeout")throw Error();
      if(url.endsWith("health"))return new Response(null,{status:mode==="health200"?200:mode==="redirect"?302:404});
      return new Response(mode==="changed"?"changed":"fixture");
    };
    const source=script.replace(/const baseline = '[a-f0-9]{64}'/,"const baseline = createHash('sha256').update('fixture').digest('hex')");
    await vm.runInNewContext(source,{process:proc,fetch,AbortSignal,require:()=>cryptoModule,console:{log(){},error(){}}});
    assert.equal(proc.exitCode,mode==="expected"?0:1);
    assert.deepEqual(calls,mode==="invalid"?[]:["https://jswb3.dev/","https://jswb3.dev/api/health",target+(["expected","lost","limited","unknown-id"].includes(mode)?"":"/fail")]);
  });
}
import * as cryptoModule from "node:crypto";

const candidate=readFileSync(new URL("../.github/workflows/production-public-watch.yml",import.meta.url),"utf8");
const probe=candidate.split("node <<'JS'\n")[1].split("\n          JS")[0];
for(const mode of ["expected","S0","staging","admin","funds","landing"]){
  test("offline S1 monitor: "+mode,async()=>{
    const proc={env:{PING:target},exitCode:0},reports=[];
    const fetch=async url=>{
      if(url.startsWith(target)){reports.push(url);return new Response("OK");}
      if(url.endsWith("health"))return Response.json({status:"ok",stage:mode==="S0"?"S0":"S1",environment:mode==="staging"?"staging":"production"});
      if(url==="https://jswb3.dev/")return new Response(mode==="landing"?"closed":"仅开放信息服务，交易及资金功能关闭。");
      return new Response(null,{status:mode===(url.endsWith("/admin/")?"admin":"funds")?200:404});
    };
    await vm.runInNewContext(probe,{process:proc,fetch,AbortSignal,console:{log(){},error(){}}});
    assert.equal(proc.exitCode,mode==="expected"?0:1);
    assert.deepEqual(reports,[mode==="expected"?target:target+"/fail"]);
  });
}
