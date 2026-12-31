import {independentClose} from "../candidate/s2/independent.js";
import {readFileSync} from "node:fs";
import {dailyClose} from "../apps/finance/daily-close.js";
try {
  const [chain,book,business,...extra]=process.argv.slice(2);
  if(!chain || !book || extra.length || chain===book||business===chain||business===book) throw Error();
  const read=file=>JSON.parse(readFileSync(file,"utf8"));
  const result=business?independentClose(read(chain),read(book),read(business)):dailyClose(read(chain),read(book));
  console.log(JSON.stringify(result,null,2));
  if(result.issues.length) process.exitCode=1;
} catch {
  console.error("Invalid or incomplete snapshots. Supply separate redacted chain and ledger JSON files.");
  process.exitCode=2;
}
