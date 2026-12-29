export const styles = `
.legal{max-width:760px;margin:24px auto;line-height:1.8;overflow-wrap:anywhere}
.legal h2{margin-top:1.6em}.legal label{display:flex;align-items:flex-start;gap:8px;min-height:44px}
.legal input[type=checkbox]{width:18px;height:18px;flex:none;margin-top:5px}
footer nav{flex-wrap:wrap;white-space:normal}

:root{color-scheme:light;--paper:#f7f8f4;--white:#fff;--ink:#172921;--muted:#596860;--line:#dce4dc;--green:#154d39;--leaf:#dfff8e;--mint:#e8f2e8;--amber:#fff2cf;font:15px/1.55 "Inter","PingFang SC","Microsoft YaHei",sans-serif}
.brand{font-size:23px;font-weight:860;letter-spacing:-.8px;display:inline-flex;align-items:center;gap:9px;white-space:nowrap}
.mark{width:36px;height:30px;flex:0 0 36px;position:relative;display:block;overflow:hidden}
.mark img{position:absolute;width:56px;height:auto;max-width:none;left:-10px;top:-4px}
.hero{position:relative;overflow:hidden;background:#153c31;color:white;border-radius:18px;display:grid;grid-template-columns:1.15fr .85fr;align-items:center;padding:42px 44px;gap:24px;min-height:312px}
.hero h1{font-size:clamp(29px,3.5vw,50px);margin:9px 0;letter-spacing:-.035em;line-height:1.16;text-wrap:balance;overflow-wrap:anywhere}
.hero p,.hero .eyebrow{color:#cfdfd4}
.hero-art{position:relative;min-height:220px;background:repeating-linear-gradient(0deg,transparent 0 26px,#ffffff14 27px 28px),repeating-linear-gradient(90deg,transparent 0 26px,#ffffff14 27px 28px);border-radius:14px;display:grid;place-items:center}
.art-card{width:min(268px,94%);transform:rotate(-7deg);padding:20px;border-radius:15px;background:#dfff8e;color:#193928;box-shadow:14px 16px 0 #56916c,27px 30px 0 #1e5e46}
.art-card strong{display:block;font:800 32px/1.2 ui-monospace,monospace;margin:12px 0}
.art-card>span{font-weight:700}
.art-card>div{border-top:1px solid #234b3644;padding-top:8px}
.eyebrow{font-size:12px;letter-spacing:.12em;font-weight:750;color:var(--muted)}
body{color:var(--ink);background:var(--paper);font:inherit;--gap:16px;--radius:12px}
header,main,footer>div{width:min(1240px,100% - 36px);margin:auto}
.top,footer{background:white;border-block:1px solid var(--line)}
header{min-height:74px;padding:10px 0;gap:8px}
main{margin:28px auto 48px;border-color:var(--line)}
a{color:var(--green)}
.top a,footer a,.home a,.map a{text-decoration:none;color:inherit}
.top nav,.tools{display:flex;align-items:center;gap:8px;font-weight:600}
.top nav a,summary,.map a{display:block;padding:10px;border-radius:8px;cursor:pointer}
summary{list-style:none}
summary::-webkit-details-marker{display:none}
.top nav a:hover,summary:hover,details[open] summary,[aria-current],.map a:hover{background:var(--mint);color:var(--green)}
details{position:relative}
#personal>div{position:absolute;z-index:5;right:0;top:100%;background:white;box-shadow:0 6px 28px #15292122;width:150px;padding:6px;border-radius:var(--radius)}
:focus-visible{outline:3px solid #db8414;outline-offset:2px}
input,select,button,.btn{border:1px solid var(--line);border-radius:8px;padding:10px 14px;max-width:100%;min-width:0}
button,.btn{display:inline-block;font-weight:650;background:var(--green);color:white;cursor:pointer}
.tools button,.btn,.hero a.btn{background:white;color:var(--ink)}
.tools .primary{background:var(--green);color:white}
.tools output:empty{display:none}
button:hover,.btn:hover{filter:brightness(.93)}
main.home{background:none;padding:0;border:none}
.home section{margin:0;border:0}
.hero a.lime{background:var(--leaf)}
.hero a.art-card{color:var(--ink)}
.home section+section{padding-top:28px}
.between,.intro{display:flex;align-items:center;gap:12px}
.between{justify-content:space-between}
h2{margin:0;font-size:1.45rem}
.shelf{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--gap)}
.tile{display:grid;gap:14px;align-content:space-between;background:white;padding:18px;border:1px solid var(--line);border-radius:var(--radius)}
.tile:hover{border-color:var(--green)}
.tile strong{font-size:1.08rem}
.tile small,footer small{color:var(--muted)}
.intro small{display:block}
.intro b{flex:none;width:42px;line-height:42px;text-align:center;border-radius:10px;background:var(--mint)}
.tile:nth-child(2) b{background:#e6f0f6}
.tile:nth-child(3) b{background:var(--amber)}
em{display:inline-block;background:var(--mint);color:var(--green);font-weight:600;border-radius:20px;padding:3px 9px;font-style:normal;font-size:.82rem}
.tile .between{border-top:1px solid var(--line);padding-top:10px}
.tile .btn{flex:none}
footer .between{flex-wrap:wrap;padding:22px 0}
@media(max-width:1050px){
  header nav{order:3;width:100%;justify-content:space-between}
  .hero{padding:28px}
  .shelf{grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr))}
}
@media(max-width:680px){
  header,main,footer>div{width:calc(100% - 28px)}
  main{margin-top:16px}
  .brand{font-size:19px;gap:3px}
  .hero{grid-template-columns:1fr;padding:23px;gap:14px}
  .hero-art{min-height:184px}
  .art-card{width:min(218px,90%);padding:12px;font-size:14px}
  .art-card strong{font-size:24px;margin:8px 0}
  .top nav,.tools{gap:3px;font-size:13px;flex-wrap:nowrap}
  .top nav a,summary{padding:9px 3px;text-align:center}
  .btn,.tools button,.hero a.btn{padding:10px 8px;font-size:13px}
  h2{font-size:1.15rem}
  .tile{padding:14px}
  .shelf{grid-template-columns:1fr;gap:10px}
}
@media(max-width:370px){
  .top nav,.tools,.tools .btn{font-size:12px}
  .tools button,.tools .btn{padding-inline:5px}
  .hero{padding:16px}
}

main:has(.filters,.listing-detail,[data-listing-form]:not([data-invite]),.shelf){background:none;border:0;padding:0}
main .tile{color:inherit;text-decoration:none;min-width:0}
main .btn.primary{background:var(--green);color:white;text-decoration:none;flex:none}
.filters,.pairs,.listing-detail{display:grid;gap:var(--gap)}
.filters{grid-template-columns:2fr 1fr 1fr auto;align-items:end;margin-bottom:18px}
.filters label,.notice{margin:0}
.filters input[type=search],.filters select,.pairs input:not([type=checkbox]),.pairs select{max-width:none;margin-top:5px}
#results nav{margin-top:20px}
.pairs{grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 20px}
.pairs fieldset{grid-column:1/-1;margin-inline:0;border-color:var(--line)}
.pairs [hidden]{display:none}
.pairs small{color:var(--muted)}
[data-listing-form]:not([data-invite]),.listing-detail section,.listing-detail aside,.notice{padding:clamp(14px,2vw,28px);background:white;border:1px solid var(--line);border-radius:var(--radius)}
[data-listing-form]:not([data-invite]), [data-listing-form]:not([data-invite]) h2{margin-top:20px}
[data-listing-form]:not([data-invite]) textarea{display:block;width:100%;font:inherit;padding:10px;border:1px solid var(--line);border-radius:8px;resize:vertical}
.notice{background:#fff2cf;border-color:#f5de9d;margin-bottom:12px}
.notice a{font-weight:700}
.listing-options input{accent-color:var(--green);width:17px;height:17px;vertical-align:middle}
.listing-options label{cursor:pointer}
.listing-options label:has(:disabled){opacity:.6;cursor:not-allowed}
.listing-detail{grid-template-columns:minmax(0,1.65fr) minmax(0,1fr);align-items:start}
.listing-detail section{margin:14px 0 0}
.listing-detail .support{background:#eff7ec;border-color:#b9d6b1}
.listing-detail aside strong:not(.trade-clock):not(.payment-warning){font-size:2rem;display:block}
.listing-detail aside a{display:inline-block;background:var(--green);color:white;padding:12px;border-radius:8px;text-decoration:none}
.description{white-space:pre-wrap}
.listing-detail dl{grid-template-columns:minmax(0,1fr) minmax(0,2fr);margin-bottom:0}
.listing-detail dd{text-align:right}
.listing-detail dt,.listing-detail dd{border-bottom:1px solid var(--line);padding:6px 0}
@media(max-width:760px){
  .filters,.pairs,.listing-detail{grid-template-columns:minmax(0,1fr);gap:10px}
  .filters input[type=search],.filters select,.pairs input:not([type=checkbox]),.pairs select,textarea{font-size:16px}
  .filters button,[data-listing-form]:not([data-invite]) button[type=submit]{width:100%}
  .listing-detail aside strong:not(.trade-clock):not(.payment-warning){font-size:1.6rem}
}
.shortcuts,.facts,.balances,.steps,.previews{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(100%,165px),1fr));margin:18px 0}
.shortcuts a,.balances p,.payout,.trade,#invites,#invites+section,.grid:has(#security) section{background:white;border:1px solid var(--line);border-radius:var(--radius);padding:16px;margin:10px 0;min-width:0}
.shortcuts a{background:var(--mint);color:var(--green);font-weight:700;text-decoration:none;margin:0}
.shortcuts a:hover,.steps .done{background:var(--leaf)}
.facts{background:var(--paper);padding:12px;border-radius:10px;font-size:.9rem}
.facts p{margin:0}
.facts p>span:first-child,.balances p>span:first-child{display:block;font-size:.82rem;color:var(--muted);font-weight:500}
.balances p{font-size:1.25rem;font-weight:750;margin:0}
.due-amount{font-size:1.18rem;font-weight:750;color:var(--green);background:var(--mint);padding:1px 12px;border-radius:10px}
.phase,.steps>span{display:inline-block;background:var(--amber);padding:5px 10px;border-radius:7px;font-size:.86rem}
.steps{grid-template-columns:repeat(5,minmax(0,1fr));gap:4px;text-align:center}
.steps>span{background:var(--mint);padding:6px 2px}
.payout summary{color:var(--green);cursor:pointer;font-weight:750}
.trade-clock{font-variant-numeric:tabular-nums;color:var(--green);font-size:1.3rem}
.previews img{width:100%;height:140px;object-fit:contain}
.listing-detail .trade{padding:0;border:0}
@media(max-width:600px){
  .shortcuts,.steps{display:flex;flex-wrap:wrap}
  .shortcuts a{flex:1 1 40%;padding:10px}
  .steps>span{flex:1 1 auto;padding:5px}
  .trade,#invites,#invites+section{padding:10px}
}
/* Listing details, escrow and personal activity */
main:has(.shortcuts,.balances,.case-list,[data-invite]){background:none;border:0;padding:0}
.detail-meta{margin:16px 0;color:var(--muted);gap:10px}
.detail-meta .phase,.verified{background:var(--mint);color:var(--green)}
.verified{display:inline-block;border-radius:6px;padding:4px 8px;font-size:12px;vertical-align:middle}
.offer,.escrow{grid-template-columns:minmax(0,1.7fr) minmax(0,1fr)}
.offer :is(section,aside),.escrow :is(section,aside){padding:17px;border-radius:13px}
main:has(.offer){width:min(1184px,100% - 56px)}
.offer-back{display:inline-block;text-decoration:none;font-weight:650;margin-bottom:13px}
.offer-head{display:flex;justify-content:space-between;align-items:center;gap:12px;margin:4px 0 22px}
.offer-head h1{font-size:36px;line-height:1.18;letter-spacing:-.035em;margin:0 0 7px}
.offer-head p{color:var(--muted);margin:0}
.offer-head .phase,.offer .verified{display:inline-flex;flex:none;font-weight:650;font-size:12px;padding:3px 8px;background:var(--mint);color:var(--green);border-radius:20px}
.offer-stack{display:grid;gap:14px;min-width:0}
.offer-stack section,.offer .notice{margin:0;min-width:0}
.offer .notice{padding:12px 14px;border:0;border-radius:9px;color:#624611}
.offer h2{font-size:23px;letter-spacing:-.025em;margin-bottom:12px}
.offer p{margin:0 0 15px}
.offer .amount{font:850 clamp(30px,5vw,46px)/1.2 ui-monospace,monospace;letter-spacing:-.06em}
.offer .unit,.offer-rows dt{color:var(--muted)}
.offer aside>p:last-child{margin-bottom:0}
.offer aside :is(button,a){padding:9px 14px;font-weight:650;border-radius:9px}
.offer .support{background:#f0f7ee;border-color:#89ac94}
.offer .support h2{display:flex;align-items:center;gap:8px;margin:0 0 10px}
.offer .support h3{font-size:15px;margin:12px 0 0;padding-top:10px;border-top:1px solid var(--line)}
.offer .contact-line{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:6px 0 0}
.offer .contact-line :is(button,a){border-radius:9px;padding:9px 14px;background:white;color:var(--ink);border:1px solid var(--line);font-weight:650;text-decoration:none}
.offer .contact-line :is(button,a):hover{background:var(--mint)}
.offer .offer-rows{display:block;margin:0}
.offer-rows>div{display:flex;justify-content:space-between;gap:10px}
.offer-rows>div+div{border-top:1px solid var(--line);padding-top:10px;margin-top:10px}
.offer-rows dt,.offer-rows dd{padding:0;border:0}
.offer-rows dt{font-weight:400}
.offer-rows dd{font-weight:700}
 .offer .offer-specs{margin-top:10px;border-top:1px solid var(--line);padding-top:10px}
.offer .region-heading,.offer .countries{grid-column:1/-1;border:0;text-align:left}
.offer .country-set{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,145px),1fr));gap:7px;margin:0 0 10px;padding:0}
.country-set>span{display:flex;align-items:center;gap:7px;background:#f1f6ef;border-radius:8px;padding:8px;min-width:0;font-size:14px}
.countries b{font:650 12px/1.6 ui-monospace,monospace;color:#154d39;background:#dcebdc;border-radius:5px;padding:1px 5px}
@media(max-width:950px){
 main:has(.offer){width:calc(100% - 36px)}
}
@media(max-width:680px){
 main:has(.offer){width:calc(100% - 28px);margin-top:16px}
 .offer-head{align-items:flex-start;flex-direction:column;margin-bottom:16px}
 .offer-head h1{font-size:29px}
 .offer h2{font-size:20px}
 .offer .offer-specs{gap:6px}
 .offer .country-set{grid-template-columns:repeat(2,minmax(0,1fr))}
 .offer :is(section,aside){padding:13px}
}
.offer output:empty,.escrow output:empty,.shortcuts~.grid output:empty{display:none}
.escrow #invites{margin-top:0}
[data-invite]{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;padding:clamp(14px,3vw,28px);background:white;border:1px solid var(--line);border-radius:13px;margin-top:16px}
[data-invite] :is(input:not([type=checkbox]),select,textarea){width:100%;max-width:none;margin-top:5px}
[data-invite] :is(.wide,p,button,output){grid-column:1/-1}
[data-invite] textarea{display:block;resize:vertical;font:inherit;padding:12px;border:1px solid var(--line);border-radius:9px}
[data-invite] input:read-only{background:var(--paper)}
[data-invite] p{padding:14px;border-radius:10px;background:var(--amber);margin:0}
.shortcuts{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));margin:12px 0 32px}
.shortcuts a{position:relative;background:white;border-radius:14px;color:var(--muted);font-size:14px;padding:18px;transition:background .15s}
.shortcuts b{display:block;margin-top:14px;color:var(--green);font-size:clamp(23px,2.3vw,32px);font-variant-numeric:tabular-nums;line-height:1.2}
.shortcuts a:after{content:"↗";position:absolute;bottom:17px;right:14px;color:var(--green)}
main:has(.shortcuts)>.between:first-of-type{background:var(--green);color:white;border-radius:14px;padding:20px;margin-bottom:24px}
main:has(.shortcuts)>.between:first-of-type strong{font-size:21px}
main:has(.shortcuts) .between h2{margin:0}
main:has(.shortcuts) .grid section{margin-top:12px}
main:has(.shortcuts) .grid :is(input:not([type=checkbox]),button){width:100%;max-width:none}
main:has(.balances) .balances{padding:0;border:none}
.balances p:first-child,.balances p:first-child>span:first-child{background:var(--green);color:white}
main:has(.balances)>article,.records>article,.case-list article,.trade{padding:17px;border:1px solid var(--line);border-radius:13px;background:white;margin:12px 0}
main:has(.balances)>article p,.trade p,.records article p{margin:6px 0}
main:has(.balances)>form[method=get]{display:flex;align-items:end;gap:10px;flex-wrap:wrap}
main:has(.balances)>form label{margin:0}
main:has(.balances)>p:has(a[href^="?view"]){display:flex;flex-wrap:wrap;gap:10px;align-items:center}
main:has(.balances)>p a[href^="?view"]{padding:9px 14px;background:var(--mint);border-radius:9px;text-decoration:none}
main:has(.filters) :is(#invites,#invites+section){background:none;border:0;padding:0}
main:has(.filters) .trade h2,.records h2,.case-list h2{font-size:18px;margin:0}
main:has(.filters) .between{gap:10px}
.records article form{margin-top:12px}
.records article button{background:white;border:1px solid var(--line);color:var(--green)}
@media(min-width:901px){
 .escrow aside{position:sticky;top:20px}
 .records article{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 15px;align-items:center}
 .records article form{grid-area:1/2/3/3;margin:0}
 .records article p{grid-column:1}
}
@media(max-width:900px){
 .offer,.escrow{grid-template-columns:minmax(0,1fr)}
 .shortcuts{grid-template-columns:repeat(3,minmax(0,1fr))}
}
@media(max-width:600px){
 .shortcuts{grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
 .shortcuts a{padding:12px}
 .shortcuts a:after{display:none}
 [data-invite]{grid-template-columns:minmax(0,1fr)}
 [data-invite] :is(input,textarea,select){font-size:16px}
 .offer :is(section,aside),.escrow :is(section,aside),.trade{padding:13px}
}
[data-listing-form] [aria-invalid=true]{border:2px solid #ae382e;background:#fff8f5;outline-color:#ae382e}
.field-error{display:block;margin-top:6px;color:#a3211c;font-weight:650;font-size:14px;line-height:1.5}
.region-search input[type=search]{width:100%;max-width:none;margin:6px 0;font-size:16px}
[data-matches]:not(:empty){display:block;margin:6px 0;color:var(--green)}
[data-multiple=regions] .listing-options{max-height:320px;overflow:auto;padding:5px}
.listing-options label[hidden],#trade-rules[hidden]{display:none}
[data-listing-form] .rule-toggle{border-radius:50%;width:28px;height:28px;min-width:28px;padding:0;line-height:1;font-size:18px;background:var(--mint);color:var(--green);border-color:#91b79f;vertical-align:middle}
.rule-toggle[aria-expanded=true]{box-shadow:0 0 0 3px #cce8ba}
#trade-rules{background:var(--mint);color:#163e31;margin:12px 0;padding:16px;border-radius:12px;border:0}
#trade-rules h3,#trade-rules p{margin:0 0 8px}
.escrow-order .listing-detail>section,.escrow-order>section{margin:0;padding:20px;border:1px solid var(--line);background:white;border-radius:13px}
.escrow-order>section{margin-top:16px}
.escrow-order .listing-detail h2{font-size:19px;margin:15px 0 10px}
.escrow-order .listing-detail p{border-bottom:1px solid var(--line);padding:10px 0;margin:0;overflow-wrap:anywhere;white-space:pre-wrap}
.escrow-order .listing-detail p>span:first-child{color:var(--muted)}
.escrow-order .listing-detail aside{background:#f1f7ee;padding:20px}
.escrow-order .listing-detail aside h2{margin-top:0}
.escrow-order .due-amount{background:var(--green);color:white;margin:12px 0}
.escrow-order .due-amount p>span:first-child{color:#e1f9b9}
.escrow-order .listing-detail aside form{margin-top:10px}
.escrow-order .listing-detail aside button{width:100%}
.escrow-order .trade-clock{display:block;font-size:24px}
@media(max-width:680px){
 .escrow-order .listing-detail>section,.escrow-order .listing-detail>aside,.escrow-order>section{padding:14px}
 .escrow-order .steps{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));font-size:12px}
 .escrow-order .steps>span{font-size:12px}
 [data-listing-form] input:not([type=checkbox]),[data-listing-form] select{font-size:16px}
}
.more-regions{grid-column:1/-1;margin:4px 0 12px}
.more-regions summary:after{content:"⌄";margin-left:8px}
.more-regions[open] summary:after{content:"⌃"}
.more-regions summary{cursor:pointer;color:#155638;font-weight:650;padding:10px 0}
.more-regions:not([open]) summary>span:last-child,.more-regions[open] summary>span:first-child{display:none}
.state-tag{display:inline-flex;align-items:center;gap:7px;font-size:13px;font-weight:650;padding:5px 11px;border-radius:18px;background:#edf1f3;color:#344254}
.state-tag:before{content:"";background:currentColor;width:7px;height:7px;border-radius:50%;flex:none}
[data-tone=ready]{background:#e9efff;color:#274daf}
[data-tone=pay]{background:#fff2d1;color:#874300}
[data-tone=pending]{background:#f1ebff;color:#5933aa}
[data-tone=paid]{background:#e0f6fe;color:#075573}
[data-tone=accept]{background:#dbf6f4;color:#03645f}
[data-tone=settling]{background:#eff5d2;color:#505b0e}
[data-tone=review]{background:#fff0e3;color:#9e4104}
[data-tone=confirmed]{background:#dbf6e3;color:#14612e}
[data-tone=timeout]{background:#d4f7f0;color:#125748}
[data-tone=refund]{background:#fde6f1;color:#972052}
[data-tone=reject]{background:#ffe5e5;color:#9f2020}
[data-tone=handled]{background:#e1edff;color:#174990}
[data-tone=cancelled]{background:#f6ece5;color:#69402c}

.listing-detail .invite-card,.case-panel,.case-list .trade{border:1px solid var(--line);border-radius:15px;padding:18px;margin:15px 0;background:white;overflow-wrap:anywhere}
.invite-card h2,.case-panel h3{font-size:17px;margin:0}
.invite-body{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px;border-block:1px solid var(--line);margin:14px 0;padding:8px 0}
.invite-body p,.case-panel p,.case-list p{margin:7px 0;white-space:pre-wrap}
.invite-body p>span,.case-panel p>span,.case-list p>span{color:var(--muted)}
.invite-action,.case-list article>p:last-child{text-align:right;margin:0}
.invite-action p{margin:0}
.case-list .between,.case-panel h3{margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--line)}
.case-panel{background:#f8faf7}
@media(max-width:760px){
 .invite-body{grid-template-columns:1fr;gap:0}
 .invite-body>div+div{border-top:1px dashed var(--line)}
 .listing-detail .invite-card,.case-list .trade,.case-panel{padding:13px}
 .invite-card .between,.case-list .between{flex-wrap:wrap}
}
.record-field{display:grid;grid-template-columns:minmax(76px,29%) minmax(0,1fr);gap:6px 14px;align-items:baseline;padding:11px 0;border-bottom:1px solid #e7ede7;font-size:15px;line-height:1.6;overflow-wrap:anywhere}
.record-field>span{color:#58685e;font-size:13px;font-weight:500}
.record-field>div{font-weight:550;white-space:pre-wrap;font-variant-numeric:tabular-nums}
.record-field:last-child,.record-field.narrative,.due-amount .record-field{border:0}
.record-field.principal>div,.due-amount .record-field>div{font-size:19px;font-weight:750;line-height:1.4}
.record-field.principal>div{color:var(--green)}
.due-amount .record-field>span{color:var(--leaf)}
.record-field.narrative{display:block}
.record-field.narrative>div{margin-top:6px;background:#f2f6f1;padding:12px 15px;border-left:3px solid #8aab93;border-radius:0 9px 9px 0;font-weight:400;line-height:1.8}
.invite-body h3,.case-summary{font-size:15px;font-weight:700;color:var(--green);margin:10px 0}
.case-summary{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.invite-body>div,.escrow-order aside{min-width:0}
.invite-body>div{container-type:inline-size}
.invite-action a,.case-list article>p:last-child a{font-weight:650;text-decoration:none;display:inline-block;padding:8px 0}
.invite-action a:after,.case-list article>p:last-child a:after{content:" →"}
@container (max-width:350px){.record-field{grid-template-columns:minmax(0,1fr);gap:3px}}
@media(max-width:600px){
 .record-field{grid-template-columns:minmax(0,1fr);gap:2px;padding:10px 0}
 .record-field.narrative>div{padding:10px 12px}
 .invite-card .invite-body{margin:10px 0}
}

.offer .support{container-type:inline-size;background:var(--mint);border-color:#cadfd4}
.offer .support h2{font-size:19px;flex-wrap:wrap}
.offer .support .verified{padding-left:0}
.offer .support h3{color:var(--green);margin-bottom:8px}
.support-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.offer .support .contact-line{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:8px;padding:10px;margin:0;background:#ffffffb8;border-radius:10px}
.support-grid .contact-line>span:first-child{display:grid;min-width:0;color:var(--muted);font-size:13px}
.support-grid b{color:var(--ink);font-size:15px;overflow-wrap:anywhere}
.offer .support .contact-line :is(a,button){display:grid;place-items:center;min-height:44px;padding:8px 12px;font-size:14px}
.support output{grid-column:1/-1;overflow-wrap:anywhere}
.contact-help{max-width:min(320px,88vw);border:1px solid var(--line);border-radius:14px;padding:20px;color:var(--ink)}
.contact-help::backdrop{background:#122a2340}
.offer .support .contact-help button{margin:16px auto 0}
@container (max-width:600px){
 .offer .support .contact-line{grid-template-columns:repeat(2,minmax(0,1fr));align-content:space-between;gap:6px}
 .support-grid .contact-line>span:first-child{grid-column:1/-1}
 .offer .support .contact-line :is(a,button){padding:6px 2px}
}
@container (max-width:360px){
 .support-grid{gap:6px}
 .offer .support .contact-line{padding:7px;gap:5px}
 .offer .support .contact-line :is(a,button){font-size:13px;padding:4px 0}
 .support-grid b{font-size:14px}
}
@container (max-width:320px){
 :lang(en) .support-grid .contact-line>:is(a,button){grid-column:1/-1}
}
.balances>p.money-line:first-child b{color:white}

.listing-detail.escrow #invites{padding:0;background:none;border:0;min-width:0}
.escrow #invites>h2{font-size:19px;margin:0 0 12px}
#invites .invite-card{container-type:inline-size;margin:0 0 16px;padding:clamp(13px,2vw,22px);overflow-wrap:anywhere}
#invites>a.btn{margin-bottom:14px}
#invites .invite-card .between{flex-wrap:wrap;gap:8px}
.invite-card>.principal{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;background:#edf6ef;border:0;border-radius:10px;padding:12px 14px;margin-top:14px}
.invite-card>.principal>div{font-size:21px}
.invite-card .invite-body{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;margin:14px 0;padding:0;border:none}
.invite-card .invite-body>div{border:0}
.invite-card .invite-body h3{margin:0 0 6px}
.invite-card .invite-body>div:first-child{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,185px),1fr));gap:8px;background:#f7f8f6;border-radius:10px;padding:12px}
.invite-card .invite-body>div:first-child h3{grid-column:1/-1;margin:0}
.invite-card .invite-body>div:first-child .record-field{grid-template-columns:1fr;gap:0;border:0;padding:2px 0;font-size:14px}
.invite-card .invite-body>div:nth-child(2) .record-field{padding:7px 0}
.invite-card .invite-action{border-top:1px solid var(--line);padding-top:12px;color:var(--muted)}
.invite-card .invite-action a{padding:10px 16px;border-radius:9px;background:var(--green);color:white;text-align:center}
@container (min-width:800px){
 .invite-card .invite-body{grid-template-columns:minmax(0,1fr) minmax(0,1.5fr);align-items:start;gap:20px}
}
@container (max-width:450px){
 .invite-card .invite-action :is(a,button){width:100%}
}
.trade-pager{display:flex;justify-content:center;align-items:center;gap:clamp(6px,3vw,24px);margin:18px 0;font-variant-numeric:tabular-nums;text-align:center;flex-wrap:wrap}
.trade-pager :is(a,[aria-disabled]){padding:10px 12px;min-height:44px;border-radius:9px;border:1px solid var(--line);background:white;font-size:14px;font-weight:600;text-decoration:none}
.trade-pager [aria-disabled]{color:#63726a;background:#eff1ef}
.trade-pager small{display:block;color:var(--muted)}

.social-options{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;margin-top:16px}
.social-options :is(.btn,button){display:grid;align-content:center;min-height:54px;gap:3px;text-align:center;text-decoration:none}
.social-options button:disabled{color:#53635e;background:#f4f6f5;cursor:default;opacity:1}
.social-options small{font-size:12px;font-weight:400}
@media(max-width:720px){.social-options{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.social-options>:last-child:nth-child(odd){grid-column:1/-1}}
`;
