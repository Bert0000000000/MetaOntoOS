import { type ReactElement, useMemo } from "react";

import type { RenderingState } from "../foundation/rendering-state";
import {
  LifecycleWorkspace,
  type WorkspaceSubjectContext,
} from "../lifecycle/LifecycleWorkspace";

type M12WorkspaceProps = {
  apiPath: string;
  workspaceName: string;
  onWorkspaceStateChange: (state: RenderingState, message: string) => void;
};

type M12RuntimeWindow = Window & {
  __M12_SUBJECT_CONTEXT__?: Partial<WorkspaceSubjectContext>;
};

const SUPPORTED_COLLECTIONS = [
  "humanuser",
  "organizationunit",
  "positiongroup",
  "dynamicrole",
  "permissiondefinition",
  "permissionpackage",
  "policydefinitionversion",
  "serviceprincipal",
  "relationshiptuple",
  "roleassignment",
  "delegationgrant",
  "sodrule",
  "accessreviewcampaign",
  "identitylinksession",
] as const;

function resolveM12Subjects(): WorkspaceSubjectContext | null {
  const env = import.meta.env as {
    VITE_M12_TENANT_ID?: string;
    VITE_M12_HUMAN_SUBJECT?: string;
    VITE_M12_EMPLOYEE_SUBJECT?: string;
  };
  const fromEnv = {
    tenantId: (env.VITE_M12_TENANT_ID || "").trim(),
    humanSubject: (env.VITE_M12_HUMAN_SUBJECT || "").trim(),
    employeeSubject: (env.VITE_M12_EMPLOYEE_SUBJECT || "").trim(),
  };
  if (fromEnv.tenantId && fromEnv.humanSubject && fromEnv.employeeSubject) {
    return fromEnv;
  }

  const injected = (globalThis as unknown as M12RuntimeWindow).__M12_SUBJECT_CONTEXT__;
  if (injected?.tenantId && injected.humanSubject && injected.employeeSubject) {
    return {
      tenantId: injected.tenantId,
      humanSubject: injected.humanSubject,
      employeeSubject: injected.employeeSubject,
    };
  }
  return null;
}

export function M12Workspace(props: M12WorkspaceProps): ReactElement {
  const subjects = useMemo(() => resolveM12Subjects(), []);
  return (
    <LifecycleWorkspace
      {...props}
      moduleCode="M12"
      defaultScope="control"
      primaryCollection="humanuser"
      supportedCollections={SUPPORTED_COLLECTIONS}
      entityLabel="用户"
      subjects={subjects}
      missingContextMessage="未配置 M12 联调身份上下文，请设置 VITE_M12_* 环境变量。"
    />
  );
}
