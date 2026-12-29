import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import assert from "node:assert/strict";

const client = await readFile(new URL("../apps/ui/account-client.js",import.meta.url),"utf8");

// Run the shipped submit handler. A format error can occur before fetch, or
// after the browser accepts a domain without a dot and the server rejects it.
test("invite email errors stay inline on the counterparty field for both roles",async () => {
  for (const role of ["buyer","seller"]) {
    for (const failure of ["typeMismatch","invalid_email","invite_invalid"]) {
      let submit, message, focused, requests=0;
      const document = {
        body:{dataset:{locale:"zh"}},
        querySelector:selector=>selector==="#language"?{addEventListener(){}}:null,
        querySelectorAll:()=>[],
        addEventListener(name,fn){if(name==="submit") submit=fn;},
        createElement:()=>({setAttribute(){}}),
      };
      runInNewContext(client,{
        document, window:{addEventListener(){}}, setTimeout(){},
        FormData:class extends Array {},
        async fetch(){
          requests++;
          return {ok:false,json:async()=>({error:failure})};
        },
      });
      const name=role==="buyer"?"seller":"buyer";
      const field={
        name,willValidate:true,required:true,value:"missing@example.test",
        validity:{valid:failure!=="typeMismatch",typeMismatch:failure==="typeMismatch"},
        closest:selector=>selector==="label"?{querySelector:()=>null,append(el){message=el.textContent;}}:null,
        setAttribute(){},focus(){focused=name;},
      };
      const elements=Object.assign([field],{role:{value:role}});
      const attributes=new Map();
      const form={
        getAttribute:key=>attributes.get(key),
        setAttribute:(key,value)=>attributes.set(key,value),
        removeAttribute:key=>attributes.delete(key),
        elements,dataset:{api:"/api/orders/invite"},
        hasAttribute:key=>key==="data-invite",matches:key=>key==="[data-listing-form]",
        querySelector:selector=>selector==='[name="'+name+'"]'?field:null,
        querySelectorAll:()=>[],
      };
      await submit({target:form,submitter:{},preventDefault(){}});
      assert.equal(attributes.has("aria-busy"),false);
      assert.equal(requests,failure==="typeMismatch"?0:1);
      assert.equal(focused,name);
      assert.equal(message,"您输入的买家/商家邮箱不存在，请输入正确的邮箱。");
    }
  }
});
