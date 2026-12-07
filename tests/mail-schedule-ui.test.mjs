import {test} from "node:test";import assert from "node:assert/strict";import {localTimeValue,parseScheduleTime,scheduleCall,zonedTimeValue,resolveWallTime,schedulePreset} from "../admin/mail-schedule-ui.js";
test("local datetime round trip and bounds",()=>{const now=Date.now(),v=localTimeValue(new Date(now+3600000));assert.equal(localTimeValue(new Date(parseScheduleTime(v,now))),v);assert.throws(()=>parseScheduleTime("invalid",now));assert.throws(()=>parseScheduleTime(localTimeValue(new Date(now-60000)),now));assert.throws(()=>parseScheduleTime(localTimeValue(new Date(now+31*86400000)),now));});
test("API rejects ambiguous network response",async()=>{await assert.rejects(scheduleCall({functions:{invoke:async()=>({error:{}})}},{action:"schedule"}));});

test("explicit IANA timezone resolves to UTC without browser local offset",()=>{
 const now=Date.parse("2026-12-06T12:00:00Z");
 assert.equal(parseScheduleTime("2026-12-07T09:00",now,"America/Lima"),"2026-12-07T14:00:00.000Z");
 assert.equal(zonedTimeValue(new Date("2026-12-07T14:00:00Z"),"Europe/Madrid"),"2026-12-07T15:00");
 assert.equal(schedulePreset("tomorrow",now,"America/Lima"),"2026-12-07T09:00");
 assert.equal(schedulePreset("weekday",Date.parse("2026-12-04T20:00:00Z"),"America/Lima"),"2026-12-07T09:00");
 assert.equal(schedulePreset("hour",now,"America/Lima"),"2026-12-06T08:00");
});
test("reject nonexistent and ambiguous DST wall times",()=>{
 assert.throws(()=>resolveWallTime("2027-03-14T02:30","America/New_York"),/no existe/);
 assert.throws(()=>resolveWallTime("2027-11-07T01:30","America/New_York"),/ambigua/);
 assert.throws(()=>resolveWallTime("2027-02-30T09:00","UTC"));
});
