import {digest,randomToken} from "./crypto.js";
import {cookie,cookieValue,destination,json,now,requireCondition,sessionDurations,sessionCookie} from "./http.js";
import {versions} from "../../ui/legal.js";

const name="jswb3_registration";
const ttl=600;

// Pending identities never receive an authenticated session until both drafts are confirmed.
export async function finishSignIn(context,id,next){
  const {db,url}=context;
  const target=destination(next);
  const pending=await db.prepare("SELECT 1 FROM s1_registration WHERE user_id=? AND confirmed_at IS NULL").bind(id).first();
  const headers=new Headers({"Cache-Control":"no-store","Referrer-Policy":"no-referrer"});
  if(!pending){
    headers.append("Set-Cookie",await sessionCookie(context,"user",id));
    headers.append("Set-Cookie",cookie(url,name,"",0));
    return {headers,target};
  }
  const token=randomToken();
  const result=await db.prepare("UPDATE s1_registration SET challenge=?,expires_at=? WHERE user_id=? AND confirmed_at IS NULL")
    .bind(await digest(token),now()+ttl,id).run();
  requireCondition(result.meta.changes===1,409,"registration_expired");
  headers.append("Set-Cookie",cookie(url,name,token,ttl));
  return {headers,target:"/register/confirm?next="+encodeURIComponent(target)};
}

export async function registrationKey({request}){
  const token=cookieValue(request,name);
  return token&&/^[A-Za-z0-9_-]{43}$/.test(token)?digest(token):null;
}

export async function confirmRegistration(context,body){
  const {db,url}=context;
  requireCondition(body.terms==="on"&&body.privacy==="on",400,"registration_required");
  requireCondition(body.termsVersion===versions.terms&&body.privacyVersion===versions.privacy,409,"registration_changed");
  const key=await registrationKey(context);
  requireCondition(key&&body.challenge===key,401,"registration_expired");
  const token=randomToken();
  const seconds=sessionDurations.user;
  const [session]=await db.batch([
    db.prepare(`INSERT INTO sessions(digest,kind,actor,expires_at)
      SELECT ?,'user',r.user_id,unixepoch()+? FROM s1_registration r JOIN users u ON u.id=r.user_id
      WHERE r.challenge=? AND r.expires_at>unixepoch() AND r.confirmed_at IS NULL AND u.frozen=0`)
      .bind(await digest(token),seconds,key),
    db.prepare(`UPDATE s1_registration SET challenge=NULL,expires_at=NULL,terms_version=?,privacy_version=?,confirmed_at=unixepoch()
      WHERE challenge=? AND changes()=1`).bind(versions.terms,versions.privacy,key)
  ]);
  requireCondition(session.meta.changes===1,401,"registration_expired");
  const headers=new Headers();
  headers.append("Set-Cookie",cookie(url,"jswb3_user",token,seconds));
  headers.append("Set-Cookie",cookie(url,name,"",0));
  return json({ok:true,destination:destination(body.destination)},200,headers);
}
