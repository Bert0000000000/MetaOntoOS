import {devLogin,makeClient,prefix,gateway} from "./data10-lib.mjs";
const s=await devLogin();const {call}=makeClient({cookie:s.cookie});
const D=prefix+"/data-api",K=prefix+"/ontology-kernel-api",SEM=prefix+"/semantic-data-api";
const show=async(label,r)=>console.log(label,r.status,r.json?.code??"",JSON.stringify(r.json?.message??r.text?.slice(0,80)??"").slice(0,90));
const models=await call("GET",K+"/models");const dr=models.json?.dataRevision;
for(const p of ["/objects?typeId=partner&page=1&pageSize=2&dataRevision="+dr,"/objects?typeId=partner&page=1&pageSize=2","/objects?page=1&pageSize=2&dataRevision="+dr,"/objects?typeId=partner&dataRevision="+dr]){
 await show("OBJ "+p,await call("GET",SEM+p));
}
const col=await call("GET",D+"/columnar");const sid=col.json?.items?.[0]?.id;
for(const body of [{},{limit:5},{page:1,pageSize:5},{columns:[]}]){
 const r=await call("POST",D+"/columnar/"+sid+"/query",{headers:{Origin:gateway},body});await show("COLQ "+JSON.stringify(body),r);
}
const svc=await call("GET",D+"/services");const sid2=svc.json?.items?.[0]?.id;
for(const q of ["?page=1&pageSize=5","?limit=5",""]){
 await show("INV "+q,await call("GET",D+"/services/"+sid2+"/invocations"+q));
}
const ds=await call("GET",D+"/integration/datasets");const did=ds.json?.items?.[0]?.id;
for(const q of ["?page=1&pageSize=5","?limit=5",""]){
 await show("ROWS "+q,await call("GET",D+"/integration/datasets/"+did+"/rows"+q));
}
const a=await call("GET",D+"/assets");const aid=a.json?.items?.[0]?.id;
for(const q of ["?page=1&pageSize=5","?limit=5",""]){
 await show("AROWS "+q,await call("GET",D+"/assets/"+encodeURIComponent(aid)+"/rows"+q));
}
