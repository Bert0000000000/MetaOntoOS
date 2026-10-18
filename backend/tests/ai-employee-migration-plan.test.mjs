import test from 'node:test';
import assert from 'node:assert/strict';
import * as runner from '../scripts/ai-migration.mjs';
const check=kinds=>`CHECK ((kind = ANY (ARRAY[${kinds.map(x=>`'${x}'::text`).join(', ')}])))`;
test('migration plan retains employee-capable checks and rejects inconsistent schema states',()=>{
 assert.equal(typeof runner.aiMigrationPlan,'function');
 const plan=runner.aiMigrationPlan;
 assert.deepEqual(plan([]),['0005_ai.sql','0006_ai_versions.sql','0007_ai_models.sql','0008_ai_model_calls.sql','0009_ai_employees.sql','0011_ai_runs.sql']);
 const rows=kinds=>['resources','versions'].map(table=>({table,definition:check(kinds),validated:true}));
 assert.equal(plan(rows(['method','model','employee'])).includes('0007_ai_models.sql'),false);
 assert.equal(plan(rows(['method','model'])).includes('0007_ai_models.sql'),true);
 assert.throws(()=>plan([{table:'resources',definition:check(['method','model','employee']),validated:true},{table:'versions',definition:check(['method','model']),validated:true}]),/AI_SCHEMA_INCONSISTENT/);
 assert.throws(()=>plan(rows(['method','model','other'])),/AI_SCHEMA_INCONSISTENT/);
 assert.throws(()=>plan([{table:'versions',definition:check(['method','model','employee']),validated:true}]),/AI_SCHEMA_INCONSISTENT/);
 assert.throws(()=>plan(rows(['method','model','employee']).map(x=>({...x,validated:false}))),/AI_SCHEMA_INCONSISTENT/);
});
