import { type ReactElement, useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { RenderingState } from "../foundation/rendering-state";

export type WorkspaceSubjectContext = {
  tenantId: string;
  humanSubject: string;
  employeeSubject: string;
};

type LifecycleWorkspaceProps = {
  apiPath: string;
  workspaceName: string;
  moduleCode: string;
  defaultScope: string;
  primaryCollection: string;
  supportedCollections: readonly string[];
  entityLabel: string;
  subjects: WorkspaceSubjectContext | null;
  missingContextMessage: string;
  onWorkspaceStateChange: (state: RenderingState, message: string) => void;
};

type WorkspaceDisplay = {
  state: RenderingState;
  statusText: string;
  module: string | null;
  scope: string | null;
};

function createSubjectHeaders(subjects: WorkspaceSubjectContext): Record<string, string> {
  return {
    "X-Tenant-Id": subjects.tenantId,
    "X-Human-Subject": subjects.humanSubject,
    "X-Employee-Subject": subjects.employeeSubject,
  };
}

function createMutationHeaders(subjectHeaders: Record<string, string>): Record<string, string> {
  return {
    ...subjectHeaders,
    "Content-Type": "application/json",
    "Idempotency-Key": globalThis.crypto.randomUUID(),
  };
}

function renderError(status: number): { state: "ERROR" | "DEGRADED"; message: string } {
  if (status === 401) {
    return { state: "ERROR", message: "未授权（401）：请检查 human 与 employee 身份上下文。" };
  }
  if (status === 403) {
    return { state: "ERROR", message: "无权访问该资源或资源不可用。" };
  }
  if (status === 404) {
    return { state: "ERROR", message: "模块接口尚未发布或当前资源不可用。" };
  }
  if (status === 409 || status === 410 || status >= 500) {
    return { state: "DEGRADED", message: `${status}：服务暂时受阻，请稍后重试。` };
  }
  return {
    state: "DEGRADED",
    message: `服务返回异常码：${status}。请检查策略、租户与权限范围。`,
  };
}

export function LifecycleWorkspace({
  apiPath,
  workspaceName,
  moduleCode,
  defaultScope,
  primaryCollection,
  supportedCollections,
  entityLabel,
  subjects,
  missingContextMessage,
  onWorkspaceStateChange,
}: LifecycleWorkspaceProps): ReactElement {
  const [display, setDisplay] = useState<WorkspaceDisplay>({
    state: "LOADING",
    statusText: "模块控制面探针执行中",
    module: null,
    scope: null,
  });
  const [collectionSize, setCollectionSize] = useState(0);
  const syncSequence = useRef(0);
  const subjectHeaders = useMemo(() => (subjects ? createSubjectHeaders(subjects) : null), [subjects]);

  const updateWorkspaceState = useCallback(
    (state: RenderingState, statusText: string) => {
      setDisplay((previous) => ({ ...previous, state, statusText }));
      onWorkspaceStateChange(state, statusText);
    },
    [onWorkspaceStateChange],
  );

  const syncCollection = useCallback(async (sequence: number): Promise<boolean> => {
    if (!subjectHeaders) {
      return false;
    }
    const response = await fetch(`${apiPath}/${primaryCollection}`, { headers: subjectHeaders });
    if (sequence !== syncSequence.current) {
      return false;
    }
    if (!response.ok) {
      const error = renderError(response.status);
      updateWorkspaceState(error.state, error.message);
      return false;
    }
    const payload = (await response.json()) as { count?: number };
    if (sequence !== syncSequence.current) {
      return false;
    }
    setCollectionSize(typeof payload.count === "number" ? payload.count : 0);
    return true;
  }, [apiPath, primaryCollection, subjectHeaders, updateWorkspaceState]);

  const syncRoot = useCallback(async () => {
    if (!subjectHeaders) {
      updateWorkspaceState("ERROR", missingContextMessage);
      return;
    }
    const sequence = ++syncSequence.current;
    try {
      const response = await fetch(apiPath, { headers: subjectHeaders });
      if (sequence !== syncSequence.current) {
        return;
      }
      if (!response.ok) {
        const error = renderError(response.status);
        updateWorkspaceState(error.state, error.message);
        return;
      }
      const payload = (await response.json()) as { module?: string; scope?: string };
      if (sequence !== syncSequence.current) {
        return;
      }
      const module = payload.module ?? moduleCode.toLowerCase();
      const scope = payload.scope ?? defaultScope;
      const statusText = `模块联通成功：${module}（${scope}）`;
      setDisplay({ state: "EMPTY", statusText, module, scope });
      onWorkspaceStateChange("EMPTY", statusText);
      await syncCollection(sequence);
    } catch {
      if (sequence === syncSequence.current) {
        updateWorkspaceState("ERROR", "服务不可用（网络异常）：请检查网络。");
      }
    }
  }, [
    apiPath,
    defaultScope,
    missingContextMessage,
    moduleCode,
    onWorkspaceStateChange,
    subjectHeaders,
    syncCollection,
    updateWorkspaceState,
  ]);

  useEffect(() => {
    void syncRoot();
    return () => {
      syncSequence.current += 1;
    };
  }, [syncRoot]);

  const createItem = useCallback(async () => {
    if (!subjects || !subjectHeaders) {
      updateWorkspaceState("ERROR", missingContextMessage);
      return;
    }
    const sequence = ++syncSequence.current;
    try {
      const response = await fetch(`${apiPath}/${primaryCollection}`, {
        method: "POST",
        headers: createMutationHeaders(subjectHeaders),
        body: JSON.stringify({
          tenant: subjects.tenantId,
          status: "created",
          name: `${primaryCollection}-template`,
        }),
      });
      if (sequence !== syncSequence.current) {
        return;
      }
      if (!response.ok) {
        const error = renderError(response.status);
        updateWorkspaceState(error.state, error.message);
        return;
      }
      await response.json();
      const collectionSynced = await syncCollection(sequence);
      if (!collectionSynced) {
        return;
      }
      updateWorkspaceState("EMPTY", `已创建${entityLabel}。`);
    } catch {
      if (sequence === syncSequence.current) {
        updateWorkspaceState("ERROR", "服务不可用（网络异常）：请检查网络。");
      }
    }
  }, [
    apiPath,
    entityLabel,
    missingContextMessage,
    primaryCollection,
    subjectHeaders,
    subjects,
    syncCollection,
    updateWorkspaceState,
  ]);

  const renderingLabel =
    display.state === "LOADING"
      ? "初始化中"
      : display.state === "ERROR"
        ? "系统异常"
        : display.state === "DEGRADED"
          ? "降级运行"
          : "暂无任务";

  return (
    <div>
      <h3>{workspaceName}</h3>
      <p>API: {apiPath}</p>
      <p>集合: {primaryCollection}</p>
      <p>支持集合：{supportedCollections.join("、")}</p>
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
      <button type="button" onClick={createItem} disabled={!subjects}>
        创建{entityLabel}
      </button>
      <button type="button" onClick={syncRoot} disabled={!subjects}>
        刷新联通与集合
      </button>
    </div>
  );
}
