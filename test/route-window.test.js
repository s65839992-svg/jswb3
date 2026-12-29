import test from "node:test";
import assert from "node:assert/strict";
import {check,probe} from "../scripts/isolated/route-window.mjs";
import {run} from "../scripts/isolated/order-read34.mjs";
test("route probe isolates tagged rejections from unmarked ingress failures",async()=>{
 const c={key:"fixture",end:Date.now()+10000};
 const send=async(url,init)=>probe(new Request(url,init),c);
 const result=await check(c.key,send,0);
 assert.equal(result.reduce((n,w)=>n+w["204-control34-ok"],0),144);
 assert.equal((await check("other",send,0))[0]["404-control34-header"],3);
});
test("order probe keeps expected permission denials separate from transport 404",async()=>{
 let i=0;
 const result=await run("fixture",async url=>{
   if(url.endsWith("ready"))return new Response(null,{headers:{"X-B17-Route":"read36-ready"}});
   if(++i===2)return new Response(null,{status:404});
   const tag=url.endsWith("start")?"setup":Number(url.at(-1))%3?"owner":"denied";
   return Response.json({written:3,read:3},{headers:{"X-B17-Route":"read36-"+tag}});
 },0);
 assert.deepEqual(result.counts,{unmarked404:1,"read36-owner":1811,"read36-denied":906});
});

import {inspect,ready,probe as traceProbe} from "../scripts/isolated/route-trace.mjs";
test("route readiness resets on a single missing marker and stops on persistent failure",async()=>{
 let n=0;
 const check=async()=>({n:9,errors:++n===3?[{}]:[]});
 assert.equal((await ready(check)).log.length,6);
 assert.equal((await ready(async()=>({n:9,errors:[{}]}))).ready,false);
 const req=new Request("https://fixture.invalid/sample/1",{method:"POST",headers:{"X-Sample":"key","X-B17-Id":"t0001"}});
 assert.equal(await inspect(traceProbe(req,{key:"key",end:Date.now()+10000}),"t0001"),"ok");
 const error=await inspect(new Response("<html>There is nothing here yet</html>",{status:404,headers:{server:"cloudflare"}}),"t0002");
 assert.equal(error.noRoute,true);
 assert.equal(error.marker,"missing");
 assert.equal(JSON.stringify(error).includes("There is"),false);
});

test("mixed window dispatches only three gated waves and stops on missing markers",async()=>{
 const waves=[];
 let fault=false;
 const send=async url=>{
   if(fault&&url.endsWith("/sample/1"))return new Response(null,{status:404});
   const tag=url.endsWith("ready")?"ready":url.endsWith("start")?"setup":Number(url.at(-1))%3?"owner":"denied";
   return Response.json({written:3,read:3},{headers:{"X-B17-Route":"read36-"+tag}});
 };
 const trade={ready:async()=>true,execute:async n=>waves.push(n)};
 await run("fixture",send,0,trade);
 assert.deepEqual(waves,[1,2,3]);
 await assert.rejects(run("fixture",send,0,{...trade,ready:async()=>false}),/gate/);
 fault=true;
 await assert.rejects(run("fixture",send,0,trade),/instability/);
 assert.equal(waves.length,3);
});
