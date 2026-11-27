import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as domain from '../src/ai/domain.ts';

const empty={description:'',role:'',responsibilities:[],instructions:'',useCases:[],boundaries:[],inputRequirements:'',outputRequirements:'',provider:{mode:'initiator-default'},skills:[],allowedTools:[],ontology:null};
test('employee discriminator accepts incomplete drafts independently of publication requirements',()=>{
 assert.deepEqual(domain.validateCreate({kind:'employee',key:'analyst',name:'资料分析员',config:empty}),{kind:'employee',key:'analyst',name:'资料分析员',config:empty});
 assert.throws(()=>domain.validateCreate({kind:'employee',key:'analyst',name:'invalid\0name',config:empty}));
});
test('employee parser rejects unknown provider material, duplicates, noncanonical arrays and UTF8 budget overflow',async()=>{
 const {parseEmployeeConfig,emptyEmployeeConfig}=await import('../../frontend/packages/workbench/src/contracts/employee-config.ts');
 assert.deepEqual(emptyEmployeeConfig(),empty);
 const valid={...empty,role:'资料分析员',responsibilities:['核对来源'],skills:[{id:'source-review',name:'资料核对',description:'核对来源',content:'返回原文出处并区分推断。'}],ontology:{modelId:'local-ontology',version:'23.1'}};
 assert.deepEqual(parseEmployeeConfig(valid),valid);
 const legacy={...valid} as Record<string,unknown>;delete legacy.ontology;assert.deepEqual(parseEmployeeConfig(legacy),{...valid,ontology:null},'drafts written before the binding existed stay readable');
 const sparse=new Array(1),extra=['a'];Object.assign(extra,{unexpected:'x'});
 for(const change of [{provider:{mode:'named',providerId:'p',modelId:'m',apiKey:'forbidden'}},{unknown:true},{role:'\0'},{ontology:{modelId:'bad id',version:'23.1'}},{ontology:{modelId:'local-ontology',version:''}},{ontology:{modelId:'local-ontology',version:'23.1',digest:'x'}},{ontology:{modelId:'local-ontology',version:'https://x'}},{skills:[valid.skills[0],valid.skills[0]]},{skills:[{...valid.skills[0],id:'Not Valid'}]},{allowedTools:['a','a']},{allowedTools:['']},{responsibilities:sparse},{responsibilities:extra},{skills:Array.from({length:21},(_,i)=>({...valid.skills[0],id:'s-'+i}))},{role:'x'.repeat(101)}])assert.equal(parseEmployeeConfig({...valid,...change}),null,JSON.stringify(change));
 const big={...empty,skills:Array.from({length:8},(_,i)=>({id:'s-'+i,name:'skill '+i,description:'',content:'中'.repeat(32768)}))};
 assert.equal(parseEmployeeConfig(big),null,'UTF8 bytes exceed 256KiB even when character count does not');
 assert.ok(parseEmployeeConfig({...big,skills:big.skills.slice(0,2)}));
 const exact={...big,skills:big.skills.map(s=>({...s,content:'x'.repeat(32768)}))};const excess=Buffer.byteLength(JSON.stringify(exact))-256*1024;exact.skills[7]!.content=exact.skills[7]!.content.slice(excess);assert.equal(Buffer.byteLength(JSON.stringify(exact)),256*1024);assert.ok(parseEmployeeConfig(exact));exact.skills[7]!.content+='x';assert.equal(parseEmployeeConfig(exact),null);
});
test('employee publication validates role, responsibility and all chosen skill content before writes',()=>{
 const publish=(domain as any).assertEmployeePublishable;
 assert.equal(typeof publish,'function');
 for(const config of [empty,{...empty,role:'x'},{...empty,role:'x',responsibilities:['x'],provider:{mode:'named',providerId:'',modelId:''}},{...empty,role:'x',responsibilities:['x'],skills:[{id:'s',name:'',description:'',content:''}]}])assert.throws(()=>publish(config),(error:any)=>error.status===422&&error.code==='INCOMPLETE_EMPLOYEE');
 const bindingRequired={...empty,role:'x',responsibilities:['x']};
 assert.throws(()=>publish(bindingRequired),(error:any)=>error.status===422&&error.code==='ONTOLOGY_BINDING_REQUIRED');
 publish({...bindingRequired,ontology:{modelId:'local-ontology',version:'23.1'}});
});
