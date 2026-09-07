import { cleanup, render, screen } from "@testing-library/react";
import { fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";

import { App } from "./app";
import { M02Workspace } from "./m02/M02Workspace";

const mockFetch = vi.spyOn(globalThis, "fetch");
const WINDOW_CONTEXT = globalThis as typeof globalThis & {
  __M01_SUBJECT_CONTEXT__?: {
    tenantId?: string;
    humanSubject?: string;
    employeeSubject?: string;
  };
  __M12_SUBJECT_CONTEXT__?: {
    tenantId?: string;
    humanSubject?: string;
    employeeSubject?: string;
  };
  __M13_SUBJECT_CONTEXT__?: {
    tenantId?: string;
    humanSubject?: string;
    employeeSubject?: string;
  };
  __M02_SUBJECT_CONTEXT__?: {
    tenantId?: string;
    humanSubject?: string;
    employeeSubject?: string;
  };
  __M03_SUBJECT_CONTEXT__?: {
    tenantId?: string;
    humanSubject?: string;
    employeeSubject?: string;
  };
  __M04_SUBJECT_CONTEXT__?: {
    tenantId?: string;
    humanSubject?: string;
    employeeSubject?: string;
  };
  __M07_SUBJECT_CONTEXT__?: {
    tenantId?: string;
    humanSubject?: string;
    employeeSubject?: string;
  };
  __M08_SUBJECT_CONTEXT__?: {
    tenantId?: string;
    humanSubject?: string;
    employeeSubject?: string;
  };
  __M09_SUBJECT_CONTEXT__?: {
    tenantId?: string;
    humanSubject?: string;
    employeeSubject?: string;
  };
  __M10_SUBJECT_CONTEXT__?: {
    tenantId?: string;
    humanSubject?: string;
    employeeSubject?: string;
  };
};

function configureM03Subjects() {
  WINDOW_CONTEXT.__M03_SUBJECT_CONTEXT__ = {
    tenantId: "tenant-1",
    humanSubject: "human-1",
    employeeSubject: "employee-1",
  };
}

function configureLifecycleSubjects(moduleCode: "M01" | "M12" | "M13") {
  WINDOW_CONTEXT[`__${moduleCode}_SUBJECT_CONTEXT__`] = {
    tenantId: "tenant-1",
    humanSubject: "human-1",
    employeeSubject: "employee-1",
  };
}

function configureSprint21Subjects() {
  WINDOW_CONTEXT.__M04_SUBJECT_CONTEXT__ = {
    tenantId: "tenant-1",
    humanSubject: "human-1",
    employeeSubject: "employee-1",
  };
  WINDOW_CONTEXT.__M07_SUBJECT_CONTEXT__ = {
    tenantId: "tenant-1",
    humanSubject: "human-1",
    employeeSubject: "employee-1",
  };
  WINDOW_CONTEXT.__M08_SUBJECT_CONTEXT__ = {
    tenantId: "tenant-1",
    humanSubject: "human-1",
    employeeSubject: "employee-1",
  };
  WINDOW_CONTEXT.__M09_SUBJECT_CONTEXT__ = {
    tenantId: "tenant-1",
    humanSubject: "human-1",
    employeeSubject: "employee-1",
  };
  WINDOW_CONTEXT.__M10_SUBJECT_CONTEXT__ = {
    tenantId: "tenant-1",
    humanSubject: "human-1",
    employeeSubject: "employee-1",
  };
}

function mockFetchJson(status: number, payload: unknown = {}) {
  mockFetch.mockImplementation(async () => {
    await new Promise<void>((resolve) => {
      setTimeout(() => {
        resolve();
      }, 0);
    });
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => payload,
    } as Response;
  });
}

function mockRejectedFetch(error: unknown) {
  mockFetch.mockRejectedValue(error as never);
}

afterEach(() => {
  cleanup();
  mockFetch.mockReset();
  delete WINDOW_CONTEXT.__M01_SUBJECT_CONTEXT__;
  delete WINDOW_CONTEXT.__M12_SUBJECT_CONTEXT__;
  delete WINDOW_CONTEXT.__M13_SUBJECT_CONTEXT__;
  delete WINDOW_CONTEXT.__M02_SUBJECT_CONTEXT__;
  delete WINDOW_CONTEXT.__M03_SUBJECT_CONTEXT__;
  delete WINDOW_CONTEXT.__M04_SUBJECT_CONTEXT__;
  delete WINDOW_CONTEXT.__M07_SUBJECT_CONTEXT__;
  delete WINDOW_CONTEXT.__M08_SUBJECT_CONTEXT__;
  delete WINDOW_CONTEXT.__M09_SUBJECT_CONTEXT__;
  delete WINDOW_CONTEXT.__M10_SUBJECT_CONTEXT__;
});

describe("App routing", () => {
  it("renders readable module links on the root route", () => {
    window.history.replaceState({}, "", "/");
    render(<App />);
    expect(screen.getByRole("heading", { level: 2, name: "系统异常" })).toBeTruthy();
    expect(screen.getByText("Sprint-1.1 交付工作台")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 3, name: "请选择一个模块入口" })).toBeTruthy();
    expect(screen.getByText("未识别的模块入口：/，已回退到入口列表。")).toBeTruthy();
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(10);
    expect(links.map((link) => link.textContent)).toEqual([
      "进入 M01 身份与用户画像",
      "进入 M12 组织与授权",
      "进入 M13 租户与配置",
      "进入 M02 运行时状态",
      "进入 M03 Artifact 与审批",
      "进入 M04 应用与输出",
      "进入 M07 技能与能力",
      "进入 M08 MCP 与宿主控制",
      "进入 M09 Action 与工作流",
      "进入 M10 数据与知识",
    ]);
    expect(links[0].getAttribute("href")).toBe("/m01");
    expect(links[4].getAttribute("href")).toBe("/m03");
    expect(links[5].getAttribute("href")).toBe("/m04");
    expect(links[6].getAttribute("href")).toBe("/m07");
    expect(links[7].getAttribute("href")).toBe("/m08");
    expect(links[8].getAttribute("href")).toBe("/m09");
    expect(links[9].getAttribute("href")).toBe("/m10");
  });

  it("renders the M04 application lifecycle probe and creates an application definition", async () => {
    window.history.replaceState({}, "", "/m04");
    configureSprint21Subjects();
    const script: Array<{ status: number; payload: Record<string, unknown> }> = [
      { status: 200, payload: { module: "m04", scope: "application" } },
      { status: 200, payload: { count: 0, items: [] } },
      { status: 201, payload: { id: "application-001", status: "created" } },
      { status: 200, payload: { count: 1, items: [{ id: "application-001" }] } },
    ];
    let callIndex = 0;
    mockFetch.mockImplementation(async () => {
      const entry = script[callIndex++];
      return {
        ok: entry.status >= 200 && entry.status < 300,
        status: entry.status,
        json: async () => entry.payload,
      } as Response;
    });

    render(<App />);

    expect(screen.getByRole("heading", { level: 3, name: "M04 应用与输出" })).toBeTruthy();
    expect(await screen.findByText("已联调: m04 (application)")).toBeTruthy();
    expect(screen.getByText("集合: applicationdefinition")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "创建应用定义" }));
    });
    expect(await screen.findByText("集合对象数：1")).toBeTruthy();
    expect(mockFetch.mock.calls[2]?.[0]).toBe("/api/v1/m04/applicationdefinition");
    expect(mockFetch.mock.calls[2]?.[1]).toMatchObject({
      method: "POST",
      headers: {
        "X-Tenant-Id": "tenant-1",
        "X-Human-Subject": "human-1",
        "X-Employee-Subject": "employee-1",
        "Idempotency-Key": expect.any(String),
      },
      body: JSON.stringify({
        tenant: "tenant-1",
        status: "created",
        name: "applicationdefinition-template",
      }),
    });
  });

  it("renders the M07 skill lifecycle probe and creates a skill definition", async () => {
    window.history.replaceState({}, "", "/m07/");
    configureSprint21Subjects();
    const script: Array<{ status: number; payload: Record<string, unknown> }> = [
      { status: 200, payload: { module: "m07", scope: "capability" } },
      { status: 200, payload: { count: 0, items: [] } },
      { status: 201, payload: { id: "capability-001", status: "created" } },
      { status: 200, payload: { count: 1, items: [{ id: "capability-001" }] } },
    ];
    let callIndex = 0;
    mockFetch.mockImplementation(async () => {
      const entry = script[callIndex++];
      return {
        ok: entry.status >= 200 && entry.status < 300,
        status: entry.status,
        json: async () => entry.payload,
      } as Response;
    });

    render(<App />);

    expect(screen.getByRole("heading", { level: 3, name: "M07 技能与能力" })).toBeTruthy();
    expect(await screen.findByText("已联调: m07 (capability)")).toBeTruthy();
    expect(screen.getByText("集合: skilldefinition")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "创建技能定义" }));
    });
    expect(await screen.findByText("集合对象数：1")).toBeTruthy();
    expect(mockFetch.mock.calls[2]?.[0]).toBe("/api/v1/m07/skilldefinition");
  });

  it("renders the M08 MCP lifecycle probe and creates a MCP server definition", async () => {
    window.history.replaceState({}, "", "/m08");
    configureSprint21Subjects();
    const script: Array<{ status: number; payload: Record<string, unknown> }> = [
      { status: 200, payload: { module: "m08", scope: "mcp" } },
      { status: 200, payload: { count: 0, items: [] } },
      { status: 201, payload: { id: "mcpserver-001", status: "created" } },
      { status: 200, payload: { count: 1, items: [{ id: "mcpserver-001" }] } },
    ];
    let callIndex = 0;
    mockFetch.mockImplementation(async () => {
      const entry = script[callIndex++];
      return {
        ok: entry.status >= 200 && entry.status < 300,
        status: entry.status,
        json: async () => entry.payload,
      } as Response;
    });

    render(<App />);

    expect(screen.getByRole("heading", { level: 3, name: "M08 MCP 与宿主控制" })).toBeTruthy();
    expect(await screen.findByText("已联调: m08 (mcp)")).toBeTruthy();
    expect(screen.getByText("集合: mcpserverdefinition")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "创建MCP 服务器定义" }));
    });
    expect(await screen.findByText("集合对象数：1")).toBeTruthy();
    expect(mockFetch.mock.calls[2]?.[0]).toBe("/api/v1/m08/mcpserverdefinition");
    expect(mockFetch.mock.calls[2]?.[1]).toMatchObject({
      method: "POST",
      headers: {
        "X-Tenant-Id": "tenant-1",
        "X-Human-Subject": "human-1",
        "X-Employee-Subject": "employee-1",
        "Idempotency-Key": expect.any(String),
      },
      body: JSON.stringify({
        tenant: "tenant-1",
        status: "created",
        name: "mcpserverdefinition-template",
      }),
    });
  });

  it("renders the M09 orchestration workspace and creates an action definition", async () => {
    window.history.replaceState({}, "", "/m09");
    configureSprint21Subjects();
    const script: Array<{ status: number; payload: Record<string, unknown> }> = [
      { status: 200, payload: { module: "m09", scope: "orchestration" } },
      { status: 200, payload: { count: 0, items: [] } },
      { status: 201, payload: { id: "action-001", status: "created" } },
      { status: 200, payload: { count: 1, items: [{ id: "action-001" }] } },
    ];
    let callIndex = 0;
    mockFetch.mockImplementation(async () => {
      const entry = script[callIndex++];
      return {
        ok: entry.status >= 200 && entry.status < 300,
        status: entry.status,
        json: async () => entry.payload,
      } as Response;
    });

    render(<App />);

    expect(screen.getByRole("heading", { level: 3, name: "M09 Action 与工作流" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Sprint-3.2 Action 与工作流" })).toBeTruthy();
    expect(await screen.findByText("已联调: m09 (orchestration)")).toBeTruthy();
    expect(screen.getByText("集合: actiondefinition")).toBeTruthy();
    expect(
      screen.getByText(
        "支持集合：actiondefinition、actionversion、ontologyactionbinding、actionimplementationbinding、actionriskpolicy、prepostcondition、compensationdefinition、intelligentorchestrationdefinitionversion、orchestrationplan、workflowdefinitionversion、workflownodeedge、triggerschedule、workflowexecution、activityledgerinbox",
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/marketplaceentry|pluginconnector/)).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "创建动作定义" }));
    });
    expect(await screen.findByText("集合对象数：1")).toBeTruthy();
    expect(mockFetch.mock.calls[2]?.[0]).toBe("/api/v1/m09/actiondefinition");
    expect(mockFetch.mock.calls[2]?.[1]).toMatchObject({
      method: "POST",
      headers: {
        "X-Tenant-Id": "tenant-1",
        "X-Human-Subject": "human-1",
        "X-Employee-Subject": "employee-1",
        "Idempotency-Key": expect.any(String),
      },
      body: JSON.stringify({
        tenant: "tenant-1",
        status: "created",
        name: "actiondefinition-template",
      }),
    });
  });

  it("renders the M10 data workspace and creates a datasource definition", async () => {
    window.history.replaceState({}, "", "/m10");
    configureSprint21Subjects();
    const script: Array<{ status: number; payload: Record<string, unknown> }> = [
      { status: 200, payload: { module: "m10", scope: "data" } },
      { status: 200, payload: { count: 0, items: [] } },
      { status: 201, payload: { id: "datasource-001", status: "created" } },
      { status: 200, payload: { count: 1, items: [{ id: "datasource-001" }] } },
    ];
    let callIndex = 0;
    mockFetch.mockImplementation(async () => {
      const entry = script[callIndex++];
      return {
        ok: entry.status >= 200 && entry.status < 300,
        status: entry.status,
        json: async () => entry.payload,
      } as Response;
    });

    render(<App />);

    expect(screen.getByRole("heading", { level: 3, name: "M10 数据与知识" })).toBeTruthy();
    expect(await screen.findByText("已联调: m10 (data)")).toBeTruthy();
    expect(screen.getByText("集合: datasourcedefinition")).toBeTruthy();
    expect(screen.getByText("支持集合：datasourcedefinition、dataconnector、dataconnection、dataassetdataset、dataproduct")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "创建数据知识条目" }));
    });
    expect(await screen.findByText("集合对象数：1")).toBeTruthy();
    expect(mockFetch.mock.calls[2]?.[0]).toBe("/api/v1/m10/datasourcedefinition");
    expect(mockFetch.mock.calls[2]?.[1]).toMatchObject({
      method: "POST",
      headers: {
        "X-Tenant-Id": "tenant-1",
        "X-Human-Subject": "human-1",
        "X-Employee-Subject": "employee-1",
        "Idempotency-Key": expect.any(String),
      },
      body: JSON.stringify({
        tenant: "tenant-1",
        status: "created",
        name: "datasourcedefinition-template",
      }),
    });
  });

  it("fails closed before probing M04 when dual-subject context is missing", async () => {
    window.history.replaceState({}, "", "/m04");

    render(<App />);

    expect(
      await screen.findByText("未配置 M04 联调身份上下文，请设置 VITE_M04_* 环境变量。"),
    ).toBeTruthy();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("uses the backend M04 scope when the root projection omits scope", async () => {
    window.history.replaceState({}, "", "/m04");
    configureSprint21Subjects();
    const script: Array<{ status: number; payload: Record<string, unknown> }> = [
      { status: 200, payload: { module: "m04" } },
      { status: 200, payload: { module: "m04", collection: "applicationdefinition", items: [], count: 0 } },
    ];
    let callIndex = 0;
    mockFetch.mockImplementation(async () => {
      const entry = script[callIndex++];
      return {
        ok: entry.status >= 200 && entry.status < 300,
        status: entry.status,
        json: async () => entry.payload,
      } as Response;
    });

    render(<App />);

    expect(await screen.findByText("已联调: m04 (application)")).toBeTruthy();
  });

  it("uses the backend M07 scope when the root projection omits scope", async () => {
    window.history.replaceState({}, "", "/m07");
    configureSprint21Subjects();
    const script: Array<{ status: number; payload: Record<string, unknown> }> = [
      { status: 200, payload: { module: "m07" } },
      { status: 200, payload: { module: "m07", collection: "skilldefinition", items: [], count: 0 } },
    ];
    let callIndex = 0;
    mockFetch.mockImplementation(async () => {
      const entry = script[callIndex++];
      return {
        ok: entry.status >= 200 && entry.status < 300,
        status: entry.status,
        json: async () => entry.payload,
      } as Response;
    });

    render(<App />);

    expect(await screen.findByText("已联调: m07 (capability)")).toBeTruthy();
  });

  it("fails closed before probing M07 when dual-subject context is missing", async () => {
    window.history.replaceState({}, "", "/m07");

    render(<App />);

    expect(
      await screen.findByText("未配置 M07 联调身份上下文，请设置 VITE_M07_* 环境变量。"),
    ).toBeTruthy();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("fails closed before probing M08 when dual-subject context is missing", async () => {
    window.history.replaceState({}, "", "/m08");

    render(<App />);

    expect(
      await screen.findByText("未配置 M08 联调身份上下文，请设置 VITE_M08_* 环境变量。"),
    ).toBeTruthy();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("fails closed before probing M09 when dual-subject context is missing", async () => {
    window.history.replaceState({}, "", "/m09");

    render(<App />);

    expect(
      await screen.findByText("未配置 M09 联调身份上下文，请设置 VITE_M09_* 环境变量。"),
    ).toBeTruthy();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("uses the backend M08 scope when the root projection omits scope", async () => {
    window.history.replaceState({}, "", "/m08");
    configureSprint21Subjects();
    const script: Array<{ status: number; payload: Record<string, unknown> }> = [
      { status: 200, payload: { module: "m08" } },
      { status: 200, payload: { module: "m08", collection: "mcpserverdefinition", items: [], count: 0 } },
    ];
    let callIndex = 0;
    mockFetch.mockImplementation(async () => {
      const entry = script[callIndex++];
      return {
        ok: entry.status >= 200 && entry.status < 300,
        status: entry.status,
        json: async () => entry.payload,
      } as Response;
    });

    render(<App />);

    expect(await screen.findByText("已联调: m08 (mcp)")).toBeTruthy();
  });

  it("renders M01 lifecycle workspace with its collection and create action", async () => {
    window.history.replaceState({}, "", "/m01");
    configureLifecycleSubjects("M01");
    const script: Array<{ status: number; payload: Record<string, unknown> }> = [
      { status: 200, payload: { module: "m01", scope: "identity" } },
      { status: 200, payload: { count: 0, items: [] } },
    ];
    let callIndex = 0;
    mockFetch.mockImplementation(async () => {
      const entry = script[callIndex++];
      return {
        ok: entry.status >= 200 && entry.status < 300,
        status: entry.status,
        json: async () => entry.payload,
      } as Response;
    });

    render(<App />);

    expect(screen.getByRole("heading", { level: 3, name: "M01 身份与用户画像" })).toBeTruthy();
    expect(await screen.findByText("已联调: m01 (identity)")).toBeTruthy();
    expect(screen.getByText("集合: userprofile")).toBeTruthy();
    expect(screen.getByRole("button", { name: "创建用户画像" })).toBeTruthy();
    expect(mockFetch.mock.calls[0]?.[0]).toBe("/api/v1/m01");
    expect(mockFetch.mock.calls[1]?.[0]).toBe("/api/v1/m01/userprofile");
  });

  it("renders M12 lifecycle workspace with its collection and create action", async () => {
    window.history.replaceState({}, "", "/m12");
    configureLifecycleSubjects("M12");
    const script: Array<{ status: number; payload: Record<string, unknown> }> = [
      { status: 200, payload: { module: "m12", scope: "control" } },
      { status: 200, payload: { count: 0, items: [] } },
    ];
    let callIndex = 0;
    mockFetch.mockImplementation(async () => {
      const entry = script[callIndex++];
      return {
        ok: entry.status >= 200 && entry.status < 300,
        status: entry.status,
        json: async () => entry.payload,
      } as Response;
    });

    render(<App />);
    expect(screen.getByRole("heading", { level: 3, name: "M12 组织与授权" })).toBeTruthy();
    expect(await screen.findByText("已联调: m12 (control)")).toBeTruthy();
    expect(screen.getByText("集合: humanuser")).toBeTruthy();
    expect(screen.getByRole("button", { name: "创建用户" })).toBeTruthy();
    expect(mockFetch.mock.calls[0]?.[0]).toBe("/api/v1/m12");
    expect(mockFetch.mock.calls[1]?.[0]).toBe("/api/v1/m12/humanuser");
  });

  it("renders M13 lifecycle workspace with its collection and create action", async () => {
    window.history.replaceState({}, "", "/m13");
    configureLifecycleSubjects("M13");
    const script: Array<{ status: number; payload: Record<string, unknown> }> = [
      { status: 200, payload: { module: "m13", scope: "tenant" } },
      { status: 200, payload: { count: 0, items: [] } },
    ];
    let callIndex = 0;
    mockFetch.mockImplementation(async () => {
      const entry = script[callIndex++];
      return {
        ok: entry.status >= 200 && entry.status < 300,
        status: entry.status,
        json: async () => entry.payload,
      } as Response;
    });

    render(<App />);

    expect(screen.getByRole("heading", { level: 3, name: "M13 租户与配置" })).toBeTruthy();
    expect(await screen.findByText("已联调: m13 (tenant)")).toBeTruthy();
    expect(screen.getByText("集合: tenant")).toBeTruthy();
    expect(screen.getByRole("button", { name: "创建租户" })).toBeTruthy();
    expect(mockFetch.mock.calls[0]?.[0]).toBe("/api/v1/m13");
    expect(mockFetch.mock.calls[1]?.[0]).toBe("/api/v1/m13/tenant");
  });

  it("renders M03 workspace page on /m03 and shows specialized governance scope", async () => {
    window.history.replaceState({}, "", "/m03");
    configureM03Subjects();
    let callIndex = 0;
    const script: Array<{ status: number; payload: Record<string, unknown> }> = [
      { status: 200, payload: { module: "m03", scope: "governance" } },
      { status: 200, payload: { count: 0 } },
    ];
    mockFetch.mockImplementation(async () => {
      const entry = script[callIndex++];
      return {
        ok: entry.status >= 200 && entry.status < 300,
        status: entry.status,
        json: async () => entry.payload,
      } as Response;
    });

    render(<App />);
    expect(screen.getByRole("status", { name: /当前渲染状态：初始化中/ })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "M03 Artifact 与审批", level: 3 })).toBeTruthy();
    expect(screen.getByText("API: /api/v1/m03")).toBeTruthy();
    expect(await screen.findByText("已联调: m03 (governance)")).toBeTruthy();
    expect(await screen.findByText("集合: artifacttypeschema")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "创建 artifacttypeschema" })).toBeTruthy();
    expect(await screen.findByRole("button", { name: "变更状态为 active" })).toBeTruthy();
    expect(await screen.findByRole("button", { name: "退役当前对象" })).toBeTruthy();
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch.mock.calls[0]?.[0]).toBe("/api/v1/m03");
  });

  it("can run M03 CRUD smoke actions through UI operations", async () => {
    window.history.replaceState({}, "", "/m03");
    configureM03Subjects();
    let callIndex = 0;
    const script: Array<{ status: number; payload: Record<string, unknown> }> = [
      { status: 200, payload: { module: "m03", scope: "governance" } },
      { status: 200, payload: { count: 0 } },
      { status: 201, payload: { id: "artifact-001", status: "created" } },
      { status: 200, payload: { count: 1 } },
      { status: 200, payload: { id: "artifact-001", status: "active" } },
      { status: 200, payload: { count: 1 } },
      { status: 200, payload: { status: "retired", id: "artifact-001" } },
      { status: 200, payload: { count: 0 } },
    ];
    mockFetch.mockImplementation(async (input, init) => {
      const entry = script[callIndex++];
      return {
        ok: entry.status >= 200 && entry.status < 300,
        status: entry.status,
        json: async () => entry.payload,
      } as Response;
    });

    render(<App />);
    expect(await screen.findByText("已联调: m03 (governance)")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "创建 artifacttypeschema" }));
    expect(await screen.findByText("已提交一条 Artifact Schema 入库。")).toBeTruthy();
    expect(mockFetch).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "变更状态为 active" }));
    expect(await screen.findByText("已将对象状态变为 active。")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "退役当前对象" }));
    expect(await screen.findByText("已退役最近对象。")).toBeTruthy();

    expect(mockFetch).toHaveBeenCalledTimes(8);
    const call2 = String(mockFetch.mock.calls[2]?.[0]);
    const call4 = String(mockFetch.mock.calls[4]?.[0]);
    const call6 = String(mockFetch.mock.calls[6]?.[0]);
    expect(call2).toBe("/api/v1/m03/artifacttypeschema");
    expect(call4).toBe("/api/v1/m03/artifacttypeschema/artifact-001");
    expect(call6).toBe("/api/v1/m03/artifacttypeschema/artifact-001");
    for (const callIndex of [2, 4, 6]) {
      expect(mockFetch.mock.calls[callIndex]?.[1]?.headers).toMatchObject({
        "X-Tenant-Id": "tenant-1",
        "X-Human-Subject": "human-1",
        "X-Employee-Subject": "employee-1",
        "Idempotency-Key": expect.any(String),
      });
    }
  });

  it("uses injected M03 dual-subject context for reads and writes", async () => {
    window.history.replaceState({}, "", "/m03");
    configureM03Subjects();
    const script: Array<{ status: number; payload: Record<string, unknown> }> = [
      { status: 200, payload: { module: "m03", scope: "governance" } },
      { status: 200, payload: { count: 0 } },
      { status: 201, payload: { id: "artifact-001", status: "created" } },
      { status: 200, payload: { count: 1 } },
    ];
    let callIndex = 0;
    mockFetch.mockImplementation(async () => {
      const entry = script[callIndex++];
      return {
        ok: entry.status >= 200 && entry.status < 300,
        status: entry.status,
        json: async () => entry.payload,
      } as Response;
    });

    render(<App />);
    expect(await screen.findByText("已联调: m03 (governance)")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "创建 artifacttypeschema" }));
    expect(await screen.findByText("已提交一条 Artifact Schema 入库。")).toBeTruthy();

    expect(mockFetch.mock.calls[0]?.[1]).toMatchObject({
      headers: {
        "X-Tenant-Id": "tenant-1",
        "X-Human-Subject": "human-1",
        "X-Employee-Subject": "employee-1",
      },
    });
    expect(mockFetch.mock.calls[2]?.[1]).toMatchObject({
      method: "POST",
      headers: {
        "X-Tenant-Id": "tenant-1",
        "X-Human-Subject": "human-1",
        "X-Employee-Subject": "employee-1",
        "Idempotency-Key": expect.any(String),
      },
      body: JSON.stringify({
        tenant: "tenant-1",
        status: "created",
        name: "artifacttypeschema-template",
      }),
    });
    expect(
      String((mockFetch.mock.calls[2]?.[1]?.headers as Record<string, string>)["Idempotency-Key"]),
    ).not.toHaveLength(0);
  });

  it("fails closed without an M03 dual-subject context", async () => {
    window.history.replaceState({}, "", "/m03");

    render(<App />);

    expect(
      await screen.findByText("未配置 M03 联调身份上下文，请设置 VITE_M03_* 环境变量。"),
    ).toBeTruthy();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("shows an authorization-safe error for M03 API 403 responses", async () => {
    window.history.replaceState({}, "", "/m03");
    configureM03Subjects();
    mockFetchJson(403, { error_code: "POLICY_DENIED" });

    render(<App />);

    expect(
      await screen.findByRole("status", {
        name: "API 探针：无权访问该资源或资源不可用。",
      }),
    ).toBeTruthy();
    expect(await screen.findByRole("status", { name: "当前渲染状态：系统异常" })).toBeTruthy();
  });

  it("shows an error state when the M03 request cannot reach the service", async () => {
    window.history.replaceState({}, "", "/m03");
    configureM03Subjects();
    mockRejectedFetch(new Error("offline"));

    render(<App />);

    expect(
      await screen.findByRole("status", {
        name: "API 探针：服务不可用（网络异常）：请检查网络。",
      }),
    ).toBeTruthy();
    expect(await screen.findByRole("status", { name: "当前渲染状态：系统异常" })).toBeTruthy();
  });

  it("resolves trailing slash route /m03/ to module M03", async () => {
    window.history.replaceState({}, "", "/m03/");
    configureM03Subjects();
    let callIndex = 0;
    const script: Array<{ status: number; payload: Record<string, unknown> }> = [
      { status: 200, payload: { module: "m03", scope: "governance" } },
      { status: 200, payload: { count: 0 } },
    ];
    mockFetch.mockImplementation(async () => {
      const entry = script[callIndex++];
      return {
        ok: entry.status >= 200 && entry.status < 300,
        status: entry.status,
        json: async () => entry.payload,
      } as Response;
    });

    render(<App />);

    expect(screen.getByRole("heading", { name: "M03 Artifact 与审批", level: 3 })).toBeTruthy();
    expect(await screen.findByText("已联调: m03 (governance)")).toBeTruthy();
  });

  it("resolves trailing slash route /m09/ to module M09", async () => {
    window.history.replaceState({}, "", "/m09/");
    configureSprint21Subjects();
    let callIndex = 0;
    const script: Array<{ status: number; payload: Record<string, unknown> }> = [
      { status: 200, payload: { module: "m09", scope: "orchestration" } },
      { status: 200, payload: { count: 0 } },
    ];
    mockFetch.mockImplementation(async () => {
      const entry = script[callIndex++];
      return {
        ok: entry.status >= 200 && entry.status < 300,
        status: entry.status,
        json: async () => entry.payload,
      } as Response;
    });

    render(<App />);

    expect(screen.getByRole("heading", { name: "M09 Action 与工作流", level: 3 })).toBeTruthy();
    expect(await screen.findByText("已联调: m09 (orchestration)")).toBeTruthy();
  });

  it("renders the controlled M02 runtime workbench with collection and state entries", async () => {
    WINDOW_CONTEXT.__M02_SUBJECT_CONTEXT__ = {
      tenantId: "tenant-1",
      humanSubject: "human-1",
      employeeSubject: "employee-1",
    };
    window.history.replaceState({}, "", "/m02");
    const script: Array<{ status: number; payload: Record<string, unknown> }> = [
      { status: 200, payload: { module: "m02", scope: "runtime" } },
      { status: 200, payload: { module: "m02", collection: "businesssession", count: 0, items: [] } },
    ];
    let callIndex = 0;
    mockFetch.mockImplementation(async () => {
      const entry = script[callIndex++];
      return {
        ok: entry.status >= 200 && entry.status < 300,
        status: entry.status,
        json: async () => entry.payload,
      } as Response;
    });
    render(<App />);
    expect(screen.getByRole("status", { name: "当前渲染状态：初始化中" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "M02 运行时状态", level: 3 })).toBeTruthy();
    expect(screen.getByText("API: /api/v1/m02")).toBeTruthy();
    expect(await screen.findByText("已联调: m02 (runtime)")).toBeTruthy();
    expect(screen.getByText("集合: businesssession")).toBeTruthy();
    expect(await screen.findByText("集合对象数：0")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 4, name: "运行态状态入口" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Lease（executionlease）" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Checkpoint（runcheckpoint）" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "DLQ（inboxoutboxdlqview）" })).toBeTruthy();
    expect(await screen.findByRole("status", { name: "当前渲染状态：暂无任务" })).toBeTruthy();
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch.mock.calls[0]?.[0]).toBe("/api/v1/m02");
    expect(mockFetch.mock.calls[1]?.[0]).toBe("/api/v1/m02/businesssession");
    expect(mockFetch.mock.calls[1]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it("does not start the collection probe when the root probe is aborted on unmount", async () => {
    WINDOW_CONTEXT.__M02_SUBJECT_CONTEXT__ = {
      tenantId: "tenant-1",
      humanSubject: "human-1",
      employeeSubject: "employee-1",
    };
    window.history.replaceState({}, "", "/m02");
    let resolveRoot!: (response: Response) => void;
    const rootResponse = new Promise<Response>((resolve) => {
      resolveRoot = resolve;
    });
    const signals: AbortSignal[] = [];
    mockFetch.mockImplementation(async (_input, init) => {
      signals.push(init?.signal as AbortSignal);
      return rootResponse;
    });

    const { unmount } = render(<App />);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    unmount();
    expect(signals[0]?.aborted).toBe(true);

    await act(async () => {
      resolveRoot({
        ok: true,
        status: 200,
        json: async () => ({ module: "m02", scope: "runtime" }),
      } as Response);
      await Promise.resolve();
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("does not publish an EMPTY state when the collection probe is aborted on unmount", async () => {
    WINDOW_CONTEXT.__M02_SUBJECT_CONTEXT__ = {
      tenantId: "tenant-1",
      humanSubject: "human-1",
      employeeSubject: "employee-1",
    };
    let resolveCollection!: (response: Response) => void;
    const collectionResponse = new Promise<Response>((resolve) => {
      resolveCollection = resolve;
    });
    const signals: AbortSignal[] = [];
    mockFetch.mockImplementation(async (_input, init) => {
      signals.push(init?.signal as AbortSignal);
      if (signals.length === 1) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ module: "m02", scope: "runtime" }),
        } as Response;
      }
      return collectionResponse;
    });
    const onWorkspaceStateChange = vi.fn();

    const { unmount } = render(
      <M02Workspace
        apiPath="/api/v1/m02"
        workspaceName="M02 运行时状态"
        onWorkspaceStateChange={onWorkspaceStateChange}
      />,
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mockFetch).toHaveBeenCalledTimes(2);
    unmount();
    expect(signals[1]?.aborted).toBe(true);

    await act(async () => {
      resolveCollection({
        ok: true,
        status: 200,
        json: async () => ({ module: "m02", collection: "businesssession", count: 0 }),
      } as Response);
      await Promise.resolve();
    });

    expect(onWorkspaceStateChange).not.toHaveBeenCalledWith(
      "EMPTY",
      expect.stringContaining("模块联通成功"),
    );
  });

  it("shows unauthorized status for API 401 responses", async () => {
    WINDOW_CONTEXT.__M02_SUBJECT_CONTEXT__ = {
      tenantId: "tenant-1",
      humanSubject: "human-1",
      employeeSubject: "employee-1",
    };
    window.history.replaceState({}, "", "/m02");
    mockFetchJson(401, {});
    render(<App />);
    expect(await screen.findByRole("status", { name: /API 探针：未授权（401）/ })).toBeTruthy();
  });

  it("shows server error status for API 500 responses", async () => {
    WINDOW_CONTEXT.__M02_SUBJECT_CONTEXT__ = {
      tenantId: "tenant-1",
      humanSubject: "human-1",
      employeeSubject: "employee-1",
    };
    window.history.replaceState({}, "", "/m02");
    mockFetchJson(500, {});
    render(<App />);
    expect(await screen.findByRole("status", { name: /API 探针：500：服务暂时受阻/ })).toBeTruthy();
    expect(await screen.findByRole("status", { name: "当前渲染状态：降级运行" })).toBeTruthy();
  });

  it("shows network error status for request exceptions", async () => {
    WINDOW_CONTEXT.__M02_SUBJECT_CONTEXT__ = {
      tenantId: "tenant-1",
      humanSubject: "human-1",
      employeeSubject: "employee-1",
    };
    window.history.replaceState({}, "", "/m02");
    mockRejectedFetch(new Error("offline"));
    render(<App />);
    expect(await screen.findByRole("status", { name: /API 探针：服务不可用（网络异常）/ })).toBeTruthy();
    expect(await screen.findByRole("status", { name: "当前渲染状态：系统异常" })).toBeTruthy();
  });

  it("resolves trailing slash route /m02/ for the runtime workbench", async () => {
    WINDOW_CONTEXT.__M02_SUBJECT_CONTEXT__ = {
      tenantId: "tenant-1",
      humanSubject: "human-1",
      employeeSubject: "employee-1",
    };
    window.history.replaceState({}, "", "/m02/");
    const script: Array<{ status: number; payload: Record<string, unknown> }> = [
      { status: 200, payload: { module: "m02", scope: "runtime" } },
      { status: 200, payload: { count: 0, items: [] } },
    ];
    let callIndex = 0;
    mockFetch.mockImplementation(async () => {
      const entry = script[callIndex++];
      return {
        ok: entry.status >= 200 && entry.status < 300,
        status: entry.status,
        json: async () => entry.payload,
      } as Response;
    });
    render(<App />);
    expect(screen.getByRole("heading", { name: "M02 运行时状态", level: 3 })).toBeTruthy();
    expect(screen.getByText("API: /api/v1/m02")).toBeTruthy();
    expect(await screen.findByText("已联调: m02 (runtime)")).toBeTruthy();
    expect(screen.getByText("集合: businesssession")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Checkpoint（runcheckpoint）" })).toBeTruthy();
  });

  it("fails closed before probing M01 when tenant and dual-subject context is missing", async () => {
    window.history.replaceState({}, "", "/m01/");
    render(<App />);
    expect(
      await screen.findByText("未配置 M01 联调身份上下文，请设置 VITE_M01_* 环境变量。"),
    ).toBeTruthy();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("fails closed before probing M12 when tenant and dual-subject context is missing", async () => {
    window.history.replaceState({}, "", "/m12");
    render(<App />);
    expect(
      await screen.findByText("未配置 M12 联调身份上下文，请设置 VITE_M12_* 环境变量。"),
    ).toBeTruthy();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("fails closed before probing M13 when tenant and dual-subject context is missing", async () => {
    window.history.replaceState({}, "", "/m13");
    render(<App />);
    expect(
      await screen.findByText("未配置 M13 联调身份上下文，请设置 VITE_M13_* 环境变量。"),
    ).toBeTruthy();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("falls back to workspace list for unknown route", () => {
    window.history.replaceState({}, "", "/unknown");
    render(<App />);
    expect(screen.getByText("欢迎进入 MetaPlatform")).toBeTruthy();
    expect(screen.getByText("未识别的模块入口：/unknown，已回退到入口列表。")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 3, name: "请选择一个模块入口" })).toBeTruthy();
  });

  it("keeps M02 workspace in configuration missing state when context is incomplete", async () => {
    window.history.replaceState({}, "", "/m02");
    render(<App />);
    expect(await screen.findByText("未配置 M02 联调身份上下文，请设置 VITE_M02_* 环境变量。")).toBeTruthy();
  });
});
