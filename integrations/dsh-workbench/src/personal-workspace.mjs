/** Stable path of the per-account default Workspace inside the work volume. */
export const PERSONAL_WORKSPACE_PATH = '/workspace/deepseek-harness/default-workspace';
export const PERSONAL_WORKSPACE_TITLE = '个人工作区';

/** Pick the newest non-blank, non-archived Session whose cwd owns this Workspace. */
export function latestPersonalSession(workspace, sessions, archivedSessionIds = []) {
  if (!workspace || !sessions?.byId) return undefined;
  const archived = new Set(archivedSessionIds);
  let selected;
  for (const id of workspace.sessionIds ?? []) {
    const session = sessions.byId[id];
    if (!session || session.blank || session.cwd !== workspace.path || archived.has(id)) continue;
    if (!selected || session.updatedAt > selected.updatedAt) selected = session;
  }
  return selected?.id;
}

/** Never replace a Session the official UI or the user already selected. */
export function personalWorkspaceTarget(workspace, sessions, archivedSessionIds = [], selectedSessionId) {
  if (!workspace || selectedSessionId) return undefined;
  const latest = latestPersonalSession(workspace, sessions, archivedSessionIds);
  return latest ? { kind: 'session', id: latest } : { kind: 'workspace', id: workspace.workspaceId };
}
