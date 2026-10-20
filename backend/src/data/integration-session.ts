import type {VerifiedIdentity} from '../identity/service.ts';
import type {PersistedCurrentSessionEvidence} from '../identity/current-session.ts';

/** Only the trusted server projection is retained; no cookies or provider tokens. */
export function dataSessionEvidence(actor:{principalId:string;createdAt:string}&Partial<VerifiedIdentity>):PersistedCurrentSessionEvidence{
 return {id:actor.id!,principalId:actor.principalId,email:actor.email!,label:actor.label!,createdAt:actor.createdAt,expiresAt:actor.expiresAt!,sessionAgeMinutes:actor.sessionAgeMinutes!,sessionId:actor.sessionId};
}
