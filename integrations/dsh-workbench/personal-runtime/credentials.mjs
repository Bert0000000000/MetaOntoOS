import {CredentialProvider,credentialRef,parseCredentialKey} from '@deepseek-ai/dsh-credentials';
import z from '@deepseek-ai/schemastery';
export const Config=z.object({});
export const inject=[];
/** The only credential source is the capability-bound broker, including native browser admission records. */
export default class PersonalCredentials extends CredentialProvider {
  static Config=Config;
  constructor(ctx, config={}) {
    super(ctx);
    this.brokerOrigin=(config.brokerOrigin??process.env.METAONTOOS_BROKER_ORIGIN)?.replace(/\/$/,'');
    this.capability=config.capability??process.env.METAONTOOS_BROKER_CAPABILITY;
    this.fetch=config.fetch??globalThis.fetch;this.queues=new Map();
    const url=new URL(this.brokerOrigin);
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||!this.capability)throw new Error('Personal credential broker configuration required.');
  }
  async operation(input) {
    try {
      const response=await this.fetch(`${this.brokerOrigin}/credentials`,{method:'POST',headers:{Authorization:`Bearer ${this.capability}`,'Content-Type':'application/json'},body:JSON.stringify(input),redirect:'error',signal:AbortSignal.timeout(30000)});
      if(!response.ok)throw new Error();
      return await response.json();
    } catch {throw new Error('Personal credential operation failed.');}
  }
  async resolve(key){credentialRef(key);const value=await this.operation({operation:'resolve',key});return typeof value==='string'&&value.length?{value,source:'personal-runtime'}:undefined;}
  async describe(key){credentialRef(key);return this.operation({operation:'describe',key});}
  async set(key,value){credentialRef(key);if(typeof value!=='string'||!value.length)throw new TypeError('Credential value must be nonempty.');await this.operation({operation:'set',key,value});this.notifyUpdated(key);}
  async unset(key){credentialRef(key);await this.operation({operation:'unset',key});this.notifyUpdated(key);}
  async readRecord(key){parseCredentialKey(key);return (await this.operation({operation:'get-record',key})).record??undefined;}
  async describeRecord(key){parseCredentialKey(key);return this.operation({operation:'describe-record',key});}
  async listRecords(){return this.operation({operation:'list-records'});}
  exclusive(key,task) {
    parseCredentialKey(key);
    const result=(this.queues.get(key)??Promise.resolve()).then(task);
    const settled=result.then(()=>undefined,()=>undefined);
    this.queues.set(key,settled);
    void settled.then(()=>{if(this.queues.get(key)===settled)this.queues.delete(key);});
    return result;
  }
  async modifyRecord(key,mutate){return this.exclusive(key,async()=>{
    const {record,version}=await this.operation({operation:'get-record',key});
    const value=await mutate(record??undefined);
    if(value===undefined)return record??undefined;
    // Do not retry after a refresh callback: a rotating grant may already have been consumed.
    await this.operation({operation:'set-record',key,value,expectedVersion:version});
    this.notifyRecordUpdated(key);return value;
  });}
  async deleteRecord(key){return this.exclusive(key,async()=>{
    const {record,version}=await this.operation({operation:'get-record',key});
    if(record==null)return;
    await this.operation({operation:'delete-record',key,expectedVersion:version});this.notifyRecordUpdated(key);
  });}
}
