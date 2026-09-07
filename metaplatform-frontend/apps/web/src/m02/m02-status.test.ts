import { afterEach, describe, expect, it } from "vitest";

import {
  createM02Headers,
  renderErrorFromResponse,
  resolveM02HostSessionId,
  resolveM02Subjects,
  type M02SubjectContext,
} from "./m02-status";

type WindowWithM02 = typeof globalThis & {
  __M02_SUBJECT_CONTEXT__?: {
    tenantId?: string;
    humanSubject?: string;
    employeeSubject?: string;
    hostSessionId?: string;
  };
};

const WINDOW_CONTEXT = globalThis as WindowWithM02;

describe("m02-status utils", () => {
  afterEach(() => {
    delete WINDOW_CONTEXT.__M02_SUBJECT_CONTEXT__;
  });

  it("creates headers from M02 subject context", () => {
    const subjects: M02SubjectContext = {
      tenantId: "tenant-1",
      humanSubject: "human-1",
      employeeSubject: "employee-1",
    };

    expect(createM02Headers(subjects)).toEqual({
      "X-Tenant-Id": "tenant-1",
      "X-Human-Subject": "human-1",
      "X-Employee-Subject": "employee-1",
    });
  });

  it("prefers environment context and falls back to window injection", () => {
    WINDOW_CONTEXT.__M02_SUBJECT_CONTEXT__ = {
      tenantId: "tenant-window",
      humanSubject: "human-window",
      employeeSubject: "employee-window",
    };

    const context = resolveM02Subjects();

    expect(context).toEqual({
      tenantId: "tenant-window",
      humanSubject: "human-window",
      employeeSubject: "employee-window",
    });
  });

  it("resolves the host session reference from window context", () => {
    WINDOW_CONTEXT.__M02_SUBJECT_CONTEXT__ = {
      hostSessionId: "host-session-window",
    };

    expect(resolveM02HostSessionId()).toBe("host-session-window");
  });

  it("returns no host session reference when runtime context is missing", () => {
    expect(resolveM02HostSessionId()).toBeNull();
  });

  it("returns null when M02 identity context is missing", () => {
    expect(resolveM02Subjects()).toBeNull();
  });

  it("maps API status codes for M02 probe responses", () => {
    expect(renderErrorFromResponse(401)).toEqual({
      state: "ERROR",
      message: "未授权（401）：请校验身份上下文与签发凭证。",
    });
    expect(renderErrorFromResponse(403)).toEqual({
      state: "ERROR",
      message: "无权访问该资源或资源不可用。",
    });
    expect(renderErrorFromResponse(404)).toEqual({
      state: "ERROR",
      message: "服务不可达或 Runtime 投影未能正确响应。",
    });
    expect(renderErrorFromResponse(409)).toEqual({
      state: "DEGRADED",
      message: "409：服务暂时受阻，请重试或刷新状态。",
    });
    expect(renderErrorFromResponse(410)).toEqual({
      state: "DEGRADED",
      message: "410：服务暂时受阻，请重试或刷新状态。",
    });
    expect(renderErrorFromResponse(500)).toEqual({
      state: "DEGRADED",
      message: "500：服务暂时受阻，请重试或刷新状态。",
    });
    expect(renderErrorFromResponse(502)).toEqual({
      state: "DEGRADED",
      message: "服务返回异常码：502。请稍后重试。",
    });
  });
});
