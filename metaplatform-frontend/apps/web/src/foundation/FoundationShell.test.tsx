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
});
