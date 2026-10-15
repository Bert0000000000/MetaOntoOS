import type {RuntimeConfig} from '../config.ts';
import type {SharedState} from '../../../frontend/packages/workbench/src/contracts/shared.ts';
import {DomainError} from '../ontology/domain.ts';

export function actorSessionAge(config:RuntimeConfig):number {
  return config.sessionCreatedAt===undefined?config.sessionAgeMinutes??0:(Date.now()-Date.parse(config.sessionCreatedAt))/60000;
}
export function assertActorSession(state:SharedState,config:RuntimeConfig):void {
  if(!config.principalId)return;
  const age=actorSessionAge(config);
  if(!Number.isFinite(age)||age<0||age>=(state.identity.effective?.sessionMinutes??0))throw new DomainError('登录会话已失效，请重新登录。',401,'SESSION_EXPIRED');
}
