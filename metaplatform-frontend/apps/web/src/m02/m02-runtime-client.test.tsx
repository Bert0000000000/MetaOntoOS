import { describe, expect, it, vi } from "vitest";

import {
  M02ApiError,
  M02RuntimeClient,
  type RuntimeCollectionSnapshot,
  type RuntimeProjection,
} from "./m02-runtime-client";

const headers = {
  "X-Tenant-Id": "tenant-1",
  "X-Human-Subject": "human-1",
  "X-Employee-Subject": "employee-1",
};

describe("M02RuntimeClient", () => {
  it("reads a typed runtime projection with the dual-subject headers", async () => {
    const fetcher = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ module: "m02", scope: "runtime", tenant_id: "tenant-1" }),
    } as Response);
    const client = new M02RuntimeClient("/api/v1/m02", headers, fetcher);

    const projection: RuntimeProjection = await client.getProjection();

    expect(projection).toEqual({ module: "m02", scope: "runtime", tenant_id: "tenant-1" });
    expect(fetcher).toHaveBeenCalledWith("/api/v1/m02", {
      headers,
      signal: undefined,
    });
  });

  it("reads a typed Task collection snapshot without inventing an execution receipt", async () => {
    const snapshot: RuntimeCollectionSnapshot = {
      module: "m02",
      collection: "workitem",
      items: [{ id: "task-1", status: "queued" }],
      count: 1,
      scope: "runtime",
      timestamp: "2026-09-07T00:00:00Z",
    };
    const fetcher = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => snapshot,
    } as Response);
    const client = new M02RuntimeClient("/api/v1/m02", headers, fetcher);

    const result = await client.listCollection("workitem");

    expect(result).toEqual(snapshot);
    expect(fetcher).toHaveBeenCalledWith("/api/v1/m02/workitem", {
      headers,
      signal: undefined,
    });
    expect(result.items[0]).not.toHaveProperty("execution_receipt");
  });

  it("exposes an authorization-safe typed error for non-success responses", async () => {
    const fetcher = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({ error_code: "POLICY_DENIED", detail: "forbidden" }),
    } as Response);
    const client = new M02RuntimeClient("/api/v1/m02", headers, fetcher);

    await expect(client.getProjection()).rejects.toMatchObject({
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
    const client = new M02RuntimeClient("/api/v1/m02", headers, fetcher);

    await expect(client.getProjection()).rejects.toMatchObject({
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
    const client = new M02RuntimeClient("/api/v1/m02", headers, fetcher);

    await expect(client.getProjection()).rejects.toMatchObject({
      name: "M02ApiError",
      status: 502,
      errorCode: "INVALID_RUNTIME_RESPONSE",
    } satisfies Partial<M02ApiError>);
  });

  it("fails closed when a collection response omits its typed items and count", async () => {
    const fetcher = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ module: "m02", collection: "workitem" }),
    } as Response);
    const client = new M02RuntimeClient("/api/v1/m02", headers, fetcher);

    await expect(client.listCollection("workitem")).rejects.toMatchObject({
      name: "M02ApiError",
      status: 502,
      errorCode: "INVALID_RUNTIME_RESPONSE",
    } satisfies Partial<M02ApiError>);
  });

  it("keeps recovery references from the authoritative availability projection", async () => {
    const projection = {
      module: "m02",
      scope: "runtime",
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
    const client = new M02RuntimeClient("/api/v1/m02", headers, fetcher);

    await expect(client.getProjection()).resolves.toMatchObject({
      availability: [{ recovery_notification_ref: "notification:runtime-lease-1" }],
    });
  });
});
