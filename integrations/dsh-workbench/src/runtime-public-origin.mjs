/** Deployment configuration only. Never infer authority from forwarded headers. */
export function runtimePublicOrigin(configured,localOrigin){
 if(configured===undefined)return localOrigin;
 const url=new URL(configured);
 if(url.protocol!=='https:'||url.origin!==configured||url.username||url.password)throw new Error('Public runtime origin must be a canonical HTTPS origin.');
 return url.origin;
}
