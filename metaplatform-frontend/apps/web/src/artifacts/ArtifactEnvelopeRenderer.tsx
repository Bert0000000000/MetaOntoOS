import type { ReactElement } from "react";

export type ArtifactDigest = string;

export type ArtifactEvidence = Readonly<{
  label: string;
  digest: ArtifactDigest;
}>;

/**
 * Server DTO projection for 7A, not the backend ArtifactEnvelope authority.
 * RFC8785 + SHA-256 recomputation is intentionally deferred to the provider
 * adapter; this renderer only checks typed digest shape and immutable links.
 */
export type ArtifactReport = Readonly<{
  kind: "REPORT";
  digest: ArtifactDigest;
  title: string;
  summary: string;
  evidence: readonly ArtifactEvidence[];
}>;

export type ArtifactPlan = Readonly<{
  kind: "ACTION_PLAN";
  digest: ArtifactDigest;
  evidenceDigest: ArtifactDigest;
  dataSnapshotDigest: ArtifactDigest;
  parameterDigest: ArtifactDigest;
  action: string;
  parameters: Readonly<Record<string, unknown>>;
  expiresAt: string;
}>;

export type ArtifactApproval = Readonly<{
  kind: "APPROVAL";
  digest: ArtifactDigest;
  actionPlanDigest: ArtifactDigest;
  parameterDigest: ArtifactDigest;
  evidenceDigest: ArtifactDigest;
  dataSnapshotDigest: ArtifactDigest;
  approvedBy: string;
  expiresAt: string;
  status: "APPROVED" | "REVOKED";
}>;

export type ArtifactRuntimeContext = Readonly<{
  authorized: boolean;
  riskLevel: "R1" | "R2" | "R3" | "R4";
  authorizationDigest: ArtifactDigest;
  assignmentDigest: ArtifactDigest;
  leaseId: string;
  leaseEpoch: number;
  leaseExpiresAt: string;
}>;

export type ArtifactEnvelopeProjection = Readonly<{
  report: ArtifactReport;
  plan?: ArtifactPlan;
  approval?: ArtifactApproval;
}>;

export type ArtifactEnvelopeRendererProps = Readonly<{
  report: ArtifactReport;
  plan?: ArtifactPlan;
  approval?: ArtifactApproval;
  confirmationContext?: ArtifactRuntimeContext;
  now?: Date;
  onConfirm?: () => void;
}>;

type Validation = Readonly<{
  canConfirm: boolean;
  digestValid: boolean;
  message?: string;
}>;

const DIGEST_PATTERN = /^[a-f0-9]{64}$/;

function isDigest(value: unknown): value is ArtifactDigest {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function validateChain(
  report: ArtifactReport,
  plan: ArtifactPlan | undefined,
  approval: ArtifactApproval | undefined,
  confirmationContext: ArtifactRuntimeContext | undefined,
  now: Date,
): Validation {
  const nowMillis = now instanceof Date ? now.getTime() : Number.NaN;
  if (!Number.isFinite(nowMillis)) {
    return { canConfirm: false, digestValid: true, message: "运行确认时间无效" };
  }

  if (!confirmationContext) {
    return { canConfirm: false, digestValid: true, message: "运行确认上下文缺失" };
  }

  if (confirmationContext.authorized !== true) {
    return { canConfirm: false, digestValid: true, message: "当前运行上下文未获授权" };
  }

  if (confirmationContext.riskLevel !== "R1") {
    return { canConfirm: false, digestValid: true, message: "当前风险等级需要服务端授权" };
  }

  const leaseExpiry =
    typeof confirmationContext.leaseExpiresAt === "string"
      ? new Date(confirmationContext.leaseExpiresAt).getTime()
      : Number.NaN;
  if (
    typeof confirmationContext.leaseId !== "string" ||
    !confirmationContext.leaseId.trim() ||
    typeof confirmationContext.leaseEpoch !== "number" ||
    !Number.isInteger(confirmationContext.leaseEpoch) ||
    confirmationContext.leaseEpoch <= 0 ||
    !Number.isFinite(leaseExpiry) ||
    leaseExpiry <= nowMillis
  ) {
    return { canConfirm: false, digestValid: true, message: "运行 Lease 已过期" };
  }

  if (
    !isDigest(confirmationContext.authorizationDigest) ||
    !isDigest(confirmationContext.assignmentDigest)
  ) {
    return { canConfirm: false, digestValid: false, message: "授权 Digest 格式无效" };
  }

  const reportDigestsValid =
    isDigest(report.digest) &&
    Array.isArray(report.evidence) &&
    report.evidence.every(
      (evidence) =>
        evidence !== null &&
        typeof evidence === "object" &&
        isDigest(evidence.digest),
    );
  if (!reportDigestsValid) {
    return { canConfirm: false, digestValid: false, message: "Artifact Digest 格式无效" };
  }

  if (!plan) {
    return { canConfirm: false, digestValid: true, message: "尚未生成操作计划" };
  }

  if (
    !isDigest(plan.digest) ||
    !isDigest(plan.evidenceDigest) ||
    !isDigest(plan.dataSnapshotDigest) ||
    !isDigest(plan.parameterDigest) ||
    plan.evidenceDigest !== report.digest
  ) {
    return { canConfirm: false, digestValid: false, message: "Artifact Digest 链引用不一致" };
  }

  const planExpiry =
    typeof plan.expiresAt === "string" ? new Date(plan.expiresAt).getTime() : Number.NaN;
  if (!Number.isFinite(planExpiry) || planExpiry <= nowMillis) {
    return { canConfirm: false, digestValid: true, message: "操作计划已过期" };
  }

  if (!approval || approval.status !== "APPROVED") {
    return { canConfirm: false, digestValid: true, message: "尚未获得人工审批" };
  }

  const approvalMatchesPlan =
    isDigest(approval.digest) &&
    isDigest(approval.actionPlanDigest) &&
    isDigest(approval.parameterDigest) &&
    isDigest(approval.evidenceDigest) &&
    isDigest(approval.dataSnapshotDigest) &&
    approval.actionPlanDigest === plan.digest &&
    approval.parameterDigest === plan.parameterDigest &&
    approval.evidenceDigest === plan.evidenceDigest &&
    approval.dataSnapshotDigest === plan.dataSnapshotDigest;
  if (!approvalMatchesPlan) {
    return { canConfirm: false, digestValid: false, message: "计划已变化，需要重新审批" };
  }

  const approvalExpiry =
    typeof approval.expiresAt === "string"
      ? new Date(approval.expiresAt).getTime()
      : Number.NaN;
  if (
    !Number.isFinite(approvalExpiry) ||
    approvalExpiry <= nowMillis
  ) {
    return { canConfirm: false, digestValid: true, message: "人工审批已过期" };
  }

  return { canConfirm: true, digestValid: true };
}

function renderParameters(parameters: Readonly<Record<string, unknown>>): string {
  return JSON.stringify(parameters, null, 2);
}

/**
 * Render an immutable, server-provided artifact-chain projection.
 *
 * This 7A boundary deliberately has no API client and never creates an
 * ActionPlan or recommendation. Confirmation only delegates to the caller
 * after the supplied report/plan/approval links and expiry checks pass.
 */
export function ArtifactEnvelopeRenderer({
  report,
  plan,
  approval,
  confirmationContext,
  now = new Date(),
  onConfirm,
}: ArtifactEnvelopeRendererProps): ReactElement {
  const validation = validateChain(report, plan, approval, confirmationContext, now);
  const evidenceItems = Array.isArray(report.evidence) ? report.evidence : [];

  return (
    <section aria-labelledby="artifact-envelope-title">
      <h2 id="artifact-envelope-title">{report.title}</h2>
      <p>{report.summary}</p>

      <section aria-labelledby="artifact-evidence-title">
        <h3 id="artifact-evidence-title">证据</h3>
        <ul>
          {evidenceItems.map((item) => (
            <li key={item.digest}>
              {item.label}: <code>{item.digest}</code>
            </li>
          ))}
        </ul>
      </section>

      {plan && validation.digestValid ? (
        <section aria-labelledby="artifact-plan-title">
          <h3 id="artifact-plan-title">操作计划</h3>
          <p>
            动作：<code>{plan.action}</code>
          </p>
          <pre>{renderParameters(plan.parameters)}</pre>
        </section>
      ) : null}

      {approval && validation.digestValid ? (
        <section aria-labelledby="artifact-approval-title">
          <h3 id="artifact-approval-title">人工审批</h3>
          <p>审批人：{approval.approvedBy}</p>
          <p>审批 Digest：<code>{approval.digest}</code></p>
        </section>
      ) : null}

      <p role="status" aria-live="polite">
        {validation.message ?? "已通过 Artifact、计划与审批校验"}
      </p>
      <button
        type="button"
        disabled={!validation.canConfirm}
        onClick={() => {
          if (validation.canConfirm) {
            onConfirm?.();
          }
        }}
      >
        确认执行
      </button>
    </section>
  );
}
