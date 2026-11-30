import assert from "node:assert/strict";
import { classifyScannerResponse } from "./scanner-contract.mjs";
const sha = "a".repeat(64);
const base = {sha256:sha,version:"0.1.0-pilot"};
const cases = [
 ["omitted matches", {...base,status:"no_match"}, "no_match"],
 ["empty matches", {...base,status:"no_match",matches:[]}, "no_match"],
 ["positive", {...base,status:"match",matches:[{identifier:"EICAR"}]}, "match"],
 ["incomplete", {...base,status:"incomplete",reason:"unsupported_container"}, "incomplete"],
 ["missing positive matches", {...base,status:"match"}, "retry"],
 ["empty identifier", {...base,status:"match",matches:[{identifier:""}]}, "retry"],
 ["bad digest", {...base,status:"no_match",sha256:"b".repeat(64)}, "retry"],
 ["wrong version", {...base,status:"no_match",version:"unknown"}, "retry"],
 ["contradictory matches", {...base,status:"no_match",matches:[{identifier:"EICAR"}]}, "retry"],
 ["null matches", {...base,status:"no_match",matches:null}, "retry"],
 ["missing reason", {...base,status:"incomplete"}, "retry"],
 ["contradictory reason", {...base,status:"no_match",reason:"error"}, "retry"],
 ["unknown status", {...base,status:"clean"}, "retry"],
 ["null payload", null, "retry"]
];
for (const [name, value, expected] of cases) {
 const actual=classifyScannerResponse(value,sha);
 assert.equal(actual.state,expected,name);
 assert.equal(actual.resultSha,["match","no_match"].includes(expected)?sha:null,name);
}
console.log("PASS: " + cases.length + " scanner contract cases");
