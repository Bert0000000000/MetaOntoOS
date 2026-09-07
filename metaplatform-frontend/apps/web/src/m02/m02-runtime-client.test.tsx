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
});
