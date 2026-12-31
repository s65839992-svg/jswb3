import {statementPage} from "../candidate/s2/activity.js";
import {tour} from "./s2-journey.mjs";
// Render local, non-submitting examples from the same template as the candidate.
import {mkdirSync,writeFileSync} from "node:fs";
import assert from "node:assert/strict";
import {userPage} from "../candidate/s2/user.js";
import {dashboard} from "../candidate/s2/view.js";
import {dailyClose} from "../apps/finance/daily-close.js";
import chain from "../test/fixtures/s2/chain.json" with {type:"json"};
import book from "../test/fixtures/s2/book.json" with {type:"json"};
const folder="dist/s2-preview";
mkdirSync(folder,{recursive:true});
for(const en of [false,true])for(const owner of [false,true]){
  const account=owner?"owner":"review";
  const language=en?"en":"zh";
  const admin={uid:owner?"A00001":"A00002",owner,permissions:owner?[]:["launch.review"]};
  const policy={revision:7,stage:"S2",members:JSON.stringify(Array.from({length:20},(_,i)=>i+1)),stopped:'["payout"]'};
  const altered=structuredClone(book);
  altered.accounts[0].closing="40000001";
  const cases=[altered,book].map((ledger,i)=>({
    id:i+1,day:i?"2026-12-30":"2026-12-31",actor:1,version:i+1,state:i?"pending":"blocked",
    note:"DEMO-00"+(i+1),summary:JSON.stringify({...dailyClose(chain,ledger),evidence:"sample-"+(i+1)})
  }));
  const flight=[{kind:"refund",id:12,state:"checking"}];
  const legacy=[{id:31,state:"pending",handling:"trace"}];
  const requests=[{id:8,applicant:1,action:"configure",stage:"S2",members:policy.members,stopped:policy.stopped,reason:"DEMO-03"}];
  const active=[6,7,8].map(id=>({id,device:"D"+id}));
  const extra={epoch:2,active,signals:[{code:"payout_unknown"},{code:"ledger_gap"}],
    alerts:[{created:1798675200,code:"payout_unknown",active:1}],
    audit:[{created:1798675200,event:"custody",id:2,actor:2,detail:"activate"}],
    tasks:[{kind:"withdrawal",id:11,micros:17500000,votes:1,tag:"demo-task"}],
    rosters:[{id:4,members:JSON.stringify([...active.slice(1),{id:9,device:"D9"}]),reason:"DEMO-04"}]};
  extra.tracking=[{ref:"refund/12",detail:"checking",version:1,status:"investigate",note:"DEMO-05"}];
  extra.notes=[{...extra.tracking[0],actor:1,created:1798675200}];
  extra.inspections=[{created:1798675200,balances:0,missing:1,signals:1,overdue:1,conflicts:0,keepers:3,backlog:2,tickets:3}];
  extra.overview={free:"275000000",held:"20000000",gaps:0,high:1,revoke:1,pending:1,cases:2,
    trend:[12,19,16,28,22,34,27].map((n,i)=>({d:"2026-12-"+(25+i),n})),risks:[{d:"signal",n:2},{d:"refund",n:1}]};
  extra.deskData={period:"2026-11",locked:true,last:{action:"close",version:1},
    history:[{id:1,action:"close",version:1,actor:1,created:1798675200,reason:"DEMO-08"}],
    list:{page:1,kind:"",state:"",items:[{ref:"missing/2/0",detail:"scan_gap",version:1,state:"investigate"},
      {ref:"deposit/8",detail:"clear",version:2,state:"submit"}]}};
  extra.suspensions=[{id:3,target:7,maker:1,role:94,reason:"DEMO-07"}];
  extra.high=[{id:17,applicant:3,amount:250000000,rapid:1,changed:1,large:1,generation:2,cleared:0}];
  extra.access=[{case_id:12,slot:0,actor:1,outcome:"verified",created:1798675200}];
  extra.arbitrate=owner;
  extra.disputes=[{id:12,order_id:31,phase:"review",kind:"refund",cycle:0,reason:en?"Missing delivery item":"交付清单缺项",proof:"DEMO-04",payable_amount:99850000}];
  extra.queue=[{alert:12,code:"payout_unknown",active:1,attempts:2}];
  extra.report={day:"2026-12-31",metrics:{payments:1,received:"99850000",settlements:1,settled:"99850000",sellerCredit:"70000000",contractFee:"30000000",netRevenue:"29850000",buyerRefund:"0",chainRefund:"0",grossWithdrawal:"20000000",withdrawalFee:"2500000",netWithdrawal:"17500000",revenuePlusFees:"32350000"}};
  if(!owner)extra.report.day="2026-12";
  const response=dashboard(admin,policy,[cases,flight,legacy,requests,cases,[1]],en,extra);
  const page=(await response.text()).replace(/<script>[\s\S]*?<\/script>/,"")
    .replace("<meta charset=",`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action 'none'"><meta charset=`)
    .replace(/<form[^>]*>/g,"<fieldset disabled>").replace(/<a href="\?(?:snapshot|lang=[^"]+&amp;kind)[^"]*">[^<]*<\/a>/g,"").replaceAll("</form>","</fieldset>")
    .replace(/href="\?lang=\w+"/,`href="${account}-${en?"zh":"en"}.html"`)
    .replace("<header>",`<header><p><a href="${owner?"review":"owner"}-${language}.html">${en?"Switch role":"切换岗位"}</a>${en?"Read-only sample":"只读示例 · 合成数据"}</p>`);
  assert.doesNotMatch(page,/<form|<script|fetch\(|https?:/);
  writeFileSync(folder+"/"+account+"-"+language+".html",page);
}

for(const en of [false,true]){
  const lang=en?"en":"zh";
  const sample=statementPage({en,id:2,p:1,a:{free:"50000000",held:"0"},entries:{results:[
    {kind:"paid",ts:1798675500,ref:11,delta:"0",held:"-20000000",amount:20000000,fee:2500000,status:"paid"},
    {kind:"reserve",ts:1798675400,ref:11,delta:"-20000000",held:"20000000",status:"paid"},
    {kind:"sale",ts:1798675200,ref:31,delta:"70000000",held:"0"}]},
    refunds:{results:[]},notices:{results:[{kind:"changed",created:1798500000}]}});
  const statement=(await sample.text()).replace("/s2/account?lang="+lang,"user-"+lang+".html");
  assert.doesNotMatch(statement,/fetch\(|<form|<script|https?:/);
  writeFileSync(folder+"/statement-"+lang+".html",statement);
  const html=userPage({preview:true,
    account:{available:125000000,reserved:20000000,fee:2500000,used:20000000,enabled:true},
    listings:[{kind:"buy-app",title:en?"Sample app request":"应用采购示例"}],
    orders:[{id:31,buying:true,state:"pending",original_amount:100000000,payable_amount:99850000,network:"BEP20",fee:30000000}],
    withdrawals:[{id:11,amount:20000000,status:"checking"}]
  },en).replace("</nav>",`</nav><p><a href="statement-${lang}.html">${en?"Separate statement example":"独立账单示例"}</a></p>`+tour(en)).replace('href="?lang='+(en?'zh':'en')+'"','href="user-'+(en?"zh":"en")+'.html"')
    .replace("<meta charset=",`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'none'"><meta charset=`);
  assert.doesNotMatch(html,/fetch\(|<form|https?:/);
  writeFileSync(folder+"/user-"+(en?"en":"zh")+".html",html);
}
