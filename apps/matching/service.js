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
  } else if (action === "quote" || action === "confirm") {
    const input = action === "quote" ? body.price : body.revision;
    requireCondition((typeof input === "number" || typeof input === "string") && /^\d+$/.test(String(input)), 400, "invalid");
    const value = Number(input);
    requireCondition(Number.isSafeInteger(value) && value > 0, 400, "invalid");
    if (action === "quote") requireCondition(value <= 999999999,400,"invalid");
    result = action === "quote"
      ? await submitQuote(db, id, user.id, value, time)
      : await confirmQuote(db, id, user.id, value, time);
  } else {
    result = await cancelMatch(db, id, user.id, time);
  }
  requireCondition(result, 409, "match_state");
  return json({ ok: true, destination: "/my/orders" });
}
