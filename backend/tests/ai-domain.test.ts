import {test} from 'node:test';
import assert from 'node:assert/strict';
test('AI methods strictly validate bounded goal and prerequisites and immutable client fields',async()=>{
 const {validateCreate,validateSave}=await import('../src/ai/domain.ts');
 const input={key:'compare-method',kind:'method',name:'资料核对',config:{description:'',goal:'形成结论',situations:['资料核对'],assumptions:['来源可用']}};
 assert.deepEqual(validateCreate(input),input);
 for(const key of ['actor','workspace','updatedAt','publishedVersion','history'])assert.throws(()=>validateCreate({...input,[key]:'spoof'}));
 for(const key of ['','1abc','a'.repeat(81),'a b'])assert.throws(()=>validateCreate({...input,key}));
 for(const config of [{...input.config,goal:''},{...input.config,assumptions:[]},{...input.config,situations:['']},{...input.config,description:'x'.repeat(4001)},{...input.config,assumptions:Array(51).fill('x')},{...input.config,goal:3},{...input.config,steps:[]}])assert.throws(()=>validateCreate({...input,config}));
 assert.throws(()=>validateSave({revision:-1,name:'x',config:input.config}));assert.throws(()=>validateSave({revision:0,name:'x',config:input.config,key:'change'}));
});
