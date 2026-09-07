export type RuntimeRecord = {
  id?: string;
  status?: string;
  tenant_id?: string;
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

/** The authoritative HostRuntimeProjection contract returned by Runtime. */
export type RuntimeProjection = {
  user_context: Record<string, unknown>;
  employee_projection: Record<string, unknown>;
  capability_catalog: Record<string, unknown>;
  availability: RuntimeAvailability[];
  [key: string]: unknown;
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

function decodeAvailability(value: unknown): RuntimeAvailability {
  if (
    !isRecord(value) ||
    typeof value.status !== "string" ||
    typeof value.capability_id !== "string" ||
    typeof value.message !== "string" ||
    typeof value.next_step !== "string" ||
    typeof value.source_watermark !== "string" ||
    (value.recovery_notification_ref !== undefined &&
      value.recovery_notification_ref !== null &&
      typeof value.recovery_notification_ref !== "string")
  ) {
    throw invalidRuntimeResponse("Runtime availability projection is invalid");
  }
  return value as RuntimeAvailability;
}

function decodeProjection(value: unknown): RuntimeProjection {
  if (
    !isRecord(value) ||
    !isRecord(value.user_context) ||
    !isRecord(value.employee_projection) ||
    !isRecord(value.capability_catalog) ||
    !Array.isArray(value.availability)
  ) {
    throw invalidRuntimeResponse("Runtime projection is missing authoritative fields");
  }
  return {
    ...value,
    user_context: value.user_context,
    employee_projection: value.employee_projection,
    capability_catalog: value.capability_catalog,
    availability: value.availability.map(decodeAvailability),
  } as RuntimeProjection;
}

function decodeRecord(value: unknown, detail: string): RuntimeRecord {
  if (!isRecord(value)) {
    throw invalidRuntimeResponse(detail);
  }
  return value;
}

export class M02RuntimeClient {
  constructor(
    private readonly basePath: string,
    private readonly headers: Record<string, string>,
    private readonly fetcher: JsonFetcher = globalThis.fetch.bind(globalThis),
  ) {}

  getProjection(hostSessionId: string, signal?: AbortSignal): Promise<RuntimeProjection> {
    return this.request(
      `${this.basePath}/projections/${encodeURIComponent(hostSessionId)}`,
      signal,
      decodeProjection,
    );
  }

  getRun(runId: string, signal?: AbortSignal): Promise<RuntimeRecord> {
    return this.request(
      `${this.basePath}/runs/${encodeURIComponent(runId)}`,
      signal,
      (value) => decodeRecord(value, "Runtime run response is invalid"),
    );
  }

  getRunAvailability(runId: string, signal?: AbortSignal): Promise<RuntimeAvailability> {
    return this.request(
      `${this.basePath}/runs/${encodeURIComponent(runId)}/availability`,
      signal,
      decodeAvailability,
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
