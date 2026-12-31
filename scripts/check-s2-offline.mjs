// No environment credentials or remote transports.
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {preflight,profile,mockChain} from "./s2-mock-chain.mjs";
import {candidate} from "./build-s2-candidate.mjs";
const hash=bytes=>createHash("sha256").update(bytes).digest("hex");
const manifest=JSON.parse(readFileSync("dist/s2/manifest.json","utf8"));
for(const [key,output,source] of [
  ["worker","candidate.mjs",await candidate()],
  ["overlay","guards.sql",readFileSync("candidate/s2/guards.sql")],
  ["monitor","offline-monitor.mjs",readFileSync("candidate/s2/monitor.js")]
]){
  assert.equal(hash(readFileSync("dist/s2/"+output)),manifest[key]);
  assert.equal(hash(source),manifest[key]);
}
console.log(await preflight(profile,manifest,mockChain()));
