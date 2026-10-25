import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {loadEnvironment,privateRoot,root,json,sha,stamp} from './environment.mjs';
import {canonicalSnapshot} from '../ontology-platform-acceptance/environment.mjs';
const saved=await loadEnvironment(),before=await json(resolve(privateRoot,'canonical-before.json')),after=canonicalSnapshot();
assert.deepEqual(after.tables,before.tables,'Formal database tables changed');
const oldBytes=await readFile(resolve(root,'.local/ontology-platform-acceptance/plan.private.json'));assert.equal(sha(oldBytes),saved.oldPlanSha256);const old=JSON.parse(oldBytes),actual=await json(resolve(root,'.local/ontology-platform-acceptance/ui-config.private.json'));assert.deepEqual(actual,old.ui,'Old preview configuration changed');
const report={at:new Date().toISOString(),formalDatabaseUnchanged:true,formalTables:after.tables,oldPlanSha256:sha(oldBytes),oldPreviewConfigMatches:true,newConfigSha256:sha(await readFile(resolve(privateRoot,'config.private.json'))),oldApiHealth:(await fetch('http://127.0.0.1:56654/health')).status,oldUiAuthConfig:(await fetch('http://127.0.0.1:56653/metaontoos-platform/auth/config')).status};assert.equal(report.oldApiHealth,200);assert.equal(report.oldUiAuthConfig,200);await writeFile(resolve(privateRoot,'preserved-'+stamp()+'.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({formalDatabaseUnchanged:true,oldPreviewConfigMatches:true,oldApiHealth:report.oldApiHealth,oldUiAuthConfig:report.oldUiAuthConfig}));
