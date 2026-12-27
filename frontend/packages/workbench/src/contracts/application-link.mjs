const runtimeAppIdPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Only a well-formed application id is read from the URL; the backend still enforces ownership and status. */
export function runtimeAppIdFromSearch(search=''){
 const value=new URLSearchParams(search).get('app');
 return value&&runtimeAppIdPattern.test(value)?value:null;
}

/** A direct runtime link explicitly selects the application center; access is checked when the app is read. */
export function runtimeDeepLink(href,appId){
 if(!runtimeAppIdPattern.test(String(appId)))throw Error('APPLICATION_LINK_INVALID_APP_ID');
 const url=new URL(href);
 url.search='';
 url.searchParams.set('panel','metaontoos-center-APP');
 url.searchParams.set('app',appId);
 url.hash='';
 return url.toString();
}

/** Remove only our direct-app marker while preserving unrelated query parameters and the current hash. */
export function removeRuntimeDeepLink(href){
 const url=new URL(href);
 url.searchParams.delete('app');
 if(url.searchParams.get('panel')==='metaontoos-center-APP')url.searchParams.delete('panel');
 return `${url.pathname}${url.search}${url.hash}`;
}

/** Copy through an injected clipboard adapter so the contract can be verified without a browser. */
export async function copyRuntimeDeepLink(href,appId,clipboard,fallbackCopy){
 const link=runtimeDeepLink(href,appId);
 if(clipboard&&typeof clipboard.writeText==='function'){await clipboard.writeText(link);return link;}
 if(typeof fallbackCopy==='function'&&await fallbackCopy(link))return link;
 throw Error('APPLICATION_LINK_CLIPBOARD_UNAVAILABLE');
}
