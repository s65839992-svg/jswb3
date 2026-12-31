import {digest} from "../../apps/worker/auth/crypto.js";
import {requireCondition as ensure,HttpError} from "../../apps/worker/auth/http.js";
import {independentClose} from "./independent.js";

const positive=x=>Number.isSafeInteger(x)&&x>0;
const sources=["chain","book","business"];
function fixture(data){
  ensure(data?.chainId==="97"&&data.network==="BEP20"&&data.tokenId==="demoUSDT"&&data.asset==="USDT"&&
    data.complete===true&&typeof data.day==="string"&&/^\d{4}-\d\d-\d\d$/.test(data.day)&&
    Number.isFinite(Date.parse(data.day))&&new Date(data.day).toISOString().slice(0,10)===data.day,400,"fixture");
}

export async function rehearsal({admin,body,live,owner,write}){
  const {action,id,version,reason,kind,verdict,reference}=body;
  if(action==="lostDevice"){
    ensure(admin.owner,403,"role");
    ensure(positive(id)&&positive(body.epoch)&&typeof body.device==="string",400,"device");
    return write(`INSERT INTO s2_device_losses(epoch,keeper,device,actor,note)
      SELECT epoch,id,device,?2,?6 FROM s2_keepers WHERE id=?3 AND epoch=?4 AND device=?5 AND ${owner}
      RETURNING epoch,keeper`,id,body.epoch,body.device,reason);
  }
  if(action==="sourceReceipt"){
    ensure(sources.includes(kind)&&admin.permissions.includes("s2.source."+kind)&&!admin.owner,403,"source");
    ensure(positive(version),400,"version");
    fixture(body.data);
    const checksum=await digest(JSON.stringify(body.data));
    ensure(checksum===body.checksum,409,"checksum");
    return write(`INSERT INTO s2_sources(day,version,kind,actor,checksum)
      SELECT ?3,?4,?5,?2,?6 WHERE ?3<date('now') AND ${live} RETURNING id,checksum`,
      body.data.day,version,kind,checksum);
  }
  if(action==="bindDaily"){
    ensure(admin.owner,403,"role");
    ensure(positive(id)&&positive(version),400,"batch");
    const rows=sources.map(name=>body[name]);
    rows.forEach(fixture);
    let result;
    try{result=independentClose(...rows);}catch{throw new HttpError(400,"snapshot");}
    ensure(!result.issues.length,409,"unresolved");
    const hashes=await Promise.all(rows.map(row=>digest(JSON.stringify(row))));
    const checksum=await digest(JSON.stringify(rows));
    return write(`INSERT INTO s2_daily_proofs(close_id,batch,actor,checksum,note)
      SELECT ?3,?4,?2,?5,?6 WHERE ${owner} AND
      (SELECT count(*) FROM s2_auth_sources WHERE version=?4 AND day=?7 AND checksum=
        CASE kind WHEN 'chain' THEN ?8 WHEN 'book' THEN ?9 WHEN 'business' THEN ?10 END)=3
      RETURNING id,checksum`,id,version,checksum,reason,result.day,...hashes);
  }
  if(action==="impactPlan"){
    ensure(admin.owner,403,"role");
    ensure(positive(id)&&positive(body.revision)&&["verify","recover","trace"].includes(body.remedy)&&
      typeof reference==="string"&&/^PLAN-[A-Z0-9-]{4,48}$/.test(reference),400,"plan");
    return write(`INSERT INTO s2_impact_plans(finding,maker,reference,remedy,note,revision,generation)
      SELECT ?3,?2,?4,?5,?6,?7,coalesce((SELECT rev FROM s2_generation),0) WHERE ${owner}
      AND NOT EXISTS(SELECT 1 FROM s2_live_plans p LEFT JOIN s2_evidence_votes v ON v.kind='impact' AND v.target=p.id
        WHERE p.finding=?3 AND (v.verdict='approve' OR (v.id IS NULL AND p.created>unixepoch()-1800)))
      RETURNING id`,id,reference,body.remedy,reason,body.revision);
  }
  if(action==="evidenceReview"){
    ensure(!admin.owner&&admin.permissions.includes("launch.review"),403,"role");
    ensure(positive(id)&&["impact","daily"].includes(kind)&&["approve","reject"].includes(verdict),400,"decision");
    return write(`INSERT INTO s2_evidence_votes(kind,target,reviewer,verdict,note)
      SELECT ?3,?4,?2,?5,?6 WHERE ${live} RETURNING id`,kind,id,verdict,reason);
  }
}
