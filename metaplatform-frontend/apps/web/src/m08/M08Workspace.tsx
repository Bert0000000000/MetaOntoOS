import { type ReactElement, useMemo } from "react";

import type { RenderingState } from "../foundation/rendering-state";
import {
  LifecycleWorkspace,
  type WorkspaceSubjectContext,
} from "../lifecycle/LifecycleWorkspace";

type M08WorkspaceProps = {
  apiPath: string;
  workspaceName: string;
  onWorkspaceStateChange: (state: RenderingState, message: string) => void;
};

type M08RuntimeWindow = Window & {
  __M08_SUBJECT_CONTEXT__?: Partial<WorkspaceSubjectContext>;
};

const SUPPORTED_COLLECTIONS = [
  "mcpserverdefinition",
  "mcpserverinstance",
  "tooldefinition",
  "resourcedefinition",
  "promptdefinition",
  "schemasnapshot",
  "authprofilecredentialbinding",
  "mcproute",
  "capabilitycatalogprojection",
  "consumerbinding",
  "mcpcompatibilitytest",
] as const;

function resolveM08Subjects(): WorkspaceSubjectContext | null {
  const env = import.meta.env as {
    VITE_M08_TENANT_ID?: string;
    VITE_M08_HUMAN_SUBJECT?: string;
    VITE_M08_EMPLOYEE_SUBJECT?: string;
  };
  const fromEnv = {
    tenantId: (env.VITE_M08_TENANT_ID || "").trim(),
    humanSubject: (env.VITE_M08_HUMAN_SUBJECT || "").trim(),
    employeeSubject: (env.VITE_M08_EMPLOYEE_SUBJECT || "").trim(),
  };
  if (fromEnv.tenantId && fromEnv.humanSubject && fromEnv.employeeSubject) {
    return fromEnv;
  }

  const injected = (globalThis as unknown as M08RuntimeWindow).__M08_SUBJECT_CONTEXT__;
  if (injected?.tenantId && injected.humanSubject && injected.employeeSubject) {
    return {
      tenantId: injected.tenantId,
      humanSubject: injected.humanSubject,
      employeeSubject: injected.employeeSubject,
    };
  }
  return null;
}

export function M08Workspace(props: M08WorkspaceProps): ReactElement {
  const subjects = useMemo(() => resolveM08Subjects(), []);
  return (
    <LifecycleWorkspace
      {...props}
      moduleCode="M08"
      defaultScope="mcp"
      primaryCollection="mcpserverdefinition"
      supportedCollections={SUPPORTED_COLLECTIONS}
      entityLabel="MCP 服务器定义"
      subjects={subjects}
      missingContextMessage="未配置 M08 联调身份上下文，请设置 VITE_M08_* 环境变量。"
    />
  );
}
