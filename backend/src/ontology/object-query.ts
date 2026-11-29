import {DomainError} from './domain.ts';
import type {OntologyProperty} from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import type {BoundObjectReader,BoundRow} from './bound-data.ts';
import {OBJECT_QUERY_LIMITS,validateObjectQueryShape} from '../../../frontend/packages/workbench/src/contracts/object-query.mjs';
import type {ObjectFilter,ObjectQueryResult,ObjectAggregate} from '../../../frontend/packages/workbench/src/contracts/object-query.mjs';

const fail=(message:string,code='INVALID_OBJECT_QUERY'):never=>{throw new DomainError(message,422,code);};
export {OBJECT_QUERY_LIMITS};
export function validateObjectQuery(input:unknown){try{return validateObjectQueryShape(input);}catch{throw new DomainError('对象查询格式无效或超过限制。',422,'INVALID_OBJECT_QUERY');}}
/** Canonical base-ten integer coefficient; no IEEE arithmetic in comparison or summation. */
export interface ExactDecimal {coefficient:bigint;scale:number}
function normalized(coefficient:bigint,scale:number):ExactDecimal{
 if(coefficient===0n)return {coefficient:0n,scale:0};
 while(scale>0&&coefficient%10n===0n){coefficient/=10n;scale--;}
 if(coefficient.toString().replace('-','').length>OBJECT_QUERY_LIMITS.sumDigits)fail('十进制累计超出精度上限。','QUERY_DECIMAL_OVERFLOW');
 return {coefficient,scale};
}
export function decimal(value:string|number):ExactDecimal{
 // JSON numbers already have IEEE precision. Reject unsafe integers; callers should supply decimal strings.
 if(typeof value==='number'&&(!Number.isFinite(value)||Number.isInteger(value)&&!Number.isSafeInteger(value)))fail('数值必须使用可精确表达的十进制字符串。','QUERY_DECIMAL_INVALID');
 const raw=String(value).trim();
 if(raw.length>220)fail('十进制值超过长度上限。','QUERY_DECIMAL_OVERFLOW');
 const match=/^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/.exec(raw);
 if(!match)fail('无效十进制值。','QUERY_DECIMAL_INVALID');
 const fraction=match![3]??match![4]??'',digits=(match![2]??'0')+fraction,exponent=Number(match![5]??0);
 if(digits.replace(/^0+/,'').length>100||fraction.length>100||!Number.isSafeInteger(exponent)||Math.abs(exponent)>100)fail('十进制值超出精度上限。','QUERY_DECIMAL_OVERFLOW');
 let coefficient=BigInt(digits)*(match![1]==='-'?-1n:1n),scale=fraction.length-exponent;
 if(scale<0){coefficient*=10n**BigInt(-scale);scale=0;}
 if(scale>100||coefficient.toString().replace('-','').length>100)fail('十进制值超出精度上限。','QUERY_DECIMAL_OVERFLOW');
 return normalized(coefficient,scale);
}
export function addDecimal(a:ExactDecimal,b:ExactDecimal):ExactDecimal{
 const scale=Math.max(a.scale,b.scale);
 return normalized(a.coefficient*10n**BigInt(scale-a.scale)+b.coefficient*10n**BigInt(scale-b.scale),scale);
}
export function compareDecimal(a:ExactDecimal,b:ExactDecimal):number{
 const scale=Math.max(a.scale,b.scale),x=a.coefficient*10n**BigInt(scale-a.scale),y=b.coefficient*10n**BigInt(scale-b.scale);
 return x<y?-1:x>y?1:0;
}
export function formatDecimal(value:ExactDecimal):string{
 const {coefficient,scale}=value,sign=coefficient<0n?'-':'',digits=(coefficient<0n?-coefficient:coefficient).toString().padStart(scale+1,'0');
 return sign+(scale?digits.slice(0,-scale)+'.'+digits.slice(-scale):digits);
}
/** Rounded long division to at most `decimalScale` extra places, half-away-from-zero; denominator is a row count.
 * Extra places are bounded by the remaining coefficient budget: the integer part of the scaled coefficient keeps
 * `sumDigits - integerCoefficientDigits - 1` digits at most, so one digit stays free for the rounding carry.
 * Only a quotient whose integer part alone already exceeds `sumDigits` is an overflow.
 */
export function divideDecimal(numerator:ExactDecimal,denominator:bigint):ExactDecimal{
 if(denominator===0n)return {coefficient:0n,scale:0};
 const sign=numerator.coefficient<0n?-1n:1n,abs=numerator.coefficient<0n?-numerator.coefficient:numerator.coefficient;
 const coefficientInteger=abs/denominator;
 const coefficientIntegerDigits=coefficientInteger===0n?0:coefficientInteger.toString().length;
 const integerDigits=Math.max(0,coefficientIntegerDigits-numerator.scale);
 if(integerDigits>OBJECT_QUERY_LIMITS.sumDigits)fail('十进制累计超出精度上限。','QUERY_DECIMAL_OVERFLOW');
 const extra=Math.min(OBJECT_QUERY_LIMITS.decimalScale,Math.max(0,OBJECT_QUERY_LIMITS.sumDigits-coefficientIntegerDigits-1));
 const shifted=abs*10n**BigInt(extra);
 let quotient=shifted/denominator,remainder=shifted%denominator;
 if(remainder*2n>=denominator)quotient+=1n;
 return normalized(sign*quotient,numerator.scale+extra);
}
export interface CompiledPredicate {propertyId:string;type:string;op:ObjectFilter['op'];value:string|boolean|ExactDecimal}
export function compilePredicates(properties:OntologyProperty[],filters:ObjectFilter[]):CompiledPredicate[]{
 validateObjectQuery({objectId:'predicate',mode:'draft',filters});
 return filters.map(filter=>{
  const property=properties.find(p=>p.id===filter.propertyId);
  if(!property)fail('筛选属性不属于所选对象版本。','QUERY_PROPERTY_INVALID');
  if(property!.type==='number'){
   if(typeof filter.value!=='number'&&typeof filter.value!=='string')fail('数值筛选类型错误。');
   return {propertyId:filter.propertyId,type:'number',op:filter.op,value:decimal(filter.value as string|number)};
  }
  if(filter.op!=='eq'||!['string','boolean','date','enum','reference'].includes(property!.type)||typeof filter.value!==(property!.type==='boolean'?'boolean':'string'))fail('筛选操作或值类型不支持。');
  return {propertyId:filter.propertyId,type:property!.type,op:filter.op,value:filter.value as string|boolean};
 });
}
type RowValues=Pick<BoundRow,'values'|'rawValues'>;
/** Same exact numeric semantics for trusted same-AppTx consumers composing platform state. */
export function readExactDecimal(row:RowValues,id:string):ExactDecimal{
 if(!Object.hasOwn(row.values,id)||row.values[id]===null||!Object.hasOwn(row.rawValues,id))return fail('所需数值缺失，不能确认统计。','QUERY_VALUE_MISSING');
 return decimal(row.rawValues[id]);
}
export function matchesPredicates(row:RowValues,predicates:CompiledPredicate[]):boolean{
 // Validate every referenced field, even when an earlier predicate is false.
 return predicates.map(predicate=>{
  const {propertyId:id,type,value,op}=predicate;
  if(!Object.hasOwn(row.values,id)||row.values[id]===null)fail('筛选属性缺少来源事实。','QUERY_VALUE_MISSING');
  if(type!=='number'){
   if(typeof row.values[id]!==typeof value)fail('来源值类型与筛选不一致。','QUERY_VALUE_INVALID');
   return row.values[id]===value;
  }
  const compared=compareDecimal(readExactDecimal(row,id),value as ExactDecimal);
  return op==='eq'?compared===0:op==='gt'?compared>0:op==='gte'?compared>=0:op==='lt'?compared<0:compared<=0;
 }).every(Boolean);
}
/** Consumes an already-authorized reader inside its caller's AppTx; opens no transaction or connection.
 * Downstream writes must await successful completion before mutation. No partial result escapes on scan failure.
 */
export async function queryBoundObject(reader:BoundObjectReader,input:unknown):Promise<ObjectQueryResult>{
 const query=validateObjectQuery(input),selection=reader.selection;
 if(query.objectId!==selection.objectId||query.mode!==selection.mode||query.version!==undefined&&query.version!==reader.modelVersion)fail('查询与已授权读取版本不一致。');
 const fields=reader.fields,predicates=compilePredicates(fields,query.filters);
 for(const aggregate of query.aggregates){
  const property=fields.find(p=>p.id===aggregate.propertyId);
  if(!property)fail('聚合属性不属于所选对象版本。','QUERY_PROPERTY_INVALID');
  if(aggregate.op!=='count'&&property!.type!=='number')fail('聚合仅支持所选版本的数值属性。','QUERY_PROPERTY_INVALID');
 }
 const referenced=[...query.filters,...query.aggregates].map(item=>item.propertyId);
 if(reader.sources.some(source=>referenced.some(id=>!source.mappedPropertyIds.includes(id))))fail('筛选或聚合字段没有完整来源映射。','QUERY_VALUE_MISSING');
 const key=(a:ObjectAggregate)=>`${a.op}:${a.propertyId}`;
 const acc=new Map<string,{op:ObjectAggregate['op'];propertyId:string;sum:ExactDecimal;count:number;min?:ExactDecimal;max?:ExactDecimal}>();
 for(const a of query.aggregates)acc.set(key(a),{op:a.op,propertyId:a.propertyId,sum:decimal('0'),count:0});
 const rows:BoundRow[]=[];let matchingCount=0;const offset=(query.page-1)*query.pageSize;
 const evidence=await reader.scan({maxRows:OBJECT_QUERY_LIMITS.maxRows},async batch=>{
  for(const row of batch){
   // Validate every non-count aggregate input, including non-matches: incomplete values never yield a complete total.
   const numeric=new Map<string,ExactDecimal>();
   for(const a of query.aggregates)if(a.op!=='count')numeric.set(a.propertyId,readExactDecimal(row,a.propertyId));
   if(!matchesPredicates(row,predicates))continue;
   if(matchingCount>=offset&&rows.length<query.pageSize)rows.push(row);
   matchingCount++;
   for(const a of query.aggregates){
    const state=acc.get(key(a))!;
    if(a.op==='count'){const value=row.values[a.propertyId];if(value!==undefined&&value!==null&&value!=='')state.count++;}
    else{const value=numeric.get(a.propertyId)!;state.count++;
     if(a.op==='sum'||a.op==='avg')state.sum=addDecimal(state.sum,value);
     else if(a.op==='min')state.min=state.min===undefined||compareDecimal(value,state.min)<0?value:state.min;
     else state.max=state.max===undefined||compareDecimal(value,state.max)>0?value:state.max;
    }
   }
  }
 });
 const sums:Record<string,string>={},aggregates:Record<string,string>={};
 for(const a of query.aggregates){
  const state=acc.get(key(a))!;
  if(a.op==='count')aggregates[key(a)]=String(state.count);
  else if(a.op==='sum'){const formatted=formatDecimal(state.sum);sums[a.propertyId]=formatted;aggregates[key(a)]=formatted;}
  else if(a.op==='min')aggregates[key(a)]=formatDecimal(state.min??decimal('0'));
  else if(a.op==='max')aggregates[key(a)]=formatDecimal(state.max??decimal('0'));
  else aggregates[key(a)]=formatDecimal(state.count?divideDecimal(state.sum,BigInt(state.count)):decimal('0'));
 }
 const result:ObjectQueryResult={objectId:query.objectId,mode:query.mode,modelVersion:reader.modelVersion,revision:reader.revision,readAt:new Date().toISOString(),complete:true,page:query.page,pageSize:query.pageSize,totalRows:evidence.totalRows,matchingCount,rows,sums,aggregates,fields:fields.map(({id,key,name,type,origin})=>({id,key,name,type,origin})),evidence:{...evidence,sources:reader.sources.map(({key,bindingIds,sourceId,sourceEntity,kind,dataSetId,sha256,scope})=>({key,bindingIds,sourceId,sourceEntity,kind,dataSetId,sha256,scope}))},limits:OBJECT_QUERY_LIMITS};
 if(Buffer.byteLength(JSON.stringify(result),'utf8')>OBJECT_QUERY_LIMITS.responseBytes)fail('查询结果超过响应上限，请缩小页面。','QUERY_RESPONSE_LIMIT');
 return result;
}
