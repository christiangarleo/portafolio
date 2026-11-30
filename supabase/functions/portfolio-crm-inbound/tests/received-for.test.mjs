import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eligible } from '../forward-policy.mjs';

// Isolated policy model, not a webhook or authorization to forward.
// Production must validate the Svix signature and provider field semantics first.
const ALLOWED = 'hola@christianarleo.com';

const event = (received_for, extra = {}) => ({type:'email.received',data:{received_for,...extra}});
const cases = [
  ['direct delivery',event([ALLOWED],{to:[ALLOWED]}),true],
  ['BCC candidate',event([ALLOWED],{to:['personal@example.com'],bcc:[]}),true],
  ['other alias',event(['correo@christianarleo.com']),false],
  ['personal recipient',event(['personal@example.com']),false],
  ['forged To',event(['correo@christianarleo.com'],{to:[ALLOWED]}),false],
  ['mixed envelope recipients',event([ALLOWED,'correo@christianarleo.com']),false],
  ['missing provider field',event(undefined,{to:[ALLOWED]}),false],
  ['empty recipients',event([]),false],
  ['wrong shape',event(ALLOWED),false],
  ['duplicate recipients',event([ALLOWED,ALLOWED]),false],
  ['lookalike',event([ALLOWED+'.example']),false],
  ['malformed entry',event([null]),false],
  ['other event',{type:'email.sent',data:{received_for:[ALLOWED]}},false],
];
for (const [name,input,expected] of cases) test(name,()=>assert.equal(eligible(input),expected));

// Minimal, anonymized field projection of the two observed provider events.
test('observed QA-045-BCC event (CC/To, not proven BCC)',()=>assert.equal(eligible(event([ALLOWED],{to:[ALLOWED],cc:[ALLOWED],bcc:[]})),true));
test('observed QA-045-EXCLUDE event',()=>assert.equal(eligible(event(['correo@christianarleo.com'],{to:['correo@christianarleo.com'],cc:[],bcc:[]})),false));

test('observed QA-045-BCC-FINAL event',()=>assert.equal(eligible(event([ALLOWED],{to:[ALLOWED],cc:[],bcc:[ALLOWED]})),true));


test('observed QA-045-BCC-FINAL event',()=>assert.equal(eligible(event([ALLOWED],{to:[ALLOWED],cc:[],bcc:[ALLOWED]})),true));
