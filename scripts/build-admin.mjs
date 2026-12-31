import {build} from "vite";
import {mkdirSync,writeFileSync} from "node:fs";
import assert from "node:assert/strict";
export async function bundleAdmin(){
  const [result]=await build({configFile:false,envDir:false,publicDir:false,logLevel:"error",
    build:{write:false,target:"es2022",minify:true,lib:{entry:"production/admin.mjs",formats:["es"]},rolldownOptions:{external:["node:crypto"]}}});
  assert.equal(result.output.length,1);
  const code=result.output[0].code;
  for(const word of ["launch_decisions","DROP TRIGGER","jswb3-staging","ADMIN_BOOTSTRAP_TOKEN","RESEND_API_KEY"])assert.ok(!code.includes(word),word);
  return code;
}
if(import.meta.main){mkdirSync("dist/admin",{recursive:true});writeFileSync("dist/admin/index.mjs",await bundleAdmin())}
