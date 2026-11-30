// Pure pilot policy. Call only after validating the provider webhook signature.
// received_for semantics must be confirmed before production use.
export function eligible(event) {
  if (event?.type !== 'email.received') return false;
  const recipients = event?.data?.received_for;
  return Array.isArray(recipients) && recipients.length === 1 && recipients[0] === 'hola@christianarleo.com';
}
