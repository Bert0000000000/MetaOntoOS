import {createCipheriv,createDecipheriv,createHash,randomBytes,timingSafeEqual} from 'node:crypto';

const name='metaontoos_bootstrap',lifetime=600000;
// Include the login URL's cookie set so browser tab handoff can retain the grant.
// Only account-auth-host consumes it; it is never a business/native session.
const cookie=(origin,value,seconds)=>`${name}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${seconds}${new URL(origin).protocol==='https:'?'; Secure':''}`;
const proof=(config,token)=>typeof token==='string'&&token.length>0&&token.length<=1024&&/^[a-f0-9]{64}$/.test(config?.bootstrapTokenHash??'')&&timingSafeEqual(createHash('sha256').update(token).digest(),Buffer.from(config.bootstrapTokenHash,'hex'));
function authority(config,origin){
  const url=new URL(origin);
  if(config?.authMode!=='account'||typeof config.token!=='string'||config.token.length<16||!/^[a-f0-9]{64}$/.test(config.bootstrapTokenHash??'')||!['https:','http:'].includes(url.protocol)||url.protocol==='http:'&&!['localhost','127.0.0.1','[::1]'].includes(url.hostname))throw Error('Bootstrap authority unavailable');
  const scope=url.origin+'\0'+config.origin+'\0'+config.bootstrapTokenHash;
  return {key:createHash('sha256').update('metaontoos-bootstrap-grant:v1\0'+config.token).digest(),aad:Buffer.from(scope)};
}
export function clearBootstrapGrant(origin){return cookie(origin,'',0);}
/** A short-lived, encrypted HttpOnly continuation of the existing setup proof. */
export function issueBootstrapGrant({config,origin,email,token,now=Date.now()}){
  try{
    if(!proof(config,token)||typeof email!=='string'||email.length>254||!email.includes('@')||!Number.isSafeInteger(now))return null;
    const {key,aad}=authority(config,origin),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(aad);
    const data=Buffer.from(JSON.stringify({v:1,email,token,issuedAt:now,expiresAt:now+lifetime}));
    const encrypted=Buffer.concat([cipher.update(data),cipher.final()]);
    return cookie(origin,[iv,encrypted,cipher.getAuthTag()].map(part=>part.toString('base64url')).join('.'),lifetime/1000);
  }catch{return null;}
}
export function readBootstrapGrant({config,origin,cookieHeader,now=Date.now()}){
  try{
    if(typeof cookieHeader!=='string'||cookieHeader.length>8192)return null;
    const values=cookieHeader.split(';').map(part=>part.trim()).filter(part=>part.split('=',1)[0]===name);
    if(values.length!==1)return null;
    const encoded=values[0].slice(name.length+1),parts=encoded.split('.');
    if(encoded.length>3500||parts.length!==3||parts.some(part=>!/^[A-Za-z0-9_-]+$/.test(part)||Buffer.from(part,'base64url').toString('base64url')!==part))return null;
    const [iv,data,tag]=parts.map(part=>Buffer.from(part,'base64url'));if(iv.length!==12||tag.length!==16)return null;
    const {key,aad}=authority(config,origin),decipher=createDecipheriv('aes-256-gcm',key,iv);decipher.setAAD(aad);decipher.setAuthTag(tag);
    const value=JSON.parse(Buffer.concat([decipher.update(data),decipher.final()]).toString('utf8'));
    if(value.v!==1||!Number.isSafeInteger(value.issuedAt)||!Number.isSafeInteger(value.expiresAt)||value.issuedAt>now||value.expiresAt<=now||value.expiresAt-value.issuedAt!==lifetime||typeof value.email!=='string'||value.email.length>254||!proof(config,value.token))return null;
    return {email:value.email,token:value.token,expiresAt:value.expiresAt};
  }catch{return null;}
}
