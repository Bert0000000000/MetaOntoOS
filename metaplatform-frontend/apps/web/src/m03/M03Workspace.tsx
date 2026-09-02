import { type ReactElement, useCallback, useEffect, useState } from "react";

import type { RenderingState } from "../foundation/rendering-state";

type M03WorkspaceDisplay = {
  state: RenderingState;
  statusText: string;
  module: string | null;
  scope: string | null;
  createdCount: number;
};

type M03WorkspaceProps = {
  apiPath: string;
  workspaceName: string;
  onWorkspaceStateChange: (state: RenderingState, message: string) => void;
};

const ARTIFACT_COLLECTIONS = [
  "artifacttypeschema",
  "artifactenvelope",
  "evidencebundle",
  "reportartifact",
];
const SELECTED_COLLECTION = "artifacttypeschema";

const headers = {
  "X-Tenant-Id": "demo-tenant",
  "X-Human-Subject": "demo-human",
  "X-Employee-Subject": "demo-employee",
};

function renderErrorMessage(status: number): string {
  if (status === 401) {
    return "未授权（401）：请检查 human 与 employee 身份上下文。";
  }
  if (status === 500) {
    return "服务异常（500）：请稍后重试。";
  }
  return `服务返回异常码：${status}。请检查策略、租户与权限范围。`;
}

export function M03Workspace({
  apiPath,
  workspaceName,
  onWorkspaceStateChange,
}: M03WorkspaceProps): ReactElement {
  const [display, setDisplay] = useState<M03WorkspaceDisplay>({
    state: "LOADING",
    statusText: "模块控制面探针执行中",
    module: null,
    scope: null,
    createdCount: 0,
  });
  const [activeCollection] = useState(SELECTED_COLLECTION);
  const [createdObjectId, setCreatedObjectId] = useState<string | null>(null);
  const [collectionSize, setCollectionSize] = useState(0);
  const [renderingLabel, setRenderingLabel] = useState("初始化中");

  const updateWorkspaceState = useCallback(
    (nextState: RenderingState, statusText: string) => {
      const nextLabel =
        nextState === "LOADING"
          ? "初始化中"
          : nextState === "ERROR"
            ? "系统异常"
            : nextState === "DEGRADED"
              ? "降级运行"
              : "暂无任务";
      setRenderingLabel(nextLabel);
      setDisplay((previous) => ({
        ...previous,
        state: nextState,
        statusText,
      }));
      onWorkspaceStateChange(nextState, statusText);
    },
    [onWorkspaceStateChange],
  );

  const syncCollection = useCallback(async () => {
    const listResponse = await fetch(`${apiPath}/${activeCollection}`, { headers });
    if (!listResponse.ok) {
      updateWorkspaceState("DEGRADED", renderErrorMessage(listResponse.status));
      return;
    }
    const payload = (await listResponse.json()) as { count?: number };
    const count = typeof payload.count === "number" ? payload.count : 0;
    setCollectionSize(count);
  }, [activeCollection, apiPath, updateWorkspaceState]);

  const syncRoot = useCallback(async () => {
    const response = await fetch(apiPath, { headers });
    if (!response.ok) {
      if (response.status === 401) {
        updateWorkspaceState("ERROR", "未授权（401）：请检查 human 与 employee 身份上下文。");
        return;
      }
      if (response.status === 500) {
        updateWorkspaceState("DEGRADED", "服务异常（500）：请稍后重试。");
        return;
      }
      updateWorkspaceState("DEGRADED", renderErrorMessage(response.status));
      return;
    }
    const payload = (await response.json()) as { module?: string; scope?: string };
    const nextModule = payload.module ?? "m03";
    const nextScope = payload.scope ?? "governance";
    updateWorkspaceState("EMPTY", `模块联通成功：${nextModule}（${nextScope}）`);
    setDisplay((previous) => ({
      ...previous,
      module: nextModule,
      scope: nextScope,
      state: "EMPTY",
      statusText: `模块联通成功：${nextModule}（${nextScope}）`,
    }));
    await syncCollection();
  }, [apiPath, syncCollection, updateWorkspaceState]);

  useEffect(() => {
    updateWorkspaceState("LOADING", "模块控制面探针执行中");
    void syncRoot();
  }, [syncRoot, updateWorkspaceState]);

  const createItem = useCallback(async () => {
    const response = await fetch(`${apiPath}/${activeCollection}`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        tenant: "demo-tenant",
        status: "created",
        name: `${activeCollection}-template`,
      }),
    });
    if (!response.ok) {
      updateWorkspaceState("DEGRADED", renderErrorMessage(response.status));
      return;
    }
    const payload = (await response.json()) as { id?: string };
    setCreatedObjectId(payload.id ?? null);
    await syncCollection();
    updateWorkspaceState("EMPTY", "已提交一条 Artifact Schema 入库。");
    setDisplay((previous) => ({ ...previous, createdCount: previous.createdCount + 1 }));
  }, [activeCollection, apiPath, syncCollection, updateWorkspaceState]);

  const markActive = useCallback(async () => {
    if (!createdObjectId) {
      updateWorkspaceState("DEGRADED", "尚未有可更新对象，请先创建再变更。");
      return;
    }
    const response = await fetch(`${apiPath}/${activeCollection}/${createdObjectId}`, {
      method: "PUT",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ status: "active" }),
    });
    if (!response.ok) {
      updateWorkspaceState("DEGRADED", renderErrorMessage(response.status));
      return;
    }
    await syncCollection();
    updateWorkspaceState("EMPTY", "已将对象状态变为 active。");
  }, [activeCollection, apiPath, createdObjectId, syncCollection, updateWorkspaceState]);

  const retireItem = useCallback(async () => {
    if (!createdObjectId) {
      updateWorkspaceState("DEGRADED", "尚未有可退役对象，请先创建再退役。");
      return;
    }
    const response = await fetch(`${apiPath}/${activeCollection}/${createdObjectId}`, { method: "DELETE" });
    if (!response.ok) {
      updateWorkspaceState("DEGRADED", renderErrorMessage(response.status));
      return;
    }
    setCreatedObjectId(null);
    await syncCollection();
    updateWorkspaceState("EMPTY", "已退役最近对象。");
  }, [activeCollection, apiPath, createdObjectId, syncCollection, updateWorkspaceState]);

  return (
    <div>
      <h3>{workspaceName}</h3>
      <p>API: {apiPath}</p>
      <p>集合: {activeCollection}</p>
      <p>支持集合：{ARTIFACT_COLLECTIONS.join("、")}</p>
      <p role="status" aria-label={`API 探针：${display.statusText}`}>
        {display.state === "EMPTY" && display.module && display.scope
          ? `已联调: ${display.module} (${display.scope})`
          : display.statusText}
      </p>
      <p>渲染态：{renderingLabel}</p>
      <p aria-label="集合规模">集合对象数：{collectionSize}</p>
      {display.module ? (
        <>
          <p>模块：{display.module}</p>
          <p>作用域：{display.scope}</p>
        </>
      ) : null}
      <p aria-label="已提交计数">已提交计数：{display.createdCount}</p>
      <button type="button" onClick={createItem}>
        创建 {activeCollection}
      </button>
      <button type="button" onClick={markActive}>
        变更状态为 active
      </button>
      <button type="button" onClick={retireItem}>
        退役当前对象
      </button>
      <button type="button" onClick={syncRoot}>
        刷新联通与集合
      </button>
    </div>
  );
}
