import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";

const coreSource = readFileSync(new URL("../theme/notifications-core.js", import.meta.url), "utf8");
const sandbox = {module:{exports:{}}};
runInNewContext(coreSource, sandbox);
const core = sandbox.module.exports;
const config = JSON.parse(readFileSync(new URL("../theme/notifications.config.json", import.meta.url), "utf8"));
const oneHour = 3600000;

test("Lima weekly cycle starts Monday at local 00:00", () => {
  const wednesday = Date.parse("2026-12-16T21:12:00-05:00");
  const monday = Date.parse("2026-12-14T00:00:00-05:00");
  assert.equal(core.mondayAtMidnightLima(wednesday), monday);
  assert.equal(core.mondayAtMidnightLima(monday), monday);
  assert.equal(core.mondayAtMidnightLima(monday - 1), monday - 7 * 24 * oneHour);
});

test("weekly slots have deterministic 15–45 second intervals and 07:00–00:00 Lima activity", () => {
  const slots = core.buildWeek(config);
  assert.ok(slots.length > 12000 && slots.length <= config.maxRecordsPerWeek);
  assert.deepEqual(slots, core.buildWeek(config));
  for (let day = 0; day < 7; day++) {
    const today = slots.filter(x => Math.floor(x / (24 * oneHour)) === day);
    assert.ok(today.length > 0);
    assert.ok(today[0] >= day * 24 * oneHour + 7 * oneHour + 15000);
    assert.ok(today.at(-1) < (day + 1) * 24 * oneHour);
    for (let i = 1; i < today.length; i++) {
      const gap = today[i] - today[i - 1];
      assert.ok(gap >= 15000 && gap <= 45000, "gap " + gap);
    }
  }
});

test("all devices resolve same slot for same global UTC instant and sequence repeats weekly", () => {
  const slots = core.buildWeek(config);
  const monday = Date.parse("2026-12-14T00:00:00-05:00");
  const first = monday + slots[0] + 1000;
  const a = core.resolveSlot(slots, first, 3000);
  const b = core.resolveSlot(slots, first, 3000);
  const repeat = core.resolveSlot(slots, first + 7 * 24 * oneHour, 3000);
  assert.equal(a.visible, true);
  assert.deepEqual(a, b);
  assert.equal(a.index, repeat.index);
  assert.equal(a.visible, repeat.visible);
  assert.equal(core.resolveSlot(slots, monday + slots[0] + 4000, 3000).visible, false);
});

test("messages never repeat consecutively and geography weights sum to 100", () => {
  assert.equal(core.validateGeography(config.geographyWeights), true);
  assert.equal(core.validateGeography({lima:80,callao:1}), false);
  for (let i = 1; i < 15000; i++) {
    const previous = core.messageForIndex(config.messages, i - 1, config.seed);
    const current = core.messageForIndex(config.messages, i, config.seed);
    assert.notEqual(previous.id, current.id);
  }
});

test("no fabricated third-party events are enabled in public config", () => {
  assert.equal(config.mode, "informational");
  assert.equal(config.verifiedEvents.length, 0);
  assert.ok(config.messages.every(x => x.type === "informational"));
});

test("public integration exists and video pages are excluded", () => {
  for (const file of ["index.html", "portafolio/index.html", "empresa/index.html", "descargar/index.html"]) {
    const html = readFileSync(new URL("../" + file, import.meta.url), "utf8");
    assert.match(html, /\/theme\/notifications-core\.js/);
    assert.match(html, /\/theme\/notifications\.js/);
    assert.match(html, /\/theme\/notifications\.css/);
  }
  for (const file of ["video/index.html", "mensaje/index.html"]) {
    const html = readFileSync(new URL("../" + file, import.meta.url), "utf8");
    assert.doesNotMatch(html, /\/theme\/notifications\.js/);
  }
  const runtime = readFileSync(new URL("../theme/notifications.js", import.meta.url), "utf8");
  assert.match(runtime, /getElementById\("emptySection"\)/);
  assert.match(runtime, /classList\.contains\(marker\)/);
  assert.match(runtime, /MutationObserver/);
});

test("pseudo-random weekly order is reproducible, varied and without adjacent duplicates", () => {
  const count=core.buildWeek(config).length;
  const a=core.buildMessageSequence(config.messages,count,config.seed);
  const b=core.buildMessageSequence(config.messages,count,config.seed);
  assert.equal(a.length,count);
  assert.equal(JSON.stringify(a),JSON.stringify(b));
  assert.ok(new Set(a).size>=10);
  assert.ok(a.slice(0,150).some((x,i) => i > 0 && x < a[i-1]),"not a trivial forward cycle");
  for(let i=1;i<a.length;i++) assert.notEqual(a[i],a[i-1]);
  const used=new Array(config.messages.length).fill(0);
  for(const x of a) {assert.ok(x>=0 && x<used.length);used[x]++;}
  assert.ok(used.every(n=>n>count/used.length*0.75 && n<count/used.length*1.25));
});

test("preview-only geography contains 43 districts and respects configured group weights", () => {
  assert.equal(config.geographyCatalog.limaMetropolitana.length,43);
  assert.equal(config.geographyCatalog.callao.length,7);
  assert.equal(core.validateGeography(config.geographyWeights),true);
  const sample=core.sampleGeography(config,123);
  assert.ok(sample.label.includes(","));
  assert.equal(JSON.stringify(sample),JSON.stringify(core.sampleGeography(config,123)));
  const counts=Object.fromEntries(Object.keys(config.geographyWeights).map(x=>[x,0]));
  for(let i=0;i<12000;i++) {
    const location=core.sampleGeography(config,i);
    assert.ok(location && location.label);
    counts[location.group]++;
  }
  for(const [group,weight] of Object.entries(config.geographyWeights)) {
    assert.ok(Math.abs(counts[group]/12000-weight/100)<0.018,group+": "+counts[group]);
  }
  assert.ok(config.geographyNotice.includes("prueba"));
});

test("server Date clock samples specify uncertainty and reject stale or high-latency samples", () => {
  const time=Date.parse("2026-12-16T12:00:00.000Z");
  const header="Wed, 16 Dec 2026 12:00:00 GMT";
  const sample=core.clockSample(header,"0",time,time+100,0,100);
  assert.equal(sample.epochMs,time+500);
  assert.equal(sample.performanceMs,50);
  assert.equal(sample.uncertaintyMs,550);
  assert.equal(core.clockSample(header,"16",time,time+100,0,100),null);
  assert.equal(core.clockSample(header,"0",time,time+6000,0,6000),null);
  assert.equal(core.clockSample(null,"0",time,time+100,0,100),null);
});

test("preview stays explicitly labeled and never enables unsupported third-party claims", () => {
  assert.equal(config.preview.enabled,true);
  assert.equal(config.preview.queryParameter,"cgaNoticesPreview");
  assert.equal(config.preview.disclaimer.es,"Vista previa");
  assert.equal(config.preview.disclaimer.en,"Preview");
  assert.ok(config.messages.every(m => m.type==="informational"));
  const runtime=readFileSync(new URL("../theme/notifications.js",import.meta.url),"utf8");
  assert.match(runtime,/URLSearchParams/);
  assert.match(runtime,/core\.buildMessageSequence/);
  assert.match(runtime,/core\.sampleGeography/);
  assert.match(runtime,/core\.clockSample/);
  assert.match(runtime,/method:"HEAD"/);
});
