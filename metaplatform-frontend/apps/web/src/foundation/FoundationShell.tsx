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
  const shellMessage = message ?? "等待上层任务入口";

  return (
    <main
      id="metaplatform-main"
      role="main"
      aria-live="polite"
      aria-atomic="true"
      aria-labelledby="metaplatform-title"
      style={{ fontFamily: "Arial, sans-serif", padding: "2rem", color: "#111", background: "#fff" }}
      tabIndex={-1}
    >
      <h1 id="metaplatform-title">MetaPlatform Foundation Shell</h1>
      <h2>{stateLabel[state]}</h2>
      <p role="status" aria-live="polite" aria-label={`当前渲染状态：${stateLabel[state]}`}>
        {shellMessage}
      </p>
      <section aria-label="页面主内容" id="metaplatform-body">
        {children}
      </section>
    </main>
  );
}

export type { FoundationShellProps };
