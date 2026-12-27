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

// Only claims returned by jwtVerify are passed here. Never trust the HTML form's user field.
export function appleMailbox(payload) {
  if (typeof payload.email!=="string" || !payload.email.trim()) return {email:null,reason:"missing"};
  if (![true,"true"].includes(payload.email_verified)) return {email:null,reason:"unverified"};
  const address=payload.email.trim().toLowerCase();
  if(address.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return {email:null,reason:"invalid"};
  // A relay alias cannot establish ownership of the mailbox behind it.
  if([true,"true"].includes(payload.is_private_email) || address.endsWith("@privaterelay.appleid.com")) return {email:null,reason:"relay"};
  return {email:address,reason:"verified"};
}

export function appleLinks(db,subject,email){
  if(!email) return [];
  const target=`SELECT u.id FROM users u WHERE u.email=?2 AND u.frozen=0
    AND NOT EXISTS(SELECT 1 FROM oauth_identities i WHERE i.provider='apple' AND i.user_id=u.id)`;
  return [
    db.prepare(`UPDATE oauth_identities SET user_id=(${target})
      WHERE provider='apple' AND subject=?1 AND EXISTS(${target})
        AND user_id IN (SELECT a.id FROM users a WHERE a.frozen=0 AND a.registration_method='apple'
          AND a.email IS NULL AND a.username='' AND a.account_label='' AND a.password_hash IS NULL
          AND (SELECT count(*) FROM oauth_identities WHERE user_id=a.id)=1
          AND NOT EXISTS(SELECT 1 FROM orders WHERE buyer=a.id OR seller=a.id)
          AND NOT EXISTS(SELECT 1 FROM invitations WHERE creator=a.id OR recipient=a.id)
          AND NOT EXISTS(SELECT 1 FROM listings WHERE owner_id=a.id)
          AND NOT EXISTS(SELECT 1 FROM listing_matches WHERE matcher_id=a.id)
          AND NOT EXISTS(SELECT 1 FROM staging_credits WHERE user_id=a.id)
          AND NOT EXISTS(SELECT 1 FROM withdrawals WHERE applicant=a.id)
          AND NOT EXISTS(SELECT 1 FROM deposit_actions WHERE beneficiary=a.id)
          AND NOT EXISTS(SELECT 1 FROM settlements WHERE beneficiary=a.id))`).bind(subject,email),
    db.prepare(`INSERT INTO oauth_identities(provider,subject,user_id)
      SELECT 'apple',?1,id FROM (${target})
      WHERE NOT EXISTS(SELECT 1 FROM oauth_identities WHERE provider='apple' AND subject=?1)`).bind(subject,email)
  ];
}
