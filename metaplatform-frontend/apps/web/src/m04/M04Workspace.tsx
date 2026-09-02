import { type ReactElement, useMemo } from "react";

import type { RenderingState } from "../foundation/rendering-state";
import {
  LifecycleWorkspace,
  type WorkspaceSubjectContext,
} from "../lifecycle/LifecycleWorkspace";

type M04WorkspaceProps = {
  apiPath: string;
  workspaceName: string;
  onWorkspaceStateChange: (state: RenderingState, message: string) => void;
};

type M04RuntimeWindow = Window & {
  __M04_SUBJECT_CONTEXT__?: Partial<WorkspaceSubjectContext>;
};

const SUPPORTED_COLLECTIONS = [
  "applicationdefinition",
  "applicationversionmanifest",
  "applicationpackagerelease",
  "templatedefinitionversion",
  "outputprofile",
  "pageformdashboard",
  "mcpappuiextension",
  "pluginconnector",
  "marketplaceentry",
  "applicationinstallplan",
  "applicationinstance",
  "subscriptionreview",
] as const;

function resolveM04Subjects(): WorkspaceSubjectContext | null {
  const env = import.meta.env as {
    VITE_M04_TENANT_ID?: string;
    VITE_M04_HUMAN_SUBJECT?: string;
    VITE_M04_EMPLOYEE_SUBJECT?: string;
  };
  const fromEnv = {
    tenantId: (env.VITE_M04_TENANT_ID || "").trim(),
    humanSubject: (env.VITE_M04_HUMAN_SUBJECT || "").trim(),
    employeeSubject: (env.VITE_M04_EMPLOYEE_SUBJECT || "").trim(),
  };
  if (fromEnv.tenantId && fromEnv.humanSubject && fromEnv.employeeSubject) {
    return fromEnv;
  }

  const injected = (globalThis as unknown as M04RuntimeWindow).__M04_SUBJECT_CONTEXT__;
  if (injected?.tenantId && injected.humanSubject && injected.employeeSubject) {
    return {
      tenantId: injected.tenantId,
      humanSubject: injected.humanSubject,
      employeeSubject: injected.employeeSubject,
    };
  }
  return null;
}

export function M04Workspace(props: M04WorkspaceProps): ReactElement {
  const subjects = useMemo(() => resolveM04Subjects(), []);
  return (
    <LifecycleWorkspace
      {...props}
      moduleCode="M04"
      defaultScope="application-control"
      primaryCollection="applicationdefinition"
      supportedCollections={SUPPORTED_COLLECTIONS}
      entityLabel="应用定义"
      subjects={subjects}
      missingContextMessage="未配置 M04 联调身份上下文，请设置 VITE_M04_* 环境变量。"
    />
  );
}

