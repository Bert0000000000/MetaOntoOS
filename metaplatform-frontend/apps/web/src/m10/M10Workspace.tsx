import { type ReactElement, useMemo } from "react";

import type { RenderingState } from "../foundation/rendering-state";
import {
  LifecycleWorkspace,
  type WorkspaceSubjectContext,
} from "../lifecycle/LifecycleWorkspace";

type M10WorkspaceProps = {
  apiPath: string;
  workspaceName: string;
  onWorkspaceStateChange: (state: RenderingState, message: string) => void;
};

type M10RuntimeWindow = Window & {
  __M10_SUBJECT_CONTEXT__?: Partial<WorkspaceSubjectContext>;
};

const SUPPORTED_COLLECTIONS = [
  "datasourcedefinition",
  "dataconnector",
  "dataconnection",
  "dataassetdataset",
  "dataproduct",
] as const;

function resolveM10Subjects(): WorkspaceSubjectContext | null {
  const env = import.meta.env as {
    VITE_M10_TENANT_ID?: string;
    VITE_M10_HUMAN_SUBJECT?: string;
    VITE_M10_EMPLOYEE_SUBJECT?: string;
  };
  const fromEnv = {
    tenantId: (env.VITE_M10_TENANT_ID || "").trim(),
    humanSubject: (env.VITE_M10_HUMAN_SUBJECT || "").trim(),
    employeeSubject: (env.VITE_M10_EMPLOYEE_SUBJECT || "").trim(),
  };
  if (fromEnv.tenantId && fromEnv.humanSubject && fromEnv.employeeSubject) {
    return fromEnv;
  }

  const injected = (globalThis as unknown as M10RuntimeWindow).__M10_SUBJECT_CONTEXT__;
  if (injected?.tenantId && injected.humanSubject && injected.employeeSubject) {
    return {
      tenantId: injected.tenantId,
      humanSubject: injected.humanSubject,
      employeeSubject: injected.employeeSubject,
    };
  }
  return null;
}

export function M10Workspace(props: M10WorkspaceProps): ReactElement {
  const subjects = useMemo(() => resolveM10Subjects(), []);
  return (
    <LifecycleWorkspace
      {...props}
      moduleCode="M10"
      defaultScope="data"
      primaryCollection="datasourcedefinition"
      supportedCollections={SUPPORTED_COLLECTIONS}
      entityLabel="数据知识条目"
      subjects={subjects}
      missingContextMessage="未配置 M10 联调身份上下文，请设置 VITE_M10_* 环境变量。"
    />
  );
}
