/**
 * Compatibility shim for the dsh 0.2.3 connection service.
 *
 * Upgrading from dsh 0.2.1 to 0.2.3 removed two helpers the MetaOntoOS host
 * plugins rely on:
 * - `connection.requestRejection(request)`: admission is now
 *   `connection.admit(request)`, which returns either `{peer}` or
 *   `{rejection: status}`.
 * - `connection.authenticatedUrl(baseUrl)`: a browser entry URL is now
 *   contributed by listeners of the `webserver/entry-url` event (the official
 *   `dsh-host-authentication-token` plugin adds its `?token=` there).
 *
 * Both shims read the official API at call time, so they stay correct when the
 * loader activates the contributing plugins after our host entry, and they do
 * nothing when the official helpers still exist.
 */

/** Resolve one service through the Cordis accessor or the service proxy. */
function service(ctx,name){
  try{return ctx.get(name);}catch{return ctx[name];}
}

/**
 * Extend the connection service with the 0.2.1 admission helpers when absent.
 * @param ctx - host plugin context that injects `connection` and `webServer`.
 */
export function installConnectionCompatibility(ctx){
  const connection=service(ctx,'connection');
  if(!connection)return;
  if(typeof connection.requestRejection!=='function'){
    Object.defineProperty(connection,'requestRejection',{configurable:true,value(request){
      if(typeof connection.admit!=='function')return 503;
      const admission=connection.admit(request);
      return admission&&typeof admission==='object'&&'rejection' in admission?admission.rejection:undefined;
    }});
  }
  if(typeof connection.authenticatedUrl!=='function'){
    Object.defineProperty(connection,'authenticatedUrl',{configurable:true,value(baseUrl){
      const webServer=service(ctx,'webServer');
      const entries=[];
      if(webServer&&typeof ctx.emit==='function')ctx.emit(webServer,'webserver/entry-url',baseUrl,entries);
      const entry=entries.find(item=>item?.open===true)??entries[0];
      return entry?.url??baseUrl;
    }});
  }
}
