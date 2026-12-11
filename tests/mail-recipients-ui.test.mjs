import {test} from "node:test";import assert from "node:assert/strict";
import {parseRecipientFields,recipientConfirmation,hasRecipientExtras,mailRecipientCapability} from "../admin/mail-recipients-ui.mjs";
test("explicit recipient groups and confirmation include hidden recipients for sender only",()=>{
 const x=parseRecipientFields({additional_to:" Other@example.invalid ",cc:"copy@example.invalid",bcc:"hidden@example.invalid"},"main@example.invalid");
 assert.deepEqual(x,{additional_to:["other@example.invalid"],cc:["copy@example.invalid"],bcc:["hidden@example.invalid"]});
 assert.equal(hasRecipientExtras(x),true);
 assert.equal(recipientConfirmation("main@example.invalid",x),"Para: main@example.invalid, other@example.invalid\nCC: copy@example.invalid\nCCO: hidden@example.invalid");
});
test("invalid, repeated and over-limit input cannot send",()=>{
 for(const fields of [{cc:"main@example.invalid"},{cc:"x@example.invalid",bcc:"X@example.invalid"},{cc:"x@example.invalid,"},{cc:"bad"},{cc:Array.from({length:10},(_,i)=>i+"@example.invalid").join(",")}])assert.throws(()=>parseRecipientFields(fields,"main@example.invalid"));
 assert.equal(hasRecipientExtras(parseRecipientFields({},"main@example.invalid")),false);
});
test("capability defaults to false on older, denied or failed backend",async()=>{
 for(const r of [{data:{status:"invalid"}},{data:{status:"ok"}},{error:{},data:{status:"ok",multi_recipient:true}}])assert.equal(await mailRecipientCapability({functions:{invoke:async()=>r}}),false);
 assert.equal(await mailRecipientCapability({functions:{invoke:async()=>({data:{status:"ok",multi_recipient:true}})}}),true);
});
