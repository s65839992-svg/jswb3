import test from "node:test";
import assert from "node:assert/strict";
import { codeMail,noticeMail } from "../apps/mail/template.js";
import { messages } from "../apps/mail/messages.js";

const sender="old name <test@example.test>";
function verify(mail) {
  assert.equal(mail.from,"JSwb3 <test@example.test>");
  assert.match(mail.html,/src="cid:jswb3-logo"/);
  assert.equal(mail.attachments[0].content_id,"jswb3-logo");
  assert.match(mail.attachments[0].content,/^iVBOR/);
  assert.doesNotMatch(mail.html,/undefined|<script|<form/);
}
test("All transaction templates carry one branded link and a plain-text alternative",()=>{
  assert.equal(Object.keys(messages).length,16);
  for (const event of Object.keys(messages)) {
    const mail=noticeMail(sender,event,42);
    verify(mail);
    assert.equal(mail.subject,messages[event]);
    assert.ok(mail.html.includes("#42")&&mail.text.includes("#42"));
    const [url]=mail.text.match(/https:\/\/[^\s]+/g);
    assert.equal(new URL(url).origin,"https://jswb3-staging.bitmorgan.workers.dev");
    assert.ok(mail.html.includes('href="'+url.replaceAll("&","&amp;")+'"'));
  }
  assert.match(noticeMail(sender,"review",77).text,/\/orders\/77/);
  assert.doesNotMatch(noticeMail(sender,"review",null).html,/null|#-/);
});
test("Sign-in and binding codes stay out of subjects, previews and links",()=>{
  for (const language of [true,false]) for(const purpose of ["login","bind","link"]) {
    const mail=codeMail(sender,"012345",purpose,language,"Apple ID");
    verify(mail);
    assert.doesNotMatch(mail.subject+mail.html.split("</div>")[0],/012345/);
    assert.doesNotMatch(mail.html,/href=/);
    for (const part of [mail.html,mail.text]) {
      assert.match(part,/012345/);
      assert.match(part,/10 (minutes|分钟)/);
    }
  }
});

import {destination} from "../apps/worker/auth/http.js";
test("transaction links survive sign-in without allowing arbitrary redirect parameters",()=>{
  for(const event of Object.keys(messages)){
    const mail=noticeMail(sender,event,42);
    const link=new URL(mail.text.match(/https:\/\/[^\s]+/)[0]);
    assert.equal(destination(link.pathname+link.search),link.pathname+link.search,event);
  }
  for(const bad of ["/my/orders?match=0","/my/orders?match=12&next=https://example.invalid",
    "/my/balance?view=activity&ref=1#bad","//example.invalid","/my/orders?tab=invites&q=-1"])
    assert.equal(destination(bad),"/my");
});
