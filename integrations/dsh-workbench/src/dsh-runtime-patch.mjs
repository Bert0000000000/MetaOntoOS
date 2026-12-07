import {accountWebserverPatch,accountWebserverEntry} from './account-webserver-patch.mjs';

export const nativeTeamToolPackage = '@deepseek-ai/dsh-tool-agent-team';

/** The formal host owns Team tools per Agent; a selected native bundle keeps its service and UI. */
export function dshRuntimePatch() {
  // Official overlays skip an absent optional row. The name selector also keeps
  // an unrelated plugin with the same id untouched.
  // The platform workbench does not expose MCP management. Disabling both rows
  // also avoids a broken optional @modelcontextprotocol/client import leaving the
  // shell stuck at "Loading plugins..." on a fresh installation.
  return accountWebserverPatch(accountWebserverEntry)+`- id: tool-agent-team\n  name: ${JSON.stringify(nativeTeamToolPackage)}\n  disabled: true\n- id: mcp-manager\n  name: "@deepseek-ai/dsh-mcp-manager"\n  disabled: true\n- id: mcp-account\n  name: "@deepseek-ai/dsh-mcp-account"\n  disabled: true\n`;
}
