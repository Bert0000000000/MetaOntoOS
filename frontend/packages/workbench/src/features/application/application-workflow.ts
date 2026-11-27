import type {ApplicationService,ApplicationView,ProposalDecision} from '../../contracts/application.mjs';
export interface ApplicationWorkflowState {id:string|null;view:ApplicationView|null;busy:boolean;unknown:boolean;error:(Error&{code?:string})|null}
/** Owns displayed decision evidence. Nothing in storage constitutes confirmation authority. */
export class ApplicationWorkflow {
 private state:ApplicationWorkflowState={id:null,view:null,busy:false,unknown:false,error:null};
 private listeners=new Set<()=>void>();
 private active:AbortController|null=null;
 private ended=false;
 private service:ApplicationService;
 constructor(service:ApplicationService){this.service=service;}
 getSnapshot=()=>this.state;
 subscribe=(listener:()=>void)=>{this.listeners.add(listener);return()=>{this.listeners.delete(listener);};};
 private publish(state:ApplicationWorkflowState){this.state=state;for(const listener of this.listeners)listener();}
 private async run(id:string,work:(signal:AbortSignal)=>Promise<ApplicationView>,mutation=false){
  if(this.ended)return;
  this.active?.abort();const abort=new AbortController();this.active=abort;
  this.publish({id,view:mutation?this.state.view:null,busy:true,unknown:false,error:null});
  try{const view=await work(abort.signal);if(!abort.signal.aborted&&!this.ended&&this.active===abort)this.publish({id,view,busy:false,unknown:false,error:null});}
  catch(cause){if(!abort.signal.aborted&&!this.ended&&this.active===abort){const error=cause instanceof Error?cause:Error('应用请求未完成。'),code=(error as {code?:string}).code,unknown=code==='APPLICATION_COMMIT_UNKNOWN'||code==='APPLICATION_COMPENSATION_UNKNOWN';this.publish({id,view:unknown?this.state.view:null,busy:false,unknown,error});}}
 }
 select(id:string){return this.run(id,signal=>this.service.read(id,signal));}
 clear(){this.active?.abort();this.active=null;this.publish({id:null,view:null,busy:false,unknown:false,error:null});}
 recover(){return this.state.id?this.select(this.state.id):Promise.resolve();}
 private decision(kind:'confirm'|'execute'|'compensate'):ProposalDecision|null{
  const {view,busy,unknown}=this.state,p=view?.proposal;
  const eligible=kind==='confirm'?view?.eligibility.canConfirm:kind==='execute'?view?.eligibility.canExecute:view?.eligibility.canCompensate===true;
  if(!p||busy||unknown||!eligible||kind!=='compensate'&&(Date.parse(p.expiresAt)<=Date.now()||Boolean(p.confirmation&&Date.parse(p.confirmation.expiresAt)<=Date.now())))return null;
  // Stable across reloads. The backend scopes keys by the actual account and verifies the full decision.
  return {digest:p.digest,revision:p.revision,idempotencyKey:`${kind}-${p.id}-${p.revision}-${p.digest.slice(0,32)}`};
 }
 confirm(){const input=this.decision('confirm'),id=this.state.id;return input&&id?this.run(id,signal=>this.service.confirm(id,input,signal),true):Promise.resolve();}
 execute(){const input=this.decision('execute'),id=this.state.id;return input&&id?this.run(id,signal=>this.service.execute(id,input,signal),true):Promise.resolve();}
 compensate(){const input=this.decision('compensate'),id=this.state.id;return input&&id?this.run(id,signal=>this.service.compensate(id,input,signal),true):Promise.resolve();}
 dispose(){this.ended=true;this.active?.abort();this.publish({id:null,view:null,busy:false,unknown:false,error:null});this.listeners.clear();}
}
