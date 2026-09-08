import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LifecycleWorkspace, type WorkspaceSubjectContext } from "./LifecycleWorkspace";

const subjects: WorkspaceSubjectContext = {
  tenantId: "tenant-1",
  humanSubject: "human-1",
  employeeSubject: "employee-1",
};

function response(status: number, payload: Record<string, unknown>): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as Response;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("LifecycleWorkspace mutation state", () => {
  it("keeps the refresh error visible when a create succeeds but its collection refresh fails", async () => {
    let callIndex = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      callIndex += 1;
      if (callIndex === 1) return response(200, { module: "m01", scope: "identity" });
      if (callIndex === 2) return response(200, { count: 0 });
      if (callIndex === 3) return response(201, { id: "user-001" });
      return response(500, { error_code: "SERVICE_UNAVAILABLE" });
    });

    render(
      <LifecycleWorkspace
        apiPath="/api/v1/m01"
        workspaceName="M01 身份与用户画像"
        moduleCode="M01"
        defaultScope="identity"
        primaryCollection="userprofile"
        supportedCollections={["userprofile"]}
        entityLabel="用户画像"
        subjects={subjects}
        missingContextMessage="缺少身份上下文"
        onWorkspaceStateChange={vi.fn()}
      />,
    );

    await screen.findByText("已联调: m01 (identity)");
    fireEvent.click(screen.getByRole("button", { name: "创建用户画像" }));

    expect(
      await screen.findByRole("status", {
        name: "API 探针：500：服务暂时受阻，请稍后重试。",
      }),
    ).toBeTruthy();
    expect(screen.queryByText("已创建用户画像。")).toBeNull();
  });

  it("does not let an older refresh overwrite a newer module probe", async () => {
    const rootResolvers: Array<(value: Response) => void> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input) === "/api/v1/m01") {
        return new Promise<Response>((resolve) => rootResolvers.push(resolve));
      }
      return response(200, { count: 2 });
    });

    render(
      <LifecycleWorkspace
        apiPath="/api/v1/m01"
        workspaceName="M01 身份与用户画像"
        moduleCode="M01"
        defaultScope="identity"
        primaryCollection="userprofile"
        supportedCollections={["userprofile"]}
        entityLabel="用户画像"
        subjects={subjects}
        missingContextMessage="缺少身份上下文"
        onWorkspaceStateChange={vi.fn()}
      />,
    );

    await waitFor(() => expect(rootResolvers).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "刷新联通与集合" }));
    await waitFor(() => expect(rootResolvers).toHaveLength(2));

    await act(async () => {
      rootResolvers[1]?.(response(200, { module: "m01-new", scope: "identity-new" }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(await screen.findByText("已联调: m01-new (identity-new)")).toBeTruthy();

    await act(async () => {
      rootResolvers[0]?.(response(200, { module: "m01-old", scope: "identity-old" }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByText("已联调: m01-new (identity-new)")).toBeTruthy();
    expect(screen.queryByText("已联调: m01-old (identity-old)")).toBeNull();
  });

  it("does not publish a late root response after the workspace unmounts", async () => {
    let resolveRoot: ((value: Response) => void) | undefined;
    const onWorkspaceStateChange = vi.fn();
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      return new Promise<Response>((resolve) => {
        resolveRoot = resolve;
      });
    });

    const view = render(
      <LifecycleWorkspace
        apiPath="/api/v1/m01"
        workspaceName="M01 身份与用户画像"
        moduleCode="M01"
        defaultScope="identity"
        primaryCollection="userprofile"
        supportedCollections={["userprofile"]}
        entityLabel="用户画像"
        subjects={subjects}
        missingContextMessage="缺少身份上下文"
        onWorkspaceStateChange={onWorkspaceStateChange}
      />,
    );

    await waitFor(() => expect(resolveRoot).toBeTypeOf("function"));
    view.unmount();

    await act(async () => {
      resolveRoot?.(response(200, { module: "m01-late", scope: "identity-late" }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onWorkspaceStateChange).not.toHaveBeenCalled();
  });

  it("does not publish a late collection failure after the workspace unmounts", async () => {
    let resolveCollection: ((value: Response) => void) | undefined;
    const onWorkspaceStateChange = vi.fn();
    let callIndex = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      callIndex += 1;
      if (callIndex === 1) return response(200, { module: "m01", scope: "identity" });
      return new Promise<Response>((resolve) => {
        resolveCollection = resolve;
      });
    });

    const view = render(
      <LifecycleWorkspace
        apiPath="/api/v1/m01"
        workspaceName="M01 身份与用户画像"
        moduleCode="M01"
        defaultScope="identity"
        primaryCollection="userprofile"
        supportedCollections={["userprofile"]}
        entityLabel="用户画像"
        subjects={subjects}
        missingContextMessage="缺少身份上下文"
        onWorkspaceStateChange={onWorkspaceStateChange}
      />,
    );

    await waitFor(() => expect(resolveCollection).toBeTypeOf("function"));
    expect(onWorkspaceStateChange).toHaveBeenCalledWith("EMPTY", "模块联通成功：m01（identity）");
    onWorkspaceStateChange.mockClear();
    view.unmount();

    await act(async () => {
      resolveCollection?.(response(500, { error_code: "SERVICE_UNAVAILABLE" }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onWorkspaceStateChange).not.toHaveBeenCalled();
  });
});
