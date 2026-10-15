import type {RecognitionService,RecognitionTask} from '../../../contracts/recognition.ts';

/** A slow progress read never overlaps another, and an outage never repeats inference. */
export function monitorRecognitionTask(service:Pick<RecognitionService,'get'>,id:string,callbacks:{onTask:(task:RecognitionTask)=>boolean|void;onConnection:(recovering:boolean)=>void;onFatal:(error:unknown)=>void},options:{intervalMs?:number;maxRetryMs?:number}={}):()=>void{
 const interval=options.intervalMs??1500,maxRetry=options.maxRetryMs??10000;
 const abort=new AbortController();let stopped=false,timer:ReturnType<typeof setTimeout>|undefined,retry=interval;
 const tick=async()=>{
  try{
   const value=await service.get(id,abort.signal);if(stopped)return;
   callbacks.onConnection(false);const keepReading=callbacks.onTask(value);retry=interval;
   // The consumer can reject a stale terminal response and keep observing the current run.
   if(!(keepReading??value.status==='running'))return;
  }catch(error){
   if(stopped)return;
   const {status,retryable}=(error as {status?:number;retryable?:boolean});
   if(retryable===false||status&&status>=400&&status<500&&status!==408&&status!==429){callbacks.onFatal(error);return;}
   callbacks.onConnection(true);retry=Math.min(maxRetry,retry*2);
  }
  if(!stopped)timer=setTimeout(()=>void tick(),retry);
 };
 void tick();
 return()=>{stopped=true;clearTimeout(timer);abort.abort();};
}
