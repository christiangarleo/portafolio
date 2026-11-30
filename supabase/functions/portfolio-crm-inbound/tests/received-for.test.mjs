import { test } from 'node:test';
import assert from 'node:assert/strict';

// Isolated policy model, not a webhook or authorization to forward.
// Production must validate the Svix signature and provider field semantics first.
const ALLOWED = 'hola@christianarleo.com';
function eligible(event) {
  if (event?.type !== 'email.received') return false;
  const recipients = event?.data?.received_for;
  return Array.isArray(recipients) && recipients.length === 1 && recipients[0] === ALLOWED;
}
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
