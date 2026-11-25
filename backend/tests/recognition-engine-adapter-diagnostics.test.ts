import {test} from 'node:test';
import assert from 'node:assert/strict';
import {adaptEngineResult,validateDiscovery} from '../src/recognition/engine-adapter.ts';
import {DomainError,emptyModel} from '../src/ontology/domain.ts';

function fixture(){
 const file=(id:string)=>({id,name:id,sha256:id,size:1,format:'csv',parser:'test',status:'parsed',availableSheets:[],blocks:[],warnings:[],tables:[{sheet:'Rows',headerRow:1,columnStart:1,columnCount:2,rowCount:2,sampledRows:2,sampleLimit:20,columns:[{column:1,name:'Supplier Code'},{column:2,name:'Region'}],rows:[{row:1,values:['Supplier Code','Region']},{row:2,values:['A','CN']}]}]});
 const task:any={id:'task',revision:1,status:'ready',files:[file('a'),file('b')],candidates:[],questions:[],runs:[],selections:[]};
 const sources=[{sheet:'opaque-a',fileId:'a',originalSheet:'Rows'},{sheet:'opaque-b',fileId:'b',originalSheet:'Rows'}];
 const draft:any={classes:[{id:'supplier',name:'供应商',properties:[{id:'code',name:'供应商编码',dataType:'string'},{id:'region',name:'区域',dataType:'string'}],identity:['code','region']}],relationships:[],mappings:[{classId:'supplier',sheet:'opaque-b',bindings:{code:'Supplier Code',region:'Region'}}]};
 const snapshot:any={model:emptyModel()},execution={provider:'test',model:'test',runId:'run'};
 return {task,sources,draft,snapshot,execution};
}
const adapt=(f:any,result?:any)=>adaptEngineResult(f.task,f.snapshot,result??{draft:f.draft},f.sources,f.execution);
const relation=(over:any={})=>({id:'r',name:'关联',source:'supplier',target:'supplier',joins:[{sourceProperty:'code',targetProperty:'code'}],...over});

/** A diagnostic message may only contain fixed wording plus a structural locator. */
const locator=/^逆向发现结果含无效引用或缺少可核对来源（[A-Za-z0-9_[\]\.]+），请核对原始表格后重试。$/;
function failure(run:()=>unknown,path:string,forbidden?:string):DomainError{
 let error:unknown;
 try{run();}catch(caught){error=caught;}
 assert.ok(error instanceof DomainError,'expected a DomainError');
 assert.equal(error.status,422);
 assert.equal(error.code,'ENGINE_RESULT_INVALID');
 assert.equal(error.message,`逆向发现结果含无效引用或缺少可核对来源（${path}），请核对原始表格后重试。`);
 assert.match(error.message,locator);
 if(forbidden)assert.ok(!error.message.includes(forbidden),`locator must not echo engine data: ${forbidden}`);
 return error;
}

test('property whitelist failures locate the exact class/property field without echoing the value',()=>{
 const f=fixture();f.draft.classes[0].properties[1].dataType='BLOB_SECRET';
 failure(()=>adapt(f),'classes[0].properties[1].dataType','BLOB_SECRET');
});
test('evidence failures locate the evidence entry and whether sheet or fields are wrong',()=>{
 const fields=fixture();fields.draft.classes[0].evidence=[{kind:'source',sheet:'opaque-b',columns:['SECRET_COLUMN']}];
 failure(()=>adapt(fields),'classes[0].evidence[0].fields','SECRET_COLUMN');
 const sheet=fixture();sheet.draft.classes[0].evidence=[{kind:'source',sheet:'SECRET_SHEET',columns:['Region']}];
 failure(()=>adapt(sheet),'classes[0].evidence[0].sheet','SECRET_SHEET');
 const mapping=fixture();mapping.draft.mappings[0].sheet='SECRET_SHEET';
 failure(()=>adapt(mapping),'mappings[0].sheet','SECRET_SHEET');
});
test('identity, parent and duplicate declarations stay locatable by index',()=>{
 const identity=fixture();identity.draft.classes[0].identity=['code','SECRET_PROPERTY'];
 failure(()=>adapt(identity),'classes[0].identity[1]','SECRET_PROPERTY');
 const parent=fixture();parent.draft.classes[0].parentClassId='SECRET_PARENT';
 failure(()=>adapt(parent),'classes[0].parentClassId','SECRET_PARENT');
 const duplicateClass=fixture();duplicateClass.draft.classes.push(structuredClone(duplicateClass.draft.classes[0]));
 failure(()=>adapt(duplicateClass),'classes[1].id');
 const duplicateProperty=fixture();duplicateProperty.draft.classes[0].properties.push({id:'code',name:'重复',dataType:'string'});
 failure(()=>adapt(duplicateProperty),'classes[0].properties[2].id');
});
test('mapping failures distinguish sheet, bindings shape, property and source field',()=>{
 const classId=fixture();classId.draft.mappings.push({classId:'SECRET_CLASS',sheet:'opaque-b',bindings:{code:'Supplier Code'}});
 failure(()=>adapt(classId),'mappings[1].classId','SECRET_CLASS');
 const bindings=fixture();bindings.draft.mappings[0].bindings=[];
 failure(()=>adapt(bindings),'mappings[0].bindings');
 const property=fixture();property.draft.mappings[0].bindings.SECRET_PROPERTY='Region';
 failure(()=>adapt(property),'mappings[0].bindings[2]','SECRET_PROPERTY');
 const field=fixture();field.draft.mappings[0].bindings.region='SECRET_FIELD';
 failure(()=>adapt(field),'mappings[0].bindings[1].sourceField','SECRET_FIELD');
});
test('relation failures locate id, endpoints, joins and cardinality fields',()=>{
 const duplicate=fixture();duplicate.draft.relationships=[relation(),relation()];
 failure(()=>adapt(duplicate),'relations[1].id');
 const source=fixture();source.draft.relationships=[relation({source:'SECRET_SOURCE'})];
 failure(()=>adapt(source),'relations[0].source','SECRET_SOURCE');
 const target=fixture();target.draft.relationships=[relation({target:'SECRET_TARGET'})];
 failure(()=>adapt(target),'relations[0].target','SECRET_TARGET');
 const join=fixture();join.draft.relationships=[relation({joins:[{sourceProperty:'code',targetProperty:'SECRET_JOIN'}]})];
 failure(()=>adapt(join),'relations[0].joins[0].targetProperty','SECRET_JOIN');
 const cardinality=fixture();cardinality.draft.relationships=[relation({cardinality:'1:9'})];
 failure(()=>adapt(cardinality),'relations[0].cardinality');
 const status=fixture();status.draft.relationships=[relation({cardinalityStatus:'maybe'})];
 failure(()=>adapt(status),'relations[0].cardinalityStatus');
 const selection=fixture();selection.draft.relationships=[relation({targetSelection:'all'})];
 failure(()=>adapt(selection),'relations[0].targetSelection');
});
test('document-level envelope failures locate notes, semantics and quality arrays',()=>{
 const notes=fixture();notes.draft.notes=['ok',42];
 failure(()=>adapt(notes),'notes[1]');
 const semantics=fixture();semantics.draft.semantics=[];
 failure(()=>adapt(semantics),'semantics');
 const findings=fixture();
 failure(()=>adapt(findings,{draft:findings.draft,quality:{findings:{}}}),'quality.findings');
 const reviewNotes=fixture();
 failure(()=>adapt(reviewNotes,{draft:reviewNotes.draft,quality:{reviewNotes:['ok',7]}}),'quality.reviewNotes[1]');
});
test('adoption re-validation locates stale discovery metadata and bindings',()=>{
 const f=fixture(),r=adapt(f),candidate:any=r.candidates[0];
 validateDiscovery(candidate,f.task,[candidate.definition]);
 const version:any=structuredClone(candidate);version.definition.discovery.version=2;
 failure(()=>validateDiscovery(version,f.task,[version.definition]),'definition.discovery.version');
 const identity:any=structuredClone(candidate);identity.definition.discovery.identity=['SECRET_ID'];
 failure(()=>validateDiscovery(identity,f.task,[identity.definition]),'definition.discovery.identity[0]','SECRET_ID');
 const parent:any=structuredClone(candidate);parent.definition.discovery.parentClassId='SECRET_PARENT';
 failure(()=>validateDiscovery(parent,f.task,[parent.definition]),'definition.discovery.parentClassId','SECRET_PARENT');
 const evidence:any=structuredClone(candidate);evidence.definition.discovery.mappings[0].fileId='a';
 failure(()=>validateDiscovery(evidence,f.task,[evidence.definition]),'definition.discovery.mappings[0].fileId');
 const field:any=structuredClone(candidate);field.definition.discovery.mappings[0].bindings[0].sourceField='SECRET_FIELD';
 failure(()=>validateDiscovery(field,f.task,[field.definition]),'definition.discovery.mappings[0].bindings[0].sourceField','SECRET_FIELD');
 const property:any=structuredClone(candidate);property.definition.discovery.mappings[0].bindings[0].propertyId='SECRET_PROPERTY';
 failure(()=>validateDiscovery(property,f.task,[property.definition]),'definition.discovery.mappings[0].bindings[0].propertyId','SECRET_PROPERTY');
});
test('relation adoption re-validation locates endpoints and join properties',()=>{
 const f=fixture();f.draft.relationships=[relation()];
 const r=adapt(f),objects=r.candidates.map(c=>c.definition),candidate:any=r.candidates.find(c=>c.kind==='relation');
 validateDiscovery(candidate,f.task,objects);
 const from:any=structuredClone(candidate);from.definition.from='SECRET_FROM';
 failure(()=>validateDiscovery(from,f.task,objects),'definition.from','SECRET_FROM');
 const join:any=structuredClone(candidate);join.definition.discovery.joins[0].targetProperty='SECRET_JOIN';
 failure(()=>validateDiscovery(join,f.task,objects),'definition.discovery.joins[0].targetProperty','SECRET_JOIN');
});
