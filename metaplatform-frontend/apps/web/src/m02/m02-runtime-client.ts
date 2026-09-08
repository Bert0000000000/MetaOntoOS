export type RuntimeRecord = {
  id?: string;
  status?: string;
  tenant_id?: string;
  [key: string]: unknown;
};

export type WorkItemPriority = "LOW" | "NORMAL" | "HIGH" | "URGENT";
export type WorkItemState =
  | "OPEN"
  | "IN_PROGRESS"
  | "BLOCKED"
  | "CANCELLED"
  | "CLOSED"
  | "ARCHIVED";

export type WorkItemDependency = {
  id: string;
  tenant_id: string;
  business_session_id: string;
  work_item_id: string;
  depends_on_work_item_id: string;
  state: WorkItemState;
  satisfied: boolean;
  fact_digest: string;
};

export type WorkItemRead = {
  id: string;
  tenant_id: string;
  business_session_id: string;
  state: WorkItemState;
  state_version: number;
  assigned_employee_instance_id: string | null;
  scopes: string[];
  budget: string | number;
  deadline: string;
  priority: WorkItemPriority;
  dependencies: WorkItemDependency[];
};

export type WorkItemCreateRequest = {
  business_session_id: string;
  work_item_key: string;
  scopes: readonly string[];
  budget: string | number;
  deadline: string;
  idempotency_key: string;
  priority?: WorkItemPriority;
  dependency_ids?: readonly string[];
};

export type WorkItemUpdateRequest = {
  scopes?: readonly string[];
  budget?: string | number;
  assigned_employee_instance_id?: string | null;
  deadline?: string;
  priority?: WorkItemPriority;
  dependency_ids?: readonly string[];
};

export type WorkItemImpactReport = {
  work_item_id: string;
  tenant_id: string;
  business_session_id: string;
  state: WorkItemState;
  state_version: number;
  fact_digest: string | null;
  active_run_count: number;
  dependency_digests: string[];
  reverse_dependency_digests: string[];
  blockers: string[];
  retention_implications: string[];
  recovery_implications: string[];
  impact_report_digest: string;
};

export type WorkItemRetireAction = "cancel" | "close" | "archive";

export type WorkItemRetireRequest = {
  impact_report_digest: string;
};

export type WorkItemMutationOptions = {
  ifMatch: string | number;
  idempotencyKey: string;
  signal?: AbortSignal;
};

export type WorkItemCreateOptions = {
  ifMatch: "*";
  signal?: AbortSignal;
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

export class WorkItemDependenciesImmutableError extends M02ApiError {
  constructor(status: number, detail?: string) {
    super(status, "WORK_ITEM_DEPENDENCIES_IMMUTABLE", detail);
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

const WORK_ITEM_STATES: readonly WorkItemState[] = [
  "OPEN",
  "IN_PROGRESS",
  "BLOCKED",
  "CANCELLED",
  "CLOSED",
  "ARCHIVED",
];
const WORK_ITEM_PRIORITIES: readonly WorkItemPriority[] = [
  "LOW",
  "NORMAL",
  "HIGH",
  "URGENT",
];

function isOneOf<T extends string>(value: unknown, values: readonly T[]): value is T {
  return typeof value === "string" && values.includes(value as T);
}

function isDigest(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function decodeWorkItemDependency(value: unknown): WorkItemDependency {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.tenant_id !== "string" ||
    typeof value.business_session_id !== "string" ||
    typeof value.work_item_id !== "string" ||
    typeof value.depends_on_work_item_id !== "string" ||
    !isOneOf(value.state, WORK_ITEM_STATES) ||
    typeof value.satisfied !== "boolean" ||
    !isDigest(value.fact_digest)
  ) {
    throw invalidRuntimeResponse("Runtime WorkItem dependency is invalid");
  }
  return value as WorkItemDependency;
}

function decodeWorkItem(value: unknown): WorkItemRead {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.tenant_id !== "string" ||
    typeof value.business_session_id !== "string" ||
    !isOneOf(value.state, WORK_ITEM_STATES) ||
    !isNonNegativeSafeInteger(value.state_version) ||
    (value.assigned_employee_instance_id !== null &&
      typeof value.assigned_employee_instance_id !== "string") ||
    !Array.isArray(value.scopes) ||
    !value.scopes.every((scope) => typeof scope === "string") ||
    (typeof value.budget !== "string" && typeof value.budget !== "number") ||
    typeof value.deadline !== "string" ||
    !isOneOf(value.priority, WORK_ITEM_PRIORITIES) ||
    !Array.isArray(value.dependencies) ||
    !value.dependencies.every((dependency) => {
      try {
        decodeWorkItemDependency(dependency);
        return true;
      } catch {
        return false;
      }
    })
  ) {
    throw invalidRuntimeResponse("Runtime WorkItem response is invalid");
  }
  return value as WorkItemRead;
}

function decodeWorkItemImpactReport(value: unknown): WorkItemImpactReport {
  if (
    !isRecord(value) ||
    typeof value.work_item_id !== "string" ||
    typeof value.tenant_id !== "string" ||
    typeof value.business_session_id !== "string" ||
    !isOneOf(value.state, WORK_ITEM_STATES) ||
    !isNonNegativeSafeInteger(value.state_version) ||
    (value.fact_digest !== null && !isDigest(value.fact_digest)) ||
    !isNonNegativeSafeInteger(value.active_run_count) ||
    !Array.isArray(value.dependency_digests) ||
    !value.dependency_digests.every(isDigest) ||
    !Array.isArray(value.reverse_dependency_digests) ||
    !value.reverse_dependency_digests.every(isDigest) ||
    !Array.isArray(value.blockers) ||
    !value.blockers.every((item) => typeof item === "string") ||
    !Array.isArray(value.retention_implications) ||
    !value.retention_implications.every((item) => typeof item === "string") ||
    !Array.isArray(value.recovery_implications) ||
    !value.recovery_implications.every((item) => typeof item === "string") ||
    !isDigest(value.impact_report_digest)
  ) {
    throw invalidRuntimeResponse("Runtime WorkItem impact report is invalid");
  }
  return value as WorkItemImpactReport;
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

  createWorkItem(
    request: WorkItemCreateRequest,
    options: WorkItemCreateOptions,
  ): Promise<WorkItemRead> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "Idempotency-Key": request.idempotency_key,
    };
    headers["If-Match"] = options.ifMatch;
    return this.request(
      `${this.basePath}/work-items`,
      options.signal,
      decodeWorkItem,
      { method: "POST", headers, body: JSON.stringify(request) },
    );
  }

  getWorkItem(workItemId: string, signal?: AbortSignal): Promise<WorkItemRead> {
    return this.request(
      `${this.basePath}/work-items/${encodeURIComponent(workItemId)}`,
      signal,
      decodeWorkItem,
    );
  }

  getWorkItemImpact(
    workItemId: string,
    signal?: AbortSignal,
  ): Promise<WorkItemImpactReport> {
    return this.request(
      `${this.basePath}/work-items/${encodeURIComponent(workItemId)}/impact`,
      signal,
      decodeWorkItemImpactReport,
    );
  }

  retireWorkItem(
    workItemId: string,
    action: WorkItemRetireAction,
    request: WorkItemRetireRequest,
    options: WorkItemMutationOptions,
  ): Promise<WorkItemRead> {
    const ifMatch =
      typeof options.ifMatch === "number" ? `"${options.ifMatch}"` : options.ifMatch;
    return this.request(
      `${this.basePath}/work-items/${encodeURIComponent(workItemId)}:${action}`,
      options.signal,
      decodeWorkItem,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "If-Match": ifMatch,
          "Idempotency-Key": options.idempotencyKey,
        },
        body: JSON.stringify(request),
      },
    );
  }

  updateWorkItem(
    workItemId: string,
    request: WorkItemUpdateRequest,
    options: WorkItemMutationOptions,
  ): Promise<WorkItemRead> {
    const ifMatch =
      typeof options.ifMatch === "number" ? `"${options.ifMatch}"` : options.ifMatch;
    return this.request(
      `${this.basePath}/work-items/${encodeURIComponent(workItemId)}`,
      options.signal,
      decodeWorkItem,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "If-Match": ifMatch,
          "Idempotency-Key": options.idempotencyKey,
        },
        body: JSON.stringify(request),
      },
    );
  }

  private async request<T>(
    url: string,
    signal: AbortSignal | undefined,
    decode: (value: unknown) => T,
    init: RequestInit = {},
  ): Promise<T> {
    const response = await this.fetcher(url, {
      ...init,
      headers: {
        ...this.headers,
        ...(init.headers as Record<string, string> | undefined),
      },
      signal,
    });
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
      const error = new M02ApiError(
        response.status,
        payload.error_code ?? payload.code,
        payload.detail ?? payload.message,
      );
      if (error.errorCode === "WORK_ITEM_DEPENDENCIES_IMMUTABLE") {
        throw new WorkItemDependenciesImmutableError(error.status, error.detail);
      }
      throw error;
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
