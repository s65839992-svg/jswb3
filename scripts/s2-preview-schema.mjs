// Empty, closed S1 fixture for a dedicated disposable D1 only. No remote calls.
import {DatabaseSync} from "node:sqlite";
import {readFileSync,readdirSync} from "node:fs";
import assert from "node:assert/strict";
const db=new DatabaseSync(":memory:");
for(const f of readdirSync("migrations").filter(x=>x.endsWith(".sql")).sort())
  db.exec(readFileSync("migrations/"+f,"utf8"));
const ddl=type=>db.prepare("SELECT sql FROM sqlite_schema WHERE type=? AND sql IS NOT NULL AND name NOT GLOB 'sqlite_*' ORDER BY rowid").all(type).map(r=>r.sql+";");
const statements=[...ddl("table"),...ddl("index"),
  "INSERT INTO app_metadata VALUES('environment','s2-isolated');",
  "INSERT INTO launch_history(revision,reason,stage,members,trc,stopped) VALUES(0,'Closed preview','S1','[]',0,'[]');"];
for(const table of ["admin_roles","system_parameters","launch_review_start","app_metadata"]){
  const cols=db.prepare("PRAGMA table_info("+table+")").all().map(c=>"quote("+c.name+")");
  for(const row of db.prepare("SELECT "+cols.join(",")+" FROM "+table).all())
    statements.push("INSERT INTO "+table+" VALUES("+Object.values(row).join(",")+");");
}
statements.push(...ddl("view"),...ddl("trigger"),...readFileSync("candidate/s2/guards.sql","utf8").split(/(?=^-- Round \d+\b)/m));
const verify=new DatabaseSync(":memory:");
const batches=[];
for(const sql of statements){
  verify.exec(sql);
  if(!batches.length||Buffer.byteLength(batches.at(-1)+sql)>30000)batches.push("");
  batches[batches.length-1]+=sql+"\n";
}
assert.deepEqual(verify.prepare("PRAGMA foreign_key_check").all(),[]);
assert.equal(verify.prepare("SELECT stage FROM launch_current").get().stage,"S1");
assert.equal(verify.prepare("SELECT count(*) n FROM sqlite_schema WHERE name GLOB 's2_*'").get().n,410);
for(const {name} of verify.prepare("SELECT name FROM sqlite_schema WHERE type='view'").all())
  verify.prepare("SELECT * FROM "+name+" LIMIT 0").all();
console.log(JSON.stringify(batches));
