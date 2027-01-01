import {build} from "vite";
import assert from "node:assert/strict";
import {writeFileSync,mkdirSync} from "node:fs";
const [r]=await build({configFile:false,envDir:false,publicDir:false,logLevel:"error",
  build:{write:false,minify:false,target:"es2022",lib:{entry:"candidate/release/test97-worker.js",formats:["es"]}}});
assert.equal(r.output.length,1);
const code=r.output[0].code;
assert.doesNotMatch(code,/eth_send|jswb3\.dev|workers\.dev|privateKey/);
mkdirSync("dist/s2",{recursive:true});
writeFileSync("dist/s2/test97.mjs",code);
