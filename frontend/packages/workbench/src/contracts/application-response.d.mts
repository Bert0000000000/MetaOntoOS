import type {ApplicationCapability,ApplicationList,ApplicationView} from './application.mjs';
export function applicationUuid(value:unknown):value is string;
export function validateApplicationResponse(kind:'capability',value:unknown,expected:unknown):ApplicationCapability;
export function validateApplicationResponse(kind:'list',value:unknown,expected:unknown):ApplicationList;
export function validateApplicationResponse(kind:'create'|'read'|'confirm'|'execute',value:unknown,expected:unknown):ApplicationView;
