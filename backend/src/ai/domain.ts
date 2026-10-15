import {DomainError} from '../ontology/domain.ts';
import type {AiCreateInput,AiSaveInput,MethodConfig} from '../../../frontend/packages/workbench/src/contracts/ai.ts';
function fail():never{throw new DomainError('方法字段、类型或长度无效，请核对目标与前提。');}
function object(value:unknown,keys:string[]):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!keys.includes(k))||keys.some(k=>!Object.hasOwn(value,k)))fail();return value as Record<string,unknown>;}
function text(value:unknown,max:number,min=1):string{if(typeof value!=='string'||value.trim().length<min||value.length>max)fail();return value.trim();}
function lines(value:unknown):string[]{if(!Array.isArray(value)||value.length<1||value.length>50)fail();return value.map(v=>text(v,2000));}
function config(value:unknown):MethodConfig{const v=object(value,['description','goal','situations','assumptions']);return {description:text(v.description,4000,0),goal:text(v.goal,2000),situations:lines(v.situations),assumptions:lines(v.assumptions)};}
export function validateCreate(value:unknown):AiCreateInput{const v=object(value,['key','kind','name','config']);if(typeof v.key!=='string'||!/^[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(v.key)||v.kind!=='method')fail();return {key:v.key,kind:'method',name:text(v.name,100),config:config(v.config)};}
export function validateSave(value:unknown):AiSaveInput{const v=object(value,['revision','name','config']);if(!Number.isSafeInteger(v.revision)||Number(v.revision)<0||Number(v.revision)>=Number.MAX_SAFE_INTEGER)fail();return {revision:v.revision as number,name:text(v.name,100),config:config(v.config)};}
export function resourceId(id:string):string{if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))throw new DomainError('方法不存在。',404,'NOT_FOUND');return id;}
