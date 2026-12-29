// Run with Playwright installed locally. No server, database, navigation or submissions.
import {createRequire} from "node:module";
import assert from "node:assert/strict";
import {layout} from "../../apps/ui/layout.js";
import {loginPage,profilePage} from "../../apps/ui/web.js";
import {adminLoginPage,adminPage} from "../../apps/ui/admin.js";
import {invitationPage} from "../../apps/orders/views.js";
import {launchPage} from "../../apps/admin/launch-page.js";
import {workspace} from "../../apps/admin/home.js";
const {chromium}=createRequire(import.meta.url)("playwright");
const user={id:1,email:"q".repeat(60)+"@example.invalid",username:"demo-user"};
const auditor={username:"demo",uid:"A00001",role_name:"Audit",permissions:["audit.read"],owner:false};
const owner={...auditor,owner:true,role_name:"Owner"};
const pilot={stage:"S2",revision:5,reason:"Offline sample",members:JSON.stringify(Array.from({length:50},(_,i)=>i+1)),stopped:'["order","payout"]',trc:0};
const reviewer={...auditor,uid:"A00002",permissions:["launch.review"]};
const request={...pilot,id:1,applicant:1,requested:1800000000,base:5,reason:"Offline sample"};
const pages=[
  ["/admin/launch-review",workspace(reviewer,"/admin/launch-review",launchPage(pilot,reviewer,[request]))],
  ["/admin/launch",workspace(owner,"/admin/launch",launchPage(pilot,owner))],
  ["/login",loginPage("/my",true)],
  ["/my",profilePage(user,{orders:"1234/9999"})],
  ["/escrow",invitationPage(user,{revision:1,escrow_fee:500000,escrow_rate:100,escrow_min:5000000})],
  ["/admin/",adminLoginPage(false)],
  ["/admin/audit",workspace(auditor,"/admin/audit",adminPage(auditor,"audit"))]
];
const browser=await chromium.launch({channel:"chrome",headless:true});
try{
  const context=await browser.newContext({offline:true,serviceWorkers:"block"});
  await context.route("**/*",route=>route.abort());
  const failures=[];
  let count=0,keyboardStops=0;
  for(const [path,view] of pages)for(const locale of ["zh","en"]){
    const page=await context.newPage();
    const html=layout({...view,path,locale,signedIn:path!=="/login"}).replace(/<script [^>]*><\/script>/g,"");

    for(const width of [320,390,750,1440]){
      await page.setViewportSize({width,height:850});
      await page.setContent(html);
      if(path==="/admin/audit")
        assert.deepEqual(await page.locator(".rail a").evaluateAll(nodes=>nodes.map(a=>a.getAttribute("href"))),["/admin/","/admin/audit"]);
      assert.equal(await page.locator("html").getAttribute("lang"),locale==="en"?"en":"zh-CN");
      await page.keyboard.press("Tab");
      const issues=await page.evaluate(()=>{
        const focus=document.activeElement;
        const visible=el=>el.getClientRects().length>0;
        return {
          overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth),
          focusLost:!focus.matches(":focus-visible")||!visible(focus)||focus===document.body,
          unnamed:[...document.querySelectorAll("main input,main select,main textarea")]
            .filter(el=>visible(el)&&!el.labels?.length&&!el.getAttribute("aria-label")&&!el.getAttribute("aria-labelledby")).length
        };
      });
      if(Object.values(issues).some(Boolean))failures.push({path,locale,width,...issues});
      if(width===320||width===1440){
        const controlCount=await page.evaluate(()=>[...document.querySelectorAll("main input, main textarea, main select, main button")]
          .filter(el=>el.getClientRects().length&&!el.matches(":disabled")).length);
        const seen=new Set();
        for(let step=0;step<100&&seen.size<controlCount;step++){
          const index=await page.evaluate(()=>[...document.querySelectorAll("main input, main textarea, main select, main button")]
            .filter(el=>el.getClientRects().length&&!el.matches(":disabled")).indexOf(document.activeElement));
          if(index>=0)seen.add(index);
          await page.keyboard.press("Tab");
        }
        if(seen.size!==controlCount)failures.push({path,locale,width,missed:controlCount-seen.size});
        keyboardStops+=seen.size;
      }
      count++;
    }
    await page.close();
  }
  console.log({count,keyboardStops,failures});
  assert.equal(failures.length,0);
}finally{await browser.close();}
