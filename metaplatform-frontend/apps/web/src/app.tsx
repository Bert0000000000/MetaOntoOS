import { useEffect, useMemo, useState, type ReactNode } from "react";

import { FoundationShell } from "./foundation/FoundationShell";

type SprintWorkspace = {
  code: string;
  name: string;
  apiPath: string;
};

type ProbeState =
  | "准备中"
  | "已就绪"
  | "未授权（401）"
  | "服务异常（500）"
  | "服务不可用（网络异常）"
  | "API 失败";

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
    <section aria-labelledby={`${workspace.code}-title`}>
      <h3 id={`${workspace.code}-title`}>{workspace.name}</h3>
      <p>API: {workspace.apiPath}</p>
      {children}
    </section>
  );
}

function WorkspaceRuntimeProbe({ apiPath }: { apiPath: string }) {
  const [status, setStatus] = useState<ProbeState>("准备中");
  const [detail, setDetail] = useState<{
    module: string;
    scope: string;
  } | null>(null);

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
          if (response.status === 401) {
            setStatus("未授权（401）");
            return;
          }
          if (response.status === 500) {
            setStatus("服务异常（500）");
            return;
          }
          setStatus(`API 失败: ${response.status}`);
          return;
        }

        const { scope = "未提供", module = "未提供" } = (await response.json()) as {
          scope?: string;
          module?: string;
        };
        setDetail({ scope, module });
        setStatus("已就绪");
      })
      .catch((error) => {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        setStatus("服务不可用（网络异常）");
      });

    return () => abortController.abort();
  }, [apiPath]);

  return (
    <p role="status" aria-live="polite" aria-label={`API 探针：${status}`}>
      {status === "已就绪" && detail ? `已联调: ${detail.module} (${detail.scope})` : status}
    </p>
  );
}

function WorkspaceNavigation() {
  return (
    <nav aria-label="模块入口">
      <h3 id="workspace-list-title">请选择一个模块入口</h3>
      <ul>
        {WORKSPACES.map((workspace) => (
          <li key={workspace.code}>
            <a href={`/${workspace.code}`}>进入 {workspace.name}</a>
          </li>
        ))}
      </ul>
    </nav>
  );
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
          <WorkspaceNavigation />
        </section>
      )}
    </FoundationShell>
  );
}
