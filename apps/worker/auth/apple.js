import { importPKCS8, SignJWT } from "jose";

// Cloudflare secrets can be pasted as PEM, escaped text or base64-encoded PEM/DER.
// Accept only an EC PKCS#8 key that WebCrypto can actually import and sign with.
function normalizeKey(input){
  if(typeof input!=="string" || input.length>8192) return null;
  const unwrap=s=>s.trim().replace(/^(["'`])([\s\S]*)\1$/,"$2").replace(/\\+r\\+n|\\+n|\r\n?/g,"\n").trim();
  let value=unwrap(input);
  const header="-----BEGIN PRIVATE KEY-----", footer="-----END PRIVATE KEY-----";
  if(!value.startsWith(header)){
    const encoded=value.replace(/\s/g,"");
    if(!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return null;
    try {
      const decoded=atob(encoded);
      if(decoded.trim().startsWith(header)) value=unwrap(decoded);
      else if(decoded.charCodeAt(0)===48) value=header+encoded+footer;
      else return null;
    } catch {return null;}
  }
  if(!value.endsWith(footer)) return null;
  const data=value.slice(header.length,-footer.length).replace(/\s/g,"");
  if(!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return null;
  return [header,...data.match(/.{1,64}/g),footer].join("\n");
}

export function appleSettings(env) {
  const team=env.APPLE_TEAM_ID?.trim(), kid=env.APPLE_KEY_ID?.trim();
  const pem=normalizeKey(env.APPLE_PRIVATE_KEY);
  if (!/^[A-Z0-9]{10}$/.test(team??"") || !/^[A-Z0-9]{10}$/.test(kid??"") || !pem) return null;
  return {team,kid,pem};
}

export async function appleSecret({team,kid,pem},id) {
  const key=await importPKCS8(pem,"ES256");
  const issued=Math.floor(Date.now()/1000);
  return new SignJWT({}).setProtectedHeader({alg:"ES256",kid})
    .setIssuer(team).setSubject(id).setAudience("https://appleid.apple.com")
    .setIssuedAt(issued).setExpirationTime(issued+300).sign(key);
}
