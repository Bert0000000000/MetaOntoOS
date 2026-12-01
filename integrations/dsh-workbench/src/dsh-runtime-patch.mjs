import {accountWebserverPatch,accountWebserverEntry} from './account-webserver-patch.mjs';

export const nativeTeamToolPackage = '@deepseek-ai/dsh-tool-agent-team';

/** The formal host owns Team tools per Agent; a selected native bundle keeps its service and UI. */
export function dshRuntimePatch() {
  // Official overlays skip an absent optional row. The name selector also keeps
  // an unrelated plugin with the same id untouched.
  // Remote connection owns exact "/" for its QR/pairing entry. The platform host
  // serves the public website at "/" and the workbench at "/workbench", so the
  // two exact routes cannot coexist; platform account auth replaces remote pairing.
  return accountWebserverPatch(accountWebserverEntry)+`- id: tool-agent-team\n  name: ${JSON.stringify(nativeTeamToolPackage)}\n  disabled: true\n- id: remote-connection\n  name: "@deepseek-ai/dsh-client-remote-connection"\n  disabled: true\n`;
}
