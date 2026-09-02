import { useEffect, useMemo, useState, type ReactNode } from "react";

import { FoundationShell } from "./foundation/FoundationShell";

type SprintWorkspace = {
  code: string;
  name: string;
  apiPath: string;
};

const WORKSPACES: readonly SprintWorkspace[] = [
  { code: "m01", name: "M01 身份与用户画像", apiPath: "/api/v1/m01" },
  { code: "m12", name: "M12 组织与授权", apiPath: "/api/v1/m12" },
  { code: "m13", name: "M13 租户与配置", apiPath: "/api/v1/m13" },
] as const;

function resolveWorkspace(pathname: string): SprintWorkspace | null {
  const normalized = pathname.replace(/\/+$/, "").toLowerCase();
  const match = WORKSPACES.find((workspace) => normalized === `/${workspace.code}`);
  return match ?? null;
}

function WorkspaceCard({ workspace, children }: { workspace: SprintWorkspace; children?: ReactNode }) {
  return (
    <section>
      <h3>{workspace.name}</h3>
      <p>API: {workspace.apiPath}</p>
      {children}
    </section>
  );
}

function WorkspaceRuntimeProbe({ apiPath }: { apiPath: string }) {
  const [status, setStatus] = useState("准备中...");

  useEffect(() => {
    const abortController = new AbortController();
    void fetch(apiPath, {
      signal: abortController.signal,
      headers: {
        "X-Tenant-Id": "demo-tenant",
        "X-Human-Subject": "demo-human",
        "X-Employee-Subject": "demo-employee",
      },
    })
      .then(async (response) => {
        if (!response.ok) {
          setStatus(`API 失败: ${response.status}`);
          return;
        }
        const payload = (await response.json()) as { scope?: string; module?: string };
        setStatus(`已联调: ${payload.module} (${payload.scope})`);
      })
      .catch(() => {
        setStatus("API 未就绪（可在本地先启动后端服务）");
      });
    return () => abortController.abort();
  }, [apiPath]);

  return <p>{status}</p>;
}

function WorkspacePage({ workspace }: { workspace: SprintWorkspace }) {
  return (
    <WorkspaceCard workspace={workspace}>
      <WorkspaceRuntimeProbe apiPath={workspace.apiPath} />
    </WorkspaceCard>
  );
}

export function App() {
  const resolvedWorkspace = useMemo(() => resolveWorkspace(window.location.pathname), []);

  return (
    <FoundationShell state="EMPTY" message="迭代交付执行中">
      <h2>Sprint-1.1 交付工作台</h2>
      {resolvedWorkspace ? (
        <WorkspacePage workspace={resolvedWorkspace} />
      ) : (
        <section>
          <h3>欢迎进入 MetaPlatform</h3>
          <p>请选择一个模块入口：</p>
          <ul>
            {WORKSPACES.map((workspace) => (
              <li key={workspace.code}>
                <a href={`/${workspace.code}`}>{workspace.name}</a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </FoundationShell>
  );
}
