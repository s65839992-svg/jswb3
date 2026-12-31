import {Buffer} from "node:buffer";
import {digest} from "../../apps/worker/auth/crypto.js";
import {json,requireCondition as ensure} from "../../apps/worker/auth/http.js";

export async function importStatement(body,write,owner){
  const {batch,source,entries,checksum}=body;
  ensure(source==="fixture-BEP20-97"&&typeof batch==="string"&&/^SIM-[A-Z0-9-]{4,36}$/.test(batch)
    &&Array.isArray(entries)&&entries.length>0&&entries.length<=100,400,"source");
  const seen=new Set();
  const rows=entries.map(row=>{
    ensure(row&&Object.keys(row).sort().join()==="kind,micros,target,tx"
      &&["deposit","payout","returned","withdrawal","refund"].includes(row.kind)
      &&Number.isSafeInteger(row.target)&&row.target>0&&Number.isSafeInteger(row.micros)&&row.micros>=0
      &&typeof row.tx==="string"&&/^0x[a-f0-9]{64}$/.test(row.tx),400,"entry");
    const key=row.kind+"/"+row.target;
    ensure(!seen.has(key),400,"duplicate");
    seen.add(key);
    return {kind:row.kind,target:row.target,tx:row.tx,micros:row.micros};
  });
  const payload=JSON.stringify({source,batch,entries:rows});
  ensure(await digest(payload)===checksum,409,"checksum");
  return write(`WITH incoming AS (SELECT json_extract(value,'$.kind') kind,json_extract(value,'$.target') target,
      json_extract(value,'$.tx') tx,json_extract(value,'$.micros') micros FROM json_each(?3,'$.entries')),
    compared AS (SELECT coalesce(q.kind,i.kind) kind,coalesce(q.target,i.target) target,q.snapshot,
      i.micros-q.micros difference,CASE WHEN q.target IS NULL THEN 'external_only' WHEN i.target IS NULL THEN 'local_only'
      WHEN q.tx IS NOT i.tx THEN 'hash_conflict' WHEN q.micros IS NOT i.micros THEN 'amount' ELSE 'match' END result
      FROM s2_exception_queue q FULL OUTER JOIN incoming i USING(kind,target))
    INSERT INTO s2_imports(batch,source,checksum,payload,comparison,actor)
    SELECT ?4,?5,?6,?3,(SELECT json_group_array(json_object('kind',kind,'target',target,'snapshot',snapshot,
      'difference',difference,'result',result)) FROM compared),?2 WHERE ${owner}
      AND (SELECT count(*) FROM compared)<=500 RETURNING id,comparison`,payload,batch,source,checksum);
}

async function verifyFiles(db,rows){
  for(const row of rows){
    if(row.slot===null){
      ensure(!(await db.prepare("SELECT 1 FROM disputes WHERE id=? AND upload_batch IS NOT NULL").bind(row.id).first()),409,"missing_seal");
      continue;
    }
    const {results}=await db.prepare("SELECT part,data FROM evidence WHERE case_id=? AND slot=? ORDER BY part")
      .bind(row.id,row.slot).all();
    ensure(results.length&&results.every((r,i)=>r.part===i),409,"missing_file");
    const bytes=Buffer.concat(results.map(r=>Buffer.from(r.data,"base64")));
    ensure(bytes.length===row.bytes&&Buffer.from(await crypto.subtle.digest("SHA-256",bytes)).toString("hex")===row.hash,409,"file_changed");
  }
}
export async function sealReport(db,name,query,write,owner){
  ensure(query,400,"report");
  const {results}=await db.prepare("SELECT * FROM "+query+" LIMIT 501").all();
  ensure(results.length<=500,413,"archive_limit");
  if(name==="warranty")await verifyFiles(db,results);
  const payload=JSON.stringify({report:name,rows:results});
  ensure(Buffer.byteLength(payload)<=90000,413,"archive_limit");
  return write(`INSERT INTO s2_archives(report,payload,checksum,actor)
    SELECT ?3,?4,?5,?2 WHERE ${owner} RETURNING id,checksum`,name,payload,await digest(payload));
}
export async function readArchive(db,url,page){
  const id=Number(url.searchParams.get("archive"));
  ensure(Number.isSafeInteger(id)&&id>0,400,"archive");
  const row=await db.prepare("SELECT * FROM s2_archives WHERE id=?").bind(id).first();
  ensure(row,404,"archive");
  ensure(await digest(row.payload)===row.checksum,409,"archive_changed");
  const {report,rows}=JSON.parse(row.payload);
  ensure(report===row.report&&report===url.searchParams.get("export"),409,"report");
  const pages=Math.max(1,Math.ceil(rows.length/100));
  ensure(page<=pages,400,"page");
  const slice=rows.slice((page-1)*100,page*100);
  if(report==="warranty")await verifyFiles(db,slice);
  return json({manifest:{id,report,created:row.created,count:rows.length,pages,checksum:row.checksum},
    page,more:page<pages,rows:slice,pageDigest:await digest(JSON.stringify(slice))});
}
