import test from "node:test";
import assert from "node:assert/strict";
import {baseline} from "../scripts/production-baseline.mjs";

test("production S0 bootstrap matches the reviewed empty database and only seeds configuration",()=>{
  const {statements,sha256}=baseline();
  assert.equal(sha256,"53cf08fbe321e9c86d920ae1d1c1987bda3e5fe10e897956998ed243fd1c5b5c");
  assert.equal(statements.length,180);
  for(const statement of statements)
    assert.match(statement,/^(CREATE |INSERT INTO (sqlite_sequence|app_metadata|launch_history|launch_review_start|system_parameters|admin_roles)\b)/);
});
