import {readFile} from "node:fs/promises";
for(const f of ["kernel-objects.json","semantic-models.json"]){
 try{const j=JSON.parse(await readFile("evidence-data10/"+f,"utf8"));console.log(f,"status",j.status,"error",j.error);}catch(e){console.log(f,"ERR",e.message);}
}
