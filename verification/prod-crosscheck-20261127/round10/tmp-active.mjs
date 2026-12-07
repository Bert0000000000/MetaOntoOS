import {devLogin,makeClient,prefix,save} from "./data10-lib.mjs";
const s=await devLogin();const {call}=makeClient({cookie:s.cookie});
const a=await call("GET",prefix+"/ontology-kernel-api/models/active");
await save("semantic-active-now.json",a);
const d=a.json??a;
console.log("status",a.status,"topKeys",Object.keys(d));
const def=d.definition??d.active?.definition??{};
console.log("defKeys",Object.keys(def),"modelId",def.modelId,"version",def.version,"types",(def.objectTypes??[]).length);
console.log(JSON.stringify(d).slice(0,600));
