import {upgradeDrill} from "./check-s2-upgrade.mjs";
// No Wrangler, network, bindings, or deployment. SQL is kept separate from migrations.
import {checkOverlay} from "./check-s2-overlay.mjs";
import {createHash} from "node:crypto";
import {build} from "vite";
import {readFileSync,mkdirSync,copyFileSync,writeFileSync} from "node:fs";
import assert from "node:assert/strict";
export async function candidate(){
  const [bundle]=await build({configFile:false,envDir:false,publicDir:false,logLevel:"error",
    build:{write:false,minify:false,target:"es2022",lib:{entry:"candidate/s2/worker.js",formats:["es"]},
      rolldownOptions:{treeshake:{moduleSideEffects:false},external:["node:crypto","node:buffer"]}}});
  assert.equal(bundle.output.length,1);
  const code=bundle.output[0].code;
  for(const value of ["https://s2.invalid","s2-isolated","s2_closes"])assert.ok(code.includes(value));
  for(const value of ["jswb3.dev","workers.dev","eth_send","async scheduled(","DROP TRIGGER"])assert.ok(!code.includes(value),value);
  for(const [url] of code.matchAll(/https?:\/\/[^"'\s]+/g))assert.equal(url,"https://s2.invalid");
  for(const [call] of code.matchAll(/(?<![\w.])fetch\([^)]*/g))
    assert.match(call,/^fetch\((?:"\/s2\/(?:evidence\?|aftercare)"|location\.pathname|request, env)/);
  return code;
}
if(import.meta.main){
  const code=await candidate();
  const checks=checkOverlay();
  mkdirSync("dist/s2",{recursive:true});
  writeFileSync("dist/s2/candidate.mjs",code);
  copyFileSync("candidate/s2/guards.sql","dist/s2/guards.sql");
  copyFileSync("candidate/s2/monitor.js","dist/s2/offline-monitor.mjs");
  const hash=file=>createHash("sha256").update(readFileSync("dist/s2/"+file)).digest("hex");
  writeFileSync("dist/s2/manifest.json",JSON.stringify({...checks,upgradeDrill:upgradeDrill(),
    worker:hash("candidate.mjs"),monitor:hash("offline-monitor.mjs"),overlay:hash("guards.sql")},null,2)+"\n");
}
