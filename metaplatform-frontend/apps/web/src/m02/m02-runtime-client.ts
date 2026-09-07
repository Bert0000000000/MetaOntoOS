export const M02_RUNTIME_COLLECTIONS = [
  "businesssession",
  "workitem",
  "employeerun",
  "subrun",
  "hostsession",
  "executionlease",
  "runcheckpoint",
  "runtimecommand",
  "capabilityavailabilityprojection",
  "inboxoutboxdlqview",
] as const;

export type RuntimeCollection = (typeof M02_RUNTIME_COLLECTIONS)[number];

export type RuntimeRecord = {
  id?: string;
  status?: string;
  tenant_id?: string;
  [key: string]: unknown;
};

export type RuntimeProjection = {
  module: "m02" | string;
  scope: "runtime" | string;
  tenant_id?: string;
  [key: string]: unknown;
};

export type RuntimeCollectionSnapshot<T extends RuntimeRecord = RuntimeRecord> = {
  module: "m02" | string;
  collection: RuntimeCollection;
  items: T[];
  count: number;
  scope: "runtime" | string;
  timestamp: string;
};

export class M02ApiError extends Error {
  readonly name = "M02ApiError";

  constructor(
    readonly status: number,
    readonly errorCode: string | undefined,
    readonly detail: string | undefined,
  ) {
    super(detail ?? `M02 API request failed with status ${status}`);
  }
}

type JsonFetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export class M02RuntimeClient {
  constructor(
    private readonly basePath: string,
    private readonly headers: Record<string, string>,
    private readonly fetcher: JsonFetcher = globalThis.fetch.bind(globalThis),
  ) {}

  getProjection(signal?: AbortSignal): Promise<RuntimeProjection> {
    return this.request<RuntimeProjection>(this.basePath, signal);
  }

  listCollection<T extends RuntimeRecord = RuntimeRecord>(
    collection: RuntimeCollection,
    signal?: AbortSignal,
  ): Promise<RuntimeCollectionSnapshot<T>> {
    return this.request<RuntimeCollectionSnapshot<T>>(`${this.basePath}/${collection}`, signal);
  }

  private async request<T>(url: string, signal?: AbortSignal): Promise<T> {
    const response = await this.fetcher(url, { headers: this.headers, signal });
    if (!response.ok) {
      let payload: { error_code?: string; detail?: string } = {};
      try {
        payload = (await response.json()) as typeof payload;
      } catch {
        // Preserve the status-based failure mapping when an upstream body is absent or invalid.
      }
      throw new M02ApiError(response.status, payload.error_code, payload.detail);
    }
    return (await response.json()) as T;
  }
}
