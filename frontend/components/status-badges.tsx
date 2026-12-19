import { labelAction, labelEligibility, labelStatus } from "@frontend/lib/format";
import type { Action, CaseStatus, ChannelSource, Eligibility, FraudResult } from "@backend/types";

export function StatusBadge({ status }: { status: CaseStatus }) {
  const styles: Record<CaseStatus, string> = {
    auto_approved: "bg-ok-soft text-ok",
    staff_approved: "bg-ok-soft text-ok",
    needs_review: "bg-warn-soft text-warn",
    staff_overridden: "bg-accent-soft text-accent-ink",
    held: "bg-bad-soft text-bad",
    rejected: "bg-bad-soft text-bad",
  };
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-sm px-2 py-0.5 text-xs font-semibold leading-5 ${styles[status]}`}
    >
      {labelStatus(status)}
    </span>
  );
}

export function EligibilityBadge({ verdict }: { verdict: Eligibility }) {
  const styles: Record<Eligibility, string> = {
    eligible: "bg-ok-soft text-ok",
    needs_review: "bg-warn-soft text-warn",
    not_eligible: "bg-bad-soft text-bad",
  };
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-sm px-2 py-0.5 text-xs font-medium leading-5 ${styles[verdict]}`}
    >
      {labelEligibility(verdict)}
    </span>
  );
}

export function RiskPill({
  score,
  level,
}: {
  score: number;
  level: FraudResult["level"];
}) {
  const styles: Record<FraudResult["level"], string> = {
    low: "bg-ok-soft text-ok",
    medium: "bg-warn-soft text-warn",
    high: "bg-bad-soft text-bad",
  };
  const dotColor: Record<FraudResult["level"], string> = {
    low: "bg-ok",
    medium: "bg-warn",
    high: "bg-bad",
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm px-2 py-0.5 text-xs font-semibold leading-5 tabular-nums ${styles[level]}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dotColor[level]}`} aria-hidden="true" />
      <span>{score}</span>
      <span className="font-medium capitalize">{level}</span>
    </span>
  );
}

export function ChannelBadge({ channel }: { channel?: ChannelSource }) {
  const src: ChannelSource = channel || "own_store";
  const styles: Record<ChannelSource, string> = {
    shopsy: "bg-[#EFE6FF] text-[#6023C7]",
    flipkart: "bg-[#E6F0FF] text-[#1252B8]",
    own_store: "bg-surface-muted text-ink-secondary",
  };
  const labels: Record<ChannelSource, string> = {
    shopsy: "Shopsy",
    flipkart: "Flipkart",
    own_store: "Own store",
  };
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-sm px-2 py-0.5 text-[11px] font-semibold leading-4 ${styles[src]}`}
    >
      {labels[src]}
    </span>
  );
}

export function ActionTag({ action }: { action: Action }) {
  const styles: Record<Action, string> = {
    restock: "bg-surface-muted text-ink",
    refurbish_resell: "bg-accent-soft text-accent-ink",
    repair: "bg-accent-soft text-accent-ink",
    recycle: "bg-surface-muted text-ink-secondary",
  };
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-sm px-2 py-0.5 text-xs font-medium leading-5 ${styles[action]}`}
    >
      {labelAction(action)}
    </span>
  );
}
