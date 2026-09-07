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
  availability?: RuntimeAvailability[];
  [key: string]: unknown;
};

export type RuntimeAvailability = {
  status: "AVAILABLE" | "READ_ONLY" | "WAITING_RECOVERY" | "ACTIONS_PAUSED" | "UNAVAILABLE" | string;
  capability_id: string;
  message: string;
  next_step: string;
  recovery_notification_ref?: string | null;
  source_watermark: string;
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function invalidRuntimeResponse(detail: string): M02ApiError {
  return new M02ApiError(502, "INVALID_RUNTIME_RESPONSE", detail);
}

function decodeProjection(value: unknown): RuntimeProjection {
  if (!isRecord(value) || typeof value.module !== "string" || !value.module.trim()) {
    throw invalidRuntimeResponse("Runtime projection is missing its module identifier");
  }
  if (typeof value.scope !== "string" || !value.scope.trim()) {
    throw invalidRuntimeResponse("Runtime projection is missing its scope identifier");
  }
  if (value.availability !== undefined) {
    if (
      !Array.isArray(value.availability) ||
      !value.availability.every(
        (entry) =>
          isRecord(entry) &&
          typeof entry.status === "string" &&
          typeof entry.capability_id === "string" &&
          typeof entry.message === "string" &&
          typeof entry.next_step === "string" &&
          typeof entry.source_watermark === "string" &&
          (entry.recovery_notification_ref === undefined ||
            entry.recovery_notification_ref === null ||
            typeof entry.recovery_notification_ref === "string"),
      )
    ) {
      throw invalidRuntimeResponse("Runtime projection contains invalid availability state");
    }
  }
  return value as RuntimeProjection;
}

function decodeCollectionSnapshot(
  value: unknown,
  collection: RuntimeCollection,
): RuntimeCollectionSnapshot {
  if (!isRecord(value) || !Array.isArray(value.items)) {
    throw invalidRuntimeResponse(`Runtime collection ${collection} is missing items`);
  }
  if (!Number.isInteger(value.count) || Number(value.count) < 0) {
    throw invalidRuntimeResponse(`Runtime collection ${collection} has an invalid count`);
  }
  if (!value.items.every((item) => isRecord(item))) {
    throw invalidRuntimeResponse(`Runtime collection ${collection} contains an invalid item`);
  }
  return value as RuntimeCollectionSnapshot;
}

export class M02RuntimeClient {
  constructor(
    private readonly basePath: string,
    private readonly headers: Record<string, string>,
    private readonly fetcher: JsonFetcher = globalThis.fetch.bind(globalThis),
  ) {}

  getProjection(signal?: AbortSignal): Promise<RuntimeProjection> {
    return this.request(this.basePath, signal, decodeProjection);
  }

  listCollection<T extends RuntimeRecord = RuntimeRecord>(
    collection: RuntimeCollection,
    signal?: AbortSignal,
  ): Promise<RuntimeCollectionSnapshot<T>> {
    return this.request(
      `${this.basePath}/${collection}`,
      signal,
      (value) => decodeCollectionSnapshot(value, collection) as RuntimeCollectionSnapshot<T>,
    );
  }

  private async request<T>(
    url: string,
    signal: AbortSignal | undefined,
    decode: (value: unknown) => T,
  ): Promise<T> {
    const response = await this.fetcher(url, { headers: this.headers, signal });
    if (!response.ok) {
      let payload: {
        error_code?: string;
        detail?: string;
        code?: string;
        message?: string;
      } = {};
      try {
        payload = (await response.json()) as typeof payload;
      } catch {
        // Preserve the status-based failure mapping when an upstream body is absent or invalid.
      }
      throw new M02ApiError(
        response.status,
        payload.error_code ?? payload.code,
        payload.detail ?? payload.message,
      );
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw invalidRuntimeResponse("Runtime service returned invalid JSON");
    }
    return decode(payload);
  }
}
