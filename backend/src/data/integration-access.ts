import type {DataHttpAuth} from '../../../frontend/packages/workbench/src/contracts/data-integration.ts';
import type {SharedState} from '../../../frontend/packages/workbench/src/contracts/shared.ts';
import {checkCredential} from '../shared/domain.ts';
import {DomainError} from '../ontology/domain.ts';

/** Live results retain upstream credential scope; materialized copies use DATA policy. */
export function assertHttpCredentialScope(state:SharedState,actor:string,auth:DataHttpAuth):void{
 if(auth.kind==='none')return;
 if(!checkCredential(state,{id:auth.credentialRef,subjectId:actor,resourceId:'data'}).ok)throw new DomainError('当前账号没有此按需结果的来源凭据使用权限。',403,'DATA_CREDENTIAL_UNAVAILABLE');
}
