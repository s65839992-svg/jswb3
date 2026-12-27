export const adminStyles = `
body:has(.rail){background:#f7f8f4;color:#172921;font:15px/1.55 Inter,"PingFang SC",system-ui,sans-serif}
.rail{background:#133529;overflow:auto;scrollbar-width:thin}
.rail strong{display:flex;align-items:center;gap:6px}
.rail strong img{width:32px;filter:brightness(0) invert(1)}
.rail>small{color:#b8d1bd;padding:4px 11px}
.task{display:grid;grid-template-columns:1fr auto auto;align-items:center;gap:10px}
.task time{font-size:13px}
.rail strong{font-size:1.45rem;letter-spacing:-.04em}
.rail a{padding:9px 11px}
.rail a[aria-current]{font-weight:740}
.rail~header,.rail~main{width:min(94%,1344px)}
.rail~header{justify-content:flex-end;gap:12px;color:#596860;border-bottom:1px solid #dce4dc}
.rail~header form{margin-right:auto}
.operator-panel{flex:1 1 270px;min-width:0;overflow-wrap:anywhere;color:#133529}
.operator-panel details{font-size:14px;margin:4px 0 0}
.operator-panel summary{cursor:pointer;font-weight:600}
.operator-role{display:inline-block;max-width:100%;border-radius:8px;padding:2px 10px;background:#d9f1e6;color:#104631;font-weight:700}
.rail~main .operator-warning{padding:12px 14px;background:#fff5da;border-left:4px solid #ae6108;color:#713709;overflow-wrap:anywhere}
.rail~main .operator-line{font-size:14px;font-weight:600;color:#154d39;overflow-wrap:anywhere}
.rail~main h1{font-size:clamp(24px,3vw,34px);letter-spacing:-.03em}
.rail~main h2{font-size:17px;margin:0 0 12px}
.rail~main :is(section,article,.metric){border-color:#dce4dc;border-radius:13px}
.rail~main a{text-underline-offset:3px}
.rail~main :is(.intro,small,time){color:#596860}
.rail~main .metric{margin:0;padding:17px;color:#154d39}
.metric b{font-variant-numeric:tabular-nums}
.metric:hover,.task:hover{background:#e8f2e8}
.desk>*{min-width:0}
.desk dl{grid-template-columns:1fr 1fr}
.desk dd{text-align:right}
.desk dt,.desk dd{padding-block:8px;border-bottom:1px solid #dce4dc}
.rail~main :is(form[method=get],form[data-search],.filters){display:flex;align-items:end;gap:10px;flex-wrap:wrap;padding:15px;margin:15px 0;background:white;border:1px solid #dce4dc;border-radius:13px}
.rail~main :is(form[method=get],form[data-search],.filters)>:is(label,select){flex:1 1 145px;min-width:0;margin:0;font-size:13px;color:#596860}
.rail~main :is(form[method=get],form[data-search],.filters)>label:has(input){flex-grow:2}
.rail~main :is(input:not([type=checkbox]),select){font-size:15px;min-height:42px;border:1px solid #ccd9cf;border-radius:9px;padding:8px 11px;background:white;color:#172921}
.rail~main form:is([method=get],[data-search],.filters) :is(input,select){max-width:none}
.rail~main :is(label,form,article,details,div){min-width:0}
.rail~main :is(button,.add),.rail~header button{display:inline-flex;justify-content:center;align-items:center;min-height:42px;padding:8px 15px;background:#154d39;color:white;border:1px solid transparent;border-radius:9px;text-decoration:none;font-weight:650}
.rail~main :is(button[data-page],summary),.rail~header button{background:white;color:#154d39;border-color:#dce4dc}
.rail~main summary{font-weight:650;cursor:pointer;padding:9px 0}
.rail~main summary small{float:right}
.rail~main .entry{border-top:1px solid #dce4dc;padding-block:6px}
.rail~main :is(.record-summary,.balances){display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,145px),1fr));gap:8px}
.rail~main :is(.record-summary,article,.balances)>p{background:#f7f8f4;border-radius:8px;padding:9px 12px;margin:5px 0;font-size:14px;overflow-wrap:anywhere}
.rail~main :is(article,.balances)>p>span:first-child{color:#596860;font-size:13px}
.rail~main .balances p{font-size:19px;font-weight:700}
.rail~main .balances span{display:block;font-weight:500}
.rail~main [data-list]>h2{display:none}
.rail~main .records article{padding:11px 14px}
.rail~main :is(.records,article) form{margin-block:10px}
.rail~main [data-owner-only]{grid-column:1/-1;min-width:0;border:1px solid #b9d6b1;border-radius:12px;padding:12px;background:#eff7ec}
.rail~main [data-owner-only] legend{font-weight:700;color:#154d39}
.rail~main [data-owner-only] p{margin:0 0 10px;font-size:14px}
.rail~main [data-api="/api/admin/role"]{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,185px),1fr));gap:8px}
.rail~main [data-api="/api/admin/role"] label:has(input[type=checkbox]){background:#f7f8f4;padding:10px;border-radius:8px;margin:0}
.rail~main [data-api="/api/admin/role"] label:has(input:not([type=checkbox])){grid-column:1/-1}
.rail~main :is(output:empty,[hidden]){display:none}
.rail~main [data-page]:disabled{opacity:.45;cursor:default}
.rail~main [data-pagination]{display:inline-block;margin-right:1em}
.rail~main #create{scroll-margin:18px}
.rail~main :focus-visible,.rail :focus-visible{outline:3px solid #6d9c42;outline-offset:3px}
@media(min-width:850px){
 .rail{padding:20px 14px}
 .rail~main:has(.add)>h1{display:inline-block;margin-right:20px}
 .rail~main>article{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}
 .rail~main>article>:not(p){grid-column:1/-1}
 .rail~main>article>p{margin:0}
}
@media(max-width:849px){
 body:has(.rail){display:flex;flex-direction:column}
 .rail~header{order:-1;border:0}
 .rail{align-items:center;background:none;padding:3px 12px;gap:6px}
 .rail strong,.rail>small{display:none}
 .rail a{color:#172921;background:white;border:1px solid #dce4dc;font-size:14px;padding:7px 10px}
 .task{grid-template-columns:1fr auto}
 .task time{grid-area:2/1}
 .task>span{grid-area:1/2/3/3}
 .rail~header b{width:100%}
 .rail~header{font-size:13px;justify-content:flex-start}
 .rail~main :is(form[method=get],form[data-search],.filters)>*{flex-basis:100%;width:100%}
 .rail~main :is(input:not([type=checkbox]),select){font-size:16px}
 .rail~main .record-summary{grid-template-columns:repeat(2,minmax(0,1fr))}
}

.rail~main .record-summary>p>small{display:block;color:#53685d;font-size:13px;margin-bottom:4px}
 .rail~main .record-summary>p>b{font-weight:600}
.rail~main .record-summary[data-kind=users]{grid-template-columns:minmax(0,1.6fr) minmax(0,1.5fr) repeat(3,minmax(0,1fr))}
@media(max-width:1100px){
 .rail~main .record-summary[data-kind=users]{grid-template-columns:repeat(2,minmax(0,1fr))}
 .rail~main .record-summary[data-kind=users]>p:first-child{grid-column:1/-1}
}
@media(max-width:480px){
 .rail~main .record-summary[data-kind=users]>p{padding:8px;margin:0}
}
`;

export const tradeStyles = `
.trade-tabs{display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:5px;background:#e7e9ea;border-radius:14px;margin-bottom:18px}
.trade-tabs a{background:#e7e9ea;display:grid;place-items:center;min-width:0;font-size:17px;color:#515961;line-height:1.3;text-align:center;text-decoration:none;padding:12px 4px;border-radius:10px;font-weight:650}
.trade-tabs a[aria-current=true]{background:#125947;color:white;box-shadow:0 3px 9px #123b292b;font-weight:750}
.payout-record{border:1px solid #dfe9e5;border-radius:18px;padding:clamp(14px,3vw,26px);background:white;margin:16px 0}
.payout-record h2{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;font-size:18px}
.payout-record .money-line{display:grid;grid-template-columns:minmax(105px,30%) minmax(0,1fr);gap:12px;margin:0;padding:12px 0;border-bottom:1px solid #edf1ef;font-size:14px;color:#526961}
.payout-record .money-line b,.balances .money-line b{display:block;color:#142f27;font-variant-numeric:tabular-nums;overflow-wrap:anywhere;font-weight:600}
.payout-record details{margin-top:16px;color:#405c52}
[data-case-contact] label[hidden]{display:none}
@media(max-width:520px){.payout-record .money-line{grid-template-columns:1fr;gap:4px}}

.order-regions .countries{margin:10px 0}
.order-regions .country-set{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.order-regions .country-set b{color:#186146;letter-spacing:.04em}
.payout-record .payout-amount{background:#eff7f3;border-radius:14px;padding:14px 18px;margin:14px 0}
.payout-record .payout-amount .money-line:last-child b{font-size:1.18rem;color:#135941}
.payout-record .payout-amount .money-line:last-child{border:0}
.payout-record details p{border-left:3px solid #aacdbe;padding:6px 12px;font-size:14px;line-height:1.6}
.payout-record summary{cursor:pointer;font-weight:650}
.order-regions .region-heading,.order-regions .countries{grid-column:1/-1;text-align:left;min-width:0}
.order-regions .country-set>span{overflow-wrap:anywhere;text-align:left}
.payout-record details time{display:block;font-size:13px;color:#53635b;font-variant-numeric:tabular-nums}
.escrow-floor{font-size:13px;line-height:1.45;color:#53635b;overflow-wrap:anywhere}
@media(max-width:800px){
 .order-regions .country-set{gap:4px}
 .order-regions .country-set>span{flex-direction:column;align-items:center;gap:4px;padding:6px 2px;font-size:13px;text-align:center}
}
body select:not([multiple]):not([size]),body select[size="1"]:not([multiple]){
 appearance:none;-webkit-appearance:none;padding-inline:14px 40px;
 background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath d='M1 1.5 6 6.5 11 1.5' fill='none' stroke='%23364d41' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
 background-repeat:no-repeat;background-position:right 14px center
}
@media(forced-colors:active){body select:not([multiple]):not([size]),body select[size="1"]:not([multiple]){appearance:auto;background-image:none;padding-inline:14px}}
main form+form,.rail~main .entry form+form{margin-block-start:12px}
main form>button+button{margin-inline-start:8px}
.rail~main .balances>a{display:flex;margin:5px 0;border:1px solid #96b6a4;border-radius:8px;text-decoration:none;min-width:0}
.rail~main .balances>a:hover{background:#eef6ef}
.rail~main .balances>a p{margin:0;padding:8px 11px;min-width:0;overflow-wrap:anywhere}
.rail~main .balances>a p>span{font-size:13px;color:#154d39;text-decoration:underline;text-underline-offset:3px}
`;
