import { login, api, web, log, flushLog, save } from './probe.mjs';
await login();
const out = {};
out.session = await api('GET', '/api/auth/session');
out.sharedState = await api('GET', '/api/shared/state');
out.sharedHistory = await api('GET', '/api/shared/history');
out.ontologyDrafts = await api('GET', '/api/ontology/drafts');
out.draftListRaw = out.ontologyDrafts.body;
out.semanticCatalog = await api('GET', '/api/data/semantic/catalog');
out.kernelModels = await api('GET', '/api/ontology/kernel/models?page=1&pageSize=50');
out.semanticStatus = await api('GET', '/api/data/semantic/status');
// auth boundary: no host token, no session
out.noToken = await api('GET', '/api/shared/state', undefined, { bearer: false, sess: false });
out.bearerNoSession = await api('GET', '/api/shared/state', undefined, { bearer: true, sess: false });
save('out-round1.json', out);
flushLog('round1');
