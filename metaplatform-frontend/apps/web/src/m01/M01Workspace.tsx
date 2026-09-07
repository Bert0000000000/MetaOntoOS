import { type ReactElement, useMemo } from "react";

import type { RenderingState } from "../foundation/rendering-state";
import {
  LifecycleWorkspace,
  type WorkspaceSubjectContext,
} from "../lifecycle/LifecycleWorkspace";

type M01WorkspaceProps = {
  apiPath: string;
  workspaceName: string;
  onWorkspaceStateChange: (state: RenderingState, message: string) => void;
};

type M01RuntimeWindow = Window & {
  __M01_SUBJECT_CONTEXT__?: Partial<WorkspaceSubjectContext>;
};

const SUPPORTED_COLLECTIONS = [
  "userprofile",
  "userpreferenceset",
  "preferencecandidate",
  "userconsentrecord",
  "usercontextprojection",
  "useremployeerelationship",
  "myworkview",
  "savedviewfavorite",
] as const;

function resolveM01Subjects(): WorkspaceSubjectContext | null {
  const env = import.meta.env as {
    VITE_M01_TENANT_ID?: string;
    VITE_M01_HUMAN_SUBJECT?: string;
    VITE_M01_EMPLOYEE_SUBJECT?: string;
  };
  const fromEnv = {
    tenantId: (env.VITE_M01_TENANT_ID || "").trim(),
    humanSubject: (env.VITE_M01_HUMAN_SUBJECT || "").trim(),
    employeeSubject: (env.VITE_M01_EMPLOYEE_SUBJECT || "").trim(),
  };
  if (fromEnv.tenantId && fromEnv.humanSubject && fromEnv.employeeSubject) {
    return fromEnv;
  }

  const injected = (globalThis as unknown as M01RuntimeWindow).__M01_SUBJECT_CONTEXT__;
  if (injected?.tenantId && injected.humanSubject && injected.employeeSubject) {
    return {
      tenantId: injected.tenantId,
      humanSubject: injected.humanSubject,
      employeeSubject: injected.employeeSubject,
    };
  }
  return null;
}

export function M01Workspace(props: M01WorkspaceProps): ReactElement {
  const subjects = useMemo(() => resolveM01Subjects(), []);
  return (
    <LifecycleWorkspace
      {...props}
      moduleCode="M01"
      defaultScope="identity"
      primaryCollection="userprofile"
      supportedCollections={SUPPORTED_COLLECTIONS}
      entityLabel="用户画像"
      subjects={subjects}
      missingContextMessage="未配置 M01 联调身份上下文，请设置 VITE_M01_* 环境变量。"
    />
  );
}
