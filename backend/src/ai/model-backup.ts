import {and,eq} from 'drizzle-orm';
import type {ModelConfig} from '../../../frontend/packages/workbench/src/contracts/ai.ts';
import type {ModelSnapshot} from '../../../frontend/packages/workbench/src/contracts/model-calls.ts';
import type {SharedState} from '../../../frontend/packages/workbench/src/contracts/shared.ts';
import {hasModelExecution} from '../../../frontend/packages/workbench/src/contracts/model-config.ts';
import {checkCredential} from '../shared/domain.ts';
import {DomainError} from '../ontology/domain.ts';
import {normalizeModelConfig,resourceId} from './domain.ts';
import type {Tx} from './repository.ts';
import * as schema from './schema.ts';

/** Structural fixed dependency shared by publish and execution. Actual operation input is checked by execution. */
export async function fixedModelBackup(tx:Tx,state:SharedState,workspaceId:string,actor:string,id:string,config:ModelConfig):Promise<ModelSnapshot|null>{
 if(!hasModelExecution(config)||!config.allowBackup)return null;
 const backup=config.backup!;
 if(backup.resourceId.toLowerCase()===id.toLowerCase())throw new DomainError('备用不能引用自身。',422,'MODEL_BACKUP_CYCLE');
 const [row]=await tx.select().from(schema.resources).where(and(eq(schema.resources.workspaceId,workspaceId),eq(schema.resources.id,resourceId(backup.resourceId)))).for('share');
 if(!row||row.kind!=='model')throw new DomainError('模型不存在。',404,'NOT_FOUND');
 if(row.status!=='active')throw new DomainError('模型已停用，不能发起后续调用。',409,'RESOURCE_DISABLED');
 const [version]=await tx.select().from(schema.versions).where(and(eq(schema.versions.workspaceId,workspaceId),eq(schema.versions.resourceId,row.id),eq(schema.versions.version,backup.version)));
 if(!version||version.kind!=='model')throw new DomainError('指定模型发布版本不存在。',404,'MODEL_VERSION_NOT_FOUND');
 const target=normalizeModelConfig(version.config);
 if(target.allowBackup||target.backup)throw new DomainError('备用模型不能继续串联备用。',422,'MODEL_BACKUP_CHAIN');
 if(!hasModelExecution(target))throw new DomainError('备用快照尚未配置完整执行策略。',422,'MODEL_EXECUTION_NOT_CONFIGURED');
 if(!checkCredential(state,{id:target.credentialRef,subjectId:actor,resourceId:'ai'}).ok)throw new DomainError('当前模型凭据不可用或已撤销。',403,'CREDENTIAL_UNAVAILABLE');
 return {resourceId:row.id,selection:{kind:'version',revision:row.revision,version:backup.version},config:target};
}
