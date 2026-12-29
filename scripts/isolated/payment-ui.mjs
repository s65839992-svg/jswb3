// Synthetic controls and the actual client script. No system clipboard, upload or API.
import {createRequire} from "node:module";
import assert from "node:assert/strict";
import {layout} from "../../apps/ui/layout.js";
const {chromium}=createRequire(import.meta.url)("playwright");
const browser=await chromium.launch({channel:"chrome",headless:true});
try{
  let cases=0;
  for(const width of [320,390,750,1440])for(const locale of ["zh","en"]){
    const page=await browser.newPage({offline:true,serviceWorkers:"block",hasTouch:width<1000,viewport:{width,height:844}});
    const errors=[];
    page.setDefaultTimeout(3000);
    page.on("pageerror",e=>errors.push(e.message));
    await page.route("**/*",r=>{errors.push("unexpected network");return r.abort();});
    const title=["测试","Fixture"];
    const html=layout({locale,title,heading:title,path:"/fixture",signedIn:true,content:`
      <output role="status" data-watch-order="1" data-version="4" data-armed="0" data-state="pay"></output>
      <p><button type="button" data-copy="fixture-address">Copy</button><output role="status"></output></p>
      <form><input type="file" multiple><div class="previews" aria-live="polite"></div></form>`});
    await page.setContent(html.replace(/<script [^>]*><\/script>/g,""));
    await page.evaluate(()=>{
      window.mode="offline";
      window.copied=[];
      Object.defineProperty(navigator,"clipboard",{value:{writeText:async value=>{
        if(window.mode==="denied")throw Error("denied");
        window.copied.push(value);
      }}});
      window.fetch=async(path,options)=>{
        if(options||path!=="/api/orders/version?id=1")throw Error("unexpected API");
        if(window.mode==="slow")await new Promise(resolve=>window.resumeCheck=resolve);
        if(window.mode==="offline")return Response.json({error:"unavailable"},{status:503});
        return Response.json({price_version:4,armed:0,state:"pay"});
      };
    });
    await page.addScriptTag({path:"apps/ui/account-client.js"});
    const copy=()=>width<1000?page.tap("[data-copy]"):page.click("[data-copy]");
    await copy();
    assert.deepEqual(errors,[]);
    await page.waitForFunction(()=>document.querySelector("[data-watch-order]").textContent.length>0);
    assert.ok((await page.locator("[data-watch-order]").innerText()).includes(locale==="zh"?"暂停付款":"Do not pay"));
    assert.deepEqual(await page.evaluate(()=>window.copied),[]);
    await page.evaluate(()=>window.mode="denied");
    await copy();
    await page.locator('p output[data-error="true"]').waitFor();
    await page.evaluate(()=>window.mode="ok");
    await copy();
    await page.locator('p output[data-error="false"]').waitFor();
    assert.deepEqual(await page.evaluate(()=>window.copied),["fixture-address"]);
    assert.equal(await page.locator("p output").getAttribute("data-error"),"false");
    assert.equal(await page.locator("[data-watch-order]").textContent(),"");
    // A subsequent failed check must invalidate the earlier success label,
    // even when an older network response arrives last.
    await page.evaluate(()=>window.mode="slow");
    await copy();
    await page.waitForFunction(()=>!!window.resumeCheck);
    await page.evaluate(()=>{
      window.mode="offline";
      window.dispatchEvent(new Event("pageshow"));
    });
    await page.waitForFunction(()=>document.querySelector("[data-watch-order]").textContent.length>0);
    await page.evaluate(()=>{window.mode="ok";window.resumeCheck();});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.deepEqual(await page.evaluate(()=>window.copied),["fixture-address"]);
    assert.equal(await page.locator("p output").textContent(),"");
    assert.ok(await page.locator("[data-watch-order]").textContent());
    // Conversely a delayed failure must not hide a newer successful check.
    await page.evaluate(()=>{
      window.mode="slow";
      window.resumeCheck=null;
      window.dispatchEvent(new Event("pageshow"));
    });
    await page.waitForFunction(()=>!!window.resumeCheck);
    await page.evaluate(()=>window.mode="ok");
    await copy();
    await page.locator('p output[data-error="false"]').waitFor();
    await page.evaluate(()=>{window.mode="offline";window.resumeCheck();});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await page.locator("[data-watch-order]").textContent(),"");
    assert.deepEqual(await page.evaluate(()=>window.copied),["fixture-address","fixture-address"]);
    const file=page.locator('input[type="file"]');
    const png={name:"demo.png",mimeType:"image/png",buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=","base64")};
    for(const invalid of [[{...png,mimeType:"text/plain"}],Array(11).fill(png)]){
      await file.setInputFiles(invalid);
      assert.equal(await file.evaluate(el=>el.files.length),0);
      assert.equal(await page.locator(".previews p").count(),1);
    }
    await file.setInputFiles(png);
    await page.waitForFunction(()=>document.querySelector(".previews img")?.naturalWidth===1);
    assert.equal(await page.locator(".previews p").count(),0);
    assert.deepEqual(errors,[]);
    await page.close();
    cases++;
  }
  console.log({cases});
}finally{await browser.close();}
