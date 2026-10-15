import {test} from 'node:test';
import assert from 'node:assert/strict';
test('AI methods strictly validate bounded goal and prerequisites and immutable client fields',async()=>{
 const {validateCreate,validateSave}=await import('../src/ai/domain.ts');
 const input={key:'compare-method',kind:'method',name:'资料核对',config:{description:'',goal:'形成结论',situations:['资料核对'],assumptions:['来源可用']}};
 assert.deepEqual(validateCreate(input),{...input,config:{...input.config,steps:[],input:'',output:'',criteria:[],cases:[],restrictions:[]}});
 for(const key of ['actor','workspace','updatedAt','publishedVersion','history'])assert.throws(()=>validateCreate({...input,[key]:'spoof'}));
 for(const key of ['','1abc','a'.repeat(81),'a b'])assert.throws(()=>validateCreate({...input,key}));
 for(const config of [{...input.config,goal:''},{...input.config,assumptions:[]},{...input.config,situations:['']},{...input.config,description:'x'.repeat(4001)},{...input.config,assumptions:Array(51).fill('x')},{...input.config,goal:3},{...input.config,steps:[]}])assert.throws(()=>validateCreate({...input,config}));
 assert.throws(()=>validateSave({revision:-1,name:'x',config:input.config}));assert.throws(()=>validateSave({revision:0,name:'x',config:input.config,key:'change'}));
});

test('method drafts accept bounded steps and optional input/output/criteria while rejecting partial shapes',async()=>{
 const {validateCreate,validateSave}=await import('../src/ai/domain.ts');
 const legacy={description:'',goal:'形成结论',situations:['核对'],assumptions:['来源可访问']};
 const config={...legacy,steps:[{id:'collect',title:'收集',instructions:'收集来源资料'},{id:'compare',title:'核对',instructions:'逐条核对'}],input:'来源资料',output:'差异清单及出处',criteria:['每条结论有依据']};
 const input={key:'compare',kind:'method',name:'核对',config};
 assert.deepEqual(validateCreate(input).config,{...config,cases:[],restrictions:[]});
 assert.deepEqual(validateSave({revision:2,name:'核对',config}).config,{...config,cases:[],restrictions:[]});
 const maximum=validateCreate({...input,config:{...config,steps:Array.from({length:100},(_,i)=>({id:'s'+i,title:'x'.repeat(200),instructions:'x'.repeat(4000)})),input:'x'.repeat(4000),output:'x'.repeat(4000),criteria:Array(50).fill('x'.repeat(2000))}});assert.equal(maximum.kind,'method');if(maximum.kind==='method')assert.equal(maximum.config.steps.length,100);
 for(const bad of [
  {...config,steps:[config.steps[0],config.steps[0]]},{...config,steps:Array(101).fill(config.steps[0])},
  ...[{id:'1bad'},{id:'a'.repeat(81)},{title:''},{title:'x'.repeat(201)},{instructions:''},{instructions:'x'.repeat(4001)},{instructions:42},{extra:'unknown'}].map(change=>({...config,steps:[{...config.steps[0],...change}]})),
  {...config,steps:{}},{...config,input:1},{...config,input:'x'.repeat(4001)},{...config,output:'x'.repeat(4001)},
  {...config,criteria:['']},{...config,criteria:Array(51).fill('x')},{...config,criteria:['x'.repeat(2001)]},{...config,criteria:[42]},
  {...legacy,steps:[]},{...config,unexpected:true}
 ])assert.throws(()=>validateCreate({...input,config:bad}));
});
