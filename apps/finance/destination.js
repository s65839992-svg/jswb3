import { clean,requireCondition } from "../worker/auth/http.js";
import { displayAddress } from "../orders/chain.js";

export async function destination(network,input) {
  const address=clean(input,64);
  if(network==="BEP20") {
    requireCondition(/^0x[\da-f]{40}$/i.test(address),400,"address_invalid");
    return address.toLowerCase();
  }
  const alphabet="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  requireCondition(/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address),400,"address_invalid");
  let value=0n;
  for(const char of address) value=value*58n+BigInt(alphabet.indexOf(char));
  const hex="0x"+value.toString(16).slice(2,-8);
  requireCondition(/^0x[\da-f]{40}$/.test(hex)&&await displayAddress(network,hex)===address,400,"address_invalid");
  return hex;
}
