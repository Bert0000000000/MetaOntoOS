import { cleanup, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { App } from "./app";

describe("App routing", () => {
  it("renders module links on the root route", () => {
    window.history.replaceState({}, "", "/");
    render(<App />);
    expect(screen.getByText("Sprint-1.1 交付工作台")).toBeTruthy();
    expect(screen.getByText("M01 身份与用户画像")).toBeTruthy();
    expect(screen.getByText("M12 组织与授权")).toBeTruthy();
    expect(screen.getByText("M13 租户与配置")).toBeTruthy();
    cleanup();
  });

  it("renders M12 workspace page on /m12", () => {
    window.history.replaceState({}, "", "/m12");
    render(<App />);
    expect(screen.getByText("M12 组织与授权")).toBeTruthy();
    expect(screen.getByText("API: /api/v1/m12")).toBeTruthy();
    cleanup();
  });
});
