export type M02SubjectContext = {
  tenantId: string;
  humanSubject: string;
  employeeSubject: string;
};

type M02RuntimeWindow = Window & {
  __M02_SUBJECT_CONTEXT__?: {
    tenantId?: string;
    humanSubject?: string;
    employeeSubject?: string;
    hostSessionId?: string;
  };
};

export function resolveM02Subjects(): M02SubjectContext | null {
  const env = import.meta.env as {
    VITE_M02_TENANT_ID?: string;
    VITE_M02_HUMAN_SUBJECT?: string;
    VITE_M02_EMPLOYEE_SUBJECT?: string;
  };
  const fromEnv = {
    tenantId: (env.VITE_M02_TENANT_ID || "").trim(),
    humanSubject: (env.VITE_M02_HUMAN_SUBJECT || "").trim(),
    employeeSubject: (env.VITE_M02_EMPLOYEE_SUBJECT || "").trim(),
  };

  if (fromEnv.tenantId && fromEnv.humanSubject && fromEnv.employeeSubject) {
    return fromEnv;
  }

  const windowContext = (globalThis as unknown as M02RuntimeWindow).__M02_SUBJECT_CONTEXT__;
  if (windowContext?.tenantId && windowContext?.humanSubject && windowContext?.employeeSubject) {
    return {
      tenantId: windowContext.tenantId,
      humanSubject: windowContext.humanSubject,
      employeeSubject: windowContext.employeeSubject,
    };
  }

  return null;
}

export function resolveM02HostSessionId(): string | null {
  const env = import.meta.env as { VITE_M02_HOST_SESSION_ID?: string };
  const fromEnv = (env.VITE_M02_HOST_SESSION_ID || "").trim();
  if (fromEnv) {
    return fromEnv;
  }

  const windowContext = (globalThis as unknown as M02RuntimeWindow).__M02_SUBJECT_CONTEXT__;
  const fromWindow = (windowContext?.hostSessionId || "").trim();
  return fromWindow || null;
}

export function renderErrorFromResponse(status: number): {
  state: "ERROR" | "DEGRADED";
  message: string;
} {
  if (status === 401) {
    return {
      state: "ERROR",
      message: "未授权（401）：请校验身份上下文与签发凭证。",
    };
  }
  if (status === 403) {
    return {
      state: "ERROR",
      message: "无权访问该资源或资源不可用。",
    };
  }
  if (status === 404) {
    return {
      state: "ERROR",
      message: "服务不可达或 Runtime 投影未能正确响应。",
    };
  }
  if (status === 409 || status === 410 || status === 500) {
    return {
      state: "DEGRADED",
      message: `${status}：服务暂时受阻，请重试或刷新状态。`,
    };
  }
  return {
    state: "DEGRADED",
    message: `服务返回异常码：${status}。请稍后重试。`,
  };
}

export function createM02Headers(subjects: M02SubjectContext): Record<string, string> {
  return {
    "X-Tenant-Id": subjects.tenantId,
    "X-Human-Subject": subjects.humanSubject,
    "X-Employee-Subject": subjects.employeeSubject,
  };
}
