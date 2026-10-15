import {createServer,type IncomingMessage,type ServerResponse} from 'node:http';
import {randomUUID} from 'node:crypto';

export async function providerFixture(){
  let holdUser=false,userRequests=0;const heldUsers:(()=>void)[]=[];
  const users=new Map<string,{id:string;email:string;password:string}>();
  const access=new Map<string,string>(),refresh=new Map<string,string>();
  let rejectUser=false,rejectRefresh=false,rejectLogout=false,uncertainCreate=false,userUnavailable=false,refreshUnavailable=false,uncertainRefresh=false;
  const issue=(email:string)=>{
    const user=users.get(email)!;
    const access_token='access-'+randomUUID(),refresh_token='refresh-'+randomUUID();
    access.set(access_token,email);refresh.set(refresh_token,email);
    return {access_token,refresh_token,expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer',user:{id:user.id,email:user.email,aud:'authenticated',role:'authenticated',created_at:new Date().toISOString(),app_metadata:{provider:'email',providers:['email']},user_metadata:{},identities:[],is_anonymous:false}};
  };
  const json=(res:ServerResponse,value:unknown,code=200)=>{res.writeHead(code,{'content-type':'application/json'});res.end(JSON.stringify(value));};
  const server=createServer(async(req:IncomingMessage,res:ServerResponse)=>{
    try {
      const url=new URL(req.url!,'http://127.0.0.1'),chunks:Buffer[]=[];
      for await(const chunk of req)chunks.push(Buffer.from(chunk));
      const body=chunks.length?JSON.parse(Buffer.concat(chunks).toString('utf8')):{};
      const auth=req.headers.authorization??'';
      if(url.pathname==='/auth/v1/admin/users'&&req.method==='POST'){
        if(auth!=='Bearer fixture-service-key'||req.headers.apikey!=='fixture-service-key')return json(res,{message:'bad key'},401);
        if(users.has(body.email))return json(res,{code:'email_exists',message:'existing user'},422);
        if(body.email_confirm!==true)return json(res,{message:'confirmation required'},400);
        const user={id:randomUUID(),email:body.email,password:body.password};users.set(user.email,user);
        if(uncertainCreate){uncertainCreate=false;res.destroy();return;}
        return json(res,{id:user.id,email:user.email,aud:'authenticated',role:'authenticated',created_at:new Date().toISOString(),app_metadata:{provider:'email'},user_metadata:{},identities:[],is_anonymous:false});
      }
      if(req.headers.apikey!=='fixture-anon-key')return json(res,{message:'bad anon key'},401);
      if(url.pathname==='/auth/v1/token'&&req.method==='POST'){
        if(url.searchParams.get('grant_type')==='password'){
          const user=users.get(body.email);if(!user||user.password!==body.password)return json(res,{error:'invalid_grant',error_description:'bad password'},400);
          return json(res,issue(user.email));
        }
        if(url.searchParams.get('grant_type')==='refresh_token'){
          if(refreshUnavailable)return json(res,{message:'provider unavailable'},503);
          const email=refresh.get(body.refresh_token);if(rejectRefresh||!email)return json(res,{error:'invalid_grant'},400);
          refresh.delete(body.refresh_token);const result=issue(email);
          if(uncertainRefresh){uncertainRefresh=false;res.destroy();return;}
          return json(res,result);
        }
      }
      if(url.pathname==='/auth/v1/user'&&req.method==='GET'){
        userRequests++;if(holdUser)await new Promise<void>(resolve=>heldUsers.push(resolve));
        if(userUnavailable)return json(res,{message:'provider unavailable'},503);
        const email=access.get(auth.replace(/^Bearer /,''));if(rejectUser||!email||!users.has(email))return json(res,{message:'invalid user'},401);
        const user=users.get(email)!;return json(res,{id:user.id,email:user.email,aud:'authenticated',role:'authenticated',created_at:new Date().toISOString(),app_metadata:{provider:'email'},user_metadata:{},identities:[],is_anonymous:false});
      }
      if(url.pathname==='/auth/v1/logout'&&req.method==='POST'){
        if(rejectLogout)return json(res,{message:'provider unavailable'},503);
        const token=auth.replace(/^Bearer /,''),email=access.get(token);access.delete(token);
        for(const [token,owner] of refresh)if(owner===email)refresh.delete(token);
        res.writeHead(204);res.end();return;
      }
      return json(res,{message:'unexpected request'},404);
    }catch{json(res,{message:'fixture request invalid'},500);}
  });
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  const address=server.address() as {port:number};
  return {url:`http://127.0.0.1:${address.port}`,users,access,refresh,get userRequests(){return userRequests;},
    flags:(value:{holdUser?:boolean;rejectUser?:boolean;rejectRefresh?:boolean;rejectLogout?:boolean;uncertainCreate?:boolean;userUnavailable?:boolean;refreshUnavailable?:boolean;uncertainRefresh?:boolean})=>{if(value.holdUser!==undefined){holdUser=value.holdUser;if(!holdUser)heldUsers.splice(0).forEach(release=>release());}if(value.rejectUser!==undefined)rejectUser=value.rejectUser;if(value.rejectRefresh!==undefined)rejectRefresh=value.rejectRefresh;if(value.rejectLogout!==undefined)rejectLogout=value.rejectLogout;if(value.uncertainCreate!==undefined)uncertainCreate=value.uncertainCreate;if(value.userUnavailable!==undefined)userUnavailable=value.userUnavailable;if(value.refreshUnavailable!==undefined)refreshUnavailable=value.refreshUnavailable;if(value.uncertainRefresh!==undefined)uncertainRefresh=value.uncertainRefresh;},
    close:()=>new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()))};
}
