import { describe, expect, it, vi } from "vitest";

import {
  M02ApiError,
  M02RuntimeClient,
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
});
