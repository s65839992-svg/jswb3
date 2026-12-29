// Only the fixed synthetic staging sample. Reject partial or substituted input.
import {DatabaseSync} from "node:sqlite";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";

export function restoreMixed(rows,expected=31){
  if(![31,61,216].includes(expected))throw Error("Unknown fixture");
  if(!Array.isArray(rows)||rows.length!==expected||!rows.every((row,i)=>Array.isArray(row)&&row.length===2&&
    row[0]===i+1&&row[1]===1000000))throw Error("Unexpected synthetic export");
  const dir=mkdtempSync(tmpdir()+"/b17-replay-");
  const path=dir+"/isolated.sqlite";
  let db;
  try{
    const start=performance.now();
    db=new DatabaseSync(path);
    db.exec("CREATE TABLE restored(id INTEGER PRIMARY KEY,amount INTEGER NOT NULL)");
    db.exec("BEGIN");
    const add=db.prepare("INSERT INTO restored VALUES(?,?)");
    for(const row of rows)add.run(...row);
    db.exec("COMMIT");
    db.close();db=null;
    db=new DatabaseSync(path,{readOnly:true});
    const data=db.prepare("SELECT count(*) n,sum(amount) total FROM restored").get();
    if(db.prepare("PRAGMA integrity_check").get().integrity_check!=="ok"||data.n!==expected||data.total!==expected*1000000)
      throw Error("Restore mismatch");
    return {...data,elapsedMs:performance.now()-start};
  }finally{db?.close();rmSync(dir,{recursive:true,force:true});}
}
if(import.meta.main)console.log(restoreMixed(JSON.parse(readFileSync(0,"utf8")),Number(process.argv[2]??31)));
