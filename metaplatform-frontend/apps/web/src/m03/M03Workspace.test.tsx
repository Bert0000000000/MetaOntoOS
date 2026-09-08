import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { M03Workspace } from "./M03Workspace";

const windowContext = globalThis as typeof globalThis & {
  __M03_SUBJECT_CONTEXT__?: {
    tenantId?: string;
    humanSubject?: string;
    employeeSubject?: string;
  };
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete windowContext.__M03_SUBJECT_CONTEXT__;
});

describe("M03Workspace lifecycle collections", () => {
  it("exposes every M03 lifecycle collection for the authorized workbench", async () => {
    windowContext.__M03_SUBJECT_CONTEXT__ = {
      tenantId: "tenant-1",
      humanSubject: "human-1",
      employeeSubject: "employee-1",
    };
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ module: "m03", scope: "governance", count: 0 }),
    } as Response);

    render(
      <M03Workspace
        apiPath="/api/v1/m03"
        workspaceName="M03 Artifact 与审批"
        onWorkspaceStateChange={vi.fn()}
      />,
    );

    const collectionSelect = await screen.findByRole("combobox", {
      name: "M03 生命周期对象",
    });
    expect(collectionSelect.querySelectorAll("option")).toHaveLength(11);
    expect(
      Array.from(collectionSelect.querySelectorAll("option")).map((option) => option.value),
    ).toEqual([
      "artifacttypeschema",
      "artifactenvelope",
      "evidencebundle",
      "reportartifact",
      "actionplan",
      "approvalrequest",
      "approvalrecord",
      "decisionrecord",
      "executionreceipt",
      "artifactrepresentation",
      "retentionlegalhold",
    ]);
  });

  it("refreshes the selected collection count after switching lifecycle objects", async () => {
    windowContext.__M03_SUBJECT_CONTEXT__ = {
      tenantId: "tenant-1",
      humanSubject: "human-1",
      employeeSubject: "employee-1",
    };
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const path = String(input);
      if (path.endsWith("/approvalrequest")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ count: 4 }),
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ module: "m03", scope: "governance", count: 1 }),
      } as Response;
    });

    render(
      <M03Workspace
        apiPath="/api/v1/m03"
        workspaceName="M03 Artifact 与审批"
        onWorkspaceStateChange={vi.fn()}
      />,
    );

    const collectionSelect = await screen.findByRole("combobox", {
      name: "M03 生命周期对象",
    });
    fireEvent.change(collectionSelect, { target: { value: "approvalrequest" } });

    await waitFor(() => expect(screen.getByText("集合对象数：4")).toBeTruthy());
  });

  it.each([
    ["missing count", {}],
    ["negative count", { count: -1 }],
    ["non-finite count", { count: Number.NaN }],
    ["infinite count", { count: Number.POSITIVE_INFINITY }],
    ["fractional count", { count: 1.5 }],
  ])("rejects a %s collection count instead of reporting a successful empty collection", async (_case, payload) => {
    windowContext.__M03_SUBJECT_CONTEXT__ = {
      tenantId: "tenant-1",
      humanSubject: "human-1",
      employeeSubject: "employee-1",
    };
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input) === "/api/v1/m03") {
        return {
          ok: true,
          status: 200,
          json: async () => ({ module: "m03", scope: "governance" }),
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => payload,
      } as Response;
    });

    render(
      <M03Workspace
        apiPath="/api/v1/m03"
        workspaceName="M03 Artifact 与审批"
        onWorkspaceStateChange={vi.fn()}
      />,
    );

    await waitFor(() =>
      expect(screen.getByRole("status", { name: "API 探针：服务不可用（网络异常）：请检查网络。" })).toBeTruthy(),
    );
    expect(screen.queryByText("集合对象数：0")).toBeNull();
  });

  it("clears a previously displayed count when a refresh returns an invalid count", async () => {
    windowContext.__M03_SUBJECT_CONTEXT__ = {
      tenantId: "tenant-1",
      humanSubject: "human-1",
      employeeSubject: "employee-1",
    };
    let collectionRequests = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input) === "/api/v1/m03") {
        return {
          ok: true,
          status: 200,
          json: async () => ({ module: "m03", scope: "governance" }),
        } as Response;
      }
      collectionRequests += 1;
      return {
        ok: true,
        status: 200,
        json: async () => (collectionRequests === 1 ? { count: 4 } : {}),
      } as Response;
    });

    render(
      <M03Workspace
        apiPath="/api/v1/m03"
        workspaceName="M03 Artifact 与审批"
        onWorkspaceStateChange={vi.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByText("集合对象数：4")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "刷新联通与集合" }));
    await waitFor(() =>
      expect(screen.getByRole("status", { name: "API 探针：服务不可用（网络异常）：请检查网络。" })).toBeTruthy(),
    );
    expect(screen.queryByText("集合对象数：4")).toBeNull();
  });

  it.each([
    ["missing module", { scope: "governance" }],
    ["missing scope", { module: "m03" }],
    ["non-string module", { module: 3, scope: "governance" }],
    ["empty scope", { module: "m03", scope: "" }],
  ])("rejects a %s root probe response instead of reporting successful module connectivity", async (_case, payload) => {
    windowContext.__M03_SUBJECT_CONTEXT__ = {
      tenantId: "tenant-1",
      humanSubject: "human-1",
      employeeSubject: "employee-1",
    };
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input) === "/api/v1/m03") {
        return {
          ok: true,
          status: 200,
          json: async () => payload,
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ count: 0 }),
      } as Response;
    });

    render(
      <M03Workspace
        apiPath="/api/v1/m03"
        workspaceName="M03 Artifact 与审批"
        onWorkspaceStateChange={vi.fn()}
      />,
    );

    await waitFor(() =>
      expect(screen.getByRole("status", { name: "API 探针：服务不可用（网络异常）：请检查网络。" })).toBeTruthy(),
    );
    expect(screen.queryByText(/已联调:/)).toBeNull();
  });

  it("rejects a successful create response without an object id", async () => {
    windowContext.__M03_SUBJECT_CONTEXT__ = {
      tenantId: "tenant-1",
      humanSubject: "human-1",
      employeeSubject: "employee-1",
    };
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      if (init?.method === "POST") {
        return {
          ok: true,
          status: 201,
          json: async () => ({}),
        } as Response;
      }
      if (String(_input) === "/api/v1/m03") {
        return {
          ok: true,
          status: 200,
          json: async () => ({ module: "m03", scope: "governance" }),
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ count: 0 }),
      } as Response;
    });

    render(
      <M03Workspace
        apiPath="/api/v1/m03"
        workspaceName="M03 Artifact 与审批"
        onWorkspaceStateChange={vi.fn()}
      />,
    );

    await screen.findByText("已联调: m03 (governance)");
    fireEvent.click(screen.getByRole("button", { name: "创建 artifacttypeschema" }));
    await waitFor(() =>
      expect(screen.getByRole("status", { name: "API 探针：服务不可用（网络异常）：请检查网络。" })).toBeTruthy(),
    );
    expect(screen.queryByText("已提交一条 Artifact Schema 入库。")).toBeNull();
    expect(screen.getByLabelText("已提交计数")).toHaveProperty("textContent", "已提交计数：0");
  });

  it("does not let a stale collection response overwrite the selected collection", async () => {
    windowContext.__M03_SUBJECT_CONTEXT__ = {
      tenantId: "tenant-1",
      humanSubject: "human-1",
      employeeSubject: "employee-1",
    };
    let resolveArtifactList: ((response: Response) => void) | undefined;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const path = String(input);
      if (path.endsWith("/artifacttypeschema")) {
        return await new Promise<Response>((resolve) => {
          resolveArtifactList = resolve;
        });
      }
      if (path.endsWith("/approvalrequest")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ count: 4 }),
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ module: "m03", scope: "governance" }),
      } as Response;
    });

    render(
      <M03Workspace
        apiPath="/api/v1/m03"
        workspaceName="M03 Artifact 与审批"
        onWorkspaceStateChange={vi.fn()}
      />,
    );

    const collectionSelect = await screen.findByRole("combobox", {
      name: "M03 生命周期对象",
    });
    await waitFor(() => expect(resolveArtifactList).toEqual(expect.any(Function)));
    fireEvent.change(collectionSelect, { target: { value: "approvalrequest" } });
    await waitFor(() => expect(screen.getByText("集合对象数：4")).toBeTruthy());

    await act(async () => {
      resolveArtifactList?.({
        ok: true,
        status: 200,
        json: async () => ({ count: 1 }),
      } as Response);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByText("集合对象数：4")).toBeTruthy();
  });

  it("does not let an older root refresh overwrite a newer module probe", async () => {
    windowContext.__M03_SUBJECT_CONTEXT__ = {
      tenantId: "tenant-1",
      humanSubject: "human-1",
      employeeSubject: "employee-1",
    };
    const rootResolvers: Array<(response: Response) => void> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input) === "/api/v1/m03") {
        return await new Promise<Response>((resolve) => rootResolvers.push(resolve));
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ count: 0 }),
      } as Response;
    });

    render(
      <M03Workspace
        apiPath="/api/v1/m03"
        workspaceName="M03 Artifact 与审批"
        onWorkspaceStateChange={vi.fn()}
      />,
    );

    await waitFor(() => expect(rootResolvers).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "刷新联通与集合" }));
    await waitFor(() => expect(rootResolvers).toHaveLength(2));

    await act(async () => {
      rootResolvers[1]?.({
        ok: true,
        status: 200,
        json: async () => ({ module: "m03-new", scope: "governance-new" }),
      } as Response);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(await screen.findByText("已联调: m03-new (governance-new)")).toBeTruthy();

    await act(async () => {
      rootResolvers[0]?.({
        ok: true,
        status: 200,
        json: async () => ({ module: "m03-old", scope: "governance-old" }),
      } as Response);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByText("已联调: m03-new (governance-new)")).toBeTruthy();
    expect(screen.queryByText("已联调: m03-old (governance-old)")).toBeNull();
  });

  it("does not let a stale collection body overwrite the selected collection count", async () => {
    windowContext.__M03_SUBJECT_CONTEXT__ = {
      tenantId: "tenant-1",
      humanSubject: "human-1",
      employeeSubject: "employee-1",
    };
    let resolveArtifactBody: ((payload: Record<string, unknown>) => void) | undefined;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const path = String(input);
      if (path === "/api/v1/m03") {
        return {
          ok: true,
          status: 200,
          json: async () => ({ module: "m03", scope: "governance" }),
        } as Response;
      }
      if (path.endsWith("/artifacttypeschema")) {
        return {
          ok: true,
          status: 200,
          json: () =>
            new Promise<Record<string, unknown>>((resolve) => {
              resolveArtifactBody = resolve;
            }),
        } as Response;
      }
      if (path.endsWith("/approvalrequest")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ count: 4 }),
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ count: 0 }),
      } as Response;
    });

    render(
      <M03Workspace
        apiPath="/api/v1/m03"
        workspaceName="M03 Artifact 与审批"
        onWorkspaceStateChange={vi.fn()}
      />,
    );

    const collectionSelect = await screen.findByRole("combobox", {
      name: "M03 生命周期对象",
    });
    await waitFor(() => expect(resolveArtifactBody).toEqual(expect.any(Function)));
    fireEvent.change(collectionSelect, { target: { value: "approvalrequest" } });
    await waitFor(() => expect(screen.getByText("集合对象数：4")).toBeTruthy());

    await act(async () => {
      resolveArtifactBody?.({ count: 1 });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByText("集合对象数：4")).toBeTruthy();
  });

  it("does not let an old collection failure overwrite a newer root probe state", async () => {
    windowContext.__M03_SUBJECT_CONTEXT__ = {
      tenantId: "tenant-1",
      humanSubject: "human-1",
      employeeSubject: "employee-1",
    };
    let rootProbeCount = 0;
    let resolveOldCollection: ((response: Response) => void) | undefined;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const path = String(input);
      if (path === "/api/v1/m03") {
        rootProbeCount += 1;
        if (rootProbeCount === 2) {
          return {
            ok: false,
            status: 500,
            json: async () => ({ error_code: "SERVICE_UNAVAILABLE" }),
          } as Response;
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ module: "m03", scope: "governance" }),
        } as Response;
      }
      if (path.endsWith("/artifacttypeschema")) {
        return await new Promise<Response>((resolve) => {
          resolveOldCollection = resolve;
        });
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ count: 0 }),
      } as Response;
    });

    render(
      <M03Workspace
        apiPath="/api/v1/m03"
        workspaceName="M03 Artifact 与审批"
        onWorkspaceStateChange={vi.fn()}
      />,
    );

    await waitFor(() => expect(resolveOldCollection).toEqual(expect.any(Function)));
    fireEvent.click(screen.getByRole("button", { name: "刷新联通与集合" }));
    expect(
      await screen.findByRole("status", {
        name: "API 探针：服务异常（500）：请稍后重试。",
      }),
    ).toBeTruthy();

    await act(async () => {
      resolveOldCollection?.({
        ok: false,
        status: 401,
        json: async () => ({ error_code: "UNAUTHORIZED" }),
      } as Response);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(
      screen.getByRole("status", {
        name: "API 探针：服务异常（500）：请稍后重试。",
      }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("status", {
        name: "API 探针：未授权（401）：请检查 human 与 employee 身份上下文。",
      }),
    ).toBeNull();
  });

  it("does not replace a failed post-write collection refresh with a success state", async () => {
    windowContext.__M03_SUBJECT_CONTEXT__ = {
      tenantId: "tenant-1",
      humanSubject: "human-1",
      employeeSubject: "employee-1",
    };
    let callIndex = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      callIndex += 1;
      if (callIndex === 3) {
        return {
          ok: true,
          status: 201,
          json: async () => ({ id: "artifact-001" }),
        } as Response;
      }
      if (callIndex === 4) {
        return {
          ok: false,
          status: 500,
          json: async () => ({ error_code: "SERVICE_UNAVAILABLE" }),
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ module: "m03", scope: "governance", count: 0 }),
      } as Response;
    });

    render(
      <M03Workspace
        apiPath="/api/v1/m03"
        workspaceName="M03 Artifact 与审批"
        onWorkspaceStateChange={vi.fn()}
      />,
    );

    await screen.findByText("已联调: m03 (governance)");
    fireEvent.click(screen.getByRole("button", { name: "创建 artifacttypeschema" }));

    expect(
      await screen.findByRole("status", {
        name: "API 探针：服务异常（500）：请稍后重试。",
      }),
    ).toBeTruthy();
    expect(screen.queryByText("已提交一条 Artifact Schema 入库。")).toBeNull();
  });

  it("does not let a stale create failure overwrite a newer root probe state", async () => {
    windowContext.__M03_SUBJECT_CONTEXT__ = {
      tenantId: "tenant-1",
      humanSubject: "human-1",
      employeeSubject: "employee-1",
    };
    let rootProbeCount = 0;
    let resolveCreate: ((response: Response) => void) | undefined;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const path = String(input);
      if (path === "/api/v1/m03") {
        rootProbeCount += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            module: rootProbeCount === 1 ? "m03-old" : "m03-new",
            scope: rootProbeCount === 1 ? "governance-old" : "governance-new",
          }),
        } as Response;
      }
      if (init?.method === "POST") {
        return await new Promise<Response>((resolve) => {
          resolveCreate = resolve;
        });
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ count: 0 }),
      } as Response;
    });

    render(
      <M03Workspace
        apiPath="/api/v1/m03"
        workspaceName="M03 Artifact 与审批"
        onWorkspaceStateChange={vi.fn()}
      />,
    );

    await screen.findByText("已联调: m03-old (governance-old)");
    fireEvent.click(screen.getByRole("button", { name: "创建 artifacttypeschema" }));
    await waitFor(() => expect(resolveCreate).toEqual(expect.any(Function)));

    fireEvent.click(screen.getByRole("button", { name: "刷新联通与集合" }));
    expect(await screen.findByText("已联调: m03-new (governance-new)")).toBeTruthy();

    await act(async () => {
      resolveCreate?.({
        ok: false,
        status: 401,
        json: async () => ({ error_code: "UNAUTHORIZED" }),
      } as Response);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByText("已联调: m03-new (governance-new)")).toBeTruthy();
    expect(
      screen.queryByRole("status", {
        name: "API 探针：未授权（401）：请检查 human 与 employee 身份上下文。",
      }),
    ).toBeNull();
  });

  it("does not let an older create failure overwrite a newer create success", async () => {
    windowContext.__M03_SUBJECT_CONTEXT__ = {
      tenantId: "tenant-1",
      humanSubject: "human-1",
      employeeSubject: "employee-1",
    };
    const createResolvers: Array<(response: Response) => void> = [];
    let collectionRefreshCount = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const path = String(input);
      if (path === "/api/v1/m03") {
        return {
          ok: true,
          status: 200,
          json: async () => ({ module: "m03", scope: "governance" }),
        } as Response;
      }
      if (init?.method === "POST") {
        return await new Promise<Response>((resolve) => createResolvers.push(resolve));
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ count: collectionRefreshCount++ }),
      } as Response;
    });

    render(
      <M03Workspace
        apiPath="/api/v1/m03"
        workspaceName="M03 Artifact 与审批"
        onWorkspaceStateChange={vi.fn()}
      />,
    );

    await screen.findByText("已联调: m03 (governance)");
    const createButton = screen.getByRole("button", { name: "创建 artifacttypeschema" });
    fireEvent.click(createButton);
    fireEvent.click(createButton);
    await waitFor(() => expect(createResolvers).toHaveLength(2));

    await act(async () => {
      createResolvers[1]?.({
        ok: true,
        status: 201,
        json: async () => ({ id: "artifact-new" }),
      } as Response);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(
      await screen.findByRole("status", {
        name: "API 探针：已提交一条 Artifact Schema 入库。",
      }),
    ).toBeTruthy();

    await act(async () => {
      createResolvers[0]?.({
        ok: false,
        status: 401,
        json: async () => ({ error_code: "UNAUTHORIZED" }),
      } as Response);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(
      screen.getByRole("status", {
        name: "API 探针：已提交一条 Artifact Schema 入库。",
      }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("status", {
        name: "API 探针：未授权（401）：请检查 human 与 employee 身份上下文。",
      }),
    ).toBeNull();
  });

  it("ignores a late root response after the workspace is unmounted", async () => {
    windowContext.__M03_SUBJECT_CONTEXT__ = {
      tenantId: "tenant-1",
      humanSubject: "human-1",
      employeeSubject: "employee-1",
    };
    let resolveRoot: ((response: Response) => void) | undefined;
    const onWorkspaceStateChange = vi.fn();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input) === "/api/v1/m03") {
        return await new Promise<Response>((resolve) => {
          resolveRoot = resolve;
        });
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ count: 0 }),
      } as Response;
    });

    const view = render(
      <M03Workspace
        apiPath="/api/v1/m03"
        workspaceName="M03 Artifact 与审批"
        onWorkspaceStateChange={onWorkspaceStateChange}
      />,
    );

    await waitFor(() => expect(resolveRoot).toEqual(expect.any(Function)));
    onWorkspaceStateChange.mockClear();
    view.unmount();

    await act(async () => {
      resolveRoot?.({
        ok: true,
        status: 200,
        json: async () => ({ module: "m03-late", scope: "governance" }),
      } as Response);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onWorkspaceStateChange).not.toHaveBeenCalled();
  });

  it("ignores a late collection response after the workspace is unmounted", async () => {
    windowContext.__M03_SUBJECT_CONTEXT__ = {
      tenantId: "tenant-1",
      humanSubject: "human-1",
      employeeSubject: "employee-1",
    };
    let resolveCollection: ((response: Response) => void) | undefined;
    const onWorkspaceStateChange = vi.fn();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input) === "/api/v1/m03") {
        return {
          ok: true,
          status: 200,
          json: async () => ({ module: "m03", scope: "governance" }),
        } as Response;
      }
      return await new Promise<Response>((resolve) => {
        resolveCollection = resolve;
      });
    });

    const view = render(
      <M03Workspace
        apiPath="/api/v1/m03"
        workspaceName="M03 Artifact 与审批"
        onWorkspaceStateChange={onWorkspaceStateChange}
      />,
    );

    await waitFor(() => expect(resolveCollection).toEqual(expect.any(Function)));
    onWorkspaceStateChange.mockClear();
    view.unmount();

    await act(async () => {
      resolveCollection?.({
        ok: false,
        status: 401,
        json: async () => ({ error_code: "UNAUTHORIZED" }),
      } as Response);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onWorkspaceStateChange).not.toHaveBeenCalled();
  });

  it("ignores a late mutation response after the workspace is unmounted", async () => {
    windowContext.__M03_SUBJECT_CONTEXT__ = {
      tenantId: "tenant-1",
      humanSubject: "human-1",
      employeeSubject: "employee-1",
    };
    let resolveCreate: ((response: Response) => void) | undefined;
    const onWorkspaceStateChange = vi.fn();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (String(input) === "/api/v1/m03") {
        return {
          ok: true,
          status: 200,
          json: async () => ({ module: "m03", scope: "governance" }),
        } as Response;
      }
      if (init?.method === "POST") {
        return await new Promise<Response>((resolve) => {
          resolveCreate = resolve;
        });
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ count: 0 }),
      } as Response;
    });

    const view = render(
      <M03Workspace
        apiPath="/api/v1/m03"
        workspaceName="M03 Artifact 与审批"
        onWorkspaceStateChange={onWorkspaceStateChange}
      />,
    );

    await screen.findByText("已联调: m03 (governance)");
    fireEvent.click(screen.getByRole("button", { name: "创建 artifacttypeschema" }));
    await waitFor(() => expect(resolveCreate).toEqual(expect.any(Function)));
    onWorkspaceStateChange.mockClear();
    view.unmount();

    await act(async () => {
      resolveCreate?.({
        ok: false,
        status: 401,
        json: async () => ({ error_code: "UNAUTHORIZED" }),
      } as Response);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onWorkspaceStateChange).not.toHaveBeenCalled();
  });
});
