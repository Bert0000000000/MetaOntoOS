import type {
 ApplicationAppList,ApplicationAppListInput,ApplicationAppSaveInput,ApplicationAppView,
 ApplicationAppVersionList,ApplicationAppVersionReadInput,ApplicationAppVersionView,
 ApplicationCapability,ApplicationList,ApplicationListInput,ApplicationSelection,ApplicationView,
 ApplicationRunList,ApplicationRunListInput,ApplicationRunStartInput,ApplicationRunEventInput,ApplicationRunView,
 ProposalDecision,ProposalInput,
} from './application.mjs';

export function applicationUuid(value:unknown):value is string;
export function validateApplicationResponse(kind:'capability',value:unknown,expected:ApplicationSelection&{appId?:string}):ApplicationCapability;
export function validateApplicationResponse(kind:'list',value:unknown,expected:ApplicationListInput):ApplicationList;
export function validateApplicationResponse(kind:'create',value:unknown,expected:ProposalInput):ApplicationView;
export function validateApplicationResponse(kind:'read',value:unknown,expected:{id:string}):ApplicationView;
export function validateApplicationResponse(kind:'confirm'|'execute'|'compensate',value:unknown,expected:{id:string;input:ProposalDecision}):ApplicationView;
export function validateApplicationResponse(kind:'apps-list',value:unknown,expected:ApplicationAppListInput):ApplicationAppList;
export function validateApplicationResponse(kind:'app-read',value:unknown,expected:{id:string}):ApplicationAppView;
export function validateApplicationResponse(kind:'app-save',value:unknown,expected:ApplicationAppSaveInput):ApplicationAppView;
export function validateApplicationResponse(kind:'app-versions',value:unknown,expected:{appId:string}):ApplicationAppVersionList;
export function validateApplicationResponse(kind:'app-version-read',value:unknown,expected:ApplicationAppVersionReadInput):ApplicationAppVersionView;
export function validateApplicationResponse(kind:'app-publish'|'app-retire',value:unknown,expected:{id:string;input:{revision:number}}):ApplicationAppView;
export function validateApplicationResponse(kind:'run-start',value:unknown,expected:ApplicationRunStartInput):ApplicationRunView;
export function validateApplicationResponse(kind:'run-read'|'run-close',value:unknown,expected:{id:string}):ApplicationRunView;
export function validateApplicationResponse(kind:'run-list',value:unknown,expected:ApplicationRunListInput):ApplicationRunList;
export function validateApplicationResponse(kind:'run-event',value:unknown,expected:{id:string;input:ApplicationRunEventInput}):ApplicationRunView;
