import {createHmac,timingSafeEqual} from 'node:crypto';
import {DomainError} from '../ontology/domain.ts';
import {AI_PAGE_BYTES,AI_PAGE_ROWS} from '../../../frontend/packages/workbench/src/contracts/ai-limits.ts';
const invalid=():never=>{throw new DomainError('分页游标或搜索条件无效，请重新搜索。',422,'INVALID_CURSOR');};
export function pageQuery(input:unknown,versions=false):{search:string;kind:'method'|'model'|'employee';cursor?:string}{
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>!(versions?['cursor']:['search','cursor','kind']).includes(key)))invalid();const v=input as Record<string,unknown>;
 if(v.search!==undefined&&(typeof v.search!=='string'||v.search.length>200)||v.cursor!==undefined&&(typeof v.cursor!=='string'||!v.cursor||v.cursor.length>2048))invalid();
 if(v.kind!==undefined&&v.kind!=='method'&&v.kind!=='model'&&v.kind!=='employee')invalid();
 return {kind:v.kind==='employee'?'employee':v.kind==='model'?'model':'method',search:typeof v.search==='string'?v.search.trim():'',...(typeof v.cursor==='string'?{cursor:v.cursor}:{})};
}
/** The signature binds the continuation to current tenant/person/query/resource, not authority. */
export function cursorCodec(secret:string,scope:string){
 const sign=(value:string)=>createHmac('sha256',secret).update('metaontoos-ai-page\0'+scope+'\0'+value).digest('base64url');
 return {encode(anchor:unknown){const value=Buffer.from(JSON.stringify(anchor)).toString('base64url');return value+'.'+sign(value);},decode(token:string):unknown{
  if(!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token))invalid();const [value,signature]=token.split('.');const expected=Buffer.from(sign(value!)),actual=Buffer.from(signature!);if(actual.length!==expected.length||!timingSafeEqual(actual,expected))invalid();try{const decoded=Buffer.from(value!,'base64url').toString('utf8');if(Buffer.from(decoded).toString('base64url')!==value)invalid();return JSON.parse(decoded);}catch{invalid();}
 }};
}
export function catalogAnchor(value:unknown):{at:string;id:string}{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!=='at,id')invalid();const v=value as Record<string,unknown>;if(typeof v.at!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v.at)||!Number.isFinite(Date.parse(v.at))||typeof v.id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v.id))invalid();return {at:v.at as string,id:v.id as string};}
export function versionAnchor(value:unknown):number{if(!Number.isSafeInteger(value)||Number(value)<1)invalid();return value as number;}
/** Query at most rows+1; stop BEFORE overflow and cursor from the last included row. */
export function boundedPage<T>(rows:T[],envelope:(included:T[],nextCursor:string|null)=>unknown,cursor:(row:T)=>string):{items:T[];nextCursor:string|null}{
 const items:T[]=[];for(const row of rows){const trial=[...items,row],hasMore=rows.length>trial.length,next=hasMore?cursor(row):null;
  if(trial.length>AI_PAGE_ROWS||Buffer.byteLength(JSON.stringify(envelope(trial,next)))>AI_PAGE_BYTES){if(!items.length)throw new DomainError('单条 AI 资源内容超出传输预算。',500,'RECORD_TOO_LARGE');return {items,nextCursor:cursor(items.at(-1)!)};}items.push(row);
 }
 return {items,nextCursor:null};
}
