"use client";

import { useMemo } from "react";
import { ArrowRight } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatCurrency, labelAction } from "@frontend/lib/format";
import type { Action, CaseStatus, ReturnCase, ReturnReason } from "@backend/types";

const STATUS_META: {
  key: CaseStatus;
  label: string;
  color: string;
}[] = [
  { key: "auto_approved", label: "Auto-approved", color: "var(--ok-fill)" },
  { key: "staff_approved", label: "Staff approved", color: "#3b9b6d" },
  { key: "needs_review", label: "Needs review", color: "#d99200" },
  { key: "held", label: "Held / Fraud", color: "var(--bad-fill)" },
  { key: "rejected", label: "Rejected", color: "#7f877e" },
  { key: "staff_overridden", label: "Overridden", color: "var(--chart-bar-active)" },
];

const REASON_LABELS: { key: ReturnReason; label: string }[] = [
  { key: "damaged", label: "Damaged" },
  { key: "defective", label: "Defective" },
  { key: "wrong_item", label: "Wrong item" },
  { key: "warranty", label: "Warranty" },
  { key: "changed_mind", label: "Changed mind" },
];

const ACTION_ORDER: Action[] = ["restock", "refurbish_resell", "repair", "recycle"];

function KpiRing({
  value,
  max = 100,
  color,
  centerLabel,
  subLabel,
  ariaLabel,
}: {
  value: number;
  max?: number;
  color: string;
  centerLabel: string;
  subLabel?: string;
  ariaLabel: string;
}) {
  const size = 76;
  const stroke = 7;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  const dashOffset = circumference * (1 - clamped);

  return (
    <div
      className="relative flex h-[76px] w-[76px] shrink-0 items-center justify-center"
      role="img"
      aria-label={ariaLabel}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--chart-line)"
          strokeWidth={stroke}
        />
        {clamped > 0 && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
          />
        )}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center leading-none">
        <span className="text-sm font-semibold text-ink tabular-nums">{centerLabel}</span>
        {subLabel && (
          <span className="mt-0.5 text-[10px] font-medium text-ink-tertiary tabular-nums">
            {subLabel}
          </span>
        )}
      </div>
    </div>
  );
}

function pct(count: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((count / total) * 100);
}

export function RetailerKpiOverview({
  cases,
  onOpenQueue,
  onFilterStatus,
}: {
  cases: ReturnCase[];
  onOpenQueue: () => void;
  onFilterStatus?: (status: "all" | "needs_review" | "held" | "auto_approved" | "rejected" | "decided") => void;
}) {
  const analytics = useMemo(() => {
    const total = cases.length;
    const autoApproved = cases.filter((c) => c.status === "auto_approved").length;
    const staffApproved = cases.filter((c) => c.status === "staff_approved").length;
    const approvedTotal = autoApproved + staffApproved;
    const needsReview = cases.filter((c) => c.status === "needs_review").length;
    const held = cases.filter((c) => c.status === "held").length;
    const reviewOrHeld = needsReview + held;
    const rejected = cases.filter((c) => c.status === "rejected").length;

    const avgRisk =
      total > 0
        ? Math.round(cases.reduce((sum, c) => sum + c.fraud.riskScore, 0) / total)
        : 0;

    const activeCases = cases.filter((c) => c.status !== "rejected");
    const currency = activeCases[0]?.order?.currency || cases[0]?.order?.currency || "INR";
    const totalRecovery = activeCases.reduce(
      (sum, c) => sum + (c.recommendation.options[0]?.netValue || 0),
      0
    );
    const totalOrderValue = activeCases.reduce(
      (sum, c) => sum + (c.order?.price || 0),
      0
    );
    const recoveryRatio =
      totalOrderValue > 0 ? Math.min(100, Math.round((totalRecovery / totalOrderValue) * 100)) : 0;

    const statusData = STATUS_META.map((meta) => ({
      ...meta,
      count: cases.filter((c) => c.status === meta.key).length,
    }));

    const riskData = [
      {
        key: "low",
        label: "Low risk",
        band: "0–29",
        color: "var(--ok-fill)",
        count: cases.filter((c) => c.fraud.level === "low").length,
      },
      {
        key: "medium",
        label: "Medium risk",
        band: "30–59",
        color: "#d99200",
        count: cases.filter((c) => c.fraud.level === "medium").length,
      },
      {
        key: "high",
        label: "High risk",
        band: "60–100",
        color: "var(--bad-fill)",
        count: cases.filter((c) => c.fraud.level === "high").length,
      },
    ];

    const dispositionData = ACTION_ORDER.map((action) => {
      const matching = activeCases.filter((c) => c.recommendation.action === action);
      const netValue = Math.round(
        matching.reduce((sum, c) => sum + (c.recommendation.options[0]?.netValue || 0), 0)
      );
      return {
        action,
        label: labelAction(action),
        count: matching.length,
        netValue,
      };
    });
    const maxDispositionNet = Math.max(0, ...dispositionData.map((d) => d.netValue));

    const reasonData = REASON_LABELS.map((r) => ({
      key: r.key,
      label: r.label,
      count: cases.filter((c) => c.request.reason === r.key).length,
    }));

    const highSeverityCount = cases.filter((c) => c.damage.severity >= 6).length;

    return {
      total,
      autoApproved,
      approvedTotal,
      needsReview,
      held,
      reviewOrHeld,
      rejected,
      avgRisk,
      currency,
      totalRecovery,
      totalOrderValue,
      recoveryRatio,
      statusData,
      riskData,
      dispositionData,
      maxDispositionNet,
      reasonData,
      highSeverityCount,
    };
  }, [cases]);

  const sym = analytics.currency.toUpperCase() === "INR" ? "₹" : "$";
  const riskColor =
    analytics.avgRisk >= 60
      ? "var(--bad-fill)"
      : analytics.avgRisk >= 30
        ? "#d99200"
        : "var(--ok-fill)";
  const riskTierLabel =
    analytics.total === 0
      ? "No cases scored yet"
      : analytics.avgRisk >= 60
        ? "High risk band"
        : analytics.avgRisk >= 30
          ? "Medium risk band"
          : "Low risk band";

  const activeStatusSlices = analytics.statusData.filter((d) => d.count > 0);
  const activeRiskSlices = analytics.riskData.filter((d) => d.count > 0);
  const emptyDonut = [{ key: "empty", label: "No cases", count: 1, color: "var(--chart-line)" }];

  return (
    <section
      id="queue-overview"
      className="overflow-hidden rounded-md border border-rule bg-surface"
    >
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule px-5 py-3">
        <div>
          <h2 className="text-sm font-semibold text-ink">Queue KPI overview</h2>
          <p className="text-xs text-ink-tertiary tabular-nums">
            Live metrics computed from {analytics.total} return case{analytics.total === 1 ? "" : "s"} in PostgreSQL
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenQueue}
          className="inline-flex items-center gap-1 text-xs font-semibold text-accent-ink hover:underline"
        >
          Open triage table
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Row 1: 4 KPI Ring Cards */}
      <div className="grid grid-cols-1 divide-y divide-rule border-b border-rule sm:grid-cols-2 xl:grid-cols-4 xl:divide-x xl:divide-y-0">
        <div className="flex items-center gap-4 px-5 py-5 sm:border-r sm:border-rule xl:border-r-0">
          <KpiRing
            value={pct(analytics.approvedTotal, analytics.total)}
            color="var(--ok-fill)"
            centerLabel={`${pct(analytics.approvedTotal, analytics.total)}%`}
            ariaLabel={`Approval rate ${pct(analytics.approvedTotal, analytics.total)} percent`}
          />
          <div className="min-w-0">
            <div className="text-xs font-medium text-ink-tertiary">Approval rate</div>
            <div className="mt-0.5 text-2xl font-semibold text-ink tabular-nums">
              {analytics.approvedTotal}
              <span className="ml-1 text-sm font-normal text-ink-tertiary">
                / {analytics.total}
              </span>
            </div>
            <div className="mt-0.5 text-xs text-ink-secondary tabular-nums">
              {analytics.autoApproved} auto-approved
            </div>
          </div>
        </div>

        <div className="flex items-center gap-4 px-5 py-5">
          <KpiRing
            value={pct(analytics.reviewOrHeld, analytics.total)}
            color="var(--bad-fill)"
            centerLabel={`${pct(analytics.reviewOrHeld, analytics.total)}%`}
            ariaLabel={`Review and hold rate ${pct(analytics.reviewOrHeld, analytics.total)} percent`}
          />
          <div className="min-w-0">
            <div className="text-xs font-medium text-ink-tertiary">Held / needs review</div>
            <div className="mt-0.5 text-2xl font-semibold text-ink tabular-nums">
              {analytics.reviewOrHeld}
              <span className="ml-1 text-sm font-normal text-ink-tertiary">
                / {analytics.total}
              </span>
            </div>
            <div className="mt-0.5 text-xs text-ink-secondary tabular-nums">
              {analytics.held} held · {analytics.needsReview} review
            </div>
          </div>
        </div>

        <div className="flex items-center gap-4 px-5 py-5 sm:border-r sm:border-rule xl:border-r-0">
          <KpiRing
            value={analytics.avgRisk}
            color={riskColor}
            centerLabel={`${analytics.avgRisk}`}
            subLabel="/ 100"
            ariaLabel={`Average fraud risk score ${analytics.avgRisk} out of 100`}
          />
          <div className="min-w-0">
            <div className="text-xs font-medium text-ink-tertiary">Avg. fraud risk</div>
            <div className="mt-0.5 text-2xl font-semibold text-ink tabular-nums">
              {analytics.avgRisk}
              <span className="ml-1 text-sm font-normal text-ink-tertiary">pts</span>
            </div>
            <div className="mt-0.5 text-xs text-ink-secondary">{riskTierLabel}</div>
          </div>
        </div>

        <div className="flex items-center gap-4 px-5 py-5">
          <KpiRing
            value={analytics.recoveryRatio}
            color="var(--chart-bar-active)"
            centerLabel={`${analytics.recoveryRatio}%`}
            ariaLabel={`Net recovery ratio ${analytics.recoveryRatio} percent`}
          />
          <div className="min-w-0">
            <div className="text-xs font-medium text-ink-tertiary">Est. recovery value</div>
            <div className="mt-0.5 truncate text-xl font-semibold text-ink tabular-nums">
              {formatCurrency(analytics.totalRecovery, analytics.currency)}
            </div>
            <div className="mt-0.5 truncate text-xs text-ink-secondary tabular-nums">
              of {formatCurrency(analytics.totalOrderValue, analytics.currency)} order value
            </div>
          </div>
        </div>
      </div>

      {/* Row 2: Status & Fraud Risk Donut Rings */}
      <div className="grid grid-cols-1 divide-y divide-rule border-b border-rule lg:grid-cols-2 lg:divide-x lg:divide-y-0">
        {/* Status donut */}
        <div className="p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-ink">Case status distribution</h3>
            <span className="text-xs text-ink-tertiary tabular-nums">
              {analytics.total} total
            </span>
          </div>
          <div className="flex flex-col items-center gap-5 sm:flex-row">
            <div className="relative h-[176px] w-[176px] shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={activeStatusSlices.length > 0 ? activeStatusSlices : emptyDonut}
                    dataKey="count"
                    nameKey="label"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={76}
                    paddingAngle={activeStatusSlices.length > 1 ? 2 : 0}
                    stroke="none"
                    isAnimationActive={false}
                  >
                    {(activeStatusSlices.length > 0 ? activeStatusSlices : emptyDonut).map(
                      (entry) => (
                        <Cell key={entry.key} fill={entry.color} />
                      )
                    )}
                  </Pie>
                  {activeStatusSlices.length > 0 && (
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const row = payload[0].payload as (typeof analytics.statusData)[number];
                        return (
                          <div className="rounded-sm border border-rule-strong bg-surface px-2.5 py-1.5 text-xs shadow-sm">
                            <div className="font-semibold text-ink">{row.label}</div>
                            <div className="text-ink-secondary tabular-nums">
                              {row.count} case{row.count === 1 ? "" : "s"} ({pct(row.count, analytics.total)}%)
                            </div>
                          </div>
                        );
                      }}
                    />
                  )}
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-2xl font-semibold text-ink tabular-nums">
                  {analytics.total}
                </span>
                <span className="text-[11px] font-medium text-ink-tertiary">
                  {analytics.total === 0 ? "No cases" : "Cases"}
                </span>
              </div>
            </div>

            <ul className="w-full flex-1 divide-y divide-rule text-xs">
              {analytics.statusData.map((item) => {
                const clickable =
                  onFilterStatus &&
                  (item.key === "auto_approved" ||
                    item.key === "needs_review" ||
                    item.key === "held" ||
                    item.key === "rejected" ||
                    item.key === "staff_approved" ||
                    item.key === "staff_overridden");
                const targetFilter =
                  item.key === "staff_approved" || item.key === "staff_overridden"
                    ? "decided"
                    : item.key;

                return (
                  <li key={item.key}>
                    <button
                      type="button"
                      disabled={!clickable}
                      onClick={() => clickable && onFilterStatus(targetFilter)}
                      className={`flex w-full items-center justify-between gap-3 py-2 text-left ${
                        clickable ? "transition-colors hover:bg-canvas" : ""
                      }`}
                    >
                      <span className="inline-flex items-center gap-2 text-ink">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: item.color }}
                        />
                        {item.label}
                      </span>
                      <span className="font-mono text-ink-secondary tabular-nums">
                        {item.count}{" "}
                        <span className="text-ink-tertiary">
                          ({pct(item.count, analytics.total)}%)
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>

        {/* Fraud risk tiers donut */}
        <div className="p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-ink">Fraud risk breakdown</h3>
            <span className="text-xs text-ink-tertiary tabular-nums">
              {analytics.highSeverityCount} severe damage (6+/10)
            </span>
          </div>
          <div className="flex flex-col items-center gap-5 sm:flex-row">
            <div className="relative h-[176px] w-[176px] shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={activeRiskSlices.length > 0 ? activeRiskSlices : emptyDonut}
                    dataKey="count"
                    nameKey="label"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={76}
                    paddingAngle={activeRiskSlices.length > 1 ? 2 : 0}
                    stroke="none"
                    isAnimationActive={false}
                  >
                    {(activeRiskSlices.length > 0 ? activeRiskSlices : emptyDonut).map(
                      (entry) => (
                        <Cell key={entry.key} fill={entry.color} />
                      )
                    )}
                  </Pie>
                  {activeRiskSlices.length > 0 && (
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const row = payload[0].payload as (typeof analytics.riskData)[number];
                        return (
                          <div className="rounded-sm border border-rule-strong bg-surface px-2.5 py-1.5 text-xs shadow-sm">
                            <div className="font-semibold text-ink">
                              {row.label} ({row.band})
                            </div>
                            <div className="text-ink-secondary tabular-nums">
                              {row.count} case{row.count === 1 ? "" : "s"} ({pct(row.count, analytics.total)}%)
                            </div>
                          </div>
                        );
                      }}
                    />
                  )}
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-2xl font-semibold text-ink tabular-nums">
                  {analytics.avgRisk}
                </span>
                <span className="text-[11px] font-medium text-ink-tertiary">
                  Avg score
                </span>
              </div>
            </div>

            <div className="w-full flex-1 space-y-3">
              {analytics.riskData.map((tier) => {
                const share = pct(tier.count, analytics.total);
                return (
                  <div key={tier.key} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="inline-flex items-center gap-2 font-medium text-ink">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: tier.color }}
                        />
                        {tier.label}
                        <span className="font-mono text-[11px] font-normal text-ink-tertiary">
                          {tier.band}
                        </span>
                      </span>
                      <span className="font-mono text-ink-secondary tabular-nums">
                        {tier.count} ({share}%)
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-surface-muted">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${share}%`,
                          backgroundColor: tier.color,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Row 3: Disposition Net Recovery & Return Reason Bar Charts */}
      <div className="grid grid-cols-1 divide-y divide-rule lg:grid-cols-2 lg:divide-x lg:divide-y-0">
        {/* Recovery by disposition */}
        <div className="p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-ink">Net recovery by disposition</h3>
            <span className="text-xs text-ink-tertiary">Non-rejected cases</span>
          </div>
          <div className="relative h-[210px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={analytics.dispositionData}
                layout="vertical"
                margin={{ top: 6, right: 20, left: 6, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--chart-line)" />
                <XAxis
                  type="number"
                  tick={{ fontSize: 11, fill: "var(--chart-axis)" }}
                  axisLine={{ stroke: "var(--chart-line)" }}
                  tickLine={false}
                  tickFormatter={(v) => `${sym}${v}`}
                />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={122}
                  tick={{ fontSize: 12, fill: "var(--chart-label)", fontWeight: 500 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: "var(--chart-cursor)" }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const row = payload[0].payload as (typeof analytics.dispositionData)[number];
                    return (
                      <div className="rounded-sm border border-rule-strong bg-surface px-3 py-2 text-xs shadow-sm">
                        <div className="font-semibold text-ink">{row.label}</div>
                        <div className="mt-0.5 text-ink-secondary tabular-nums">
                          {row.count} case{row.count === 1 ? "" : "s"} ·{" "}
                          <span className="font-semibold text-ink">
                            {formatCurrency(row.netValue, analytics.currency)}
                          </span>
                        </div>
                      </div>
                    );
                  }}
                />
                <Bar dataKey="netValue" radius={[0, 4, 4, 0]} barSize={20} isAnimationActive={false}>
                  {analytics.dispositionData.map((entry) => (
                    <Cell
                      key={entry.action}
                      fill={
                        entry.netValue > 0 && entry.netValue === analytics.maxDispositionNet
                          ? "var(--chart-bar-active)"
                          : "var(--chart-bar-muted)"
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
            {analytics.totalRecovery === 0 && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center pl-[122px]">
                <span className="rounded-sm border border-rule bg-surface/90 px-2.5 py-1 text-xs text-ink-tertiary">
                  No recovery value yet
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Return reasons volume */}
        <div className="p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-ink">Cases by return reason</h3>
            <span className="text-xs text-ink-tertiary tabular-nums">
              {analytics.rejected} rejected
            </span>
          </div>
          <div className="relative h-[210px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={analytics.reasonData}
                margin={{ top: 8, right: 12, left: -18, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--chart-line)" />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: "var(--chart-label)" }}
                  axisLine={{ stroke: "var(--chart-line)" }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: "var(--chart-axis)" }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: "var(--chart-cursor)" }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const row = payload[0].payload as (typeof analytics.reasonData)[number];
                    return (
                      <div className="rounded-sm border border-rule-strong bg-surface px-3 py-2 text-xs shadow-sm">
                        <div className="font-semibold text-ink">{row.label}</div>
                        <div className="mt-0.5 text-ink-secondary tabular-nums">
                          {row.count} case{row.count === 1 ? "" : "s"} ({pct(row.count, analytics.total)}%)
                        </div>
                      </div>
                    );
                  }}
                />
                <Bar dataKey="count" radius={[4, 4, 0, 0]} barSize={30} isAnimationActive={false}>
                  {analytics.reasonData.map((entry, idx) => (
                    <Cell
                      key={entry.key}
                      fill={
                        entry.count === 0
                          ? "var(--chart-line)"
                          : idx === 0
                            ? "var(--bad-fill)"
                            : idx === 1
                              ? "#d99200"
                              : idx === 2
                                ? "var(--chart-bar-active)"
                                : "var(--ok-fill)"
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
            {analytics.total === 0 && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <span className="rounded-sm border border-rule bg-surface/90 px-2.5 py-1 text-xs text-ink-tertiary">
                  Submit a return to populate chart
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
