import type { RenderingState } from "./rendering-state";
import type { ReactElement, ReactNode } from "react";

type FoundationShellProps = {
  state: RenderingState;
  message?: string;
  children?: ReactNode;
};

const stateLabel: Record<RenderingState, string> = {
  EMPTY: "暂无任务",
  LOADING: "初始化中",
  ERROR: "系统异常",
  DEGRADED: "降级运行",
};

export function FoundationShell({ state, message, children }: FoundationShellProps): ReactElement {
  return (
    <main style={{ fontFamily: "Arial, sans-serif", padding: "2rem" }}>
      <h1>MetaPlatform Foundation Shell</h1>
      <h2>{stateLabel[state]}</h2>
      <p>{message ?? "等待上层任务入口"}</p>
      {children}
    </main>
  );
}

export type { FoundationShellProps };
