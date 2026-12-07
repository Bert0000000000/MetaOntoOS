import {devLogin,makeClient,prefix} from "./data10-lib.mjs";
const s=await devLogin();const {call}=makeClient({cookie:s.cookie});
const K=prefix+"/ontology-kernel-api";
const a=await call("GET",K+"/models/active");
console.log("status",a.status,"keys",Object.keys(a),"jsonKeys",a.json?Object.keys(a.json):null,"def?",!!a.json?.definition);
