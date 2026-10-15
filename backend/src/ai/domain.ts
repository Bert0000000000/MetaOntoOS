import {DomainError} from '../ontology/domain.ts';
import type {AiCreateInput,AiSaveInput,MethodConfig} from '../../../frontend/packages/workbench/src/contracts/ai.ts';
import {parseMethodConfig} from '../../../frontend/packages/workbench/src/contracts/method-config.ts';
function fail():never{throw new DomainError('方法字段、类型或长度无效，请核对目标、前提、步骤与输入输出。');}
function object(value:unknown,keys:string[]):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!keys.includes(k))||keys.some(k=>!Object.hasOwn(value,k)))fail();return value as Record<string,unknown>;}
function text(value:unknown,max:number,min=1):string{if(typeof value!=='string'||value.trim().length<min||value.length>max)fail();return value.trim();}
export function normalizeMethodConfig(value:unknown,previous?:MethodConfig):MethodConfig{return parseMethodConfig(value,previous)??fail();}
export function validateCreate(value:unknown):AiCreateInput{const v=object(value,['key','kind','name','config']);if(typeof v.key!=='string'||!/^[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(v.key)||v.kind!=='method')fail();return {key:v.key,kind:'method',name:text(v.name,100),config:normalizeMethodConfig(v.config)};}
export function validateSave(value:unknown,previous?:MethodConfig):AiSaveInput{const v=object(value,['revision','name','config']);if(!Number.isSafeInteger(v.revision)||Number(v.revision)<0||Number(v.revision)>=Number.MAX_SAFE_INTEGER)fail();return {revision:v.revision as number,name:text(v.name,100),config:normalizeMethodConfig(v.config,previous)};}
export function resourceId(id:string):string{if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))throw new DomainError('方法不存在。',404,'NOT_FOUND');return id;}
export function validateRevision(value:unknown,status=false){const v=object(value,status?['revision','status']:['revision']);if(!Number.isSafeInteger(v.revision)||Number(v.revision)<0||Number(v.revision)>=Number.MAX_SAFE_INTEGER||(status&&v.status!=='active'&&v.status!=='disabled'))fail();return {revision:v.revision as number,status:v.status as 'active'|'disabled'};}
export function assertPublishable(config:MethodConfig){if(!config.goal||!config.situations.length||!config.assumptions.length||!config.steps.length||!config.input||!config.output||!config.criteria.length)throw new DomainError('发布前请完成目标、前提、步骤、输入输出和判断依据。',422,'INCOMPLETE_METHOD');}
