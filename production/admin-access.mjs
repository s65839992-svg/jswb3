// Private admin entry only. Successful Access authentication never grants an app session.
import {createRemoteJWKSet,jwtVerify} from "jose";
let cache;
function keysFor(issuer){
  if(cache?.issuer!==issuer)cache={issuer,keys:createRemoteJWKSet(new URL(issuer+"/cdn-cgi/access/certs"))};
  return cache.keys;
}
export async function adminIdentity(request,env,resolve=keysFor){
  const {ACCESS_TEAM:team,ACCESS_AUD:audience,OWNER_EMAIL:owner,REVIEWER_EMAIL:reviewer}=env;
  if(new URL(request.url).origin!=="https://admin.jswb3.dev" ||
    typeof team!=="string" || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(team) ||
    typeof audience!=="string" || !/^[a-f0-9]{64}$/.test(audience) ||
    ![owner,reviewer].every(x=>typeof x==="string" && /^[a-z0-9.]+@gmail\.com$/.test(x)) ||
    owner.replaceAll(".","")===reviewer.replaceAll(".",""))return null;
  const assertion=request.headers.get("Cf-Access-Jwt-Assertion");
  if(!assertion)return null;
  const issuer="https://"+team+".cloudflareaccess.com";
  try{
    const {payload}=await jwtVerify(assertion,resolve(issuer),{issuer,audience,algorithms:["RS256"],requiredClaims:["exp","iat","sub","email"]});
    if(typeof payload.sub!=="string" || !payload.sub || payload.iat>Date.now()/1000 || payload.type!=="app")return null;
    if(payload.email===owner)return "owner";
    if(payload.email===reviewer)return "reviewer";
  }catch{}
  return null;
}
