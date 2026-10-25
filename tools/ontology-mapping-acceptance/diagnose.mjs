import {loadEnvironment,guardedSql} from './environment.mjs';
const saved=await loadEnvironment(),w=saved.plan.workspaceId;
console.log(await guardedSql(`SELECT 'ontology_workspace',count(*) FROM metaontoos_ontology.workspaces WHERE id='${w}' UNION ALL SELECT 'shared_workspace',count(*) FROM metaontoos_shared.workspaces WHERE id='${w}' UNION ALL SELECT 'http_source',count(*) FROM metaontoos_data.http_sources WHERE workspace_id='${w}';`));
