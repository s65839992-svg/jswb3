// Build only. No Wrangler configuration, dotenv files, credentials or deployment.
import {build} from "vite";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {approved} from "./s1-legal.mjs";
import assert from "node:assert/strict";
export async function bundleS1({review=false}={}){
  assert.deepEqual(JSON.parse(readFileSync("production/legal.json")),approved());
  const [result]=await build({
    configFile:false,envDir:false,publicDir:false,logLevel:"error",
    resolve:{alias:[{find:/^\.\/legal-drafts\.json$/,replacement:resolve("production/legal.json")}]},
    build:{write:false,target:"es2022",minify:false,
      lib:{entry:review?"production/release.mjs":"production/s1.mjs",formats:["es"]},rolldownOptions:{external:["node:crypto"]}}
  });
  assert.equal(result.output.length,1);
  const code=result.output[0].code;
  for(const item of Object.values(approved()))assert.ok(code.includes(item.version));
  for(const forbidden of ["draft-0.","staging-correction","jswb3-staging.bitmorgan","async scheduled(","DROP TRIGGER production_s0_lock"])
    assert.ok(!code.includes(forbidden),forbidden);
  return code;
}
if(import.meta.main){
  const {mkdirSync,writeFileSync}=await import("node:fs");
  const review=process.argv.includes("--review");
  const code=await bundleS1({review});
  mkdirSync("dist/s1",{recursive:true});
  writeFileSync(review?"dist/s1/release.mjs":"dist/s1/index.mjs",code);
}
