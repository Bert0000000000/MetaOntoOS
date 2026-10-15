const invalid=()=>{throw Object.assign(Error('Inference source handle is invalid'),{code:'INFERENCE_SOURCE'});};
const handle=index=>'source-'+(index+1);
/** The model references this request's bounded inputs without copying UUIDs or digests. */
export function inferenceSourceTask(task){
 const refs=new Map(task.files.map((file,index)=>[file.id,handle(index)]));
 return {...task,files:task.files.map((file,index)=>({...structuredClone(file),id:handle(index),sha256:'server-bound'})),selections:task.selections.map(selection=>{
  const fileId=refs.get(selection.fileId);if(!fileId)invalid();return {...selection,fileId};
 })};
}
/** Only the trusted request snapshot supplies file identity/version; coordinates and quotes
 * remain untouched and must still pass the backend's exact source evidence validation. */
export function bindInferenceSources(result,files){
 const refs=new Map(files.map((file,index)=>[handle(index),file]));
 return {...result,candidates:result.candidates.map(candidate=>{
  if(!Array.isArray(candidate?.evidence))invalid();
  return {...candidate,evidence:candidate.evidence.map(evidence=>{
   const file=refs.get(evidence?.fileId);if(!file||evidence.sha256!=='server-bound')invalid();
   return {...evidence,fileId:file.id,sha256:file.sha256};
  })};
 })};
}
