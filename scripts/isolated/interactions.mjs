// Real client script, synthetic document and in-process language response only.
import {createRequire} from "node:module";
import assert from "node:assert/strict";
import {layout} from "../../apps/ui/layout.js";
import {invitationPage} from "../../apps/orders/views.js";
const {chromium}=createRequire(import.meta.url)("playwright");
const browser=await chromium.launch({channel:"chrome",headless:true});
try{
  const email="self@example.invalid",other="counterparty@example.invalid";
  const view=invitationPage({email},{revision:1,escrow_fee:500000,escrow_rate:100,escrow_min:5000000});
  let cases=0;
  for(const width of [320,390,750,1440])for(const locale of ["zh","en"]){
    const page=await browser.newPage({offline:true,serviceWorkers:"block",hasTouch:width<1000,viewport:{width,height:844}});
    page.setDefaultTimeout(3000);
    const failures=[];
    page.on("pageerror",error=>failures.push(error.message));
    const url="https://fixture.invalid/escrow";
    const html=layout({...view,path:"/escrow",signedIn:true,locale}).replace(/<script [^>]*><\/script>/g,"");
    await page.route("**/*",route=>{
      if(route.request().url()===url&&route.request().method()==="GET")
        return route.fulfill({contentType:"text/html",body:html});
      failures.push("Unexpected request");
      return route.abort();
    });
    await page.goto(url);
    await page.evaluate(()=>{
      window.fetch=async (path,options)=>{
        if(!options&&/^\/api\/language\?lang=(zh|en)$/.test(path))return Response.json({ok:true});
        throw Error("Unexpected API");
      };
      document.addEventListener("submit",event=>{event.preventDefault();throw Error("Unexpected submit");},true);
    });
    await page.addScriptTag({path:"apps/ui/account-client.js"});
    const field=name=>page.locator('[name="'+name+'"]');
    const activate=selector=>width<1000?page.tap(selector):page.click(selector);
    await activate("#personal summary");
    assert.equal(await page.locator("#personal").evaluate(el=>el.open),true);
    await page.keyboard.press("Escape");
    assert.ok(await page.evaluate(()=>!document.querySelector("#personal").open&&document.activeElement.matches("#personal summary")));
    await field("seller").fill(other);
    for(const role of ["seller","buyer"]){
      await field("role").selectOption(role);
      const peer=role==="seller"?"buyer":"seller";
      assert.equal(await field(role).inputValue(),email);
      assert.equal(await field(role).isEditable(),false);
      assert.equal(await field(peer).inputValue(),other);
      assert.equal(await field(peer).isEditable(),true);
    }
    const days=field("warrantyDays");
    assert.ok(await days.isDisabled());
    await field("warranty").selectOption("yes");
    assert.ok(await days.isVisible()&&await days.evaluate(el=>el.required));
    await days.fill("14");
    await activate("#language");
    assert.equal(await page.locator("html").getAttribute("lang"),locale==="zh"?"en":"zh-CN");
    assert.equal(await days.inputValue(),"14");
    assert.equal(await field("seller").inputValue(),other);
    await field("warranty").selectOption("no");
    assert.ok(await days.isDisabled()&&await days.isHidden());
    assert.equal(await days.inputValue(),"");
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&!document.body.innerText.includes("NaN")));
    assert.deepEqual(failures,[]);
    await page.close();
    cases++;
  }
  console.log({cases});
}finally{await browser.close();}
