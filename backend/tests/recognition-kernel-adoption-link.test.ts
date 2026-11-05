import {test} from 'node:test';
import assert from 'node:assert/strict';
import {kernelAdoptionSelections,hasLinkExisting} from '../src/recognition/kernel-adoption-selection.ts';
import {adoptionCandidates} from '../src/ontology-kernel/validation.ts';
import {semanticCommand} from '../src/ontology-kernel/controller.ts';
import {OntologyKernelService} from '../src/ontology-kernel/service.ts';
import {emptyModel,type OntologyModel} from '../src/ontology/domain.ts';
import type {Command,RecognitionAdoptionExecutor} from '../src/ontology-kernel/contracts.ts';
import type {RecognitionTask} from '../../frontend/packages/workbench/src/contracts/recognition.ts';

/**
 * Phase 3 link-existing backend support: the kernel payload keeps accepting old create-only
 * decisions and gains a strict reviewed link plan (`targetObjectId` + `sources`). The translation to
 * the legacy selection shape re-checks the target/type before the outbox write.
 */
const model:OntologyModel=emptyModel();
model.working.objects.push({id:'object-existing',name:'Existing object',key:'existing',parentId:'',description:'',identifier:'unified object identifier',lifecycle:['active'],semanticRefs:[],properties:[{id:'property-existing-name',name:'Name',key:'name',type:'string',origin:'source',required:true,description:''}]} as never);
const candidateDefinition={id:'object-new',name:'Recognized object',key:'recognized',parentId:'',description:'',identifier:'unified object identifier',lifecycle:['active'],semanticRefs:[],properties:[{id:'property-new-name',name:'Name',key:'name',type:'string',origin:'source',required:true,description:''}]} as never;
const task={id:'task-1',revision:0,candidates:[{id:'candidate-link',kind:'object',definition:candidateDefinition,evidence:[]},{id:'candidate-relation',kind:'relation',definition:{id:'relation-new',from:'object-existing',to:'object-new'},evidence:[]}],files:[],selections:[],runs:[],questions:[],createdAt:'',updatedAt:'',status:'ready',targetModelRevision:0} as unknown as RecognitionTask;
const linkSource={fileId:'file-1',sheet:'CSV',sourceKey:'name',mappings:[{candidatePropertyId:'property-new-name',targetPropertyId:'property-existing-name',sourceField:'name'}]};
const payload=(candidates:unknown[])=>({modelId:'ws',taskId:'task-1',expectedModelRevision:22,candidates});
const linkCandidate={candidateId:'candidate-link',decision:'adopt' as const,mode:'link-existing' as const,targetObjectId:'object-existing',sources:[linkSource]};

test('legacy create payload stays valid and unchanged',async()=>{
  const create=payload([{candidateId:'candidate-link',decision:'adopt'}]);
  assert.equal(semanticCommand({operationId:'op',expectedRevision:22,kind:'adoptRecognitionCandidates',payload:create}).kind,'adoptRecognitionCandidates');
  const selections=kernelAdoptionSelections(create as never,task,model);
  assert.deepEqual(selections,[{candidateId:'candidate-link',mode:'create',definition:candidateDefinition}]);
  assert.equal(hasLinkExisting(create as never),false);
});

test('link-existing payload translates to the legacy reviewed selection without a new definition',async()=>{
  const value=payload([linkCandidate]);
  const validated=adoptionCandidates(value);
  assert.deepEqual(validated.candidates[0],{candidateId:'candidate-link',decision:'adopt',mode:'link-existing',targetObjectId:'object-existing',sources:[linkSource]});
  assert.equal(hasLinkExisting(validated),true);
  const selections=kernelAdoptionSelections(validated,task,model);
  assert.deepEqual(selections,[{candidateId:'candidate-link',mode:'link-existing',targetObjectId:'object-existing',sources:[linkSource]}]);
});

test('link target and mapping checks are server-side',()=>{
  assert.throws(()=>kernelAdoptionSelections(payload([{...linkCandidate,targetObjectId:'object-absent'}]) as never,task,model),{code:'INVALID_CANDIDATE'});
  assert.throws(()=>kernelAdoptionSelections(payload([{...linkCandidate,candidateId:'candidate-relation'}]) as never,task,model),{code:'INVALID_CANDIDATE'});
  assert.throws(()=>kernelAdoptionSelections(payload([{...linkCandidate,sources:[{...linkSource,mappings:[{...linkSource.mappings[0],targetPropertyId:'property-absent'}]}]}]) as never,task,model),{code:'INVALID_CANDIDATE'});
});

test('strict envelope keeps old payloads valid and rejects malformed link plans',()=>{
  const valid=payload([{candidateId:'candidate-link',decision:'adopt'},linkCandidate]);
  assert.equal(semanticCommand({operationId:'op',expectedRevision:22,kind:'adoptRecognitionCandidates',payload:valid}).kind,'adoptRecognitionCandidates');
  const invalid=[
    payload([{candidateId:'candidate-link',decision:'adopt',mode:'create',targetObjectId:'object-existing'}]),
    payload([{...linkCandidate,targetObjectId:undefined}]),
    payload([{...linkCandidate,sources:[]}]),
    payload([{...linkCandidate,sources:[{...linkSource,mappings:[]}]}]),
    payload([{...linkCandidate,sources:[linkSource,{...linkSource}]}]),
    payload([{...linkCandidate,sources:[{...linkSource,mappings:[linkSource.mappings[0],{...linkSource.mappings[0]}]}]}]),
    payload([{...linkCandidate,sources:[{...linkSource,mappings:[{...linkSource.mappings[0],sourceField:'bad\u0000field'}]}]}]),
    payload([{candidateId:'candidate-link',decision:'skip',mode:'link-existing',targetObjectId:'object-existing',sources:[linkSource]}]),
    payload([{...linkCandidate,extra:true}]),
  ];
  for(const value of invalid)assert.throws(()=>adoptionCandidates(value),error=>{
    const code=(error as {code?:string}).code;
    // Envelope shape failures surface as UNKNOWN_FIELD/INVALID_SHAPE; link-plan content failures as
    // INVALID_CANDIDATE. Both keep the command strict without reaching the executor.
    assert.ok(['INVALID_CANDIDATE','UNKNOWN_FIELD','INVALID_SHAPE'].includes(code as string),`${code} for ${JSON.stringify(value)}`);
    return true;
  });
});

test('the kernel command still returns one committed receipt for a link-existing decision',async()=>{
  const calls:any[]=[];
  const executor:RecognitionAdoptionExecutor={adopt:async input=>{calls.push(input);return {receipt:{kind:'adoptRecognitionCandidates',entityId:input.payload.taskId,revision:9}};}};
  const service=new OntologyKernelService({} as never,async()=>({revision:'7'}),executor);
  const command:Command={workspaceId:'ws',operationId:'link-op',expectedRevision:22,kind:'adoptRecognitionCandidates',payload:payload([linkCandidate])} as Command;
  assert.deepEqual(await service.execute({principalId:'alice'},command),{state:'committed',operationId:'link-op',receipt:{kind:'adoptRecognitionCandidates',entityId:'task-1',revision:9}});
  assert.deepEqual(calls[0].payload.candidates,[linkCandidate],'the reviewed link plan reaches the executor unchanged');
});
