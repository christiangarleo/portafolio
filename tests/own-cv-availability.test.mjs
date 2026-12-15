import test from "node:test";
import assert from "node:assert/strict";
import {fileUsageAllowed,ownCVWithoutScan} from "../admin/mail-format.js";
import {fileUsageAllowed as mailPolicy} from "../supabase/functions/portfolio-crm-mail/mail-format.js";
import {fileUsageAllowed as portalPolicy} from "../supabase/functions/portfolio-cv-portal/library-access.mjs";
import {canPreviewPDF} from "../admin/resource-picker.mjs";
import {canShare} from "../admin/share-ui.js";
const pending={mime:"application/pdf",size:80,sha:"a".repeat(64),scan_sha:null,scan_status:"pending",library_kind:"general",usage_eligible:true};
test("all runtime consumers agree on exception and negative cases",()=>{
 for(const [patch,expected] of [[{},true],[{library_kind:"personalizado"},true],[{library_kind:null},false],[{library_kind:"otro"},false],[{mime:"application/zip"},false],[{scan_status:"infected"},false],[{scan_status:"error"},false],[{usage_eligible:false},false],[{size:1},false],[{sha:"bad"},false],[{scan_sha:"a".repeat(64)},false]]){
  const row={...pending,...patch};for(const check of [fileUsageAllowed,ownCVWithoutScan,mailPolicy,portalPolicy,canPreviewPDF,canShare])assert.equal(check(row),expected,JSON.stringify(patch));
 }
 assert.equal(canShare({...pending,library_archived:true}),false);
 assert.equal(canPreviewPDF({...pending,library_expires_at:"2000-01-01T00:00:00Z"}),false);
});
