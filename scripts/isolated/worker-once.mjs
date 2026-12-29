// A single fixed staging sample. No generic HTTP passthrough, timers or secrets from the app.
import {readFileSync} from "node:fs";
export const clone="c3a271cc-a35e-4af0-adc8-d595a1e31025";
export const worker="jswb3-staging-b17-once-20261228";
export function onceModule(gate,expires){
  if(!/^[a-f0-9]{64}$/.test(gate)||!Number.isSafeInteger(expires)||expires<=Date.now()||expires>Date.now()+300000)throw Error("Bounds");
  const migration=readFileSync("migrations/0027_launch_policy.sql","utf8");
  const rule=migration.split("CREATE TRIGGER launch_withdraw AFTER INSERT ON withdrawals")[1].split("\nEND;")[0]
    .replaceAll("launch_current","b17v37_launch_current").replaceAll("launch_members","b17_once_members").replaceAll("launch_stops","b17v37_launch_stops");
  const setup=[
    "CREATE VIEW b17_once_members AS SELECT 170023 id",
    "CREATE TRIGGER b17_once_limit AFTER INSERT ON withdrawals WHEN NEW.applicant=170023 "+rule+"\nEND;",
    "INSERT INTO users(id,email,registration_method,created_at) VALUES(170023,'delivered+jswb5-b17once@resend.dev','email',unixepoch())",
    "INSERT INTO staging_credits(user_id,amount,reference) VALUES(170023,10000000,'b17-once')",
    ...[1,2].map(i=>"INSERT INTO withdrawals(applicant,submission,network,token,sender,recipient,amount,status) VALUES(170023,'basis"+i+"','BEP20','fixture','sender','target',497500000,'released')")
  ];
  return 'import app from "./app.js";export default {fetch:(req,env)=>('+handler.toString()+')(req,env,app,'+JSON.stringify({gate,expires,setup})+')};';
}
async function handler(req,{DB},app,c){
  const now=Date.now();
  if(req.method!=="POST"||new URL(req.url).pathname!=="/once"||req.headers.get("X-Drill")!==c.gate||now>=c.expires)
    return new Response(null,{status:404});
  // One conditional update consumes the existing, independently reserved ticket.
  const lock=await DB.prepare("UPDATE b17_worker_ticket SET spent=1 WHERE spent=0 AND reserved=180 AND started BETWEEN unixepoch()-55 AND unixepoch() AND started/86400=unixepoch()/86400 RETURNING spent").first();
  if(!lock)return new Response(null,{status:409});
  const token=crypto.randomUUID().replaceAll("-","")+"A".repeat(11);
  const digest=btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))))).replaceAll("+","-").replaceAll("/","_").slice(0,43);
  const fixture=await DB.batch([...c.setup.map(sql=>DB.prepare(sql)),
    DB.prepare("INSERT INTO sessions VALUES(?,'user',170023,unixepoch()+60)").bind(digest)]);
  const writes=fixture.reduce((n,r)=>n+r.meta.rows_written,0);
  if(!Number.isSafeInteger(writes)||writes>85)throw Error("Budget");
  const env={DB,BEP20_RPC:"https://fixture.invalid",BEP20_TOKEN:"0x"+"1".repeat(40),BEP20_ADDRESS:"0x"+"2".repeat(40),BEP20_START_BLOCK:"1"};
  const origin="https://fixture.invalid";
  const results=await Promise.all([0,1,2,3,4].map(async i=>{
    const write=i<3;
    const path=write?"/api/withdrawals":i===3?"/my/balance":"/api/health";
    const init={headers:{Origin:origin,Cookie:"jswb3_user="+token,"Content-Type":"application/json"}};
    if(write)Object.assign(init,{method:"POST",body:JSON.stringify({network:"BEP20",recipient:"0x"+"3".repeat(40),amount:"5",submission:String(i).padStart(22,"0")})});
    const res=await app.fetch(new Request(origin+path,init),env);
    const body=await res.text();
    return [res.status,write?JSON.parse(body).error??"accepted":body.length>100];
  }));
  const totals=await DB.prepare("SELECT sum(amount) daily,sum(CASE WHEN status='pending' THEN amount ELSE 0 END) held FROM withdrawals WHERE applicant=170023").first();
  return Response.json({results,totals,writes});
}
