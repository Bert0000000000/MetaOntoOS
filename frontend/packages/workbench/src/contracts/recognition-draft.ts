import type {RecognitionCandidate,RecognitionReviewDraft,RecognitionSelection,RecognitionDecision,RecognitionAdoptionSelection} from './recognition.ts';
import recognitionPolicy from './recognition-policy.json' with {type:'json'};
const record=(v:unknown):v is Record<string,any>=>Boolean(v&&typeof v==='object'&&!Array.isArray(v));
const text=(v:unknown):v is string=>typeof v==='string';
const strings=(v:unknown):v is string[]=>Array.isArray(v)&&v.every(text);
const optional=(v:unknown,check:(v:any)=>boolean)=>v===undefined||check(v);
const only=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).every(key=>keys.includes(key));
export function validRecognitionDecision(value:unknown):value is RecognitionDecision {
 if(!record(value))return false;
 if(value.mode==='create')return only(value,['mode']);
 return value.mode==='link-existing'&&only(value,['mode','targetObjectId','sources'])&&text(value.targetObjectId)&&Array.isArray(value.sources)&&value.sources.length<=256&&value.sources.every(s=>record(s)&&only(s,['fileId','sheet','sourceKey','mappings'])&&['fileId','sheet','sourceKey'].every(k=>text(s[k]))&&Array.isArray(s.mappings)&&s.mappings.length<=100&&s.mappings.every((m:any)=>record(m)&&only(m,['candidatePropertyId','targetPropertyId','sourceField'])&&['candidatePropertyId','targetPropertyId','sourceField'].every(k=>text(m[k]))));
}
export function recognitionReviewSelections(review:RecognitionReviewDraft):RecognitionAdoptionSelection[]{
 return review.selected.map(candidateId=>{const decision=review.decisions?.[candidateId];return decision?.mode==='link-existing'?{candidateId,...structuredClone(decision)}:{candidateId,...(decision?{mode:'create' as const}:{}),definition:review.edits[candidateId]};});
}
/** Drafts accept unfinished text fields; final confirmation applies business validation. */
export function validRecognitionDefinition(kind:RecognitionCandidate['kind'],d:unknown):boolean {
 if(!record(d)||!['id','name','key'].every(key=>text(d[key])))return false;
 if(kind==='object')return ['parentId','description','identifier'].every(key=>text(d[key]))&&strings(d.lifecycle)&&Array.isArray(d.semanticRefs)&&d.semanticRefs.every((pin:any)=>record(pin)&&text(pin.semanticId)&&text(pin.version))&&Array.isArray(d.properties)&&d.properties.every((p:any)=>record(p)&&['id','name','key','type','origin','description'].every(key=>text(p[key]))&&typeof p.required==='boolean'&&['example','expression','semanticId','semanticIdVersion','unitSemanticId','unitSemanticIdVersion','enumSemanticId','enumSemanticIdVersion'].every(key=>optional(p[key],text)));
 if(kind==='relation')return text(d.from)&&text(d.to)&&['description','direction','cardinality','condition'].every(key=>optional(d[key],text));
 return ['concept','term','unit','enum','time','metric'].includes(d.kind)&&['definition','scope','changeNote'].every(key=>text(d[key]))&&record(d.settings)&&optional(d.synonyms,strings)&&['description','examples','positiveExamples','negativeExamples'].every(key=>optional(d[key],text));
}
export function validRecognitionReviewDraft(value:unknown,candidates:RecognitionCandidate[]):value is RecognitionReviewDraft {
 if(!record(value)||!text(value.resultGeneration)||!record(value.edits)||!strings(value.selected)||new Set(value.selected).size!==value.selected.length)return false;
 if(value.decisions!==undefined&&(!record(value.decisions)||!Object.entries(value.decisions).every(([id,d])=>candidates.some(c=>c.id===id&&(c.kind==='object'||(d as any)?.mode==='create'))&&validRecognitionDecision(d))))return false;
 return Object.entries(value.edits).every(([id,d])=>{const c=candidates.find(c=>c.id===id);return c&&record(d)&&d.id===c.definition.id&&validRecognitionDefinition(c.kind,d);})&&value.selected.every(id=>Object.hasOwn(value.edits,id)&&candidates.some(c=>c.id===id));
}
export function validRecognitionDraftRanges(value:unknown):value is RecognitionSelection[] {
 return Array.isArray(value)&&value.length<=recognitionPolicy.sheets*4&&value.every(r=>record(r)&&text(r.fileId)&&text(r.sheet)&&['headerRow','rowStart','rowEnd','columnStart','columnEnd'].every(key=>Number.isSafeInteger(r[key])&&r[key]>=0&&r[key]<=1e9));
}
