import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';

/**
 * Owned loopback identity-provider fixture for account-mode acceptance.
 * It implements only the minimal Supabase-compatible endpoints used by the
 * backend identity adapter. No external provider or credential is involved.
 */
export async function startIdentityProviderFixture({anonKey='fixture-anon-key-employee-acceptance',serviceRoleKey='fixture-service-role-key-employee-acceptance'}={}){
 const users=new Map(),access=new Map(),refresh=new Map();
 const json=(res,value,code=200)=>{res.writeHead(code,{'content-type':'application/json'});res.end(JSON.stringify(value));};
 const issue=email=>{
  const user=users.get(email),access_token='access-'+randomUUID(),refresh_token='refresh-'+randomUUID();
  access.set(access_token,email);refresh.set(refresh_token,email);
  return {access_token,refresh_token,expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer',user:{id:user.id,email:user.email,aud:'authenticated',role:'authenticated',created_at:new Date().toISOString(),app_metadata:{provider:'email',providers:['email']},user_metadata:{},identities:[],is_anonymous:false}};
 };
 const server=createServer(async(req,res)=>{
  try{
   const url=new URL(req.url??'/','http://127.0.0.1'),chunks=[];
   for await(const chunk of req)chunks.push(Buffer.from(chunk));
   const body=chunks.length?JSON.parse(Buffer.concat(chunks).toString('utf8')):{},auth=req.headers.authorization??'';
   if(url.pathname==='/auth/v1/admin/users'&&req.method==='POST'){
    if(auth!=='Bearer '+serviceRoleKey||req.headers.apikey!==serviceRoleKey)return json(res,{message:'bad key'},401);
    if(typeof body.email!=='string'||typeof body.password!=='string'||body.email_confirm!==true)return json(res,{message:'invalid user'},400);
    if(users.has(body.email))return json(res,{code:'email_exists',message:'existing user'},422);
    const user={id:randomUUID(),email:body.email,password:body.password};users.set(user.email,user);
    return json(res,{id:user.id,email:user.email,aud:'authenticated',role:'authenticated',created_at:new Date().toISOString(),app_metadata:{provider:'email'},user_metadata:{},identities:[],is_anonymous:false});
   }
   if(req.headers.apikey!==anonKey)return json(res,{message:'bad key'},401);
   if(url.pathname==='/auth/v1/token'&&req.method==='POST'){
    if(url.searchParams.get('grant_type')==='password'){
     const user=users.get(body.email);if(!user||user.password!==body.password)return json(res,{error:'invalid_grant',error_description:'bad password'},400);
     return json(res,issue(user.email));
    }
    if(url.searchParams.get('grant_type')==='refresh_token'){
     const email=refresh.get(body.refresh_token);if(!email)return json(res,{error:'invalid_grant'},400);
     refresh.delete(body.refresh_token);return json(res,issue(email));
    }
   }
   if(url.pathname==='/auth/v1/user'&&req.method==='GET'){
    const email=access.get(auth.replace(/^Bearer /,'')),user=email&&users.get(email);
    if(!user)return json(res,{message:'invalid user'},401);
    return json(res,{id:user.id,email:user.email,aud:'authenticated',role:'authenticated',created_at:new Date().toISOString(),app_metadata:{provider:'email'},user_metadata:{},identities:[],is_anonymous:false});
   }
   if(url.pathname==='/auth/v1/logout'&&req.method==='POST'){
    const token=auth.replace(/^Bearer /,''),email=access.get(token);access.delete(token);
    for(const [value,owner] of refresh)if(owner===email)refresh.delete(value);
    res.writeHead(204);res.end();return;
   }
   return json(res,{message:'unexpected request'},404);
  }catch{json(res,{message:'fixture request invalid'},500);}
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const address=server.address();
 return {url:`http://127.0.0.1:${address.port}`,users,close:()=>new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()))};
}
