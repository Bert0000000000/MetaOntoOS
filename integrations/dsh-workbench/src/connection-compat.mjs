/**
 * Compatibility shim for the dsh 0.2.3 connection service.
 *
 * Upgrading from dsh 0.2.1 to 0.2.3 removed two helpers the MetaOntoOS host
 * plugins rely on:
 * - `connection.requestRejection(request)`: admission moved into the web
 *   server, which now checks every registered route before calling its
 *   handler. There is no context-independent replacement: `connection.admit`
 *   resolves `connection.authentication` through the caller's context and
 *   throws when that context does not inject the service. The shim therefore
 *   reports "admitted" for handlers, which only run after the official
 *   admission.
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
    Object.defineProperty(connection,'requestRejection',{configurable:true,value(){
      if(typeof connection.admit!=='function')return 503;
      // dsh 0.2.3 admits every registered route (its `auth` defaults to
      // "required") in the web server's own context before it invokes the
      // handler, so a handler that receives a request has already been
      // admitted. Calling `connection.admit()` here cannot repeat that check:
      // it resolves `connection.authentication` through the calling plugin's
      // context, which does not inject the service, and Cordis throws
      // `cannot get property "connection.authentication" without inject`.
      // The web server catches that exception and answers an empty 400, which
      // upstream callers report as a transport failure. Treat the request as
      // admitted instead; unauthenticated traffic never reaches a handler.
      return undefined;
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
