// Inspect the published ot-demo-0001 1.2 definition for the file source registration and bindings.
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const OUT=resolve('verification/prod-lifecycle-20261211/agent-b');
const raw=await readFile(resolve(OUT,'k-active-ot-demo-0001.json'),'utf8');
const j=JSON.parse(raw);
const d=j.definition??{};
const w=d.sections?.source?.working??{};
const report={
  modelId:d.modelId,version:d.version,status:j.status,revision:j.revision,digest:(j.digest??'').slice(0,16),
  mentionsFile:/recognition-equipment/.test(raw),
  workingKeys:Object.keys(w),
  objectCount:(w.objects??[]).length,
  relationCount:(w.relations??[]).length,
  bindings:(w.bindings??[]).map(b=>({id:b.id,objectId:b.objectId,sourceId:b.sourceId,assetId:b.assetId,datasetId:b.datasetId,fields:Array.isArray(b.fields)?b.fields.length:null})),
  sources:w.sources??w.fileSources??null,
};
const idx=raw.indexOf('recognition-equipment');
report.fileContext=idx>0?raw.slice(Math.max(0,idx-400),idx+400):null;
await writeFile(resolve(OUT,'k-demo-1.2-summary.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,1).slice(0,2600));
