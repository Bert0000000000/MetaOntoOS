import {KernelError,StoreOutcomeUnknown} from '../contracts.ts';
export type ClientOptions={origin:string;username:string;password:string;fetch?:typeof fetch};
type ResponseBody={transaction?:{id:string};data?:{fields:string[];values:unknown[][]};errors?:unknown[];bookmarks?:string[]};
export interface QueryTransaction {query(statement:string,parameters?:Record<string,unknown>):Promise<Record<string,any>[]>}

/** Single-instance Query API adapter; database diagnostics and credentials never leave this boundary. */
export class Neo4jClient {
  private readonly base:string;private readonly authorization:string;private readonly fetcher:typeof fetch;
  constructor(options:ClientOptions){
    const url=new URL(options.origin);
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw new KernelError('STORE_CONFIGURATION','Invalid database origin');
    this.base=url.origin+'/db/neo4j/query/v2';this.authorization='Basic '+Buffer.from(options.username+':'+options.password).toString('base64');this.fetcher=options.fetch??fetch;
  }
  private async request(path:string,method:string,body?:unknown):Promise<ResponseBody>{
    let response:Response;
    try{response=await this.fetcher(this.base+path,{method,headers:{Authorization:this.authorization,Accept:'application/json','Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(30_000),redirect:'error'});}
    catch{throw new KernelError('STORE_TRANSPORT_FAILED','Database transport unavailable');}
    let result:ResponseBody;
    try{result=await response.json() as ResponseBody;}catch{throw new KernelError('STORE_PROTOCOL_FAILED','Database response unreadable');}
    if(!response.ok){
      // Status plus the server's own diagnostic: without it every failure looks identical and the
      // only way to debug is to reproduce the query by hand. Credentials never appear here.
      const detail=Array.isArray(result.errors)&&result.errors.length?String((result.errors[0] as {message?:unknown})?.message??'').slice(0,200):'';
      throw new KernelError('STORE_HTTP_FAILED','Database HTTP request failed: '+response.status+(detail?': '+detail:''));
    }
    if(!result||typeof result!=='object')throw new KernelError('STORE_PROTOCOL_FAILED','Database response invalid');
    if(result.errors?.length)throw new KernelError('STORE_QUERY_FAILED','Database request failed');
    return result;
  }
  async transaction<T>(callback:(tx:QueryTransaction)=>Promise<T>,options:{readOnly?:boolean}={}):Promise<T>{
    const opened=await this.request('/tx','POST',{}),id=opened.transaction?.id;
    if(!id||typeof id!=='string')throw new KernelError('STORE_PROTOCOL_FAILED','Missing transaction identity');
    const path='/tx/'+encodeURIComponent(id);
    let result:T;
    try{
      result=await callback({query:async(statement,parameters={})=>{
        const body=await this.request(path,'POST',{statement,parameters});
        if(!body.data||!Array.isArray(body.data.fields)||!Array.isArray(body.data.values)||body.data.fields.some(field=>typeof field!=='string')||body.data.values.some(row=>!Array.isArray(row)||row.length!==body.data!.fields.length))throw new KernelError('STORE_PROTOCOL_FAILED','Invalid query result');
        return body.data.values.map(row=>Object.fromEntries(body.data!.fields.map((field,i)=>[field,row[i]])));
      }});
    }catch(error){
      try{await this.request(path,'DELETE');}catch{/* Cleanup cannot replace the original failed stage. */}
      throw error;
    }
    if(options.readOnly){await this.request(path,'DELETE');return result;}
    try{
      const committed=await this.request(path+'/commit','POST',{});
      if(!Array.isArray(committed.bookmarks)||!committed.bookmarks.length||committed.transaction)throw new KernelError('STORE_PROTOCOL_FAILED','Missing commit proof');
    }
    catch(error){
      if(error instanceof KernelError&&['STORE_TRANSPORT_FAILED','STORE_PROTOCOL_FAILED','STORE_HTTP_FAILED'].includes(error.code))throw new StoreOutcomeUnknown();
      throw error;
    }
    return result;
  }
}
