import type {ExecutionBinding} from '../../contracts/application.mjs';
export function changePropertyOrigin<T extends Record<string,unknown>>(property:T,origin:string):T {return {...property,origin,...(origin!=='platform'?{defaultRule:null}:{})};}
export function assignmentBranch(value:{propertyId:string},kind:'literal'|'parameter'):ExecutionBinding['assignments'][number]{return kind==='literal'?{propertyId:value.propertyId,value:''}:{propertyId:value.propertyId,parameter:''};}
export function amountBranch(kind:'sum'|'nonmonetary',propertyId=''):ExecutionBinding['amount']{return kind==='sum'?{kind,propertyId}:{kind};}
export function executionBranch(enabled:boolean):ExecutionBinding|null{return enabled?{provider:'platform-property-update',version:1,resourceId:'application',assignments:[],preconditions:[],amount:{kind:'nonmonetary'}}:null;}
