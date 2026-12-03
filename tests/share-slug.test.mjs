import {test} from "node:test";import assert from "node:assert/strict";import {normalizeSlug,personalizeLink} from "../admin/share/slug-policy.mjs";
const base="https://christianarleo.com/descargar/#t="+"A".repeat(43);
test("normalize readable label",()=>{assert.equal(normalizeSlug("  CV – Gestión & Marketing  "),"cv-gestion-marketing");assert.equal(normalizeSlug("----"),"");assert.ok(normalizeSlug("a".repeat(90)).length===64);});
test("only label added; token preserved",()=>{assert.equal(personalizeLink(base,"cv-marketing"),"https://christianarleo.com/descargar/?documento=cv-marketing#t="+"A".repeat(43));});
test("reject foreign origin, malformed token and invalid label",()=>{for(const [u,s] of [[base.replace("christianarleo.com","evil.example"),"cv"],[base.slice(0,-1),"cv"],[base,"x/y"],[base,""]])assert.throws(()=>personalizeLink(u,s));});
