import {readFile} from "node:fs/promises";
const a=JSON.parse(await readFile("evidence-data10/semantic-active.json","utf8"));
const b=JSON.parse(await readFile("evidence-data10/semantic-models.json","utf8"));
const d=a.json??a; const m=b.json??b;
console.log("active keys",Object.keys(d));
console.log("revision",d.revision,"modelId",d.definition?.modelId,"version",d.definition?.version,"types",d.definition?.objectTypes?.length);
console.log("types sample",JSON.stringify((d.definition?.objectTypes??[]).slice(0,4).map(t=>({id:t.id,name:t.name,props:(t.properties??[]).length,required:(t.properties??[]).filter(p=>p.required).map(p=>p.id)}))));
console.log("models keys",Object.keys(m),JSON.stringify(m).slice(0,400));
console.log("proto keys a",Object.keys(a));
