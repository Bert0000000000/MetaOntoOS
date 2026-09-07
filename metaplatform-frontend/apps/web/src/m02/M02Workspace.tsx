import { type ReactElement, useEffect, useMemo, useState } from "react";

import {
  M02ApiError,
  M02RuntimeClient,
  type RuntimeAvailability,
} from "./m02-runtime-client";
import {
  createM02Headers,
  renderErrorFromResponse,
  resolveM02HostSessionId,
  resolveM02Subjects,
} from "./m02-status";
import type { RenderingState } from "../foundation/rendering-state";

type M02WorkspaceProps = {
  apiPath: string;
  workspaceName: string;
  onWorkspaceStateChange: (state: RenderingState, message: string) => void;
};

export function M02Workspace({
  apiPath,
  workspaceName,
  onWorkspaceStateChange,
}: M02WorkspaceProps): ReactElement {
  const [state, setState] = useState<RenderingState>("EMPTY");
  const [statusText, setStatusText] = useState("准备中");
  const [availability, setAvailability] = useState<RuntimeAvailability[]>([]);
  const subjects = useMemo(() => resolveM02Subjects(), []);
  const hostSessionId = useMemo(() => resolveM02HostSessionId(), []);
  const client = useMemo(
    () => (subjects ? new M02RuntimeClient(apiPath, createM02Headers(subjects)) : null),
    [apiPath, subjects],
  );

  useEffect(() => {
    if (!subjects) {
      const message = "未配置 M02 联调身份上下文，请设置 VITE_M02_* 环境变量。";
      setState("ERROR");
      setStatusText(message);
      onWorkspaceStateChange("ERROR", message);
      return;
    }
    if (!hostSessionId || !client) {
      const message =
        "未配置 M02 Runtime 宿主会话引用，请设置 VITE_M02_HOST_SESSION_ID。";
      setState("ERROR");
      setStatusText(message);
      onWorkspaceStateChange("ERROR", message);
      return;
    }

    const abortController = new AbortController();
    setState("LOADING");
    setStatusText("Runtime 宿主投影读取中");
    onWorkspaceStateChange("LOADING", "Runtime 宿主投影读取中");
    void client
      .getProjection(hostSessionId, abortController.signal)
      .then((projection) => {
        if (abortController.signal.aborted) return;
        const nextAvailability = projection.availability;
        setAvailability(nextAvailability);
        const message = `模块联通成功：M02 Runtime（${hostSessionId}）`;
        setState("EMPTY");
        setStatusText(message);
        onWorkspaceStateChange("EMPTY", message);
      })
      .catch((error: unknown) => {
        if (
          abortController.signal.aborted ||
          (error instanceof DOMException && error.name === "AbortError")
        ) {
          return;
        }
        const result =
          error instanceof M02ApiError
            ? renderErrorFromResponse(error.status)
            : { state: "ERROR" as const, message: "服务不可用（网络异常）：请检查网络。" };
        setState(result.state);
        setStatusText(result.message);
        onWorkspaceStateChange(result.state, result.message);
      });

    return () => abortController.abort();
  }, [client, hostSessionId, onWorkspaceStateChange, subjects]);

  const renderingLabel =
    state === "LOADING"
      ? "初始化中"
      : state === "ERROR"
        ? "系统异常"
        : state === "DEGRADED"
          ? "降级运行"
          : "暂无任务";

  return (
    <div>
      <h3>{workspaceName}</h3>
      <p>API: {apiPath}/projections/{hostSessionId ?? "未配置"}</p>
      <p role="status" aria-label={`API 探针：${statusText}`}>
        {statusText}
      </p>
      <p>渲染态：{renderingLabel}</p>
      {hostSessionId ? <p aria-label="宿主会话引用">宿主会话：{hostSessionId}</p> : null}
      {availability.length > 0 ? (
        <section aria-label="能力可用性与恢复">
          <h4>能力可用性与恢复</h4>
          <ul>
            {availability.map((entry) => (
              <li key={entry.capability_id}>
                {entry.capability_id}：{entry.status}；{entry.message}；下一步：{entry.next_step}
                {entry.recovery_notification_ref
                  ? `；恢复通知：${entry.recovery_notification_ref}`
                  : ""}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
