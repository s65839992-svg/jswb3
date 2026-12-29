// Supply a frozen D1 snapshot. The manifest must be retained outside both restore targets.
import {createHash} from "node:crypto";
import {delta,inventory,verifyJointRestore} from "./attachment-plan.mjs";
const keyFor=row=>createHash("sha256").update(JSON.stringify([row.batch,row.slot])).digest("hex");
const meta=item=>({order:String(item.order_id),dispute:String(item.case_id),digest:item.sha256});
const objectKey=item=>"staging-v1/"+item.key+"/"+item.sha256+"/"+item.order_id+"/"+item.case_id+"/"+item.mime.slice(6);
export async function verifySnapshot(manifest,snapshot,bucket){
  const index=new Map(manifest.map(item=>[item.key,item]));
  return verifyJointRestore(manifest,snapshot.rows,snapshot.orders,snapshot.disputes,async key=>{
    const item=index.get(key);
    const object=await bucket.get(objectKey(item));
    if(!object||object.size!==item.size||object.httpMetadata?.contentType!==item.mime||
        Object.entries(meta(item)).some(([k,v])=>object.customMetadata?.[k]!==v)){
      await object?.body?.cancel();
      throw Error("Backup metadata mismatch");
    }
    return object;
  });
}
export async function incremental(previous,snapshot,bucket){
  const manifest=inventory(snapshot.rows),changes=delta(previous,manifest);
  if(changes.missing.length)throw Error("Incomplete snapshot, prior objects retained");
  const groups=new Map();
  for(const row of snapshot.rows){
    const key=keyFor(row);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(row);
  }
  const bytes=key=>Buffer.concat(groups.get(key).sort((a,b)=>a.part-b.part).map(row=>Buffer.from(row.data,"base64")));
  await verifyJointRestore(manifest,snapshot.rows,snapshot.orders,snapshot.disputes,async key=>bytes(key));
  const changed=new Set([...changes.copy,...changes.metadata]);
  for(const item of manifest){
    if(!changed.has(item.key))continue;
    await bucket.put(objectKey(item),bytes(item.key),{
      onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:item.mime},customMetadata:meta(item)
    });
  }
  await verifySnapshot(manifest,snapshot,bucket);
  return {manifest,changed:changed.size};
}

// Restore missing objects only. A corrupt destination requires separate quarantine.
// Check the entire donor generation before the first write and re-read the target.
export async function restoreMissing(retained,snapshot,donor,target){
  const manifest=structuredClone(retained);
  const checkManifest=()=>{
    if(JSON.stringify(manifest)!==JSON.stringify(retained))throw Error("Restore manifest changed");
  };
  if(donor===target)throw Error("Independent donor required");
  await verifySnapshot(manifest,snapshot,donor);
  const present=new Set();
  for(const item of manifest)if(await target.head(objectKey(item)))present.add(item.key);
  // Quarantine a corrupt existing object before backfilling any missing sibling.
  // This preflight covers only the existing subset. Both complete generations
  // must still satisfy every dispute's attachment references.
  const rows=snapshot.rows.filter(row=>present.has(keyFor(row)));
  const cases=new Set(rows.map(row=>row.case_id));
  const disputes=snapshot.disputes.filter(item=>cases.has(item.id));
  await verifySnapshot(manifest.filter(item=>present.has(item.key)),
    {...snapshot,rows,disputes},target);
  checkManifest();
  let restored=0;
  for(const [position,item] of manifest.entries()){
    const key=objectKey(item);
    if(present.has(item.key))continue;
    const source=await donor.get(key);
    if(!source||source.size!==item.size||source.httpMetadata?.contentType!==item.mime||
      Object.entries(meta(item)).some(([k,v])=>source.customMetadata?.[k]!==v)){
      await source?.body?.cancel();
      throw Error("Donor changed");
    }
    const bytes=new Uint8Array(await source.arrayBuffer());
    if(bytes.length!==item.size||createHash("sha256").update(bytes).digest("hex")!==item.sha256)
      throw Error("Donor changed");
    if(retained.length!==manifest.length||JSON.stringify(retained[position])!==JSON.stringify(item))
      throw Error("Restore manifest changed");
    const saved=await target.put(key,bytes,{onlyIf:{etagDoesNotMatch:"*"},
      httpMetadata:{contentType:item.mime},customMetadata:meta(item)});
    if(saved)restored++;
  }
  await verifySnapshot(manifest,snapshot,target);
  checkManifest();
  return restored;
}

// Pin the returned digest separately from both images. Index contains no payloads.
export function evidenceIndex(rows){
  const manifest=inventory(rows);
  const chunks=rows.map(({batch,slot,part,created})=>{
    if(!Number.isSafeInteger(created)||created<0)throw Error("Invalid evidence timestamp");
    return {batch,slot,part,created};
  });
  chunks.sort((a,b)=>a.batch===b.batch?a.slot-b.slot||a.part-b.part:a.batch<b.batch?-1:1);
  const index={manifest,chunks};
  return {index,pin:indexDigest(index)};
}
const indexDigest=index=>createHash("sha256").update(JSON.stringify(["staging-evidence-v1",index])).digest("hex");

// Offline reconstruction only. Validate all associations and hashes before returning rows.
export async function reconstructEvidence(index,pin,orders,disputes,bucket){
  if(indexDigest(index)!==pin)throw Error("Untrusted evidence index");
  const {manifest,chunks}=structuredClone(index);
  const groups=new Map(),rows=[];
  for(const chunk of chunks){
    const key=keyFor(chunk);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(chunk);
  }
  for(const item of manifest){
    const parts=groups.get(item.key);
    if(!parts||parts.length!==Math.ceil(item.size/524288))throw Error("Incomplete evidence index");
    const source=await bucket.get(objectKey(item));
    if(!source||source.size!==item.size||source.httpMetadata?.contentType!==item.mime||
       Object.entries(meta(item)).some(([k,v])=>source.customMetadata?.[k]!==v)){
      await source?.body?.cancel();
      throw Error("Backup metadata mismatch");
    }
    const bytes=Buffer.from(await source.arrayBuffer());
    if(bytes.length!==item.size||createHash("sha256").update(bytes).digest("hex")!==item.sha256)
      throw Error("Object mismatch");
    const {order_id,case_id,mime}=item;
    for(const part of parts){
      const offset=part.part*524288;
      rows.push({...part,order_id,case_id,mime,data:bytes.subarray(offset,offset+524288).toString("base64")});
    }
    groups.delete(item.key);
  }
  if(groups.size)throw Error("Unmatched evidence index");
  await verifySnapshot(manifest,{rows,orders,disputes},bucket);
  if(indexDigest(index)!==pin||evidenceIndex(rows).pin!==pin)throw Error("Changed evidence index");
  return rows;
}

// Only for an isolated, pre-created recovery table, never a live evidence table.
// Verify the entire donor and any interrupted prefix before inserting missing chunks.
export async function resumeEvidence(db,index,pin,orders,disputes,donor){
  const fields=["batch","slot","part","order_id","created","case_id","mime","data"];
  const scan=async()=>(await db.prepare("SELECT "+fields.join(",")+" FROM recovered_evidence").all()).results;
  const expected=await reconstructEvidence(index,pin,orders,disputes,donor);
  const identity=r=>JSON.stringify([r.batch,r.slot,r.part]);
  const pending=new Map(expected.map(r=>[identity(r),r]));
  for(const actual of await scan()){
    const key=identity(actual),row=pending.get(key);
    if(!row||fields.some(f=>actual[f]!==row[f]))throw Error("Recovery target mismatch");
    pending.delete(key);
  }
  if(indexDigest(index)!==pin)throw Error("Changed evidence index");
  for(const row of pending.values()){
    await db.prepare("INSERT INTO recovered_evidence("+fields.join(",")+") VALUES(?,?,?,?,?,?,?,?)")
      .bind(...fields.map(f=>row[f])).run();
  }
  const rows=await scan();
  if(evidenceIndex(rows).pin!==pin)throw Error("Recovered chunks mismatch");
  await verifySnapshot(index.manifest,{rows,orders,disputes},donor);
  if(indexDigest(index)!==pin)throw Error("Changed evidence index");
  // The target may have changed while the remote objects were read.
  if(evidenceIndex(await scan()).pin!==pin)throw Error("Recovery target changed during verification");
  return pending.size;
}
