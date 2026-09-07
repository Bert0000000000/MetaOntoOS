import { type ReactElement, useMemo } from "react";

import type { RenderingState } from "../foundation/rendering-state";
import {
  LifecycleWorkspace,
  type WorkspaceSubjectContext,
} from "../lifecycle/LifecycleWorkspace";

type M13WorkspaceProps = {
  apiPath: string;
  workspaceName: string;
  onWorkspaceStateChange: (state: RenderingState, message: string) => void;
};

type M13RuntimeWindow = Window & {
  __M13_SUBJECT_CONTEXT__?: Partial<WorkspaceSubjectContext>;
};

const SUPPORTED_COLLECTIONS = [
  "tenant",
  "tenantdomainbrand",
  "configschema",
  "configvalueoverride",
  "configrelease",
  "featureflag",
  "quotabudget",
  "dictionarytaxonomy",
  "notificationchannelwebhook",
  "notificationtemplate",
  "themelocale",
  "retentiondataresidencypolicy",
] as const;

function resolveM13Subjects(): WorkspaceSubjectContext | null {
  const env = import.meta.env as {
    VITE_M13_TENANT_ID?: string;
    VITE_M13_HUMAN_SUBJECT?: string;
    VITE_M13_EMPLOYEE_SUBJECT?: string;
  };
  const fromEnv = {
    tenantId: (env.VITE_M13_TENANT_ID || "").trim(),
    humanSubject: (env.VITE_M13_HUMAN_SUBJECT || "").trim(),
    employeeSubject: (env.VITE_M13_EMPLOYEE_SUBJECT || "").trim(),
  };
  if (fromEnv.tenantId && fromEnv.humanSubject && fromEnv.employeeSubject) {
    return fromEnv;
  }

  const injected = (globalThis as unknown as M13RuntimeWindow).__M13_SUBJECT_CONTEXT__;
  if (injected?.tenantId && injected.humanSubject && injected.employeeSubject) {
    return {
      tenantId: injected.tenantId,
      humanSubject: injected.humanSubject,
      employeeSubject: injected.employeeSubject,
    };
  }
  return null;
}

export function M13Workspace(props: M13WorkspaceProps): ReactElement {
  const subjects = useMemo(() => resolveM13Subjects(), []);
  return (
    <LifecycleWorkspace
      {...props}
      moduleCode="M13"
      defaultScope="tenant"
      primaryCollection="tenant"
      supportedCollections={SUPPORTED_COLLECTIONS}
      entityLabel="租户"
      subjects={subjects}
      missingContextMessage="未配置 M13 联调身份上下文，请设置 VITE_M13_* 环境变量。"
    />
  );
}
