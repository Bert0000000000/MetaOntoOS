import type {RecognitionCandidate,RecognitionReviewDraft,RecognitionSelection} from './recognition.ts';
import recognitionPolicy from './recognition-policy.json' with {type:'json'};
const record=(v:unknown):v is Record<string,any>=>Boolean(v&&typeof v==='object'&&!Array.isArray(v));
const text=(v:unknown):v is string=>typeof v==='string';
const strings=(v:unknown):v is string[]=>Array.isArray(v)&&v.every(text);
const optional=(v:unknown,check:(v:any)=>boolean)=>v===undefined||check(v);
/** Drafts accept unfinished text fields; final confirmation applies business validation. */
export function validRecognitionDefinition(kind:RecognitionCandidate['kind'],d:unknown):boolean {
 if(!record(d)||!['id','name','key'].every(key=>text(d[key])))return false;
 if(kind==='object')return ['parentId','description','identifier'].every(key=>text(d[key]))&&strings(d.lifecycle)&&Array.isArray(d.semanticRefs)&&d.semanticRefs.every((pin:any)=>record(pin)&&text(pin.semanticId)&&text(pin.version))&&Array.isArray(d.properties)&&d.properties.every((p:any)=>record(p)&&['id','name','key','type','origin','description'].every(key=>text(p[key]))&&typeof p.required==='boolean'&&['example','expression','semanticId','semanticIdVersion','unitSemanticId','unitSemanticIdVersion','enumSemanticId','enumSemanticIdVersion'].every(key=>optional(p[key],text)));
 if(kind==='relation')return text(d.from)&&text(d.to)&&['description','direction','cardinality','condition'].every(key=>optional(d[key],text));
 return ['concept','term','unit','enum','time','metric'].includes(d.kind)&&['definition','scope','changeNote'].every(key=>text(d[key]))&&record(d.settings)&&optional(d.synonyms,strings)&&['description','examples','positiveExamples','negativeExamples'].every(key=>optional(d[key],text));
}
export function validRecognitionReviewDraft(value:unknown,candidates:RecognitionCandidate[]):value is RecognitionReviewDraft {
 if(!record(value)||!text(value.resultGeneration)||!record(value.edits)||!strings(value.selected)||new Set(value.selected).size!==value.selected.length)return false;
 return Object.entries(value.edits).every(([id,d])=>{const c=candidates.find(c=>c.id===id);return c&&record(d)&&d.id===c.definition.id&&validRecognitionDefinition(c.kind,d);})&&value.selected.every(id=>Object.hasOwn(value.edits,id)&&candidates.some(c=>c.id===id));
}
export function validRecognitionDraftRanges(value:unknown):value is RecognitionSelection[] {
 return Array.isArray(value)&&value.length<=recognitionPolicy.sheets*4&&value.every(r=>record(r)&&text(r.fileId)&&text(r.sheet)&&['headerRow','rowStart','rowEnd','columnStart','columnEnd'].every(key=>Number.isSafeInteger(r[key])&&r[key]>=0&&r[key]<=1e9));
}
