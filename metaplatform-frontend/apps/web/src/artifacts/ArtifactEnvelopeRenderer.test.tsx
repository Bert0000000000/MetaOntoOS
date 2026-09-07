import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ArtifactEnvelopeRenderer,
  type ArtifactApproval,
  type ArtifactPlan,
  type ArtifactReport,
  type ArtifactRuntimeContext,
} from "./ArtifactEnvelopeRenderer";

const NOW = new Date("2026-09-07T12:00:00.000Z");

const report: ArtifactReport = {
  kind: "REPORT",
  digest: "1".repeat(64),
  title: "订单洞察报告",
  summary: "订单已满足后续处理条件。",
  evidence: [{ label: "订单快照", digest: "e".repeat(64) }],
};

const plan: ArtifactPlan = {
  kind: "ACTION_PLAN",
  digest: "2".repeat(64),
  evidenceDigest: report.digest,
  dataSnapshotDigest: "b".repeat(64),
  parameterDigest: "3".repeat(64),
  action: "follow_up_payment",
  parameters: { orderId: "order-001" },
  expiresAt: "2026-09-07T13:00:00.000Z",
};

const approval: ArtifactApproval = {
  kind: "APPROVAL",
  digest: "4".repeat(64),
  actionPlanDigest: plan.digest,
  parameterDigest: plan.parameterDigest,
  evidenceDigest: plan.evidenceDigest,
  dataSnapshotDigest: plan.dataSnapshotDigest,
  approvedBy: "human-001",
  expiresAt: "2026-09-07T13:00:00.000Z",
  status: "APPROVED",
};

const runtime: ArtifactRuntimeContext = {
  authorized: true,
  riskLevel: "R1",
  authorizationDigest: "5".repeat(64),
  assignmentDigest: "6".repeat(64),
  leaseId: "lease-001",
  leaseEpoch: 1,
  leaseExpiresAt: "2026-09-07T13:00:00.000Z",
};

afterEach(() => cleanup());

describe("ArtifactEnvelopeRenderer", () => {
  it("renders server-provided plan parameters without inventing a recommendation", () => {
    render(
      <ArtifactEnvelopeRenderer
        report={report}
        plan={plan}
        approval={approval}
        confirmationContext={runtime}
        now={NOW}
      />,
    );

    expect(screen.getByText("订单洞察报告")).toBeTruthy();
    expect(screen.getByText("follow_up_payment")).toBeTruthy();
    expect(screen.getByText(/"orderId": "order-001"/)).toBeTruthy();
  });

  it("disables confirmation when the artifact digest link does not match the plan", () => {
    const onConfirm = vi.fn();
    render(
      <ArtifactEnvelopeRenderer
        report={{ ...report, digest: "7".repeat(64) }}
        plan={plan}
        approval={approval}
        confirmationContext={runtime}
        now={NOW}
        onConfirm={onConfirm}
      />,
    );

    const button = screen.getByRole("button", { name: "确认执行" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText("Artifact Digest 链引用不一致")).toBeTruthy();
  });

  it("disables confirmation when plan and approval digests differ", () => {
    render(
      <ArtifactEnvelopeRenderer
        report={report}
        plan={plan}
        approval={{ ...approval, actionPlanDigest: "8".repeat(64) }}
        confirmationContext={runtime}
        now={NOW}
      />,
    );

    const button = screen.getByRole("button", { name: "确认执行" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText("计划已变化，需要重新审批")).toBeTruthy();
  });

  it("disables confirmation when approval is absent or expired", () => {
    const { rerender } = render(
      <ArtifactEnvelopeRenderer
        report={report}
        plan={plan}
        confirmationContext={runtime}
        now={NOW}
      />,
    );

    let button = screen.getByRole("button", { name: "确认执行" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText("尚未获得人工审批")).toBeTruthy();

    rerender(
      <ArtifactEnvelopeRenderer
        report={report}
        plan={plan}
        approval={{ ...approval, expiresAt: "2026-09-07T11:59:00.000Z" }}
        confirmationContext={runtime}
        now={NOW}
      />,
    );

    button = screen.getByRole("button", { name: "确认执行" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText("人工审批已过期")).toBeTruthy();
  });

  it("only invokes the caller callback for a valid approved chain", () => {
    const onConfirm = vi.fn();
    render(
      <ArtifactEnvelopeRenderer
        report={report}
        plan={plan}
        approval={approval}
        confirmationContext={runtime}
        now={NOW}
        onConfirm={onConfirm}
      />,
    );

    const button = screen.getByRole("button", { name: "确认执行" }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    button.click();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith();
  });

  it("fails closed when runtime authorization, risk, or lease context is not valid", () => {
    const { rerender } = render(
      <ArtifactEnvelopeRenderer
        report={report}
        plan={plan}
        approval={approval}
        confirmationContext={{ ...runtime, authorized: false }}
        now={NOW}
      />,
    );
    expect((screen.getByRole("button", { name: "确认执行" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText("当前运行上下文未获授权")).toBeTruthy();

    rerender(
      <ArtifactEnvelopeRenderer
        report={report}
        plan={plan}
        approval={approval}
        confirmationContext={{ ...runtime, riskLevel: "R2" }}
        now={NOW}
      />,
    );
    expect(screen.getByText("当前风险等级需要服务端授权")).toBeTruthy();

    rerender(
      <ArtifactEnvelopeRenderer
        report={report}
        plan={plan}
        approval={approval}
        confirmationContext={{ ...runtime, leaseExpiresAt: "2026-09-07T11:59:00.000Z" }}
        now={NOW}
      />,
    );
    expect(screen.getByText("运行 Lease 已过期")).toBeTruthy();
  });

  it("does not render plan details after a digest link fails", () => {
    render(
      <ArtifactEnvelopeRenderer
        report={report}
        plan={{ ...plan, evidenceDigest: "9".repeat(64) }}
        approval={approval}
        confirmationContext={runtime}
        now={NOW}
      />,
    );

    expect(screen.getByText("Artifact Digest 链引用不一致")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "操作计划" })).toBeNull();
    expect((screen.getByRole("button", { name: "确认执行" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("fails closed for revoked, missing, or malformed approval status and expiry", () => {
    const { rerender } = render(
      <ArtifactEnvelopeRenderer
        report={report}
        plan={plan}
        approval={{ ...approval, status: "REVOKED" }}
        confirmationContext={runtime}
        now={NOW}
      />,
    );
    expect(screen.getByText("尚未获得人工审批")).toBeTruthy();

    rerender(
      <ArtifactEnvelopeRenderer
        report={report}
        plan={plan}
        approval={{ ...approval, status: undefined } as unknown as ArtifactApproval}
        confirmationContext={runtime}
        now={NOW}
      />,
    );
    expect(screen.getByText("尚未获得人工审批")).toBeTruthy();

    rerender(
      <ArtifactEnvelopeRenderer
        report={report}
        plan={plan}
        approval={{ ...approval, expiresAt: "not-a-date" }}
        confirmationContext={runtime}
        now={NOW}
      />,
    );
    expect(screen.getByText("人工审批已过期")).toBeTruthy();
  });

  it("fails closed instead of throwing for malformed runtime DTO values", () => {
    const malformedRuntime = {
      ...runtime,
      leaseId: null,
      leaseEpoch: "1",
      leaseExpiresAt: {},
      authorizationDigest: null,
    } as unknown as ArtifactRuntimeContext;

    render(
      <ArtifactEnvelopeRenderer
        report={report}
        plan={plan}
        approval={approval}
        confirmationContext={malformedRuntime}
        now={NOW}
      />,
    );

    expect((screen.getByRole("button", { name: "确认执行" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText("运行 Lease 已过期")).toBeTruthy();
  });

  it("fails closed instead of throwing when evidence is malformed", () => {
    render(
      <ArtifactEnvelopeRenderer
        report={{ ...report, evidence: null } as unknown as ArtifactReport}
        plan={plan}
        approval={approval}
        confirmationContext={runtime}
        now={NOW}
      />,
    );

    expect(screen.getByText("Artifact Digest 格式无效")).toBeTruthy();
    expect((screen.getByRole("button", { name: "确认执行" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });
});
