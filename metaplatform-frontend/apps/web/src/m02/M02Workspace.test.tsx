import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { M02Workspace } from "./M02Workspace";

const windowContext = globalThis as typeof globalThis & {
  __M02_SUBJECT_CONTEXT__?: {
    tenantId?: string;
    humanSubject?: string;
    employeeSubject?: string;
  };
};

const subjectContext = {
  tenantId: "tenant-1",
  humanSubject: "human-1",
  employeeSubject: "employee-1",
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete windowContext.__M02_SUBJECT_CONTEXT__;
});

describe("M02Workspace collection navigation", () => {
  it("loads a selected collection through the typed client and keeps its authorization error visible", async () => {
    windowContext.__M02_SUBJECT_CONTEXT__ = subjectContext;
    const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/v1/m02") {
        return {
          ok: true,
          status: 200,
          json: async () => ({ module: "m02", scope: "runtime" }),
        } as Response;
      }
      if (url.endsWith("/businesssession")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ module: "m02", collection: "businesssession", items: [], count: 0 }),
        } as Response;
      }
      expect(url).toBe("/api/v1/m02/workitem");
      expect(init?.headers).toEqual({
        "X-Tenant-Id": "tenant-1",
        "X-Human-Subject": "human-1",
        "X-Employee-Subject": "employee-1",
      });
      return {
        ok: false,
        status: 403,
        json: async () => ({ error_code: "POLICY_DENIED" }),
      } as Response;
    });
    const onWorkspaceStateChange = vi.fn();

    render(
      <M02Workspace
        apiPath="/api/v1/m02"
        workspaceName="M02 运行时状态"
        onWorkspaceStateChange={onWorkspaceStateChange}
      />,
    );

    expect(await screen.findByText("已联调: m02 (runtime)")).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "任务（workitem）" }));

    expect(
      await screen.findByRole("status", { name: "集合状态：无权访问该资源或资源不可用。" }),
    ).toBeTruthy();
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(onWorkspaceStateChange).toHaveBeenCalledWith(
      "ERROR",
      "无权访问该资源或资源不可用。",
    );
  });
});
