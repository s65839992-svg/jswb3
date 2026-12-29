import test from "node:test";
import assert from "node:assert/strict";
import {inventory,delta,verifyRestore} from "../scripts/isolated/attachment-plan.mjs";

test("offline evidence comparison checks order, chunk continuity and independent bytes",async()=>{
  const head=Buffer.alloc(524288,5),tail=Buffer.from("fixture");
  const row={batch:"demo",slot:1,part:0,order_id:2,case_id:null,mime:"image/png",data:head.toString("base64")};
  const last={...row,part:1,data:tail.toString("base64")};
  const rows=[last,row],manifest=inventory(rows);
  const read=async()=>Buffer.concat([head,tail]);
  assert.equal(await verifyRestore(manifest,rows,read),1);
  assert.throws(()=>inventory([last]));
  assert.throws(()=>inventory([row,row]));
  assert.throws(()=>inventory([row,{...last,order_id:3}]));
  assert.throws(()=>inventory([{...row,data:"bad"}]));
  assert.deepEqual(delta(manifest,inventory(rows.map(x=>({...x,case_id:1})))),
    {copy:[],metadata:[manifest[0].key],missing:[]});
  assert.equal(delta(manifest,[]).missing.length,1);
  assert.equal(delta([],manifest).copy.length,1);
  await assert.rejects(verifyRestore(manifest,[row],read),/Snapshot/);
  await assert.rejects(verifyRestore(manifest,rows,async()=>null),/Object/);
  await assert.rejects(verifyRestore(manifest,rows,async()=>Buffer.alloc(head.length+tail.length)),/Object/);
});

test("object streams reject missing, extra or altered bytes and inconsistent metadata",async()=>{
  const row={batch:"demo",slot:0,part:0,order_id:5,case_id:2,mime:"image/png",data:"YWJj"};
  const manifest=inventory([row]);
  const verify=(...parts)=>verifyRestore(manifest,[row],async()=>({
    body:(async function*(){for(const p of parts)yield Buffer.from(p);})()
  }));
  assert.equal(await verify("a","bc"),1);
  for(const parts of [["ab"],["abc","d"],["a","cd"],[]])
    await assert.rejects(verify(...parts),/Object mismatch/);
  await assert.rejects(verifyRestore(manifest,[{...row,case_id:3}],assert.fail),/Snapshot mismatch/);
  assert.throws(()=>inventory([{...row,part:10}]),/Invalid evidence/);
});

test("joint restore validates order, dispute and batch before any object read",async()=>{
  const {verifyJointRestore}=await import("../scripts/isolated/attachment-plan.mjs");
  const record={order_id:3,batch:"sample",slot:0,part:0,case_id:7,mime:"image/webp",data:"YQ=="};
  const dispute={order_id:3,id:7,upload_batch:"sample"};
  const orders=[{id:3},{id:4}];
  const check=(row,cases,read=assert.fail)=>verifyJointRestore(inventory([row]),[row],orders,cases,read);
  const read=async()=>Buffer.from("a");
  assert.equal(await check(record,[dispute],read),1);
  await assert.rejects(verifyJointRestore([],[],orders,[dispute],assert.fail),/Missing dispute evidence/);
  assert.equal(await verifyJointRestore([],[],orders,[{...dispute,upload_batch:null}],assert.fail),0);
  assert.equal(await check({...record,case_id:null},[],read),1);
  for(const patch of [{id:8},{upload_batch:"other"},{order_id:4}])
    await assert.rejects(check(record,[{...dispute,...patch}]),/owner mismatch/);
  await assert.rejects(check({...record,order_id:5},[dispute]),/Missing evidence order/);
  await assert.rejects(check({...record,case_id:null},[dispute]),/Unlinked evidence/);
  await assert.rejects(check(record,[dispute,{...dispute,id:8}]),/Invalid upload batch/);
});

test("a retained checkpoint detects mismatched ledger and evidence generations",async()=>{
  const {checkpoint,verifyCheckpoint}=await import("../scripts/isolated/recovery-checkpoint.mjs");
  const event={network:"BEP20",tx:"demo",event_index:0,token:"fixture",address:"demo",
    block_height:90,block_time:1,amount:"5000000",order_id:1,status:"credited",decimals:6,final_micros:5000000};
  const cursor={network:"BEP20",token:"fixture",address:"demo",height:100,covered_at:2};
  const action={id:1,token:"fixture",destination:"demo",height:90,network:"BEP20",tx:"demo",event_index:1,micros:5000000,kind:"credit",
    beneficiary:2,applicant:1,state:"pending",approver:null,handler:null,refund_tx:null,posted:null};
  const snapshot={
    staging_credits:[],chain_events:[event,{...event,event_index:1,status:"duplicate",order_id:null}],
    scan_progress:[cursor],deposit_actions:[action],
    orders:[1,2].map(id=>({id,buyer:3-id,seller:id,state:"paid",payable_amount:5000000})),
    settlements:[1,2].map(id=>({order_id:id,beneficiary:id,credit:4500000,revenue:500000,reason:"confirmed"})),
    withdrawals:[{id:1,applicant:1,submission:"fixture",network:"BEP20",tx:null,amount:3000000,fee:2500000,status:"pending"}],
    withdrawal_events:[{id:1,withdrawal:1,status:"pending",actor:null,tx:null}],
    funds:[1,2].map(id=>({id,available:id===1?1500000:4500000,reserved:id===1?3000000:0,withdrawn:0,fees:0})),
    disputes:[{id:3,order_id:2,upload_batch:"sample"}],
    evidence:[{batch:"sample",created:1,slot:0,part:0,order_id:2,case_id:3,mime:"image/png",data:"YQ=="}]
  };
  const {anchor}=await import("../scripts/isolated/recovery-anchor.mjs");
  const {mkdtempSync,rmSync}=await import("node:fs");
  const {tmpdir}=await import("node:os");
  const dir=mkdtempSync(tmpdir()+"/recovery-anchor-"),file=dir+"/authority.sqlite";
  const data={...snapshot,launch_history:[{revision:0,actor:null,changed:1,reason:"sample",stage:"sandbox",
    members:"[]",trc:0,stopped:"[]"}],launch_requests:[],launch_decisions:[],launch_usage:[]};
  const read=async()=>Buffer.from("a");
  const constraints={now:200,maxAge:50,minimumRevision:2};
  assert.throws(()=>anchor(file));
  const first=anchor(file,"initialize");
  const old=await first.record(data,read,1,160);
  first.close();
  const writer=anchor(file,"append");
  await assert.rejects(writer.record(data,read,1,161),/conflict/);
  await assert.rejects(writer.record(data,async()=>null,2,170));
  const latest=await writer.record(data,read,2,180);
  const reader=anchor(file);
  try{
    assert.equal(await reader.verify(latest,data,read,constraints),1);
    const {DatabaseSync}=await import("node:sqlite");
    const drift=new DatabaseSync(file);
    try{
      drift.exec("UPDATE pinned SET at=199 WHERE revision=2");
      await assert.rejects(reader.verify(latest,data,assert.fail,{...constraints,now:240}),/Untrusted/);
      drift.exec("UPDATE pinned SET at=180 WHERE revision=2");
      await assert.rejects(reader.verify(latest,data,async()=>{
        drift.exec("UPDATE pinned SET revision=9 WHERE revision=2");
        return read();
      },constraints),/changed/);
      drift.exec("UPDATE pinned SET revision=2 WHERE revision=9");
    }finally{drift.close();}
    const changed=structuredClone(data);
    const alter=async()=>{changed.launch_history[0].trc=1;return read();};
    await assert.rejects(reader.verify(latest,changed,alter,constraints),/changed/);
    changed.launch_history[0].trc=0;
    await assert.rejects(writer.record(changed,alter,3,190),/changed/);
    const replaced=structuredClone(latest);
    await assert.rejects(reader.verify(replaced,data,async()=>{
      replaced.binding="0".repeat(64);return read();
    },constraints),/changed/);
    for(const [record,rows,options] of [[old,data,constraints],[latest,data,{...constraints,now:231}],
      [latest,data,{...constraints,minimumRevision:3}],[latest,{...data,launch_history:[]},constraints],
      [latest,{...data,launch_usage:[{day:1,order_id:2,buyer:1,seller:2,amount:1}]},constraints]])
      await assert.rejects(reader.verify(record,rows,assert.fail,options),/restore point|policy/);
    await assert.rejects(reader.verify(latest,data,async()=>{await writer.record(data,read,3,190);return read();},constraints),/changed/);
    const {saveCombined,checkCombined}=await import("../scripts/isolated/combined-recovery.mjs");
    const {receiptLedger}=await import("../scripts/isolated/receipt-ledger.mjs");
    const {generateKeyPairSync,sign}=await import("node:crypto");
    const [holder,...agents]=Array.from({length:4},()=>generateKeyPairSync("ed25519"));
    const policies=[{revision:1,custody:holder.publicKey,pins:agents.map(k=>k.publicKey)}];
    const ledger=dir+"/receipts.sqlite",db=receiptLedger(ledger,policies[0],"initialize");
    const journal=[];
    let sequence=0;
    function add(){
      const id="fixture-"+(++sequence),amount=100;
      const body=role=>JSON.stringify(["jswb3-isolated-"+role+"-v1",sequence,id,amount]);
      const seal=(k,role)=>sign(null,Buffer.from(body(role)),k.privateKey).toString("base64");
      journal.push({id,amount,sequence,revision:1});
      db.consume({id,amount},{id,amount,sequence,proof:seal(holder,"hold")},
        agents.slice(0,2).map(k=>({receipt:body("receipt"),signature:seal(k,"receipt")})));
    }
    try{
      add();
      const combined=await saveCombined(writer,ledger,data,read,4,191,policies,journal);
      assert.deepEqual(await checkCombined(reader,combined,ledger,data,read,constraints,policies,journal),{receipts:1,attachments:1});
      await assert.rejects(checkCombined(reader,{...combined,receipts:{...combined.receipts,total:200}},ledger,data,read,constraints,policies,journal),/Unbound/);
      await assert.rejects(checkCombined(reader,combined,ledger,data,read,constraints),/history/);
      await assert.rejects(checkCombined(reader,combined,ledger,data,read,constraints,policies),/independent journal/);
      await assert.rejects(checkCombined(reader,combined,ledger,data,read,constraints,policies,[]),/journal mismatch/);
      const swapped=structuredClone(combined);
      await assert.rejects(checkCombined(reader,swapped,ledger,data,async()=>{
        swapped.receipts.total++;return read();
      },constraints,policies,journal),/manifest changed/);
      const moved=structuredClone(combined);
      await assert.rejects(checkCombined(reader,moved,ledger,data,async()=>{
        moved.checkpoint.revision++;return read();
      },constraints,policies,journal),/manifest changed/);
      const mutate=async()=>{add();return read();};
      await assert.rejects(checkCombined(reader,combined,ledger,data,mutate,constraints,policies,journal),/mismatch/);
      await assert.rejects(saveCombined(writer,ledger,data,mutate,5,192,policies,journal),/mismatch/);
      assert.equal((await saveCombined(writer,ledger,data,read,5,193,policies,journal)).checkpoint.revision,5);
    }finally{db.close();}
  }finally{reader.close();writer.close();rmSync(dir,{recursive:true,force:true});}
  const saved=checkpoint(snapshot);
  const changedTime={...snapshot,evidence:snapshot.evidence.map(row=>({...row,created:2}))};
  await assert.rejects(verifyCheckpoint(saved,changedTime,assert.fail),/Evidence checkpoint/);
  const movingPin=structuredClone(saved);
  await assert.rejects(verifyCheckpoint(movingPin,snapshot,async()=>{
    movingPin.attachments[0].size++;
    return Buffer.from("a");
  }),/changed during/);
  const moving=structuredClone(snapshot);
  await assert.rejects(verifyCheckpoint(saved,moving,async()=>{
    moving.evidence[0].created++;
    return Buffer.from("a");
  }),/changed during/);
  await assert.rejects(verifyCheckpoint({...saved,version:1},snapshot,assert.fail),/checkpoint/);
  await assert.rejects(verifyCheckpoint(saved,{...snapshot,withdrawal_events:[]},assert.fail),/payout audit/);
  const reordered={...snapshot,chain_events:snapshot.chain_events.slice().reverse(),orders:snapshot.orders.slice().reverse()};
  assert.equal(await verifyCheckpoint(saved,reordered,async()=>Buffer.from("a")),1);
  for(const changed of [
    {settlements:snapshot.settlements.map(r=>({...r,beneficiary:3-r.beneficiary}))},
    {funds:snapshot.funds.map(r=>({...r,available:r.available+(r.id===1?1:-1)}))},
    {chain_events:[event,event]},{scan_progress:[cursor,cursor]},
    {scan_progress:[{...cursor,height:101}]},{deposit_actions:[{...action,beneficiary:1}]},
    {chain_events:[{...event,decimals:null},snapshot.chain_events[1]]},
    {withdrawals:[]},{disputes:[]},{evidence:[]},
    {orders:[snapshot.orders[0],snapshot.orders[0]]},{funds:undefined}
  ])await assert.rejects(verifyCheckpoint(saved,{...snapshot,...changed},assert.fail),/checkpoint|snapshot|fixture balances/i);
});

test("restored balances recompute all seven withdrawal states without charging fees twice",async()=>{
  const {verifyFunds}=await import("../scripts/isolated/funds-check.mjs");
  const data={
    funds:[{id:1,available:3000000,reserved:15000000,withdrawn:3000000,fees:2500000}],
    settlements:[{beneficiary:1,credit:18000000}],staging_credits:[{user_id:1,amount:1000000,reference:"sample"}],
    deposit_actions:[{state:"credited",kind:"credit",beneficiary:1,micros:2000000},
      {state:"refunded",kind:"refund",micros:9000000}],
    withdrawals:["pending","approved","processing","broadcast","checking","paid","released"]
      .map(status=>({applicant:1,submission:status,status,amount:3000000,fee:2500000}))
  };
  assert.equal(verifyFunds(data),1);
  // A replay under another row ID can leave the arithmetic perfectly balanced.
  for(const submission of ["","approved","approved "]){
    const withdrawals=data.withdrawals.map((row,i)=>i?row:{...row,submission});
    assert.throws(()=>verifyFunds({...data,withdrawals}),/balances/);
  }
  for(const field of ["available","reserved","withdrawn","fees"])
    assert.throws(()=>verifyFunds({...data,funds:[{...data.funds[0],[field]:data.funds[0][field]+1}]}));
  assert.throws(()=>verifyFunds({...data,staging_credits:[]}));
  const other={id:2,available:1000000,reserved:0,withdrawn:0,fees:0};
  const duplicate={...data,funds:[...data.funds,other],staging_credits:[
    ...data.staging_credits,{user_id:2,amount:1000000,reference:"sample"}]};
  assert.throws(()=>verifyFunds(duplicate),/balances/);
  duplicate.staging_credits[1].reference="sample ";
  assert.throws(()=>verifyFunds(duplicate),/balances/);
  duplicate.staging_credits[1].reference="independent";
  assert.equal(verifyFunds(duplicate),2);
  assert.throws(()=>verifyFunds({...data,withdrawals:[{...data.withdrawals[0],status:"unknown"},...data.withdrawals.slice(1)]}));
  assert.throws(()=>verifyFunds({...data,settlements:[{beneficiary:2,credit:18000000}]}));
});

test("payout audit rejects reused transfers, missing events and reviewer overlap per attempt",async()=>{
  const {verifyPayoutAudit}=await import("../scripts/isolated/funds-check.mjs");
  const row={id:1,network:"BEP20",tx:"sample-a",status:"paid"};
  const refund={applicant:1,approver:2,handler:3,kind:"refund",state:"refunded",network:"BEP20",refund_tx:"sample-b"};
  const events=["approved","processing","approved","processing","paid"].map((status,i)=>({
    id:i+1,withdrawal:1,status,actor:[1,2,2,1,null][i],tx:status==="paid"?row.tx:null
  }));
  const check=(patch={})=>verifyPayoutAudit({withdrawals:[row],withdrawal_events:events,deposit_actions:[refund],...patch});
  assert.equal(check({withdrawal_events:events.slice().reverse()}),1);
  assert.throws(()=>check({withdrawal_events:[...events,{...events[0],id:6}]}),/payout audit/);
  for(const state of ["processing","broadcast","checking"]){
    for(const field of ["handler","approver"]){
      assert.throws(()=>check({deposit_actions:[{...refund,state,[field]:null}]}),/payout audit/);
    }
  }
  assert.equal(check({deposit_actions:[{...refund,state:"checking",refund_tx:null}]}),1);
  assert.throws(()=>check({deposit_actions:[{...refund,state:"broadcast",refund_tx:null}]}),/payout audit/);
  for(const patch of [{state:"pending",handler:null,refund_tx:null},
    {state:"approved",refund_tx:null},{state:"approved",handler:null},
    {state:"rejected",approver:null,handler:null,refund_tx:null}]){
    assert.throws(()=>check({deposit_actions:[{...refund,...patch}]}),/payout audit/);
  }
  const inbound={network:row.network,tx:row.tx.toUpperCase(),order_id:17};
  assert.throws(()=>check({chain_events:[inbound]}),/payout audit/);
  assert.equal(check({chain_events:[{...inbound,network:"TRC20"}]}),1);
  assert.throws(()=>check({deposit_actions:[{...refund,tx:inbound.tx}]}),/payout audit/);
  const held={...row,status:"checking"};
  const pending={id:5,withdrawal:1,status:"checking",actor:null,tx:row.tx};
  const heldCheck=last=>check({withdrawals:[held],withdrawal_events:[...events.slice(0,4),last]});
  assert.equal(heldCheck(pending),0);
  const broadcast={...pending,status:"broadcast",actor:1};
  const registered=event=>check({withdrawals:[{...held,status:"broadcast",tx:event.tx}],
    withdrawal_events:[...events.slice(0,4),event]});
  assert.equal(registered(broadcast),0);
  for(const patch of [{actor:2},{actor:null},{tx:null}])
    assert.throws(()=>registered({...broadcast,...patch}),/payout audit/);
  for(const status of ["broadcast","checking"]){
    assert.throws(()=>check({withdrawals:[{...held,status}],
      withdrawal_events:[events[0],{...pending,status}]}),/payout audit/);
  }
  for(const state of ["checking","broadcast"]){
    const overlap={...refund,state,refund_tx:held.tx.toUpperCase()};
    assert.throws(()=>check({withdrawals:[held],withdrawal_events:[...events.slice(0,4),pending],
      deposit_actions:[overlap]}),/payout audit/);
    assert.equal(check({withdrawals:[held],withdrawal_events:[...events.slice(0,4),pending],
      deposit_actions:[{...overlap,network:"TRC20"}]}),0);
  }
  assert.throws(()=>heldCheck({...pending,tx:"different"}),/payout audit/);
  assert.throws(()=>heldCheck({...pending,status:"released"}),/payout audit/);
  for(const patch of [{handler:1},{handler:2},{approver:1},{refund_tx:"SAMPLE-A"}])
    assert.throws(()=>check({deposit_actions:[{...refund,...patch}]}),/payout audit/);
  for(const invalid of [[events[4]],events.filter(e=>e.id!==4),events.slice(0,-1),[...events,{...events[4],id:6}],
    events.map(e=>e.id===4?{...e,actor:2}:e),events.filter(e=>e.id!==3),
    events.map(e=>e.id===5?{...e,tx:"other"}:e),events.map(e=>e.id===5?{...e,withdrawal:2}:e)])
    assert.throws(()=>check({withdrawal_events:invalid}),/payout audit/);
});

test("deposit disposition matches one original event at native precision",async()=>{
  const {verifyDepositSources}=await import("../scripts/isolated/funds-check.mjs");
  const event={token:"fixture",address:"demo",block_height:90,order_id:null,network:"BEP20",tx:"fixture",event_index:1,status:"duplicate",
    amount:"3200001000000000000",decimals:18,final_micros:3200001};
  const credit={token:"fixture",destination:"demo",height:90,network:"BEP20",tx:"fixture",event_index:1,state:"credited",kind:"credit",
    beneficiary:3,micros:3200001};
  const check=(patch,actions=[credit])=>verifyDepositSources({chain_events:[{...event,...patch}],deposit_actions:actions});
  assert.equal(check({},[{...credit,state:"rejected"},credit]),1);
  for(const patch of [{token:"other"},{address:"other"},{block_height:91},{order_id:9},{decimals:null},{amount:"3200001000000000001"},{status:"credited"},
    {event_index:2},{final_micros:3200002},{network:"TRC20"}])
    assert.throws(()=>check(patch),/deposit source/);
  assert.equal(check({tx:"FIXTURE"}),1);
  assert.throws(()=>verifyDepositSources({chain_events:[event,{...event,tx:"FIXTURE"}],
    deposit_actions:[credit,{...credit,tx:"FIXTURE"}]}),/deposit source/);
  for(const patch of [{tx:" "},{network:"unknown"},{event_index:null},{event_index:-1}])
    assert.throws(()=>check(patch,[{...credit,...patch}]),/deposit source/);
  assert.throws(()=>check({},[credit,credit]),/deposit source/);
  assert.throws(()=>check({},[{...credit,kind:"refund"}]),/deposit source/);
});

test("settlement verification separates refunds from releases and includes platform discounts",async()=>{
  const {verifySettlements}=await import("../scripts/isolated/funds-check.mjs");
  const order={id:1,buyer:10,seller:20,state:"paid",payable_amount:100};
  const sale={order_id:1,beneficiary:20,credit:105,revenue:-5,reason:"confirmed"};
  const refund={...sale,beneficiary:10,credit:100,revenue:0,reason:"refund"};
  const verify=(rows,source=order)=>verifySettlements({orders:[source],settlements:rows});
  for(const row of [sale,refund,{...sale,reason:"timeout"}])assert.equal(verify([row]),1);
  for(const rows of [[sale,refund],[{...refund,credit:99,revenue:1}],[{...sale,beneficiary:10}],
    [{...sale,credit:104}],[{...refund,beneficiary:20}]])
    assert.throws(()=>verify(rows),/settlement/);
  assert.throws(()=>verify([sale],{...order,state:"pending"}),/settlement/);
});
