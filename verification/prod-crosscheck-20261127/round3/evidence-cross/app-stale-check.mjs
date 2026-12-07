import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
const OUT = 'verification/prod-crosscheck-20261127/round3/evidence-cross';
const j = JSON.parse(readFileSync(`${OUT}/active-now.json`, 'utf8'));
const definition = j.definition ?? j;
const working = definition.working ?? definition.sections?.source?.working;
const canonical = (v) => Array.isArray(v) ? v.map(canonical) : v !== null && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k, x]) => [k, canonical(x)])) : v;
const digest = (v) => createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const byId = (v) => v.slice().sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const sel = { objectId: 'partner', actionId: 'maintain-partner', flowId: 'partner-maintenance' };
const found = working.objects.find((o) => o.id === sel.objectId) ?? null;
const object = found ? { id: found.id, key: found.key, properties: found.properties } : null;
const action = (working.actions ?? []).find((a) => a.id === sel.actionId && a.objectId === sel.objectId) ?? null;
const flow = (working.flows ?? []).find((f) => f.id === sel.flowId && f.objectId === sel.objectId) ?? null;
const scoped = (values) => byId((values ?? []).filter((x) => x.objectId === sel.objectId));
const scope = { object, action, flow, identityRules: scoped(working.identityRules), bindings: scoped(working.bindings) };
console.log(JSON.stringify({
  modelVersion: definition.version,
  foundObject: !!found,
  objectProps: found?.properties?.length,
  hasAction: !!action,
  hasFlow: !!flow,
  identityRules: scope.identityRules.length,
  bindings: scope.bindings.length,
  computed: digest(scope),
  appPin: '602c01a814a7b5526dd4bb15aa904432cbb895ffc494d45ca3d9d7b847eed33a',
  match: digest(scope) === '602c01a814a7b5526dd4bb15aa904432cbb895ffc494d45ca3d9d7b847eed33a',
  parts: { object: digest(object), action: digest(action), flow: digest(flow), identityRules: digest(scope.identityRules), bindings: digest(scope.bindings) },
}, null, 2));
