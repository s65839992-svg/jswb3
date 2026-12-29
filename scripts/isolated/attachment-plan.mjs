// Offline only. The caller supplies a consistent D1 snapshot and a separately
// retained manifest. Never use an incomplete scan as a deletion signal.
import {createHash} from "node:crypto";
const hash=bytes=>createHash("sha256").update(bytes).digest("hex");

export function inventory(rows){
  const objects=new Map();
  for(const row of rows){
    const {batch,slot,part,order_id,case_id,mime,data}=row;
    if(typeof batch!=="string"||!batch||!Number.isInteger(slot)||slot<0||slot>9||
       !Number.isSafeInteger(part)||part<0||part>=10||!Number.isSafeInteger(order_id)||order_id<1||
       !(case_id===null||Number.isSafeInteger(case_id)&&case_id>0)||
       !["image/jpeg","image/png","image/webp"].includes(mime)||
       typeof data!=="string"||!data||data.length>699052)throw Error("Invalid evidence");
    const bytes=Buffer.from(data,"base64");
    if(bytes.length>524288||bytes.toString("base64")!==data)throw Error("Invalid encoding");
    const key=hash(JSON.stringify([batch,slot]));
    const obj=objects.get(key)??{key,order_id,case_id,mime,parts:new Map()};
    if(obj.order_id!==order_id||obj.case_id!==case_id||obj.mime!==mime||obj.parts.has(part))
      throw Error("Conflicting evidence");
    obj.parts.set(part,bytes);
    objects.set(key,obj);
  }
  return [...objects.values()].map(({parts,...meta})=>{
    const digest=createHash("sha256");
    let size=0;
    for(let i=0;i<parts.size;i++){
      const bytes=parts.get(i);
      if(!bytes||i<parts.size-1&&bytes.length!==524288)throw Error("Incomplete evidence");
      digest.update(bytes);
      size+=bytes.length;
    }
    return {...meta,size,sha256:digest.digest("hex")};
  }).sort((a,b)=>a.key.localeCompare(b.key));
}

export function delta(previous,current){
  const old=new Map(previous.map(row=>[row.key,row]));
  if(old.size!==previous.length||new Set(current.map(x=>x.key)).size!==current.length)
    throw Error("Duplicate manifest key");
  const copy=[],metadata=[];
  for(const item of current){
    const prior=old.get(item.key);
    if(!prior||item.sha256!==prior.sha256||item.size!==prior.size)copy.push(item.key);
    else if(item.case_id!==prior.case_id||item.order_id!==prior.order_id||item.mime!==prior.mime)
      metadata.push(item.key);
    old.delete(item.key);
  }
  return {copy,metadata,missing:[...old.keys()]};
}

// Accept a read-only R2 object body or an offline byte array.
// Stop at the expected size and never materialize the whole object.
async function matches(item,object){
  const body=object?.body??object;
  if(body instanceof Uint8Array)return body.length===item.size&&hash(body)===item.sha256;
  if(!body?.[Symbol.asyncIterator])return false;
  const digest=createHash("sha256");
  let size=0;
  for await(const chunk of body){
    if(!(chunk instanceof Uint8Array)||chunk.length>item.size-size)return false;
    digest.update(chunk);
    size+=chunk.length;
  }
  return size===item.size&&digest.digest("hex")===item.sha256;
}

export async function verifyRestore(manifest,rows,read){
  const changes=delta(manifest,inventory(rows));
  if(Object.values(changes).some(list=>list.length))throw Error("Snapshot mismatch");
  for(const item of manifest){
    if(!await matches(item,await read(item.key)))
      throw Error("Object mismatch");
  }
  return manifest.length;
}

// Check restored relationships before reading any object content.
// A staged upload with no dispute must remain unassigned.
export async function verifyJointRestore(manifest,rows,orders,disputes,read){
  const ids=new Set(orders.map(order=>order.id));
  const cases=new Map(),batches=new Set();
  if(ids.size!==orders.length)throw Error("Duplicate order");
  for(const item of disputes){
    if(!Number.isSafeInteger(item.id)||item.id<1||cases.has(item.id)||!ids.has(item.order_id))
      throw Error("Invalid dispute");
    if(item.upload_batch!==null){
      if(typeof item.upload_batch!=="string"||!item.upload_batch||batches.has(item.upload_batch))
        throw Error("Invalid upload batch");
      batches.add(item.upload_batch);
    }
    cases.set(item.id,item);
  }
  const linked=new Set();
  for(const row of rows){
    if(!ids.has(row.order_id))throw Error("Missing evidence order");
    if(row.case_id===null){
      if(batches.has(row.batch))throw Error("Unlinked evidence");
      continue;
    }
    const item=cases.get(row.case_id);
    if(!item||item.order_id!==row.order_id||item.upload_batch!==row.batch)
      throw Error("Evidence owner mismatch");
    linked.add(row.batch);
  }
  if(linked.size!==batches.size)throw Error("Missing dispute evidence");
  return verifyRestore(manifest,rows,read);
}
