import {devLogin,makeClient,prefix,gateway,backend,save,mask} from './data10-lib.mjs';
const session=await devLogin();
const {call}=makeClient({cookie:session.cookie});
const out={attempts:[],direct:[]};
const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333','49f8dee2-a4df-4689-9eae-1a57685d3437'];
for(const id of ids){
 const r=await call('DELETE',prefix+'/data-api/columnar/'+id);
 out.attempts.push({id,status:r.status,error:r.error,code:r.json?.code,message:mask(String(r.json?.message??''))});
 await new Promise(res=>setTimeout(res,250));
}
// direct backend, bypassing the host proxy: same delete, no Origin (backend requires Origin for mutations)
for(const id of [ids[0],ids[1]]){
 const r=await call('DELETE','/api/data/columnar/'+id,{base:backend});
 out.direct.push({id,status:r.status,error:r.error,code:r.json?.code,message:mask(String(r.json?.message??''))});
}
// backend with Origin (expected business 404 path)
const withOrigin=await call('DELETE','/api/data/columnar/'+ids[2],{base:backend,headers:{Origin:'http://127.0.0.1:3103'}});
out.directWithOrigin={id:ids[2],status:withOrigin.status,error:withOrigin.error,code:withOrigin.json?.code,message:mask(String(withOrigin.json?.message??''))};
// is the host still healthy afterwards?
const after=await call('GET',prefix+'/data-api/columnar');
out.afterStatus=after.status;
out.afterCount=after.json?.items?.length??null;
await save('repro-delete-missing.json',out);
console.log(JSON.stringify(out,null,1));
