import { type ReactElement, useMemo } from "react";

import type { RenderingState } from "../foundation/rendering-state";
import {
  LifecycleWorkspace,
  type WorkspaceSubjectContext,
} from "../lifecycle/LifecycleWorkspace";

type M09WorkspaceProps = {
  apiPath: string;
  workspaceName: string;
  onWorkspaceStateChange: (state: RenderingState, message: string) => void;
};

type M09RuntimeWindow = Window & {
  __M09_SUBJECT_CONTEXT__?: Partial<WorkspaceSubjectContext>;
};

const SUPPORTED_COLLECTIONS = [
  "actiondefinition",
  "actionversion",
  "ontologyactionbinding",
  "actionimplementationbinding",
  "actionriskpolicy",
  "prepostcondition",
  "compensationdefinition",
  "intelligentorchestrationdefinitionversion",
  "orchestrationplan",
  "workflowdefinitionversion",
  "workflownodeedge",
  "triggerschedule",
  "workflowexecution",
  "activityledgerinbox",
] as const;

function resolveM09Subjects(): WorkspaceSubjectContext | null {
  const env = import.meta.env as {
    VITE_M09_TENANT_ID?: string;
    VITE_M09_HUMAN_SUBJECT?: string;
    VITE_M09_EMPLOYEE_SUBJECT?: string;
  };
  const fromEnv = {
    tenantId: (env.VITE_M09_TENANT_ID || "").trim(),
    humanSubject: (env.VITE_M09_HUMAN_SUBJECT || "").trim(),
    employeeSubject: (env.VITE_M09_EMPLOYEE_SUBJECT || "").trim(),
  };
  if (fromEnv.tenantId && fromEnv.humanSubject && fromEnv.employeeSubject) {
    return fromEnv;
  }

  const injected = (globalThis as unknown as M09RuntimeWindow).__M09_SUBJECT_CONTEXT__;
  if (injected?.tenantId && injected.humanSubject && injected.employeeSubject) {
    return {
      tenantId: injected.tenantId,
      humanSubject: injected.humanSubject,
      employeeSubject: injected.employeeSubject,
    };
  }
  return null;
}

export function M09Workspace(props: M09WorkspaceProps): ReactElement {
  const subjects = useMemo(() => resolveM09Subjects(), []);
  return (
    <LifecycleWorkspace
      {...props}
      moduleCode="M09"
      defaultScope="orchestration"
      primaryCollection="actiondefinition"
      supportedCollections={SUPPORTED_COLLECTIONS}
      entityLabel="动作定义"
      subjects={subjects}
      missingContextMessage="未配置 M09 联调身份上下文，请设置 VITE_M09_* 环境变量。"
    />
  );
}
