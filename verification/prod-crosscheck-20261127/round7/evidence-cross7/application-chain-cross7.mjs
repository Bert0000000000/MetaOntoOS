// Round7 application proposal chain: capability -> create proposal (fresh, because old pending expired) -> confirm only (no execute).
import { randomUUID } from 'node:crypto';
import { login, makeCaller, save } from './lib.mjs';

const call = makeCaller((await login()).cookie);
const appId = 'acb6ec56-66f2-461b-a041-498f579674f5';
const selection = { objectId: 'partner', version: '1.1', actionId: 'maintain-partner', flowId: 'partner-maintenance' };
const out = { appId, selection, steps: [] };
const step = (name, r) => { out.steps.push({ name, status: r.status, body: r.body }); console.log(name, r.status, JSON.stringify(r.body).slice(0, 200)); return r; };

const cap = step('capability', await call('/application-api/capability', { method: 'POST', body: { ...selection, appId } }));
out.capability = cap.body;

const created = step('create', await call('/application-api/proposals', {
  method: 'POST',
  body: { ...selection, appId, filters: [], parameters: {}, idempotencyKey: randomUUID() },
}));
out.created = created.body;
const proposal = created.body?.proposal ?? created.body;
out.proposalId = proposal?.id;

if (proposal?.id && typeof proposal.digest === 'string') {
  const confirmed = step('confirm', await call(`/application-api/proposals/${proposal.id}/confirm`, {
    method: 'POST',
    body: { digest: proposal.digest, revision: proposal.revision, idempotencyKey: randomUUID() },
  }));
  out.confirmed = confirmed.body;
  const read = step('readAfterConfirm', await call(`/application-api/proposals/${proposal.id}`));
  out.afterConfirm = read.body;
  // Deliberately no execute: confirmation alone must not write business facts.
} else {
  out.blocked = 'proposal not created or missing digest';
}
const file = save('application-chain-cross7.json', out);
console.log('saved', file);
