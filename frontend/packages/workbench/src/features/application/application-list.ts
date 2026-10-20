import type {ApplicationService,ApplicationList} from '../../contracts/application.mjs';
interface ListState {value:ApplicationList|null;busy:boolean;error:Error|null}
/** A refresh supersedes the whole pagination generation, including delayed bodies. */
export class ApplicationListReader {
 private state:ListState={value:null,busy:false,error:null};private listeners=new Set<()=>void>();private active:AbortController|null=null;private ended=false;private service:ApplicationService;
 constructor(service:ApplicationService){this.service=service;}
 getSnapshot=()=>this.state;
 subscribe=(listener:()=>void)=>{this.listeners.add(listener);return()=>{this.listeners.delete(listener);};};
 private publish(value:ListState){this.state=value;for(const listener of this.listeners)listener();}
 private current(abort:AbortController){return !this.ended&&!abort.signal.aborted&&this.active===abort;}
 async refresh(){
  if(this.ended)return;this.active?.abort();const abort=new AbortController();this.active=abort;this.publish({value:null,busy:true,error:null});
  try{const value=await this.service.list({limit:20},abort.signal);if(this.current(abort))this.publish({value,busy:false,error:null});}
  catch(e){if(this.current(abort))this.publish({value:null,busy:false,error:e instanceof Error?e:Error('提案列表未完成读取。')});}
 }
 async more(){
  const previous=this.state.value,abort=this.active;if(!previous?.nextCursor||!abort||!this.current(abort)||this.state.busy)return;
  this.publish({value:previous,busy:true,error:null});
  try{const next=await this.service.list({limit:20,after:previous.nextCursor},abort.signal);if(this.current(abort))this.publish({value:{...next,items:[...previous.items,...next.items]},busy:false,error:null});}
  catch(e){if(this.current(abort))this.publish({value:previous,busy:false,error:e instanceof Error?e:Error('下一页未完成读取。')});}
 }
 dispose(){this.ended=true;this.active?.abort();this.publish({value:null,busy:false,error:null});this.listeners.clear();}
}
