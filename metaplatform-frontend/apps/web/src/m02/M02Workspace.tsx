import { type ReactElement, useCallback, useEffect, useMemo, useState } from "react";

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

const RUNTIME_COLLECTIONS = [
  "businesssession",
  "workitem",
  "employeerun",
  "subrun",
  "hostsession",
  "executionlease",
  "runcheckpoint",
  "runtimecommand",
  "capabilityavailabilityprojection",
  "inboxoutboxdlqview",
] as const;

const RUNTIME_STATUS_ENTRIES = [
  { label: "Lease", collection: "executionlease" },
  { label: "Checkpoint", collection: "runcheckpoint" },
  { label: "DLQ", collection: "inboxoutboxdlqview" },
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
    if (!subjects) {
      const message = "未配置 M02 联调身份上下文，请设置 VITE_M02_* 环境变量。";
      setWorkspaceState("ERROR", message);
      return;
    }

    const abortController = new AbortController();
    setWorkspaceState("LOADING", "模块控制面探针执行中");
    const headers = createM02Headers(subjects);

    void (async () => {
      try {
        const response = await fetch(apiPath, {
          signal: abortController.signal,
          headers,
        });
        if (abortController.signal.aborted) {
          return;
        }
        if (!response.ok) {
          const result = renderErrorFromResponse(response.status);
          setWorkspaceState(result.state, result.message);
          return;
        }

        const payload = (await response.json()) as { module?: string; scope?: string };
        if (abortController.signal.aborted) {
          return;
        }
        const module = payload.module ?? "m02";
        const scope = payload.scope ?? "runtime";
        const collectionResponse = await fetch(`${apiPath}/businesssession`, {
          signal: abortController.signal,
          headers,
        });
        if (abortController.signal.aborted) {
          return;
        }
        if (!collectionResponse.ok) {
          const result = renderErrorFromResponse(collectionResponse.status);
          setWorkspaceState(result.state, result.message);
          return;
        }

        const collectionPayload = (await collectionResponse.json()) as { count?: number };
        if (abortController.signal.aborted) {
          return;
        }
        setCollectionSize(typeof collectionPayload.count === "number" ? collectionPayload.count : 0);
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
        setWorkspaceState("ERROR", "服务不可用（网络异常）：请检查网络。");
      }
    })();

    return () => abortController.abort();
  }, [apiPath, subjects, setWorkspaceState]);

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
      <p>支持集合：{RUNTIME_COLLECTIONS.join("、")}</p>
      <p aria-label="集合规模">集合对象数：{collectionSize}</p>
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
