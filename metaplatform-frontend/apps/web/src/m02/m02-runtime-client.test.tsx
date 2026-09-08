import { describe, expect, it, vi } from "vitest";

import {
  M02ApiError,
  M02RuntimeClient,
  WorkItemDependenciesImmutableError,
  type WorkItemRead,
  type WorkItemImpactReport,
  type RuntimeProjection,
} from "./m02-runtime-client";

const headers = {
  "X-Tenant-Id": "tenant-1",
  "X-Human-Subject": "human-1",
  "X-Employee-Subject": "employee-1",
};

describe("M02RuntimeClient", () => {
  it("reads the authoritative host runtime projection with the dual-subject headers", async () => {
    const fetcher = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        user_context: { tenant_id: "tenant-1", human_id: "human-1" },
        employee_projection: { tenant_id: "tenant-1", employee_id: "employee-1" },
        capability_catalog: { tenant_id: "tenant-1", catalog_id: "catalog-1" },
        availability: [],
      }),
    } as Response);
    const client = new M02RuntimeClient("/api/v1/runtime", headers, fetcher);

    const projection: RuntimeProjection = await client.getProjection("host-session-1");

    expect(projection.user_context).toEqual({ tenant_id: "tenant-1", human_id: "human-1" });
    expect(fetcher).toHaveBeenCalledWith("/api/v1/runtime/projections/host-session-1", {
      headers,
      signal: undefined,
    });
  });

  it("reads a run from the authoritative Runtime detail route", async () => {
    const run = { id: "run-1", state: "RUNNING", tenant_id: "tenant-1" };
    const fetcher = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => run,
    } as Response);
    const client = new M02RuntimeClient("/api/v1/runtime", headers, fetcher);

    const result = await client.getRun("run-1");

    expect(result).toEqual(run);
    expect(fetcher).toHaveBeenCalledWith("/api/v1/runtime/runs/run-1", {
      headers,
      signal: undefined,
    });
    expect(result).not.toHaveProperty("execution_receipt");
  });

  it("exposes an authorization-safe typed error for non-success responses", async () => {
    const fetcher = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({ error_code: "POLICY_DENIED", detail: "forbidden" }),
    } as Response);
    const client = new M02RuntimeClient("/api/v1/runtime", headers, fetcher);

    await expect(client.getProjection("host-session-1")).rejects.toMatchObject({
      name: "M02ApiError",
      status: 403,
      errorCode: "POLICY_DENIED",
    } satisfies Partial<M02ApiError>);
  });

  it("preserves the Runtime API code and message error shape", async () => {
    const fetcher = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({ code: "RUNTIME_UNAVAILABLE", message: "projection producer unavailable" }),
    } as Response);
    const client = new M02RuntimeClient("/api/v1/runtime", headers, fetcher);

    await expect(client.getProjection("host-session-1")).rejects.toMatchObject({
      name: "M02ApiError",
      status: 503,
      errorCode: "RUNTIME_UNAVAILABLE",
      detail: "projection producer unavailable",
    } satisfies Partial<M02ApiError>);
  });

  it("fails closed when a successful projection response is not a runtime projection", async () => {
    const fetcher = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ message: "not a projection" }),
    } as Response);
    const client = new M02RuntimeClient("/api/v1/runtime", headers, fetcher);

    await expect(client.getProjection("host-session-1")).rejects.toMatchObject({
      name: "M02ApiError",
      status: 502,
      errorCode: "INVALID_RUNTIME_RESPONSE",
    } satisfies Partial<M02ApiError>);
  });

  it("fails closed when a projection response omits authoritative fields", async () => {
    const fetcher = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ availability: [] }),
    } as Response);
    const client = new M02RuntimeClient("/api/v1/runtime", headers, fetcher);

    await expect(client.getProjection("host-session-1")).rejects.toMatchObject({
      name: "M02ApiError",
      status: 502,
      errorCode: "INVALID_RUNTIME_RESPONSE",
    } satisfies Partial<M02ApiError>);
  });

  it("keeps recovery references from the authoritative availability projection", async () => {
    const projection = {
      user_context: { tenant_id: "tenant-1", human_id: "human-1" },
      employee_projection: { tenant_id: "tenant-1", employee_id: "employee-1" },
      capability_catalog: { tenant_id: "tenant-1", catalog_id: "catalog-1" },
      availability: [
        {
          status: "WAITING_RECOVERY",
          capability_id: "runtime.resume",
          message: "Lease recovery is in progress",
          next_step: "Retry after the recovery notification",
          recovery_notification_ref: "notification:runtime-lease-1",
          source_watermark: "runtime:42",
        },
      ],
    };
    const fetcher = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => projection,
    } as Response);
    const client = new M02RuntimeClient("/api/v1/runtime", headers, fetcher);

    await expect(client.getProjection("host-session-1")).resolves.toMatchObject({
      availability: [{ recovery_notification_ref: "notification:runtime-lease-1" }],
    });
  });

  it("creates a typed WorkItem with authority headers outside the request body", async () => {
    const workItem: WorkItemRead = {
      id: "work-item-1",
      tenant_id: "tenant-1",
      business_session_id: "session-1",
      state: "OPEN",
      state_version: 0,
      assigned_employee_instance_id: null,
      scopes: ["orders.read"],
      budget: "10",
      deadline: "2026-09-08T12:00:00Z",
      priority: "URGENT",
      dependencies: [],
    };
    const fetcher = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => workItem,
    } as Response);
    const client = new M02RuntimeClient("/api/v1/runtime", headers, fetcher);

    await expect(
      client.createWorkItem(
        {
          business_session_id: "session-1",
          work_item_key: "work-1",
          scopes: ["orders.read"],
          budget: "10",
          deadline: "2026-09-08T12:00:00Z",
          idempotency_key: "work-create-1",
          priority: "URGENT",
          dependency_ids: ["dependency-1"],
        },
        { ifMatch: "*" },
      ),
    ).resolves.toEqual(workItem);

    expect(fetcher).toHaveBeenCalledWith("/api/v1/runtime/work-items", {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": "application/json",
        "If-Match": "*",
        "Idempotency-Key": "work-create-1",
      },
      body: JSON.stringify({
        business_session_id: "session-1",
        work_item_key: "work-1",
        scopes: ["orders.read"],
        budget: "10",
        deadline: "2026-09-08T12:00:00Z",
        idempotency_key: "work-create-1",
        priority: "URGENT",
        dependency_ids: ["dependency-1"],
      }),
      signal: undefined,
    });
    expect(fetcher.mock.calls[0]?.[1]?.body).not.toContain("tenant_id");
    expect(fetcher.mock.calls[0]?.[1]?.body).not.toContain("human_id");
    expect(fetcher.mock.calls[0]?.[1]?.body).not.toContain("employee_id");
  });

  it("reads and updates a typed WorkItem with CAS and idempotency headers", async () => {
    const workItem = {
      id: "work-item-1",
      tenant_id: "tenant-1",
      business_session_id: "session-1",
      state: "OPEN",
      state_version: 3,
      assigned_employee_instance_id: null,
      scopes: ["orders.read"],
      budget: "10",
      deadline: "2026-09-08T12:00:00Z",
      priority: "HIGH",
      dependencies: [],
    } satisfies WorkItemRead;
    const updated = {
      ...workItem,
      state_version: 4,
      priority: "LOW" as const,
      scopes: ["orders.read", "orders.write"],
      budget: "12.50",
      assigned_employee_instance_id: "employee-2",
      deadline: "2026-09-09T12:00:00Z",
    };
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => workItem } as Response)
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => updated } as Response);
    const client = new M02RuntimeClient("/api/v1/runtime", headers, fetcher);

    await expect(client.getWorkItem("work-item-1")).resolves.toEqual(workItem);
    await expect(
      client.updateWorkItem(
        "work-item-1",
        {
          priority: "LOW",
          scopes: ["orders.read", "orders.write"],
          budget: "12.50",
          assigned_employee_instance_id: "employee-2",
          deadline: "2026-09-09T12:00:00Z",
        },
        { ifMatch: 3, idempotencyKey: "work-update-1" },
      ),
    ).resolves.toEqual(updated);
    expect(fetcher).toHaveBeenNthCalledWith(2, "/api/v1/runtime/work-items/work-item-1", {
      method: "PATCH",
      headers: {
        ...headers,
        "Content-Type": "application/json",
        "If-Match": '"3"',
        "Idempotency-Key": "work-update-1",
      },
      body: JSON.stringify({
        priority: "LOW",
        scopes: ["orders.read", "orders.write"],
        budget: "12.50",
        assigned_employee_instance_id: "employee-2",
        deadline: "2026-09-09T12:00:00Z",
      }),
      signal: undefined,
    });
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY, 1.5])(
    "fails closed for an invalid WorkItem state version (%s)",
    async (stateVersion) => {
      const fetcher = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          id: "work-item-1",
          tenant_id: "tenant-1",
          business_session_id: "session-1",
          state: "OPEN",
          state_version: stateVersion,
          assigned_employee_instance_id: null,
          scopes: ["orders.read"],
          budget: "10",
          deadline: "2026-09-08T12:00:00Z",
          priority: "HIGH",
          dependencies: [],
        }),
      } as Response);
      const client = new M02RuntimeClient("/api/v1/runtime", headers, fetcher);

      await expect(client.getWorkItem("work-item-1")).rejects.toMatchObject({
        name: "M02ApiError",
        status: 502,
        errorCode: "INVALID_RUNTIME_RESPONSE",
      } satisfies Partial<M02ApiError>);
    },
  );

  it("exposes the immutable dependency mutation as a typed error", async () => {
    const fetcher = vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({
        code: "WORK_ITEM_DEPENDENCIES_IMMUTABLE",
        message: "dependency replacement/removal is not supported",
      }),
    } as Response);
    const client = new M02RuntimeClient("/api/v1/runtime", headers, fetcher);

    await expect(
      client.updateWorkItem(
        "work-item-1",
        { priority: "LOW", dependency_ids: ["dependency-2"] },
        { ifMatch: 3, idempotencyKey: "work-update-2" },
      ),
    ).rejects.toBeInstanceOf(WorkItemDependenciesImmutableError);
  });

  it("reads an immutable WorkItem impact report and retires with digest-only body", async () => {
    const report: WorkItemImpactReport = {
      work_item_id: "work-item-1",
      tenant_id: "tenant-1",
      business_session_id: "session-1",
      state: "OPEN",
      state_version: 3,
      fact_digest: "a".repeat(64),
      active_run_count: 0,
      dependency_digests: ["b".repeat(64)],
      reverse_dependency_digests: [],
      blockers: [],
      retention_implications: ["WORK_ITEM_FACT_RETAINED"],
      recovery_implications: ["REPLAY_FROM_LIFECYCLE_COMMAND_LEDGER"],
      impact_report_digest: "c".repeat(64),
    };
    const closed: WorkItemRead = {
      id: "work-item-1",
      tenant_id: "tenant-1",
      business_session_id: "session-1",
      state: "CLOSED",
      state_version: 4,
      assigned_employee_instance_id: null,
      scopes: ["orders.read"],
      budget: "10",
      deadline: "2026-09-08T12:00:00Z",
      priority: "HIGH",
      dependencies: [],
    };
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => report } as Response)
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => closed } as Response);
    const client = new M02RuntimeClient("/api/v1/runtime", headers, fetcher);

    await expect(client.getWorkItemImpact("work-item-1")).resolves.toEqual(report);
    await expect(
      client.retireWorkItem(
        "work-item-1",
        "close",
        { impact_report_digest: report.impact_report_digest },
        { ifMatch: 3, idempotencyKey: "retire-close-1" },
      ),
    ).resolves.toEqual(closed);
    expect(fetcher).toHaveBeenNthCalledWith(1, "/api/v1/runtime/work-items/work-item-1/impact", {
      headers,
      signal: undefined,
    });
    expect(fetcher).toHaveBeenNthCalledWith(2, "/api/v1/runtime/work-items/work-item-1:close", {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": "application/json",
        "If-Match": '"3"',
        "Idempotency-Key": "retire-close-1",
      },
      body: JSON.stringify({ impact_report_digest: report.impact_report_digest }),
      signal: undefined,
    });
    expect(fetcher.mock.calls[1]?.[1]?.body).not.toContain("state");
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY, 1.5])(
    "fails closed for an invalid active run count in an impact report (%s)",
    async (activeRunCount) => {
      const fetcher = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          work_item_id: "work-item-1",
          tenant_id: "tenant-1",
          business_session_id: "session-1",
          state: "OPEN",
          state_version: 3,
          fact_digest: "a".repeat(64),
          active_run_count: activeRunCount,
          dependency_digests: [],
          reverse_dependency_digests: [],
          blockers: [],
          retention_implications: [],
          recovery_implications: [],
          impact_report_digest: "b".repeat(64),
        }),
      } as Response);
      const client = new M02RuntimeClient("/api/v1/runtime", headers, fetcher);

      await expect(client.getWorkItemImpact("work-item-1")).rejects.toMatchObject({
        name: "M02ApiError",
        status: 502,
        errorCode: "INVALID_RUNTIME_RESPONSE",
      } satisfies Partial<M02ApiError>);
    },
  );

  it("fails closed when a WorkItem dependency has an invalid state or digest", async () => {
    const fetcher = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        id: "work-item-1",
        tenant_id: "tenant-1",
        business_session_id: "session-1",
        state: "OPEN",
        state_version: 0,
        assigned_employee_instance_id: null,
        scopes: ["orders.read"],
        budget: "10",
        deadline: "2026-09-08T12:00:00Z",
        priority: "NORMAL",
        dependencies: [
          {
            id: "dependency-1",
            tenant_id: "tenant-1",
            business_session_id: "session-1",
            work_item_id: "work-item-1",
            depends_on_work_item_id: "dependency-2",
            state: "UNKNOWN",
            satisfied: true,
            fact_digest: "not-a-digest",
          },
        ],
      }),
    } as Response);
    const client = new M02RuntimeClient("/api/v1/runtime", headers, fetcher);

    await expect(client.getWorkItem("work-item-1")).rejects.toMatchObject({
      name: "M02ApiError",
      status: 502,
      errorCode: "INVALID_RUNTIME_RESPONSE",
    } satisfies Partial<M02ApiError>);
  });
});
