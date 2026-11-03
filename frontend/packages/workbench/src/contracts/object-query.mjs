/** Shared transport grammar. Property authorization and exact decimal typing are server-owned. */
export const OBJECT_QUERY_LIMITS=Object.freeze({maxFilters:10,maxAggregates:10,maxRows:50000,maxPageSize:100,requestBytes:16384,responseBytes:2*1024*1024,decimalDigits:100,decimalScale:100,decimalExponent:100,sumDigits:110});
export const objectQueryParameters=Object.freeze({
 type:'object',additionalProperties:false,required:['objectId','mode'],properties:{
  objectId:{type:'string',minLength:1,maxLength:200},mode:{type:'string',enum:['draft','published']},version:{type:'string',minLength:1,maxLength:100},
  page:{type:'integer',minimum:1,maximum:50000},pageSize:{type:'integer',minimum:1,maximum:100},
  filters:{type:'array',maxItems:10,items:{type:'object',additionalProperties:false,required:['propertyId','op','value'],properties:{propertyId:{type:'string',minLength:1,maxLength:200},op:{type:'string',enum:['eq','gt','gte','lt','lte']},value:{type:['string','number','boolean'],maxLength:1000}}}},
  aggregates:{type:'array',maxItems:10,items:{type:'object',additionalProperties:false,required:['propertyId','op'],properties:{propertyId:{type:'string',minLength:1,maxLength:200},op:{type:'string',enum:['sum','avg','count','min','max']}}}},
 },
});
const fail=()=>{throw Object.assign(new Error('对象查询格式无效或超过限制。'),{status:422,code:'INVALID_OBJECT_QUERY'});};
const exact=(value,keys,required=keys)=>{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!keys.includes(key))||required.some(key=>!Object.hasOwn(value,key)))fail();};
const text=(value,max)=>{if(typeof value!=='string'||!value.trim()||value.length>max||/[\x00-\x1f\x7f]/.test(value))fail();};
export function validateObjectQueryShape(input){
 exact(input,['objectId','mode','version','filters','page','pageSize','aggregates'],['objectId','mode']);
 text(input.objectId,200);if(!['draft','published'].includes(input.mode))fail();
 if(input.version!==undefined){if(input.mode!=='published')fail();text(input.version,100);}
 const page=input.page===undefined?1:input.page,pageSize=input.pageSize===undefined?50:input.pageSize;
 if(!Number.isSafeInteger(page)||page<1||page>50000||!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>100)fail();
 const filters=input.filters===undefined?[]:input.filters,aggregates=input.aggregates===undefined?[]:input.aggregates;
 if(!Array.isArray(filters)||filters.length>10||!Array.isArray(aggregates)||aggregates.length>10)fail();
 for(const filter of filters){
  exact(filter,['propertyId','op','value']);text(filter.propertyId,200);
  if(!['eq','gt','gte','lt','lte'].includes(filter.op)||!['string','number','boolean'].includes(typeof filter.value))fail();
  if(typeof filter.value==='string'&&(filter.value.length>1000||/[\x00-\x1f\x7f]/.test(filter.value))||typeof filter.value==='number'&&!Number.isFinite(filter.value))fail();
 }
 for(const aggregate of aggregates){exact(aggregate,['propertyId','op']);text(aggregate.propertyId,200);if(!['sum','avg','count','min','max'].includes(aggregate.op))fail();}
 if(new Set(aggregates.map(item=>`${item.op}:${item.propertyId}`)).size!==aggregates.length)fail();
 return structuredClone({...input,page,pageSize,filters,aggregates});
}
export function validateObjectQueryEnvelope(input){exact(input,['request']);validateObjectQueryShape(input.request);return input.request;}
