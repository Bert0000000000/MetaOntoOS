export function keepPendingCheck(error:unknown):boolean{return !(error&&typeof error==='object'&&'status' in error&&typeof error.status==='number'&&error.status>=400&&error.status<500);}
export function acceptCallUpdate(selected:string|null,current:{id:string;stateVersion:number}|null,next:{id:string;stateVersion:number}):boolean{return selected===next.id&&(!current||current.id!==next.id||next.stateVersion>=current.stateVersion);}
import type {ModelCall} from '../../contracts/model-calls.ts';
export function modelCallLabel(call:ModelCall):string{
 if(call.status==='succeeded'&&call.attempts.at(-1)?.snapshot.resourceId!==call.resourceId)return '备用模型实际推理成功；所选模型未成功';
 return {queued:'等待检查',running:'正在真实检查',succeeded:'实际推理成功',failed:'实际检查失败',cancelled:'已取消，提供方可能已执行',unknown:'结果待核对，不会自动重放'}[call.status];
}

/** User selection/reset epochs also reject A -> B -> A stale operation completions. */
export class CallSelectionGuard {
 private epoch=0;
 select():void{this.epoch++;}
 capture():number{return this.epoch;}
 accepts(ticket:number):boolean{return ticket===this.epoch;}
}
