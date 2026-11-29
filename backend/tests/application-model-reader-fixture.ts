import type {OntologySnapshot} from '../../frontend/packages/workbench/src/contracts/ontology.ts';
import {DomainError} from '../src/ontology/domain.ts';
import type {ActiveModelReader,ActiveWorkbenchModel} from '../src/ontology-kernel/model-reader.ts';

/**
 * Test double for the kernel active-model reader.
 *
 * The application center always reads the published active model from the kernel (D9). PostgreSQL-only
 * `test:db` databases have no kernel namespace to publish into, so these tests explicitly publish the
 * snapshot revision they just created and the reader serves that revision as the kernel's active model.
 * Production never uses this fixture: `OntologyModelReader` reads the real active pointer.
 */
export function publishableModelReader(modelId:string){
 let published:ActiveWorkbenchModel|null=null;const versions=new Map<string,ActiveWorkbenchModel>();
 return {
  async readActiveWorkbenchModel():Promise<ActiveWorkbenchModel>{
   if(!published)throw new DomainError('该模型尚未发布 active 版本。',404,'MODEL_NOT_ACTIVE');
   return published;
  },
  /** Historical read for version-1 pins; the product reader reads the same immutable kernel record. */
  async readWorkbenchModel(_identity:unknown,requestedModelId:string,version:string):Promise<ActiveWorkbenchModel>{
   if(requestedModelId!==modelId)throw new DomainError('指定的模型版本不可读取。',404,'MODEL_NOT_FOUND');
   const found=versions.get(version);
   if(!found)throw new DomainError('指定的模型版本不可读取。',404,'MODEL_NOT_FOUND');
   return found;
  },
  async close(){},
  /** Become the kernel active recorded model for this revision; never called by product code. */
  publish(snapshot:OntologySnapshot,version=String(snapshot.revision)):ActiveWorkbenchModel{
   const entry={model:structuredClone(snapshot.model),modelRef:{modelId,version,digest:'0'.repeat(64)},revision:snapshot.revision,updatedAt:snapshot.updatedAt};
   published=entry;versions.set(version,entry);
   return entry;
  },
 } as ActiveModelReader&{publish(snapshot:OntologySnapshot,version?:string):ActiveWorkbenchModel};
}
