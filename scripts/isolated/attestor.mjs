// Standalone fixture process. Never import into the Worker or sign caller-supplied bytes.
import {generateKeyPairSync,sign,createPublicKey,verify} from "node:crypto";
if(!process.send || !process.permission || process.permission.has("fs.write") ||
  process.permission.has("child") || process.permission.has("worker")) throw Error("Isolation required");
const custodyKey=createPublicKey({key:JSON.parse(process.argv[2]),format:"jwk"});
const {privateKey,publicKey}=generateKeyPairSync("ed25519");
process.send({ready:true,publicKey:publicKey.export({format:"jwk"}),pid:process.pid});
process.on("message",item=>{
  if(!item || Object.keys(item).sort().join()!=="amount,id,proof,sequence" ||
    !/^fixture-[0-9]{1,6}$/.test(item.id) || typeof item.id!=="string" ||
    !Number.isSafeInteger(item.amount)||item.amount<1||item.amount>3000000||
    !Number.isSafeInteger(item.sequence)||item.sequence<1){
    process.send({error:"invalid_receipt"});return;
  }
  const record=JSON.stringify(["jswb3-isolated-hold-v1",item.sequence,item.id,item.amount]);
  if(typeof item.proof!=="string"||item.proof.length!==88||
     !verify(null,Buffer.from(record),custodyKey,Buffer.from(item.proof,"base64"))){
    process.send({error:"invalid_proof"});return;
  }
  const receipt=JSON.stringify(["jswb3-isolated-receipt-v1",item.sequence,item.id,item.amount]);
  process.send({receipt,signature:sign(null,Buffer.from(receipt),privateKey).toString("base64")});
});
