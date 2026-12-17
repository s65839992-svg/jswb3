export const styles = `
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
.art-card span{display:block;border-top:1px solid #234b3644;padding-top:8px}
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
details div{position:absolute;z-index:5;right:0;top:100%;background:white;box-shadow:0 6px 28px #15292122;width:150px;padding:6px;border-radius:var(--radius)}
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
.art-card div{border-top:1px solid #234b3644;padding-top:8px}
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
  .hero-art{min-height:164px}
  .art-card{width:200px;padding:12px}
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
`;
