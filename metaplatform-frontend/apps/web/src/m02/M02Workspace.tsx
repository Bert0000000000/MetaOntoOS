import { type ReactElement, useCallback, useEffect, useMemo, useState } from "react";

import { M02ApiError, M02RuntimeClient, M02_RUNTIME_COLLECTIONS } from "./m02-runtime-client";
import { createM02Headers, resolveM02Subjects, renderErrorFromResponse } from "./m02-status";
import type { RenderingState } from "../foundation/rendering-state";

type M02WorkspaceDisplay = {
  state: RenderingState;
  statusText: string;
  module: string | null;
  scope: string | null;
};

type M02WorkspaceProps = {
  apiPath: string;
  workspaceName: string;
  onWorkspaceStateChange: (state: RenderingState, message: string) => void;
};

const RUNTIME_STATUS_ENTRIES = [
  { label: "Lease", collection: "executionlease" },
  { label: "Checkpoint", collection: "runcheckpoint" },
  { label: "DLQ", collection: "inboxoutboxdlqview" },
] as const;

const RUNTIME_WORKBENCH_ENTRIES = [
  { label: "任务", collection: "workitem" },
  { label: "员工运行", collection: "employeerun" },
  { label: "会话", collection: "businesssession" },
] as const;

export function M02Workspace({
  apiPath,
  workspaceName,
  onWorkspaceStateChange,
}: M02WorkspaceProps): ReactElement {
  const [display, setDisplay] = useState<M02WorkspaceDisplay>({
    state: "EMPTY",
    statusText: "准备中",
    module: null,
    scope: null,
  });
  const [collectionSize, setCollectionSize] = useState(0);

  const subjects = useMemo(() => resolveM02Subjects(), []);
  const client = useMemo(
    () => (subjects ? new M02RuntimeClient(apiPath, createM02Headers(subjects)) : null),
    [apiPath, subjects],
  );

  const setWorkspaceState = useCallback(
    (state: RenderingState, statusText: string) => {
      setDisplay((prev) => ({
        ...prev,
        state,
        statusText,
      }));
      onWorkspaceStateChange(state, statusText);
    },
    [onWorkspaceStateChange],
  );

  useEffect(() => {
    if (!client) {
      const message = "未配置 M02 联调身份上下文，请设置 VITE_M02_* 环境变量。";
      setWorkspaceState("ERROR", message);
      return;
    }

    const abortController = new AbortController();
    setWorkspaceState("LOADING", "模块控制面探针执行中");
    void (async () => {
      try {
        const payload = await client.getProjection(abortController.signal);
        if (abortController.signal.aborted) {
          return;
        }
        const module = payload.module ?? "m02";
        const scope = payload.scope ?? "runtime";
        const collectionPayload = await client.listCollection("businesssession", abortController.signal);
        if (abortController.signal.aborted) {
          return;
        }
        setCollectionSize(collectionPayload.count);
        setDisplay({
          state: "EMPTY",
          statusText: `模块联通成功：${module}（${scope}）`,
          module,
          scope,
        });
        setWorkspaceState("EMPTY", `模块联通成功：${module}（${scope}）`);
      } catch (error) {
        if (
          abortController.signal.aborted ||
          (error instanceof DOMException && error.name === "AbortError")
        ) {
          return;
        }
        if (error instanceof M02ApiError) {
          const result = renderErrorFromResponse(error.status);
          setWorkspaceState(result.state, result.message);
          return;
        }
        setWorkspaceState("ERROR", "服务不可用（网络异常）：请检查网络。");
      }
    })();

    return () => abortController.abort();
  }, [client, setWorkspaceState]);

  const renderingLabel =
    display.state === "LOADING"
      ? "初始化中"
      : display.state === "ERROR"
        ? "系统异常"
        : display.state === "DEGRADED"
          ? "降级运行"
          : "暂无任务";

  const statusText = display.statusText || "准备中";

  return (
    <div>
      <h3>{workspaceName}</h3>
      <p>API: {apiPath}</p>
      <p role="status" aria-label={`API 探针：${statusText}`}>
        {display.state === "EMPTY" && display.module && display.scope
          ? `已联调: ${display.module} (${display.scope})`
          : statusText}
      </p>
      <p>渲染态：{renderingLabel}</p>
      {display.module ? <p aria-label="模块属性">模块：{display.module}</p> : null}
      {display.scope ? <p aria-label="作用域属性">作用域：{display.scope}</p> : null}
      <p>集合: businesssession</p>
      <p>支持集合：{M02_RUNTIME_COLLECTIONS.join("、")}</p>
      <p aria-label="集合规模">集合对象数：{collectionSize}</p>
      <nav aria-label="任务与员工状态入口">
        <h4>任务与员工状态入口</h4>
        <ul>
          {RUNTIME_WORKBENCH_ENTRIES.map((entry) => (
            <li key={entry.collection}>
              <a href={`${apiPath}/${entry.collection}`}>
                {entry.label}（{entry.collection}）
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <nav aria-label="运行态状态入口">
        <h4>运行态状态入口</h4>
        <ul>
          {RUNTIME_STATUS_ENTRIES.map((entry) => (
            <li key={entry.collection}>
              <a href={`${apiPath}/${entry.collection}`}>
                {entry.label}（{entry.collection}）
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
