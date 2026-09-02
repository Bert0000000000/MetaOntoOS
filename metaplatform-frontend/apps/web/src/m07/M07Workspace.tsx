import { type ReactElement, useMemo } from "react";

import type { RenderingState } from "../foundation/rendering-state";
import {
  LifecycleWorkspace,
  type WorkspaceSubjectContext,
} from "../lifecycle/LifecycleWorkspace";

type M07WorkspaceProps = {
  apiPath: string;
  workspaceName: string;
  onWorkspaceStateChange: (state: RenderingState, message: string) => void;
};

type M07RuntimeWindow = Window & {
  __M07_SUBJECT_CONTEXT__?: Partial<WorkspaceSubjectContext>;
};

const SUPPORTED_COLLECTIONS = [
  "capabilitydefinition",
  "skilldefinition",
  "skillversion",
  "skillinputoutputschema",
  "skilldependencybinding",
  "skilltestsuite",
  "skillevaluationrun",
  "skillpackagerelease",
  "skillconsumerbinding",
] as const;

function resolveM07Subjects(): WorkspaceSubjectContext | null {
  const env = import.meta.env as {
    VITE_M07_TENANT_ID?: string;
    VITE_M07_HUMAN_SUBJECT?: string;
    VITE_M07_EMPLOYEE_SUBJECT?: string;
  };
  const fromEnv = {
    tenantId: (env.VITE_M07_TENANT_ID || "").trim(),
    humanSubject: (env.VITE_M07_HUMAN_SUBJECT || "").trim(),
    employeeSubject: (env.VITE_M07_EMPLOYEE_SUBJECT || "").trim(),
  };
  if (fromEnv.tenantId && fromEnv.humanSubject && fromEnv.employeeSubject) {
    return fromEnv;
  }

  const injected = (globalThis as unknown as M07RuntimeWindow).__M07_SUBJECT_CONTEXT__;
  if (injected?.tenantId && injected.humanSubject && injected.employeeSubject) {
    return {
      tenantId: injected.tenantId,
      humanSubject: injected.humanSubject,
      employeeSubject: injected.employeeSubject,
    };
  }
  return null;
}

export function M07Workspace(props: M07WorkspaceProps): ReactElement {
  const subjects = useMemo(() => resolveM07Subjects(), []);
  return (
    <LifecycleWorkspace
      {...props}
      moduleCode="M07"
      defaultScope="skill-control"
      primaryCollection="skilldefinition"
      supportedCollections={SUPPORTED_COLLECTIONS}
      entityLabel="技能定义"
      subjects={subjects}
      missingContextMessage="未配置 M07 联调身份上下文，请设置 VITE_M07_* 环境变量。"
    />
  );
}

