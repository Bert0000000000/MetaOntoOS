import { cleanup, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { FoundationShell } from "./FoundationShell";
import type { RenderingState } from "./rendering-state";

describe("FoundationShell", () => {
  // @ts-expect-error RenderingState must reject unsupported literals.
  // eslint-disable-next-line @typescript-eslint/no-unused-expressions
  const badState: RenderingState = "BROKEN";

  it("renders all supported rendering states", () => {
    const states: RenderingState[] = ["EMPTY", "LOADING", "ERROR", "DEGRADED"];
    for (const state of states) {
      const container = render(<FoundationShell state={state} message="for test" />);
      expect(container.container.querySelector("h1")?.textContent).toBe("MetaPlatform Foundation Shell");
      expect(container.container.querySelector("a")).toBeNull();
      cleanup();
    }
  });

  it("renders with no route-related anchors", () => {
    render(<FoundationShell state="EMPTY" />);
    expect(document.querySelectorAll("a")).toHaveLength(0);
  });

  it("exposes the shell as the labelled main landmark", () => {
    render(<FoundationShell state="DEGRADED" message="可观察降级中" />);
    const main = screen.getByRole("main");
    expect(main.getAttribute("aria-labelledby")).toBe("metaplatform-title");
    expect(main.getAttribute("aria-live")).toBe("polite");
    expect(screen.getByText("可观察降级中")).toBeTruthy();
  });
});
