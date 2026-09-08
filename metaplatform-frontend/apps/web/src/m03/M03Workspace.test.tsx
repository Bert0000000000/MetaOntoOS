import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
});
