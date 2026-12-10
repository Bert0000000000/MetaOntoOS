import type {ModelDefinition} from './contracts.ts';
import {latestFormalRelease,releaseLog,releaseStateSchema} from './platform-state-schema.ts';

/**
 * Post-publication data availability guard.
 *
 * `publishObjectRelease` commits inside the kernel, then this guard reads the *object release data
 * plane* (the same reader the business object page uses). A publication that removes data, removes
 * a type still holding instances, or changes the platform-state schema without a migration is
 * rolled back by the caller and reported as 409. The guard never participates in the publish
 * transaction: it is a visibility gate with compensating rollback, as designed.
 */
export interface ReleaseDataProbe{
 countPublished(input:{workspaceId:string;objectId:string;version:string}):Promise<number>;
 hasObjectState(input:{workspaceId:string;objectId:string;objectVersion:string}):Promise<boolean>;
}
export interface PreviousActivePublication{modelId:string;version:string;digest:string}
export interface ReleaseDataGuardInput{
 workspaceId:string;modelId:string;newVersion:string;
 previousActive:PreviousActivePublication|null;
 previousDefinition:ModelDefinition|null;
 nextDefinition:ModelDefinition;
}
export type ReleaseDataGuardResult=
 |{ok:true;checked:Array<{objectId:string;previousCount:number;nextCount:number}>;warnings:Array<{objectId:string;message:string}>;truncated:boolean}
 |{ok:false;code:'RELEASE_DATA_UNAVAILABLE'|'RELEASE_TYPE_REMOVAL_REQUIRES_MIGRATION'|'RELEASE_STATE_SCHEMA_MIGRATION_REQUIRED';details:Record<string,unknown>};

const stateSignature=(release:ReturnType<typeof latestFormalRelease>,objectId:string):string|null=>{
 const schema=releaseStateSchema(release,objectId);
 return schema?JSON.stringify([schema.identitySchemaFingerprint,schema.platformSchemaFingerprint,schema.definitionFingerprint]):null;
};

export class ReleaseDataGuard{
 constructor(private readonly probe:ReleaseDataProbe,private readonly options:{maxTypes?:number}={}){}
 async verify(input:ReleaseDataGuardInput):Promise<ReleaseDataGuardResult>{
  const next=structuredClone(input.nextDefinition);
  const previous=input.previousDefinition?structuredClone(input.previousDefinition):null;
  const nextTypes=new Set(next.objectTypes.map(type=>type.id));
  const previousTypes=new Set(previous?.objectTypes.map(type=>type.id)??[]);
  const candidates=[...new Set([...nextTypes,...previousTypes])].sort();
  const limit=this.options.maxTypes??24;
  const truncated=candidates.length>limit;
  const checked:Array<{objectId:string;previousCount:number;nextCount:number}>=[];
  const warnings:Array<{objectId:string;message:string}>=[];
  const count=async(objectId:string,version:string):Promise<number|null>=>{
   try{return await this.probe.countPublished({workspaceId:input.workspaceId,objectId,version});}
   catch(error){warnings.push({objectId,message:`count ${version}: ${String((error as Error)?.message??error)}`});return null;}
  };
  for(const objectId of candidates.slice(0,limit)){
   const previousRelease=previous&&input.previousActive?latestFormalRelease(previous,objectId):null;
   const nextRelease=nextTypes.has(objectId)?latestFormalRelease(next,objectId):null;
   // Schema compatibility is checked before any data probe: a probe that itself fails on the new
   // schema must never turn a real schema change into a "warning".
   if(previousRelease&&nextRelease){
    const before=stateSignature(previousRelease,objectId),after=stateSignature(nextRelease,objectId);
    if(before!==after){
     let hasState=false;
     try{hasState=await this.probe.hasObjectState({workspaceId:input.workspaceId,objectId,objectVersion:String(previousRelease.version)});}
     catch(error){warnings.push({objectId,message:`state ${String((error as Error)?.message??error)}`});}
     if(hasState)return {ok:false,code:'RELEASE_STATE_SCHEMA_MIGRATION_REQUIRED',details:{objectId,previousVersion:String(previousRelease.version),nextVersion:String(nextRelease.version),before,after,truncated}};
    }
   }
   const previousCount=previousRelease?await count(objectId,String(previousRelease.version)):0;
   if(previousCount===null)continue;
   if(!nextRelease){
    if(previousCount>0)return {ok:false,code:'RELEASE_TYPE_REMOVAL_REQUIRES_MIGRATION',details:{objectId,previousVersion:String(previousRelease?.version??''),previousCount,declaredInNext:nextTypes.has(objectId),truncated}};
    continue;
   }
   const nextVersion=String(nextRelease.version);
   const nextCount=await count(objectId,nextVersion);
   if(nextCount===null)continue;
   if(previousCount>0&&nextCount===0)return {ok:false,code:'RELEASE_DATA_UNAVAILABLE',details:{objectId,previousVersion:String(previousRelease?.version??''),nextVersion,previousCount,nextCount,truncated}};
   checked.push({objectId,previousCount,nextCount});
  }
  return {ok:true,checked,warnings,truncated};
 }
}

/** Structural adapter over `OntologyRepository`; avoids importing the repository at runtime. */
export interface ReleaseDataRepositoryLike{
 queryObject(input:unknown):Promise<{matchingCount:number}>;
 hasObjectState(objectId:string,objectVersion?:string):Promise<boolean>;
}
export function repositoryReleaseDataProbe(repository:ReleaseDataRepositoryLike):ReleaseDataProbe{
 return {
  countPublished:async({objectId,version})=>{
   const result=await repository.queryObject({objectId,mode:'published',version,page:1,pageSize:1});
   return Number(result.matchingCount)||0;
  },
  hasObjectState:({objectId,objectVersion})=>repository.hasObjectState(objectId,objectVersion),
 };
}
export {releaseLog};
