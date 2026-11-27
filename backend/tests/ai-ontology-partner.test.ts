import {test} from 'node:test';
import assert from 'node:assert/strict';
import {emptyEmployeeConfig} from '../../frontend/packages/workbench/src/contracts/employee-config.ts';
import {parseDataServiceDefinition} from '../src/data/service.ts';

/**
 * F4.3 evidence: the application center's partner data service is pinned to
 * local-ontology@23.1. A digital employee must be able to declare the same published model
 * version, so the AI center and the application center read one ontology version instead of
 * silently following the workspace-active pointer.
 */
test('a digital employee binds the same local-ontology version as the partner data service',()=>{
  const employee={...emptyEmployeeConfig(),role:'资料分析员',responsibilities:['核对资料并标注出处'],ontology:{modelId:'local-ontology',version:'23.1'}};
  const partner=parseDataServiceDefinition({source:{kind:'semantic',id:'local-ontology',modelVersion:'23.1',typeId:'partner'},columns:['objectId','name'],maxRows:100,description:'合作伙伴对象服务'});
  assert.equal(partner.source.kind,'semantic');
  if(partner.source.kind!=='semantic')throw new Error('partner source must stay semantic');
  assert.equal(partner.source.typeId,'partner');
  assert.equal(partner.source.id,employee.ontology.modelId);
  assert.equal(partner.source.modelVersion,employee.ontology.version);
});
