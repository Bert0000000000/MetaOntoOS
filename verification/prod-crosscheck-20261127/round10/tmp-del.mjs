import {devLogin,makeClient,prefix} from "./data10-lib.mjs";
const s=await devLogin();const {call}=makeClient({cookie:s.cookie});
const tally={};const errs=[];
for(let i=0;i<20;i++){
 const id=crypto.randomUUID();
 const r=await call("DELETE",prefix+"/data-api/columnar/"+id);
 tally[r.status??"NULL"]=(tally[r.status??"NULL"]||0)+1;
 if(r.status!==404)errs.push({i,status:r.status,error:r.error,code:r.json?.code,body:r.text?.slice(0,120)});
}
console.log(JSON.stringify({tally,errs:errs.slice(0,6)},null,1));
