import {request as httpsRequest} from 'node:https';
import {request as httpRequest} from 'node:http';
import {readFile} from 'node:fs/promises';
import {DomainError} from '../ontology/domain.ts';
import type {IdentityConfig} from './service.ts';

export interface ProviderUser {id:string;email:string}
export interface ProviderSession {accessToken:string;refreshToken:string;expiresAt:string;user:ProviderUser}
const unavailable=()=>new DomainError('身份服务暂时不可用，请稍后重试。',503,'IDENTITY_PROVIDER_UNAVAILABLE');
const unauthorized=()=>new DomainError('账号或密码无效，或登录状态已失效。',401,'UNAUTHORIZED');

export class IdentityProvider {
  private readonly base:URL;
  constructor(private readonly config:IdentityConfig){
    const url=new URL(config.url);
    if(!['https:','http:'].includes(url.protocol)||url.protocol==='http:'&&!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.username||url.password||url.search||url.hash||!['','/','/auth/v1','/auth/v1/'].includes(url.pathname))throw unavailable();
    url.pathname='/auth/v1/';this.base=url;
  }
  private async call(path:string,method:'GET'|'POST',input?:unknown,token?:string,admin=false):Promise<unknown>{
    const target=new URL(path,this.base),key=admin?this.config.serviceRoleKey:this.config.anonKey;
    const body=input===undefined?undefined:JSON.stringify(input);
    let ca:Buffer|undefined;
    try{if(this.config.caFile&&target.protocol==='https:')ca=await readFile(this.config.caFile);}catch{throw unavailable();}
    return new Promise((resolve,reject)=>{
      const fail=()=>reject(unavailable());
      const request=(target.protocol==='https:'?httpsRequest:httpRequest)(target,{method,ca,headers:{apikey:key,authorization:`Bearer ${token??key}`,accept:'application/json',...(body===undefined?{}:{'content-type':'application/json','content-length':Buffer.byteLength(body)})}},response=>{
        const chunks:Buffer[]=[];let length=0;
        response.on('data',(chunk:Buffer)=>{length+=chunk.length;if(length>1024*1024){response.destroy();request.destroy();fail();}else chunks.push(chunk);});
        response.on('error',fail);
        response.on('end',()=>{
          const code=response.statusCode??0;
          if(code<200||code>=300){
            if(admin&&[400,409,422].includes(code))return reject(new DomainError('邮箱已存在或账号无法创建，请核对后处理；不会接管既有账号。',409,'ACCOUNT_CONFLICT'));
            return reject([400,401,403,404].includes(code)?unauthorized():unavailable());
          }
          try{resolve(chunks.length?JSON.parse(Buffer.concat(chunks).toString('utf8')):{});}catch{fail();}
        });
      });
      request.on('error',fail);request.setTimeout(8000,()=>{request.destroy();fail();});
      if(body!==undefined)request.write(body);request.end();
    });
  }
  private user(value:unknown):ProviderUser {
    const data=value as {id?:unknown;email?:unknown;is_anonymous?:unknown}|undefined;
    if(!data||typeof data.id!=='string'||data.id.length<1||data.id.length>100||typeof data.email!=='string'||data.email.length>254||data.is_anonymous===true)throw unauthorized();
    return {id:data.id,email:data.email.trim().toLowerCase()};
  }
  private session(value:unknown):ProviderSession {
    const data=value as Record<string,unknown>|undefined;
    if(!data||typeof data.access_token!=='string'||!data.access_token||data.access_token.length>7000||typeof data.refresh_token!=='string'||!data.refresh_token||data.refresh_token.length>7000)throw unauthorized();
    const expiry=typeof data.expires_at==='number'?data.expires_at*1000:typeof data.expires_in==='number'?Date.now()+data.expires_in*1000:NaN;
    if(!Number.isFinite(expiry)||expiry<=Date.now()||expiry>Date.now()+366*24*60*60*1000)throw unauthorized();
    return {accessToken:data.access_token,refreshToken:data.refresh_token,expiresAt:new Date(expiry).toISOString(),user:this.user(data.user)};
  }
  async create(email:string,password:string):Promise<ProviderUser>{const value=await this.call('admin/users','POST',{email,password,email_confirm:true},undefined,true);return this.user((value as {user?:unknown})?.user??value);}
  async login(email:string,password:string):Promise<ProviderSession>{return this.session(await this.call('token?grant_type=password','POST',{email,password}));}
  async refresh(refreshToken:string):Promise<ProviderSession>{return this.session(await this.call('token?grant_type=refresh_token','POST',{refresh_token:refreshToken}));}
  async verify(accessToken:string):Promise<ProviderUser>{return this.user(await this.call('user','GET',undefined,accessToken));}
  async logout(accessToken:string):Promise<void>{await this.call('logout?scope=local','POST',undefined,accessToken);}
}
