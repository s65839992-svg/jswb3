import {readFileSync} from "node:fs";
import {run} from "./order-read34.mjs";
import {preflight,runWave} from "./order-window.mjs";

export const router=`import reads from "./reads.js";import orders from "./orders.js";
export default {fetch:(req,env)=>(new URL(req.url).pathname.startsWith("/read/")?reads:orders).fetch(req,env)};`;
if(import.meta.main){
  const key=readFileSync(0,"utf8").trim();
  const result=await run(key,fetch,1000,{resume:process.argv.includes("--resume"),ready:async()=>(await preflight(key)).ready,execute:async wave=>{
    const result=await runWave(key,fetch,wave);
    console.log(JSON.stringify({wave,...result}));
    if(result.rows.some(r=>!r.ok))throw Error("Verify tickets before proceeding");
  }});
  console.log(JSON.stringify(result));
}
