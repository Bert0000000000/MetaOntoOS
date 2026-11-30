const fs = await import('node:fs');
const j = JSON.parse(fs.readFileSync('model-r6f1.json','utf8'));
const d = j.body?.definition ?? j.definition ?? j.body;
console.log('top', Object.keys(d));
console.log('source keys', Object.keys(d.sections?.source ?? {}));
console.log('working objects', (d.sections?.source?.working?.objects ?? []).map(o=>({id:o.id,name:o.name,props:o.properties?.length})));
console.log('releases', (d.sections?.source?.releases ?? []).length, JSON.stringify(d.sections?.source?.releases).slice(0,300));
console.log('modelId/version', d.modelId, d.version, 'objectTypes', d.objectTypes.map(o=>({id:o.id,keys:Object.keys(o)})), 'rels', d.relationTypes.length);
console.log('semantics keys', Object.keys(d.sections?.source?.semantics ?? {}), 'bindings', (d.sections?.source?.working?.bindings ?? []).length, 'actions', (d.sections?.source?.working?.actions ?? []).length);
