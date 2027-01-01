import {build} from "vite";
import {resolve} from "node:path";
import {readFileSync} from "node:fs";
import {approved} from "./s1-legal.mjs";
import assert from "node:assert/strict";
export async function reviewBuild(){
  assert.deepEqual(JSON.parse(readFileSync("production/legal.json")),approved());
  const [result]=await build({configFile:false,envDir:false,publicDir:false,logLevel:"error",
    resolve:{alias:[{find:/^\.\/legal-drafts\.json$/,replacement:resolve("production/legal.json")}]},
    build:{write:false,target:"es2022",minify:false,
      lib:{entry:"candidate/release/review.mjs",formats:["es"]},rolldownOptions:{external:["node:crypto"]}}});
  assert.equal(result.output.length,1);
  const code=result.output[0].code;
  assert.doesNotMatch(code,/draft-0\.|s2\.invalid|eth_send|bsc-testnet|staging-correction|DROP TRIGGER/);
  assert.ok(code.includes("finance_review_required")&&code.includes("s2_eligible"));
  return code;
}
if(import.meta.main)await reviewBuild();
