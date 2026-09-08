import { type ReactElement, useCallback, useEffect, useMemo, useRef, useState } from "react";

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

type M03SubjectContext = {
  tenantId: string;
  humanSubject: string;
  employeeSubject: string;
};

type M03RuntimeWindow = Window & {
  __M03_SUBJECT_CONTEXT__?: {
    tenantId?: string;
    humanSubject?: string;
    employeeSubject?: string;
  };
};

const ARTIFACT_COLLECTIONS = [
  "artifacttypeschema",
  "artifactenvelope",
  "evidencebundle",
  "reportartifact",
  "actionplan",
  "approvalrequest",
  "approvalrecord",
  "decisionrecord",
  "executionreceipt",
  "artifactrepresentation",
  "retentionlegalhold",
];
const SELECTED_COLLECTION = "artifacttypeschema";
const COLLECTION_LABELS: Record<string, string> = {
  artifacttypeschema: "Artifact Schema",
};

function collectionLabel(collection: string): string {
  return COLLECTION_LABELS[collection] ?? collection;
}

function resolveM03Subjects(): M03SubjectContext | null {
  const env = import.meta.env as {
    VITE_M03_TENANT_ID?: string;
    VITE_M03_HUMAN_SUBJECT?: string;
    VITE_M03_EMPLOYEE_SUBJECT?: string;
  };
  const fromEnv = {
    tenantId: (env.VITE_M03_TENANT_ID || "").trim(),
    humanSubject: (env.VITE_M03_HUMAN_SUBJECT || "").trim(),
    employeeSubject: (env.VITE_M03_EMPLOYEE_SUBJECT || "").trim(),
  };
  if (fromEnv.tenantId && fromEnv.humanSubject && fromEnv.employeeSubject) {
    return fromEnv;
  }

  const windowContext = (globalThis as unknown as M03RuntimeWindow).__M03_SUBJECT_CONTEXT__;
  if (windowContext?.tenantId && windowContext.humanSubject && windowContext.employeeSubject) {
    return {
      tenantId: windowContext.tenantId,
      humanSubject: windowContext.humanSubject,
      employeeSubject: windowContext.employeeSubject,
    };
  }
  return null;
}

function createM03Headers(subjects: M03SubjectContext): Record<string, string> {
  return {
    "X-Tenant-Id": subjects.tenantId,
    "X-Human-Subject": subjects.humanSubject,
    "X-Employee-Subject": subjects.employeeSubject,
  };
}

function createMutationHeaders(
  subjects: Record<string, string>,
  includeJsonContentType = false,
): Record<string, string> {
  return {
    ...subjects,
    ...(includeJsonContentType ? { "Content-Type": "application/json" } : {}),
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
  if (status === 500) {
    return { state: "DEGRADED", message: "服务异常（500）：请稍后重试。" };
  }
  return {
    state: "DEGRADED",
    message: `服务返回异常码：${status}。请检查策略、租户与权限范围。`,
  };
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
  const [activeCollection, setActiveCollection] = useState(SELECTED_COLLECTION);
  const [createdObjectId, setCreatedObjectId] = useState<string | null>(null);
  const [collectionSize, setCollectionSize] = useState<number | null>(null);
  const [renderingLabel, setRenderingLabel] = useState("初始化中");
  const activeCollectionRef = useRef(activeCollection);
  const rootSyncSequence = useRef(0);
  const collectionSyncSequence = useRef(0);
  const mutationSequence = useRef(0);
  const subjects = useMemo(() => resolveM03Subjects(), []);
  const requestHeaders = useMemo(() => (subjects ? createM03Headers(subjects) : null), [subjects]);
  const isCurrentMutation = useCallback(
    (generation: number, collectionAtRequest: string, mutationToken: number) =>
      generation === rootSyncSequence.current &&
      collectionAtRequest === activeCollectionRef.current &&
      mutationToken === mutationSequence.current,
    [],
  );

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

  const syncCollection = useCallback(
    async (generation: number, mutationToken?: number): Promise<boolean> => {
      if (!requestHeaders) {
        return false;
      }
      const collectionAtRequest = activeCollection;
      const requestSequence = ++collectionSyncSequence.current;
      const listResponse = await fetch(`${apiPath}/${activeCollection}`, { headers: requestHeaders });
      if (
        generation !== rootSyncSequence.current ||
        requestSequence !== collectionSyncSequence.current ||
        collectionAtRequest !== activeCollectionRef.current ||
        (mutationToken !== undefined && mutationToken !== mutationSequence.current)
      ) {
        return false;
      }
      if (!listResponse.ok) {
        const error = renderError(listResponse.status);
        updateWorkspaceState(error.state, error.message);
        return false;
      }
      const payload = (await listResponse.json()) as { count?: number };
      if (
        generation !== rootSyncSequence.current ||
        requestSequence !== collectionSyncSequence.current ||
        collectionAtRequest !== activeCollectionRef.current ||
        (mutationToken !== undefined && mutationToken !== mutationSequence.current)
      ) {
        return false;
      }
      if (typeof payload.count !== "number" || !Number.isSafeInteger(payload.count) || payload.count < 0) {
        setCollectionSize(null);
        throw new Error("invalid M03 collection count");
      }
      const count = payload.count;
      setCollectionSize(count);
      return true;
    },
    [activeCollection, apiPath, requestHeaders, updateWorkspaceState],
  );

  const syncRoot = useCallback(async () => {
    if (!requestHeaders) {
      updateWorkspaceState(
        "ERROR",
        "未配置 M03 联调身份上下文，请设置 VITE_M03_* 环境变量。",
      );
      return;
    }
    const requestSequence = ++rootSyncSequence.current;
    try {
      const response = await fetch(apiPath, { headers: requestHeaders });
      if (requestSequence !== rootSyncSequence.current) {
        return;
      }
      if (!response.ok) {
        const error = renderError(response.status);
        updateWorkspaceState(error.state, error.message);
        return;
      }
      const payload = (await response.json()) as { module?: string; scope?: string };
      if (requestSequence !== rootSyncSequence.current) {
        return;
      }
      if (
        typeof payload.module !== "string" ||
        payload.module.trim() === "" ||
        typeof payload.scope !== "string" ||
        payload.scope.trim() === ""
      ) {
        setCollectionSize(null);
        throw new Error("invalid M03 root probe response");
      }
      const nextModule = payload.module;
      const nextScope = payload.scope;
      updateWorkspaceState("EMPTY", `模块联通成功：${nextModule}（${nextScope}）`);
      setDisplay((previous) => ({
        ...previous,
        module: nextModule,
        scope: nextScope,
        state: "EMPTY",
        statusText: `模块联通成功：${nextModule}（${nextScope}）`,
      }));
      await syncCollection(requestSequence);
    } catch {
      if (requestSequence === rootSyncSequence.current) {
        updateWorkspaceState("ERROR", "服务不可用（网络异常）：请检查网络。");
      }
    }
  }, [apiPath, requestHeaders, syncCollection, updateWorkspaceState]);

  useEffect(() => {
    updateWorkspaceState("LOADING", "模块控制面探针执行中");
    void syncRoot();
    return () => {
      rootSyncSequence.current += 1;
      collectionSyncSequence.current += 1;
      mutationSequence.current += 1;
    };
  }, [syncRoot, updateWorkspaceState]);

  const createItem = useCallback(async () => {
    if (!subjects || !requestHeaders) {
      updateWorkspaceState("ERROR", "未配置 M03 联调身份上下文，请设置 VITE_M03_* 环境变量。");
      return;
    }
    const generation = rootSyncSequence.current;
    const collectionAtRequest = activeCollection;
    const mutationToken = ++mutationSequence.current;
    try {
      const response = await fetch(`${apiPath}/${collectionAtRequest}`, {
        method: "POST",
        headers: createMutationHeaders(requestHeaders, true),
        body: JSON.stringify({
          tenant: subjects.tenantId,
          status: "created",
          name: `${collectionAtRequest}-template`,
        }),
      });
      if (!isCurrentMutation(generation, collectionAtRequest, mutationToken)) {
        return;
      }
      if (!response.ok) {
        const error = renderError(response.status);
        updateWorkspaceState(error.state, error.message);
        return;
      }
      const payload = (await response.json()) as { id?: string };
      if (!isCurrentMutation(generation, collectionAtRequest, mutationToken)) {
        return;
      }
      if (typeof payload.id !== "string" || payload.id.trim() === "") {
        throw new Error("invalid M03 create response");
      }
      setCreatedObjectId(payload.id ?? null);
      const collectionSynced = await syncCollection(generation, mutationToken);
      if (!isCurrentMutation(generation, collectionAtRequest, mutationToken)) {
        return;
      }
      setDisplay((previous) => ({ ...previous, createdCount: previous.createdCount + 1 }));
      if (!collectionSynced) {
        return;
      }
      updateWorkspaceState("EMPTY", `已提交一条 ${collectionLabel(collectionAtRequest)} 入库。`);
    } catch {
      if (isCurrentMutation(generation, collectionAtRequest, mutationToken)) {
        updateWorkspaceState("ERROR", "服务不可用（网络异常）：请检查网络。");
      }
    }
  }, [
    activeCollection,
    apiPath,
    isCurrentMutation,
    requestHeaders,
    subjects,
    syncCollection,
    updateWorkspaceState,
  ]);

  const markActive = useCallback(async () => {
    if (!requestHeaders || !createdObjectId) {
      updateWorkspaceState("DEGRADED", "尚未有可更新对象，请先创建再变更。");
      return;
    }
    const generation = rootSyncSequence.current;
    const collectionAtRequest = activeCollection;
    const mutationToken = ++mutationSequence.current;
    try {
      const response = await fetch(`${apiPath}/${collectionAtRequest}/${createdObjectId}`, {
        method: "PUT",
        headers: createMutationHeaders(requestHeaders, true),
        body: JSON.stringify({ status: "active" }),
      });
      if (!isCurrentMutation(generation, collectionAtRequest, mutationToken)) {
        return;
      }
      if (!response.ok) {
        const error = renderError(response.status);
        updateWorkspaceState(error.state, error.message);
        return;
      }
      if (!isCurrentMutation(generation, collectionAtRequest, mutationToken)) {
        return;
      }
      if (!(await syncCollection(generation, mutationToken))) {
        return;
      }
      if (!isCurrentMutation(generation, collectionAtRequest, mutationToken)) {
        return;
      }
      updateWorkspaceState("EMPTY", "已将对象状态变为 active。");
    } catch {
      if (isCurrentMutation(generation, collectionAtRequest, mutationToken)) {
        updateWorkspaceState("ERROR", "服务不可用（网络异常）：请检查网络。");
      }
    }
  }, [
    activeCollection,
    apiPath,
    createdObjectId,
    isCurrentMutation,
    requestHeaders,
    syncCollection,
    updateWorkspaceState,
  ]);

  const retireItem = useCallback(async () => {
    if (!requestHeaders || !createdObjectId) {
      updateWorkspaceState("DEGRADED", "尚未有可退役对象，请先创建再退役。");
      return;
    }
    const generation = rootSyncSequence.current;
    const collectionAtRequest = activeCollection;
    const mutationToken = ++mutationSequence.current;
    try {
      const response = await fetch(`${apiPath}/${collectionAtRequest}/${createdObjectId}`, {
        method: "DELETE",
        headers: createMutationHeaders(requestHeaders),
      });
      if (!isCurrentMutation(generation, collectionAtRequest, mutationToken)) {
        return;
      }
      if (!response.ok) {
        const error = renderError(response.status);
        updateWorkspaceState(error.state, error.message);
        return;
      }
      if (!isCurrentMutation(generation, collectionAtRequest, mutationToken)) {
        return;
      }
      setCreatedObjectId(null);
      if (!(await syncCollection(generation, mutationToken))) {
        return;
      }
      if (!isCurrentMutation(generation, collectionAtRequest, mutationToken)) {
        return;
      }
      updateWorkspaceState("EMPTY", "已退役最近对象。");
    } catch {
      if (isCurrentMutation(generation, collectionAtRequest, mutationToken)) {
        updateWorkspaceState("ERROR", "服务不可用（网络异常）：请检查网络。");
      }
    }
  }, [
    activeCollection,
    apiPath,
    createdObjectId,
    isCurrentMutation,
    requestHeaders,
    syncCollection,
    updateWorkspaceState,
  ]);

  return (
    <div>
      <h3>{workspaceName}</h3>
      <p>API: {apiPath}</p>
      <label htmlFor="m03-collection">M03 生命周期对象</label>
      <select
        id="m03-collection"
        value={activeCollection}
        onChange={(event) => {
          activeCollectionRef.current = event.target.value;
          setCreatedObjectId(null);
          setActiveCollection(event.target.value);
        }}
      >
        {ARTIFACT_COLLECTIONS.map((collection) => (
          <option key={collection} value={collection}>
            {collection}
          </option>
        ))}
      </select>
      <p>集合: {activeCollection}</p>
      <p>支持集合：{ARTIFACT_COLLECTIONS.join("、")}</p>
      <p role="status" aria-label={`API 探针：${display.statusText}`}>
        {display.state === "EMPTY" && display.module && display.scope
          ? `已联调: ${display.module} (${display.scope})`
          : display.statusText}
      </p>
      <p>渲染态：{renderingLabel}</p>
      {collectionSize !== null ? <p aria-label="集合规模">集合对象数：{collectionSize}</p> : null}
      {display.module ? (
        <>
          <p>模块：{display.module}</p>
          <p>作用域：{display.scope}</p>
        </>
      ) : null}
      <p aria-label="已提交计数">已提交计数：{display.createdCount}</p>
      <button type="button" onClick={createItem} disabled={!subjects}>
        创建 {activeCollection}
      </button>
      <button type="button" onClick={markActive} disabled={!subjects}>
        变更状态为 active
      </button>
      <button type="button" onClick={retireItem} disabled={!subjects}>
        退役当前对象
      </button>
      <button type="button" onClick={syncRoot} disabled={!subjects}>
        刷新联通与集合
      </button>
    </div>
  );
}
