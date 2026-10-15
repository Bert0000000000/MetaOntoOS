import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {DomainError} from '../ontology/domain.ts';
function key(value:string|undefined):Buffer {
  if(!value||!/^[A-Za-z0-9_-]{43}$/.test(value)||Buffer.from(value,'base64url').length!==32)throw new DomainError('凭据保险库尚未配置，请联系管理员。',503,'VAULT_UNAVAILABLE');
  return Buffer.from(value,'base64url');
}
export function sealSecret(secret:unknown,vaultKey:string|undefined,aad:string):string {
  if(typeof secret!=='string'||secret.length<1||secret.length>16384)throw new DomainError('凭据内容必填且不能超过16384字符。');
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(vaultKey),iv);cipher.setAAD(Buffer.from(aad));
  const encrypted=Buffer.concat([cipher.update(secret,'utf8'),cipher.final()]);
  return ['v1',iv.toString('base64url'),cipher.getAuthTag().toString('base64url'),encrypted.toString('base64url')].join('.');
}
export function openSecret(envelope:string,vaultKey:string|undefined,aad:string):string {
  try{const [version,iv,tag,data]=envelope.split('.');if(version!=='v1'||!iv||!tag||!data)throw Error();
    const cipher=createDecipheriv('aes-256-gcm',key(vaultKey),Buffer.from(iv,'base64url'));cipher.setAAD(Buffer.from(aad));cipher.setAuthTag(Buffer.from(tag,'base64url'));
    return Buffer.concat([cipher.update(Buffer.from(data,'base64url')),cipher.final()]).toString('utf8');
  }catch{throw new DomainError('凭据读取失败，请核对保险库配置。',503,'VAULT_UNAVAILABLE');}
}
