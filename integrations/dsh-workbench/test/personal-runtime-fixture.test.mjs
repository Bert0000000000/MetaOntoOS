import assert from 'node:assert/strict';
import test from 'node:test';
import {startModelFixture} from '../verification/personal-runtime/model-fixture.mjs';
test('controlled native model fixture streams separate credentials, rejects model mismatch/revocation and redacts evidence',async()=>{
 const owners=['a','b'].map(id=>({id,key:'fixture-secret-'+id,model:'fixture-model-'+id,answer:'CONTROLLED_ANSWER_'+id}));
 const fixture=await startModelFixture(owners);
 const call=(owner,model=owner.model)=>fetch(fixture.localURL+'/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+owner.key,'Content-Type':'application/json'},body:JSON.stringify({model,stream:true,messages:[{role:'user',content:'acceptance'}]})});
 try{
  const results=await Promise.all(owners.map(async owner=>{const response=await call(owner);assert.equal(response.status,200);return response.text();}));
  for(let i=0;i<2;i++){assert.match(results[i],/chat.completion.chunk/);assert.match(results[i],/\[DONE\]/);const text=results[i].split('\n').filter(line=>line.startsWith('data: {')).map(line=>JSON.parse(line.slice(6)).choices[0].delta.content??'').join('');assert.equal(text,owners[i].answer);assert.equal(text.includes(owners[1-i].answer),false);}
  assert.equal(fixture.peak,2);assert.equal((await call(owners[0],owners[1].model)).status,400);
  fixture.revoke(owners[0].key);assert.equal((await call(owners[0])).status,401);
  assert.equal((await call(owners[1])).status,200);
  assert.equal(JSON.stringify(fixture.requests).includes('fixture-secret'),false);
 }finally{await fixture.close();}
});
