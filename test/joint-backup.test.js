import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readdir,readFile,writeFile,cp} from "node:fs/promises";
import {tmpdir} from "node:os";
import {Miniflare,convertV4MiniflareOptions} from "miniflare";
import {evidenceIndex,reconstructEvidence,incremental,verifySnapshot,restoreMissing} from "../scripts/isolated/joint-backup.mjs";

async function isolated(path,work){
  const mf=new Miniflare({...convertV4MiniflareOptions({modules:true,script:"export default {fetch(){return new Response()}}",
    compatibilityDate:"2026-12-10",d1Databases:["DB"],r2Buckets:["BACKUP"]}),resourcePersistencePath:path});
  try{return await work(await mf.getD1Database("DB"),await mf.getR2Bucket("BACKUP"));}
  finally{await mf.dispose();}
}
async function snapshot(db){
  const [rows,orders,disputes]=await db.batch(["SELECT * FROM evidence","SELECT id FROM orders",
    "SELECT id,order_id,upload_batch FROM disputes"].map(q=>db.prepare(q)));
  return {rows:rows.results,orders:orders.results,disputes:disputes.results};
}
test("D1 and R2 incremental cold restore preserves independent manifest and detects object loss",async t=>{
  const root=await mkdtemp(tmpdir()+"/b17-joint-");
  t.after(()=>rm(root,{recursive:true,force:true}));
  let retained;
  await isolated(root+"/source",async(db,bucket)=>{
    for(const f of (await readdir("migrations")).filter(x=>x.endsWith(".sql")).sort()){
      const queries=(await readFile("migrations/"+f,"utf8")).split(/(CREATE TRIGGER[\s\S]*?^END;)/gm)
        .flatMap(s=>s.startsWith("CREATE TRIGGER")?[s]:s.split(";").map(v=>v.trim()).filter(Boolean));
      await db.batch(queries.map(q=>db.prepare(q)));
    }
    await db.batch([
      "INSERT INTO users(id,registration_method,created_at) VALUES(1,'email',1),(2,'email',1)",
      "INSERT INTO invitations(creator,recipient,buyer,seller,submission,terms,principal,payer,created_at) VALUES(1,2,1,2,'sample','{}',50000000,'seller',1)",
      "UPDATE invitations SET accepted_at=2",
      "INSERT INTO evidence VALUES('demo',0,0,1,3,NULL,'image/png','AQID')"
    ].map(q=>db.prepare(q)));
    const first=await incremental([],await snapshot(db),bucket);
    assert.equal(first.changed,1);
    await db.batch([
      db.prepare("INSERT INTO evidence VALUES('demo',1,0,1,4,NULL,'image/jpeg','BAUG')"),
      db.prepare("INSERT INTO disputes(order_id,phase,kind,reason,buyer_contact,seller_contact,upload_batch,opened) VALUES(1,'review','refund','sample','a','b','demo',5)")
    ]);
    const next=await incremental(first.manifest,await snapshot(db),bucket);
    assert.equal(next.changed,2);
    assert.equal((await incremental(next.manifest,await snapshot(db),bucket)).changed,0);
    assert.equal((await bucket.list()).objects.length,3);
    retained=evidenceIndex((await snapshot(db)).rows);
    await writeFile(root+"/manifest.json",JSON.stringify(next.manifest));
  });
  await cp(root+"/source",root+"/restore",{recursive:true});
  const manifest=JSON.parse(await readFile(root+"/manifest.json","utf8"));
  await isolated(root+"/restore",async(db,bucket)=>{
    const s=await snapshot(db);
    assert.equal(await verifySnapshot(manifest,s,bucket),2);
    assert.equal(await db.prepare("PRAGMA quick_check").first("quick_check"),"ok");
    assert.deepEqual((await db.prepare("PRAGMA foreign_key_check").all()).results,[]);
    await db.prepare("DELETE FROM evidence").run();
    const {index,pin}=retained;
    const recover=()=>reconstructEvidence(index,pin,s.orders,s.disputes,bucket);
    await assert.rejects(reconstructEvidence({...index,chunks:[]},pin,s.orders,s.disputes,bucket),/Untrusted/);
    const rebuilt=await recover();
    await db.batch(rebuilt.map(r=>db.prepare("INSERT INTO evidence VALUES(?,?,?,?,?,?,?,?)")
      .bind(r.batch,r.slot,r.part,r.order_id,r.created,r.case_id,r.mime,r.data)));
    assert.deepEqual(await snapshot(db),s);
    const obj=(await bucket.list()).objects.find(o=>o.key.endsWith("/jpeg"));
    const {customMetadata,httpMetadata}=await bucket.head(obj.key);
    await bucket.put(obj.key,new Uint8Array([7,8,9]),{customMetadata,httpMetadata});
    await assert.rejects(verifySnapshot(manifest,s,bucket),/Object mismatch/);
    await assert.rejects(recover(),/Object mismatch/);
    await isolated(root+"/source",async(_,donor)=>{
      await assert.rejects(restoreMissing(manifest,s,donor,bucket),/Object mismatch/);
      const sibling=(await bucket.list()).objects.find(o=>o.key.endsWith("/1/1/png"));
      await bucket.delete(sibling.key);
      await assert.rejects(restoreMissing(manifest,s,donor,bucket),/Object mismatch/);
      assert.equal(await bucket.head(sibling.key),null);
      await bucket.delete(obj.key);
      await assert.rejects(verifySnapshot(manifest,s,bucket),/metadata mismatch/);
      const mutable=structuredClone(manifest);
      const shifting={head:async key=>{
        mutable[0].order_id++;
        return bucket.head(key);
      },put:assert.fail};
      await assert.rejects(restoreMissing(mutable,s,donor,shifting),/manifest changed/);
      const during=structuredClone(manifest);
      let gets=0;
      const swap={get:async key=>{
        if(++gets>manifest.length)during[0].size++;
        return donor.get(key);
      }};
      await assert.rejects(restoreMissing(during,s,swap,bucket),/manifest changed/);
      assert.equal(await bucket.head(sibling.key),null);
      assert.equal(await bucket.head(obj.key),null);
      let reads=0;
      const changed={get:async key=>{
        const item=await donor.get(key);
        if(++reads<=manifest.length)return item;
        return {body:item.body,size:item.size,httpMetadata:item.httpMetadata,customMetadata:{}};
      }};
      await assert.rejects(restoreMissing(manifest,s,changed,bucket),/Donor changed/);
      assert.equal(await bucket.head(obj.key),null);
      // A second read can change bytes even with identical metadata and size.
      let fetched=0;
      const altered={get:async key=>{
        const item=await donor.get(key);
        if(++fetched<=manifest.length)return item;
        const bytes=new Uint8Array(await item.arrayBuffer());
        bytes[0]^=1;
        return {size:item.size,customMetadata:item.customMetadata,httpMetadata:item.httpMetadata,
          arrayBuffer:async()=>bytes.buffer};
      }};
      await assert.rejects(restoreMissing(manifest,s,altered,bucket),/Donor changed/);
      assert.equal((await bucket.list()).objects.some(x=>[obj.key,sibling.key].includes(x.key)),false);
      assert.equal(await restoreMissing(manifest,s,donor,bucket),2);
      assert.equal(await restoreMissing(manifest,s,donor,bucket),0);
    });
    await assert.rejects(incremental(manifest,{...s,rows:s.rows.slice(1)},bucket),/Incomplete snapshot/);
  });
  await isolated(root+"/source",async(db,bucket)=>assert.equal(await verifySnapshot(manifest,await snapshot(db),bucket),2));
});

test("ten-part evidence survives interrupted incremental copy and fresh D1 reconstruction",async t=>{
  const root=await mkdtemp(tmpdir()+"/b17-large-");
  t.after(()=>rm(root,{recursive:true,force:true}));
  const rows=Array.from({length:10},(_,part)=>({batch:"multi",slot:0,part,order_id:70001,
    created:part+100,case_id:null,mime:"image/webp",data:Buffer.alloc(524288,part).toString("base64")}));
  rows.push({...rows[0],slot:1,data:"YQ=="});
  const orders=[{id:70001}],disputes=[];
  const {index,pin}=evidenceIndex(rows);
  assert.equal(index.manifest.reduce((n,m)=>n+m.size,0),5242881);
  const schema="CREATE TABLE evidence(batch,slot,part,order_id,created,case_id,mime,data,PRIMARY KEY(batch,slot,part))";
  async function insert(db,items){
    for(const r of items)await db.prepare("INSERT INTO evidence VALUES(?,?,?,?,?,?,?,?)")
      .bind(r.batch,r.slot,r.part,r.order_id,r.created,r.case_id,r.mime,r.data).run();
  }
  await isolated(root+"/source",async(db,bucket)=>{
    await db.prepare(schema).run();
    await insert(db,rows);
    const snapshot={orders,disputes,rows:(await db.prepare("SELECT * FROM evidence ORDER BY part DESC").all()).results};
    let attempts=0;
    const interrupted={put:async(...args)=>{
      if(++attempts===2)throw Error("Fixture interruption");
      return bucket.put(...args);
    }};
    await assert.rejects(incremental([],snapshot,interrupted),/interruption/);
    assert.equal((await bucket.list()).objects.length,1);
    const recovered=await incremental([],snapshot,bucket);
    assert.deepEqual(recovered.manifest,index.manifest);
    assert.equal((await bucket.list()).objects.length,2);
  });
  await isolated(root+"/source",async(_,donor)=>{
    await isolated(root+"/fresh",async(db,bucket)=>{
      const restored=await reconstructEvidence(index,pin,orders,disputes,donor);
      await db.prepare(schema).run();
      await insert(db,restored);
      const fresh=(await db.prepare("SELECT * FROM evidence ORDER BY slot,part").all()).results;
      assert.equal(evidenceIndex(fresh).pin,pin);
      assert.equal(await restoreMissing(index.manifest,{orders,disputes,rows:fresh},donor,bucket),2);
      assert.equal(await db.prepare("PRAGMA quick_check").first("quick_check"),"ok");
    });
  });
});

test("restore an incremental attachment generation into a new isolated bucket and D1",async t=>{
  const root=await mkdtemp(tmpdir()+"/b17-generation-");
  t.after(()=>rm(root,{recursive:true,force:true}));
  const orders=Array.from({length:32},(_,i)=>({id:80001+i}));
  const disputes=orders.map(({id},i)=>({id:90001+i,order_id:id,upload_batch:"generation-"+i}));
  const rows=disputes.flatMap(({id,order_id,upload_batch},i)=>[0,1,2,3].map(slot=>({
    batch:upload_batch,order_id,case_id:id,slot,part:0,created:100+i,mime:"image/png",
    data:Buffer.alloc(8192,i*4+slot).toString("base64")
  })));
  const {index,pin}=evidenceIndex(rows);
  await isolated(root+"/source",async(_,donor)=>{
    const initial={rows:rows.slice(0,64),orders,disputes};
    await assert.rejects(incremental([],initial,donor),/Missing dispute evidence/);
    assert.equal((await donor.list()).objects.length,0);
    const prior=await incremental([],{...initial,disputes:disputes.slice(0,16)},donor);
    const latest=await incremental(prior.manifest,{rows,orders,disputes},donor);
    assert.equal(latest.changed,64);
    await isolated(root+"/restore",async(db,bucket)=>{
      await assert.rejects(reconstructEvidence(index,pin,orders.slice(1),disputes,donor),/dispute|order/i);
      const recovered=await reconstructEvidence(index,pin,orders,disputes,donor);
      await db.prepare("CREATE TABLE evidence(batch,slot,part,order_id,created,case_id,mime,data,PRIMARY KEY(batch,slot,part))").run();
      for(let i=0;i<recovered.length;i+=32)await db.batch(recovered.slice(i,i+32).map(r=>
        db.prepare("INSERT INTO evidence VALUES(?,?,?,?,?,?,?,?)").bind(r.batch,r.slot,r.part,r.order_id,r.created,r.case_id,r.mime,r.data)));
      const fresh=(await db.prepare("SELECT * FROM evidence").all()).results;
      assert.equal(evidenceIndex(fresh).pin,pin);
      let writes=0;
      const interrupted={
        head:key=>bucket.head(key),get:key=>bucket.get(key),
        put(...args){
          if(writes++===37)throw Error("Interrupted restore");
          return bucket.put(...args);
        }
      };
      await assert.rejects(restoreMissing(index.manifest,{rows:fresh,orders,disputes},donor,interrupted),/Interrupted restore/);
    });
    await isolated(root+"/restore",async(db,bucket)=>{
      const fresh=(await db.prepare("SELECT * FROM evidence").all()).results;
      assert.equal(evidenceIndex(fresh).pin,pin);
      assert.equal(await restoreMissing(index.manifest,{rows:fresh,orders,disputes},donor,bucket),91);
      assert.equal(await restoreMissing(index.manifest,{rows:fresh,orders,disputes},donor,bucket),0);
    });
  });
  await isolated(root+"/restore",async(db,bucket)=>{
    const fresh=(await db.prepare("SELECT * FROM evidence").all()).results;
    assert.equal(await verifySnapshot(index.manifest,{rows:fresh,orders,disputes},bucket),128);
  });
});

import {resumeEvidence} from "../scripts/isolated/joint-backup.mjs";
test("cold recovery resumes multipart D1 chunks without replacing a conflicting prefix",async t=>{
  const root=await mkdtemp(tmpdir()+"/b17-chunks-");
  t.after(()=>rm(root,{recursive:true,force:true}));
  const orders=[{id:3}],disputes=[{id:9,order_id:3,upload_batch:"multi"}];
  const rows=[524288,524288,127].map((n,part)=>({batch:"multi",part,slot:0,order_id:3,
    case_id:9,created:100+part,mime:"image/png",data:Buffer.alloc(n,part+1).toString("base64")}));
  const {index,pin}=evidenceIndex(rows);
  await isolated(root+"/donor",async(_,donor)=>{
    await incremental([],{rows,orders,disputes},donor);
    const moving=structuredClone(index);
    const changingSource={get:key=>{
      moving.chunks[0].created++;
      return donor.get(key);
    }};
    await assert.rejects(reconstructEvidence(moving,pin,orders,disputes,changingSource),/Changed evidence index/);
    const resume=db=>resumeEvidence(db,index,pin,orders,disputes,donor);
    await isolated(root+"/target",async db=>{
      await db.prepare("CREATE TABLE recovered_evidence(batch,slot,part,order_id,created,case_id,mime,data,PRIMARY KEY(batch,slot,part))").run();
      await db.prepare("INSERT INTO recovered_evidence VALUES('multi',0,0,3,99,9,'image/png',?)").bind(rows[0].data).run();
      await assert.rejects(resume(db),/target mismatch/);
      assert.equal(await db.prepare("SELECT count(*) n FROM recovered_evidence").first("n"),1);
      await db.prepare("UPDATE recovered_evidence SET created=100").run();
    });
    await isolated(root+"/target",async db=>assert.equal(await resume(db),2));
    await isolated(root+"/target",async db=>assert.equal(await resume(db),0));
    await isolated(root+"/target",async db=>{
      let reads=0;
      const source={get:async key=>{
        if(++reads===3)await db.prepare("UPDATE recovered_evidence SET created=created+1 WHERE part=0").run();
        return donor.get(key);
      }};
      await assert.rejects(resumeEvidence(db,index,pin,orders,disputes,source),/target changed during verification/);
    });
  });
});
