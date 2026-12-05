import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const read=p=>readFile(new URL("../"+p,import.meta.url),"utf8");
test("maintenance controls and deletion are explicit and scoped",async()=>{
 const [html,panel,lead,sql,css,ui]=await Promise.all(["admin/index.html","admin/panel.js","admin/solicitudes.js","supabase/crm-maintenance.review.sql","admin/operability.css","admin/share-ui.js"].map(read));
 assert.match(html,/id="maintenanceLocal"/);assert.match(html,/id="maintenanceExpired"/);
 assert.match(panel,/activeDraftFlush&&!await activeDraftFlush/);assert.match(panel,/signOut\(\{scope:"local"\}\)/);assert.doesNotMatch(panel,/localStorage\.clear\(/);
 assert.match(lead,/confirmation!=="ELIMINAR"/);assert.match(lead,/p_lead:lead.id,p_confirm:confirmation/);
 assert.match(sql,/require_admin\(\)/);assert.match(sql,/where id=p_lead/);assert.match(sql,/library_expires_at<=clock_timestamp/);
 assert.match(css,/overflow-x:hidden/);assert.match(css,/width:16px!important/);assert.match(css,/transform:none!important/);
 assert.match(ui,/mode.value!=="private"/);assert.match(ui,/Sin límite acumulado de descargas/);
});
