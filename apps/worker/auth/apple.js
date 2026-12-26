import { importPKCS8, SignJWT } from "jose";

export function appleSettings(env) {
  const team=env.APPLE_TEAM_ID?.trim(), kid=env.APPLE_KEY_ID?.trim();
  const pem=env.APPLE_PRIVATE_KEY?.trim().replace(/\\r\\n|\\n/g,"\n").replace(/\r\n/g,"\n");
  if (!/^[A-Z0-9]{10}$/.test(team??"") || !/^[A-Z0-9]{10}$/.test(kid??"") ||
      !pem?.startsWith("-----BEGIN PRIVATE KEY-----") || !pem.endsWith("-----END PRIVATE KEY-----")) return null;
  return {team,kid,pem};
}

export async function appleSecret({team,kid,pem},id) {
  const key=await importPKCS8(pem,"ES256");
  const issued=Math.floor(Date.now()/1000);
  return new SignJWT({}).setProtectedHeader({alg:"ES256",kid})
    .setIssuer(team).setSubject(id).setAudience("https://appleid.apple.com")
    .setIssuedAt(issued).setExpirationTime(issued+300).sign(key);
}
