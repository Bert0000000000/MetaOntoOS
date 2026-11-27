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
 let published:ActiveWorkbenchModel|null=null;
 return {
  async readActiveWorkbenchModel():Promise<ActiveWorkbenchModel>{
   if(!published)throw new DomainError('该模型尚未发布 active 版本。',404,'MODEL_NOT_ACTIVE');
   return published;
  },
  async close(){},
  /** Become the kernel active recorded model for this revision; never called by product code. */
  publish(snapshot:OntologySnapshot,version=String(snapshot.revision)):ActiveWorkbenchModel{
   published={model:structuredClone(snapshot.model),modelRef:{modelId,version,digest:'0'.repeat(64)},revision:snapshot.revision,updatedAt:snapshot.updatedAt};
   return published;
  },
 } as ActiveModelReader&{publish(snapshot:OntologySnapshot,version?:string):ActiveWorkbenchModel};
}
