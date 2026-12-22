import { listingId } from "../listings/service.js";
import { json, now, requireCondition } from "../worker/auth/http.js";
import { currentUser } from "../worker/auth/users.js";
import { cancelMatch, confirmQuote, expireQuotes, matchListing, submitQuote } from "./store.js";

export async function changeMatch(context, body, action) {
  const user = await currentUser(context);
  requireCondition(user, 401, "login_required");
  requireCondition(user.email, 403, "verify_email");
  const { db } = context;
  const id = listingId(typeof body.id === "number" ? String(body.id) : body.id);
  const time = now();
  let result;
  if (action === "match") {
    const contact = typeof body.contact==="string" ? body.contact.trim() : "";
    requireCondition(contact.length>0 && contact.length<=120,400,"match_contact");
    requireCondition(["Telegram","WhatsApp","Wechat","QQ"].includes(body.contactType),400,"match_type");
    await expireQuotes(db, time);
    result = await matchListing(db, id, user.id, time, body.contactType+" · "+contact,body.revision??"0");
  } else if (action === "quote") {
    const price=body.price;
    requireCondition((typeof price==="string" || typeof price==="number") &&
      /^(0|[1-9][0-9]{0,8})(\.[0-9]{1,2})?$/.test(String(price)),400,"invalid");
    const [whole,fraction=""]=String(price).split(".");
    const cents=Number(whole+fraction.padEnd(2,"0"));
    requireCondition(cents>0,400,"invalid");
    result=await submitQuote(db,id,user.id,cents,time);
  } else if (action === "confirm") {
    const revision=body.revision;
    requireCondition((typeof revision==="number" || typeof revision==="string") &&
      /^[1-9]\d*$/.test(String(revision)) && Number.isSafeInteger(Number(revision)),400,"invalid");
    result=await confirmQuote(db,id,user.id,Number(revision),time);
  } else {
    result = await cancelMatch(db, id, user.id, time);
  }
  requireCondition(result, 409, "match_state");
  return json({ ok: true, destination: "/my/orders" });
}
