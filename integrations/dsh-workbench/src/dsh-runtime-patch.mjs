import {accountWebserverPatch,accountWebserverEntry} from './account-webserver-patch.mjs';

export const nativeTeamToolPackage = '@deepseek-ai/dsh-experimental-tool-agent-team';

/** The formal host owns Team tools per Agent; a selected native bundle keeps its service and UI. */
export function dshRuntimePatch() {
  // Official overlays skip an absent optional row. The name selector also keeps
  // an unrelated plugin with the same id untouched.
  return accountWebserverPatch(accountWebserverEntry)+`- id: tool-agent-team\n  name: ${JSON.stringify(nativeTeamToolPackage)}\n  disabled: true\n`;
}
