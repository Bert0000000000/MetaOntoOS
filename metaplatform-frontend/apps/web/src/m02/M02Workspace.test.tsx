import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { M02Workspace } from "./M02Workspace";

const windowContext = globalThis as typeof globalThis & {
  __M02_SUBJECT_CONTEXT__?: {
    tenantId?: string;
    humanSubject?: string;
    employeeSubject?: string;
    hostSessionId?: string;
  };
};

const subjectContext = {
  tenantId: "tenant-1",
  humanSubject: "human-1",
  employeeSubject: "employee-1",
  hostSessionId: "host-session-1",
};

const projection = {
  user_context: { tenant_id: "tenant-1", human_id: "human-1" },
  employee_projection: { tenant_id: "tenant-1", employee_id: "employee-1" },
  capability_catalog: { tenant_id: "tenant-1", catalog_id: "catalog-1" },
  availability: [],
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete windowContext.__M02_SUBJECT_CONTEXT__;
});

describe("M02Workspace authoritative Runtime projection", () => {
  it("loads the host projection through Runtime and keeps dual-subject headers", async () => {
    windowContext.__M02_SUBJECT_CONTEXT__ = subjectContext;
    const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => projection,
    } as Response);
    const onWorkspaceStateChange = vi.fn();

    render(
      <M02Workspace
        apiPath="/api/v1/runtime"
        workspaceName="M02 运行时状态"
        onWorkspaceStateChange={onWorkspaceStateChange}
      />,
    );

    expect(
      await screen.findByRole("status", {
        name: "API 探针：模块联通成功：M02 Runtime（host-session-1）",
      }),
    ).toBeTruthy();
    expect(fetcher).toHaveBeenCalledWith("/api/v1/runtime/projections/host-session-1", {
      headers: {
        "X-Tenant-Id": "tenant-1",
        "X-Human-Subject": "human-1",
        "X-Employee-Subject": "employee-1",
      },
      signal: expect.any(AbortSignal),
    });
    expect(onWorkspaceStateChange).toHaveBeenCalledWith(
      "EMPTY",
      expect.stringContaining("模块联通成功"),
    );
  });

  it("fails closed without a host session reference and never probes the API", async () => {
    windowContext.__M02_SUBJECT_CONTEXT__ = {
      tenantId: "tenant-1",
      humanSubject: "human-1",
      employeeSubject: "employee-1",
    };
    const fetcher = vi.spyOn(globalThis, "fetch");

    render(
      <M02Workspace
        apiPath="/api/v1/runtime"
        workspaceName="M02 运行时状态"
        onWorkspaceStateChange={vi.fn()}
      />,
    );

    expect(
      await screen.findByText("未配置 M02 Runtime 宿主会话引用，请设置 VITE_M02_HOST_SESSION_ID。"),
    ).toBeTruthy();
    expect(fetcher).not.toHaveBeenCalled();
  });
});
