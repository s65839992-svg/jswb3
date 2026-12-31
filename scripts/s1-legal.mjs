import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";

export function drafts(){
  const docs={};
  for(const key of ["terms","privacy"]){
    const text=readFileSync("docs/s1-"+key+"-review.md","utf8");
    const [intro,zh,en]=text.trim().split(/^## (?:中文|English)$/m);
    const lines=s=>s.trim().split(/\n+/);
    const cn=lines(zh),english=lines(en);
    if(cn.length!==english.length||!intro.includes("S1 1.0 · Approved, effective on launch"))throw Error("Check bilingual drafts");
    docs[key]={version:"draft-0.6-"+createHash("sha256").update(text).digest("hex").slice(0,16),
      rows:cn.map((line,i)=>{
        const tag=s=>s.startsWith("### ")?"h2":"p";
        if(tag(line)!==tag(english[i]))throw Error("Heading mismatch");
        const strip=s=>s.replace(/^### /,"").replaceAll("**","");
        return [tag(line),strip(line),strip(english[i])];
      })};
  }
  return docs;
}
export function approved(){
  const data=drafts();
  for(const doc of Object.values(data)) doc.version=doc.version.replace("draft-0.6-","s1-1.0-");
  return data;
}
if(import.meta.main){
  writeFileSync("production/legal.json",JSON.stringify(approved(),null,2)+"\n");
  const data=drafts();
  writeFileSync("apps/ui/legal-drafts.json",JSON.stringify(data,null,2)+"\n");
  writeFileSync("prototype/legal-drafts.js","window.s1Drafts="+JSON.stringify(data,null,2)+";\n");
}
