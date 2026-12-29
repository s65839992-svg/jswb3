// Only reviewed names and types may be inherited. Do not log keys or values.
const expected=new Map();
for(const name of [
  "ADMIN_BOOTSTRAP_TOKEN","ADMIN_TOTP_KEY","APPLE_PRIVATE_KEY","AUTH_CODE_KEY",
  "BEP20_RPC","TRC20_RPC","GOOGLE_CLIENT_SECRET","RESEND_API_KEY",
  ...["GITHUB","TELEGRAM","X"].flatMap(p=>["CLIENT_ID","CLIENT_SECRET","REDIRECT_URI"].map(k=>p+"_"+k))
])expected.set(name,"secret_text");
for(const name of [
  "APPLE_CLIENT_ID","APPLE_KEY_ID","APPLE_REDIRECT_URI","APPLE_TEAM_ID","AUTH_EMAIL_FROM",
  "GOOGLE_CLIENT_ID","GOOGLE_OAUTH_ENABLED","GOOGLE_REDIRECT_URI",
  ...["BEP20","TRC20"].flatMap(p=>["ADDRESS","TOKEN","START_BLOCK"].map(k=>p+"_"+k))
])expected.set(name,"plain_text");
expected.set("DB","d1");

export function checkedBindings(bindings){
  if(bindings.length!==expected.size || new Set(bindings.map(b=>b.name)).size!==expected.size ||
     bindings.some(({name,type})=>!expected.has(name)||expected.get(name)!==type)){
    throw Error("Unexpected staging binding set. Review names and types before deployment.");
  }
  for(const provider of ["google","apple"]){
    const callback=bindings.find(b=>b.name===provider.toUpperCase()+"_REDIRECT_URI");
    if(callback.text!=="https://jswb3-staging.bitmorgan.workers.dev/auth/"+provider+"/callback")
      throw Error("Unexpected staging OAuth callback");
  }
  return bindings.map(({name})=>({name,type:"inherit"}));
}
