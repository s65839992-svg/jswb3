// One fixed clone namespace. Never forward the sample header to another origin.
import {orderModule,preflight,runWave} from "./order-window.mjs";
import {inspect} from "./route-trace.mjs";
import {readFileSync} from "node:fs";
export function module40(key,end){
  const code=orderModule(key,end).replaceAll("b17_order38_budget_","b17_order40_budget_")
    .replace("170120+","170140+").replace('"3".repeat(39)','"a".repeat(38)+"6"')
    .replace('"4".repeat(63)','"a".repeat(62)+"6"');
  if(!code.includes("170140+")||code.match(/b17_order40_budget_/g)?.length!==2||
     !code.includes('repeat(38)+"6"')||!code.includes('repeat(62)+"6"'))throw Error("Fixture mismatch");
  return code;
}
export function traced(send,report){
  return async(url,init)=>{
    const path=new URL(url).pathname;
    if(!/^\/sample\/[1-9]$/.test(path)||init.redirect!=="error")throw Error("Invalid probe");
    const response=await send("https://jswb3-staging-b17-order40-20261229.bitmorgan.workers.dev"+path,init);
    if(response.status>=400&&!response.headers.has("X-B17-Route")){
      const info=await inspect(response,init.method+path);
      report({...info,placeholder:info.status===404&&info.html&&info.edge&&info.noRoute&&!!info.ray});
      return new Response(null,{status:response.status});
    }
    return response;
  };
}
if(import.meta.main){
  const key=readFileSync(0,"utf8").trim();
  const send=traced(fetch,e=>console.log(JSON.stringify(e)));
  const gate=await preflight(key,send,500);
  console.log(JSON.stringify(gate));
  if(!gate.ready)throw Error("No writes");
  if(process.argv[2]){
    const result=await runWave(key,send,Number(process.argv[2]));
    console.log(JSON.stringify(result));
    if(result.rows.some(r=>!r.ok))process.exitCode=1;
  }
}
