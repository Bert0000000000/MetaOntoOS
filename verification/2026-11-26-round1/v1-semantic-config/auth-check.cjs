const fs=require('fs');const cfg=JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json','utf8'));const B='http://127.0.0.1:3104';const W='http://127.0.0.1:3103';
(async()=>{
for(const [m,p,auth] of [['GET','/health',false],['GET','/api/auth/config',false],['GET','/api/auth/session',true],['GET','/api/ontology/kernel/models/active',true]]){
 const h={Accept:'application/json'}; if(auth)h.Authorization='Bearer '+cfg.apiToken;
 const r=await fetch(B+p,{headers:h});const t=await r.text();console.log(m,p,r.status,t.slice(0,180).replace(/\n/g,' '));
}
const r2=await fetch(W+'/metaontoos-platform/auth/dev-login',{redirect:'manual'});console.log('web dev-login',r2.status,(await r2.text()).slice(0,120));
if(true){const r=await fetch(B+'/api/ontology/kernel/models/active',{headers:{Authorization:'Bearer '+cfg.apiToken}});const t=await r.text();console.log('active size',t.length,'origin=',t.includes('"origin"'),'source=',t.includes('"source'),'updatedAt=',t.includes('updatedAt'));}
})().catch(e=>{console.error(e);process.exit(1)});
