// Amounts arrive as integer micro-units or exact decimal integer strings.
export function money(value){
  if(typeof value==="number"?!Number.isSafeInteger(value):typeof value!=="string"||!/^(-?)(0|[1-9]\d*)$/.test(value))
    throw new TypeError("invalid micro-units");
  const n=BigInt(value),digits=String(n<0n?-n:n).padStart(7,"0");
  return (n<0n?"-":"")+digits.slice(0,-6)+"."+digits.slice(-6);
}
export const sharedStyle=`
:root{--ink:#123449;--teal:#07675d;--line:#d8e5e7;--paper:#f2f6f8}
*{box-sizing:border-box}
html{scroll-padding-top:76px}
body{background:var(--paper);color:var(--ink);line-height:1.6;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
body>header{background:linear-gradient(120deg,#10334a,#125456);color:white;border-radius:18px}
section,body>article,body>form,body>fieldset{background:white;border:1px solid var(--line);border-radius:16px;padding:18px;margin:14px 0}
body>form,body>fieldset{min-width:0}
h1,h2,h3{line-height:1.35;letter-spacing:-.015em}
a{color:var(--teal);text-underline-offset:4px}
header a{color:white}
button,input:not([type=checkbox]),select,textarea{font:inherit;min-height:44px;max-width:100%;border-radius:9px}
button{cursor:pointer}button:disabled{cursor:default}
button[value=reject]{border:1px solid #d8aaa0}
input[type=checkbox]{width:20px;height:20px;vertical-align:middle}
:focus-visible{outline:3px solid #d78518;outline-offset:3px}
section:target{outline:2px solid var(--teal)}
.shortcuts{display:flex;flex-wrap:wrap;gap:6px;padding:6px;margin:10px 0;background:white;border-radius:14px;justify-content:start}
.shortcuts a{display:flex;align-items:center;float:none;min-height:44px;padding:8px 12px;text-decoration:none;background:#e7f5f1;color:#07584f;border-radius:10px}
.shortcuts a:hover{background:#d2eee6}
@media(max-width:560px){
 body{padding:12px 12px calc(30px + env(safe-area-inset-bottom));margin:0 auto;font-size:16px}
 body>header,body>section,body>article,body>form,body>fieldset{padding:14px}
 h1{font-size:23px}h2{font-size:18px}
 form button,fieldset button{margin:5px 0;width:100%}
 .shortcuts{position:static;display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
 .shortcuts a{justify-content:center;font-size:14px;text-align:center;padding:6px}
 dd{overflow-wrap:anywhere}
}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
`;
