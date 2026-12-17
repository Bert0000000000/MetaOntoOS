/**
 * Compatibility shim for the dsh 0.2.3 connection service.
 *
 * Upgrading from dsh 0.2.1 to 0.2.3 removed two helpers the MetaOntoOS host
 * plugins rely on:
 * - `connection.requestRejection(request)`: admission moved into the web
 *   server, which now checks every registered route before calling its
 *   handler. `connection.admit` cannot be called from another plugin context
 *   because it resolves `connection.authentication` through the service's
 *   injected context. Preview business gateways bypass the web server's
 *   native route admission and must still ask the official
 *   `webserver/authorize` listeners before forwarding a request. Do not call
 *   `webServer.authorize`: the account-aware web server deliberately answers
 *   that seam itself for delegated business prefixes.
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
      try{
        const webServer=service(ctx,'webServer');
        // Account-mode delegated gateways check their own application session
        // and transport. Preview has no application session, so its gateway
        // must retain the official DSH request admission.
        if(webServer?.accountGuarded && webServer.accountGate?.accountMode)return undefined;
        if(typeof ctx.bail!=='function')return 503;
        const facts=request?.url instanceof URL?request:{
          ...request,
          headers:request?.headers??{},
          method:request?.method??'GET',
          transport:'http',
          url:new URL(request?.url??'/', 'http://localhost')
        };
        // Dispatch the official event directly. AccountWebServer.authorize
        // overrides the public seam for delegated business prefixes and would
        // hand back its synthetic owner peer without authenticating preview.
        const admission=ctx.bail(webServer,'webserver/authorize',facts,'required');
        if(admission?.kind==='allow'&&admission.peer!==undefined)return undefined;
        if(admission?.kind==='deny')return [401,403,503].includes(admission.status)?admission.status:503;
        return 503;
      }catch{return 503;}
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
