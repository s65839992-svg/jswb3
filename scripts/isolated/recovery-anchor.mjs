// Independent fixture registry. Never create a new baseline while recovering.
import {existsSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {createHash} from "node:crypto";
import {checkpoint,verifyCheckpoint} from "./recovery-checkpoint.mjs";
const digest=value=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const fields={
 launch_history:["revision","actor","changed","reason","stage","members","trc","stopped"],
 launch_requests:["id","base","applicant","requested","action","reason","stage","members","trc","stopped"],
 launch_decisions:["request_id","reviewer","reviewed","verdict","note"],
 launch_usage:["day","order_id","buyer","seller","amount"]
};
function policyDigest(snapshot){
  const data=[];
  for(const [name,columns] of Object.entries(fields)){
    if(!Array.isArray(snapshot[name])||(name==="launch_history"&&!snapshot[name].length))throw Error("Missing policy");
    const ids=new Set();
    const rows=snapshot[name].map(item=>{
      const values=columns.map(k=>item[k]);
      const id=JSON.stringify(values.slice(0,name==="launch_usage"?2:1));
      if(ids.has(id)||values.some(v=>v!==null&&typeof v!=="string"&&!Number.isSafeInteger(v)))throw Error("Invalid policy snapshot");
      ids.add(id);
      return JSON.stringify(values);
    });
    data.push([name,columns,rows.sort()]);
  }
  return digest(data);
}
export function anchor(file,mode="verify"){
  if(!file||file===":memory:")throw Error("Independent file required");
  if(!["initialize","append","verify"].includes(mode))throw Error("Invalid mode");
  if(mode==="append"&&!existsSync(file))throw Error("Missing anchor");
  const db=new DatabaseSync(file,{readOnly:mode==="verify"});
  try{
    if(mode==="initialize")db.exec("CREATE TABLE pinned(revision INTEGER PRIMARY KEY,at INTEGER NOT NULL,digest TEXT NOT NULL)");
    const latest=db.prepare("SELECT * FROM pinned ORDER BY revision DESC LIMIT 1");
    return {
      close:()=>db.close(),
      async record(snapshot,read,revision,at,binding=null,guard=()=>{}){
        if(mode==="verify"||!Number.isSafeInteger(revision)||revision<1||!Number.isSafeInteger(at)||at<1)throw Error("Invalid baseline");
        if(binding!==null&&!/^[a-f0-9]{64}$/.test(binding))throw Error("Invalid recovery binding");
        const saved={revision,at,binding,policy:policyDigest(snapshot),checkpoint:checkpoint(snapshot)};
        await verifyCheckpoint(saved.checkpoint,snapshot,read);
        guard();
        if(saved.policy!==policyDigest(snapshot))throw Error("Policy changed during backup");
        const row=db.prepare(`INSERT INTO pinned SELECT ?1,?2,?3
          WHERE ?1=coalesce((SELECT max(revision) FROM pinned),0)+1 AND ?2>coalesce((SELECT max(at) FROM pinned),0)
          RETURNING revision`).get({1:revision,2:at,3:digest(saved)});
        if(!row)throw Error("Revision conflict");
        return saved;
      },
      async verify(saved,snapshot,read,{now,maxAge,minimumRevision}){
        const pin=latest.get();
        if(!pin||![now,maxAge,minimumRevision].every(v=>Number.isSafeInteger(v)&&v>0)||
          pin.at!==saved?.at||pin.revision!==saved?.revision||pin.revision<minimumRevision||pin.at>now||now-pin.at>maxAge||
          pin.digest!==digest(saved)||saved.policy!==policyDigest(snapshot))throw Error("Untrusted restore point");
        const count=await verifyCheckpoint(saved.checkpoint,snapshot,read);
        if(saved.policy!==policyDigest(snapshot)||pin.digest!==digest(saved))
          throw Error("Policy or manifest changed during recovery");
        const finalPin=latest.get();
        if(finalPin?.digest!==pin.digest||finalPin.at!==pin.at||finalPin.revision!==pin.revision)throw Error("Anchor changed during recovery");
        return count;
      }
    };
  }catch(error){db.close();throw error;}
}
