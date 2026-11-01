import {test} from 'node:test';
import assert from 'node:assert/strict';
import {emptyModel} from '../src/ontology/domain.ts';
import type {OntologyModel} from '../../frontend/packages/workbench/src/contracts/ontology.ts';
import {validateOntologyModel} from '../../frontend/packages/workbench/src/services/ontology-service.ts';
import {semanticConsumers} from '../../frontend/packages/workbench/src/services/modeling-helpers.ts';

function fixture():OntologyModel{
 const model=emptyModel();
 model.working.objects.push({id:'order',name:'订单',key:'order',parentId:'',description:'',identifier:'id',lifecycle:[],semanticRefs:[],properties:[]} as never);
 (model.semantics.items as unknown[]).push({id:'money',key:'money',name:'金额口径',versions:[],draft:{name:'金额口径',kind:'metric'}});
 return model;
}
test('rules may pin a semantic definition and the pin is validated with the model',()=>{
 const model=fixture();
 model.working.rules.push({id:'rule-1',name:'金额取值',key:'',description:'',objectId:'order',propertyIds:[],semanticRefs:[{semanticId:'money',version:'__draft__'}]} as never);
 assert.deepEqual(validateOntologyModel(model),[]);
 assert.equal(semanticConsumers(model,'money').some(impact=>impact.collection==='rules'&&impact.id==='rule-1'),true,'deleting the semantic must name the rule as a consumer');
 const broken=fixture();
 broken.working.rules.push({id:'rule-1',name:'金额取值',key:'',description:'',objectId:'order',propertyIds:[],semanticRefs:[{semanticId:'missing',version:'__draft__'}]} as never);
 assert.ok(validateOntologyModel(broken).some(error=>error.includes('语义')));
});
