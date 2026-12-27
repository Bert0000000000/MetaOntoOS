export function runtimeAppIdFromSearch(search?:string):string|null;
export function runtimeDeepLink(href:string,appId:string):string;
export function removeRuntimeDeepLink(href:string):string;
export function copyRuntimeDeepLink(href:string,appId:string,clipboard?:{writeText(text:string):Promise<void>|void},fallbackCopy?:(text:string)=>boolean|Promise<boolean>):Promise<string>;
