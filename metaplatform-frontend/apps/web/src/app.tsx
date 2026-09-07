import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

import { FoundationShell } from "./foundation/FoundationShell";
import { M02Workspace } from "./m02/M02Workspace";
import { M03Workspace } from "./m03/M03Workspace";
import { M04Workspace } from "./m04/M04Workspace";
import { M08Workspace } from "./m08/M08Workspace";
import { M07Workspace } from "./m07/M07Workspace";
import { M09Workspace } from "./m09/M09Workspace";
import { M10Workspace } from "./m10/M10Workspace";
import { M01Workspace } from "./m01/M01Workspace";
import { M12Workspace } from "./m12/M12Workspace";
import { M13Workspace } from "./m13/M13Workspace";
import type { RenderingState } from "./foundation/rendering-state";

type SprintWorkspace = {
  code: string;
  name: string;
  apiPath: string;
};

type ProbeState = "准备中" | "已就绪" | "未授权（401）" | "服务异常（500）" | "服务不可用（网络异常）" | "API 失败";

const WORKSPACES: readonly SprintWorkspace[] = [
  { code: "m01", name: "M01 身份与用户画像", apiPath: "/api/v1/m01" },
  { code: "m12", name: "M12 组织与授权", apiPath: "/api/v1/m12" },
  { code: "m13", name: "M13 租户与配置", apiPath: "/api/v1/m13" },
  { code: "m02", name: "M02 运行时状态", apiPath: "/api/v1/runtime" },
  { code: "m03", name: "M03 Artifact 与审批", apiPath: "/api/v1/m03" },
  { code: "m04", name: "M04 应用与输出", apiPath: "/api/v1/m04" },
  { code: "m07", name: "M07 技能与能力", apiPath: "/api/v1/m07" },
  { code: "m08", name: "M08 MCP 与宿主控制", apiPath: "/api/v1/m08" },
  { code: "m09", name: "M09 Action 与工作流", apiPath: "/api/v1/m09" },
  { code: "m10", name: "M10 数据与知识", apiPath: "/api/v1/m10" },
];

function resolveWorkspace(pathname: string): SprintWorkspace | null {
  const normalized = pathname.replace(/\/+$/, "").toLowerCase();
  const match = WORKSPACES.find((workspace) => normalized === `/${workspace.code}`);
  return match ?? null;
}

function WorkspaceCard({ workspace, children }: { workspace: SprintWorkspace; children?: ReactNode }) {
  return (
    <section aria-labelledby={`${workspace.code}-title`} aria-describedby={`${workspace.code}-summary`}>
      <h3 id={`${workspace.code}-title`}>{workspace.name}</h3>
      <p id={`${workspace.code}-summary`}>API: {workspace.apiPath}</p>
      {children}
    </section>
  );
}

function WorkspaceRuntimeProbe({
  apiPath,
  onWorkspaceStateChange,
}: {
  apiPath: string;
  onWorkspaceStateChange: (state: RenderingState, message: string) => void;
}) {
  const [status, setStatus] = useState<ProbeState>("准备中");
  const [detail, setDetail] = useState<{
    module: string;
    scope: string;
  } | null>(null);

  useEffect(() => {
    const abortController = new AbortController();
    onWorkspaceStateChange("LOADING", "模块控制面探针执行中");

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
            onWorkspaceStateChange(
              "ERROR",
              "未授权（401）：请检查 human 与 employee 身份上下文。",
            );
            return;
          }

          if (response.status === 500) {
            setStatus("服务异常（500）");
            onWorkspaceStateChange("DEGRADED", "服务异常（500）：请稍后重试。");
            return;
          }

        const message = `API 失败: ${response.status}`;
        setStatus("API 失败");
        onWorkspaceStateChange(
          "DEGRADED",
          `服务返回异常码：${response.status}。请检查策略、租户与权限范围。`,
          );
        return;
        }

        const { scope = "未提供", module = "未提供" } = (await response.json()) as {
          scope?: string;
          module?: string;
        };
        setDetail({ scope, module });
        setStatus("已就绪");
        onWorkspaceStateChange("EMPTY", `模块联通成功：${module}（${scope}）`);
      })
      .catch((error) => {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        setStatus("服务不可用（网络异常）");
        onWorkspaceStateChange(
          "ERROR",
          "服务不可用（网络异常）：请检查网络、签名与目标环境。",
        );
      });

    return () => abortController.abort();
  }, [apiPath, onWorkspaceStateChange]);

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

function WorkspacePage({
  workspace,
  onShellStateChange,
}: {
  workspace: SprintWorkspace;
  onShellStateChange: (state: RenderingState, message: string) => void;
}) {
  if (workspace.code === "m01") {
    return (
      <M01Workspace
        apiPath={workspace.apiPath}
        workspaceName={workspace.name}
        onWorkspaceStateChange={onShellStateChange}
      />
    );
  }
  if (workspace.code === "m12") {
    return (
      <M12Workspace
        apiPath={workspace.apiPath}
        workspaceName={workspace.name}
        onWorkspaceStateChange={onShellStateChange}
      />
    );
  }
  if (workspace.code === "m13") {
    return (
      <M13Workspace
        apiPath={workspace.apiPath}
        workspaceName={workspace.name}
        onWorkspaceStateChange={onShellStateChange}
      />
    );
  }
  if (workspace.code === "m02") {
    return (
      <M02Workspace
        apiPath={workspace.apiPath}
        workspaceName={workspace.name}
        onWorkspaceStateChange={onShellStateChange}
      />
    );
  }
  if (workspace.code === "m03") {
    return (
      <M03Workspace
        apiPath={workspace.apiPath}
        workspaceName={workspace.name}
        onWorkspaceStateChange={onShellStateChange}
      />
    );
  }
  if (workspace.code === "m04") {
    return (
      <M04Workspace
        apiPath={workspace.apiPath}
        workspaceName={workspace.name}
        onWorkspaceStateChange={onShellStateChange}
      />
    );
  }
  if (workspace.code === "m07") {
    return (
      <M07Workspace
        apiPath={workspace.apiPath}
        workspaceName={workspace.name}
        onWorkspaceStateChange={onShellStateChange}
      />
    );
  }
  if (workspace.code === "m08") {
    return (
      <M08Workspace
        apiPath={workspace.apiPath}
        workspaceName={workspace.name}
        onWorkspaceStateChange={onShellStateChange}
      />
    );
  }
  if (workspace.code === "m09") {
    return (
      <M09Workspace
        apiPath={workspace.apiPath}
        workspaceName={workspace.name}
        onWorkspaceStateChange={onShellStateChange}
      />
    );
  }
  if (workspace.code === "m10") {
    return (
      <M10Workspace
        apiPath={workspace.apiPath}
        workspaceName={workspace.name}
        onWorkspaceStateChange={onShellStateChange}
      />
    );
  }

  return (
    <WorkspaceCard workspace={workspace}>
      <WorkspaceRuntimeProbe apiPath={workspace.apiPath} onWorkspaceStateChange={onShellStateChange} />
    </WorkspaceCard>
  );
}

export function App() {
  const resolvedWorkspace = useMemo(() => resolveWorkspace(window.location.pathname), []);
  const [shellState, setShellState] = useState<RenderingState>(() =>
    resolvedWorkspace ? "LOADING" : "ERROR",
  );
  const [shellMessage, setShellMessage] = useState(() =>
    resolvedWorkspace
      ? "模块控制面探针执行中"
      : `未识别的模块入口：${window.location.pathname}，已回退到入口列表。`,
  );

  useEffect(() => {
    if (resolvedWorkspace) {
      setShellState("LOADING");
      setShellMessage("模块控制面探针执行中");
      return;
    }

    setShellState("ERROR");
    setShellMessage(`未识别的模块入口：${window.location.pathname}，已回退到入口列表。`);
  }, [resolvedWorkspace]);

  const handleShellStateChange = useCallback((nextState: RenderingState, nextMessage: string) => {
    setShellState(nextState);
    setShellMessage(nextMessage);
  }, []);

  return (
    <FoundationShell state={shellState} message={shellMessage}>
      <h2>
        {resolvedWorkspace?.code === "m02"
          ? "Sprint-1.2 运行时工作台"
          : resolvedWorkspace?.code === "m03"
            ? "Sprint-1.3 Artifact 与审批"
            : resolvedWorkspace?.code === "m04"
              ? "Sprint-2.1 应用与输出"
              : resolvedWorkspace?.code === "m07"
              ? "Sprint-2.1 技能与能力"
              : resolvedWorkspace?.code === "m08"
                ? "Sprint-2.2 MCP 与宿主控制"
              : resolvedWorkspace?.code === "m09"
                ? "Sprint-3.2 Action 与工作流"
                : resolvedWorkspace?.code === "m10"
                  ? "Sprint-3.1 数据知识与知识库"
                  : "Sprint-1.1 交付工作台"}
      </h2>
      {resolvedWorkspace ? (
        <WorkspacePage
          workspace={resolvedWorkspace}
          onShellStateChange={handleShellStateChange}
        />
      ) : (
        <section aria-labelledby="workspace-list-title">
          <h3>欢迎进入 MetaPlatform</h3>
          <p role="status" aria-live="polite">
            未匹配到模块路径，当前显示入口导航。
          </p>
          <WorkspaceNavigation />
        </section>
      )}
    </FoundationShell>
  );
}
