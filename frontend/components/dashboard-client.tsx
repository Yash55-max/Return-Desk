"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Search } from "lucide-react";
import {
  ActionTag,
  EligibilityBadge,
  RiskPill,
  StatusBadge,
} from "./status-badges";
import { formatCurrency, formatShortDate } from "@frontend/lib/format";
import type { ReturnCase } from "@backend/types";

type FilterTab = "all" | "needs_review" | "held" | "auto_approved" | "rejected" | "decided";

export function DashboardClient({ initialCases }: { initialCases: ReturnCase[] }) {
  const router = useRouter();
  const [tab, setTab] = useState<FilterTab>("all");
  const [query, setQuery] = useState("");

  const stats = useMemo(() => {
    const total = initialCases.length;
    const autoApproved = initialCases.filter((c) => c.status === "auto_approved").length;
    const reviewOrHeld = initialCases.filter(
      (c) => c.status === "held" || c.status === "needs_review"
    ).length;
    const recovery = initialCases
      .filter((c) => c.status !== "rejected")
      .reduce((sum, c) => sum + (c.recommendation.options[0]?.netValue || 0), 0);
    return { total, autoApproved, reviewOrHeld, recovery };
  }, [initialCases]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return initialCases.filter((c) => {
      const tabMatch =
        tab === "all"
          ? true
          : tab === "decided"
            ? c.status === "staff_approved" || c.status === "staff_overridden"
            : c.status === tab;
      if (!tabMatch) return false;
      if (!q) return true;
      return (
        c.id.toLowerCase().includes(q) ||
        c.request.orderId.toLowerCase().includes(q) ||
        (c.order?.customerName || "").toLowerCase().includes(q) ||
        (c.order?.product || "").toLowerCase().includes(q)
      );
    });
  }, [initialCases, tab, query]);

  const tabs: { key: FilterTab; label: string; count: number }[] = [
    { key: "all", label: "All", count: initialCases.length },
    {
      key: "needs_review",
      label: "Needs review",
      count: initialCases.filter((c) => c.status === "needs_review").length,
    },
    {
      key: "held",
      label: "Held",
      count: initialCases.filter((c) => c.status === "held").length,
    },
    {
      key: "auto_approved",
      label: "Auto-approved",
      count: initialCases.filter((c) => c.status === "auto_approved").length,
    },
    {
      key: "rejected",
      label: "Rejected",
      count: initialCases.filter((c) => c.status === "rejected").length,
    },
    {
      key: "decided",
      label: "Staff decided",
      count: initialCases.filter(
        (c) => c.status === "staff_approved" || c.status === "staff_overridden"
      ).length,
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">
            Retailer triage queue
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Review flagged claims, inspect vision findings, and approve or override dispositions.
          </p>
        </div>
        <span className="text-xs font-medium text-ink-tertiary tabular-nums">
          {stats.reviewOrHeld} awaiting review
        </span>
      </div>

      {/* Main triage sheet with integrated hairline KPI strip */}
      <section className="rounded-md border border-rule bg-surface">
        <div className="grid grid-cols-2 border-b border-rule sm:grid-cols-4 divide-y divide-rule sm:divide-y-0 sm:divide-x">
          <div className="px-5 py-4">
            <div className="text-xs font-medium text-ink-tertiary">Total cases</div>
            <div className="mt-1 text-2xl font-semibold text-ink tabular-nums">
              {stats.total}
            </div>
          </div>
          <div className="px-5 py-4">
            <div className="text-xs font-medium text-ink-tertiary">Auto-approved</div>
            <div className="mt-1 text-2xl font-semibold text-ok tabular-nums">
              {stats.autoApproved}
            </div>
          </div>
          <div className="px-5 py-4">
            <div className="text-xs font-medium text-ink-tertiary">Held / review</div>
            <div className="mt-1 text-2xl font-semibold text-bad tabular-nums">
              {stats.reviewOrHeld}
            </div>
          </div>
          <div className="px-5 py-4">
            <div className="text-xs font-medium text-ink-tertiary">Est. recovery value</div>
            <div className="mt-1 text-2xl font-semibold text-ink tabular-nums">
              {formatCurrency(stats.recovery)}
            </div>
          </div>
        </div>

        {/* Filter tabs + search bar */}
        <div className="flex flex-col justify-between gap-3 border-b border-rule px-5 py-3 lg:flex-row lg:items-center">
          <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Filter cases by status">
            {tabs.map((t) => {
              const active = tab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(t.key)}
                  className={`inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? "bg-accent-soft text-accent-ink"
                      : "text-ink-secondary hover:bg-canvas hover:text-ink"
                  }`}
                >
                  <span>{t.label}</span>
                  <span
                    className={`rounded-sm px-1.5 py-0.5 text-xs tabular-nums ${
                      active ? "bg-surface text-accent-ink" : "bg-surface-muted text-ink-tertiary"
                    }`}
                  >
                    {t.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-tertiary" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search case, order, customer..."
              aria-label="Search triage queue"
              className="h-9 w-full rounded-sm border border-rule-strong bg-surface pl-8 pr-3 text-sm text-ink focus:border-accent"
            />
          </div>
        </div>

        {/* Dense hairline triage table */}
        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-ink">No matching return cases</p>
            <p className="mt-1 text-xs text-ink-secondary">
              Try clearing your filter or submit a new claim from the intake portal.
            </p>
            <button
              type="button"
              onClick={() => {
                setTab("all");
                setQuery("");
              }}
              className="mt-3 rounded-sm border border-rule-strong px-3 py-1.5 text-xs font-semibold text-ink hover:bg-canvas"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="border-b border-rule bg-canvas text-xs font-semibold text-ink-tertiary">
                <tr>
                  <th className="px-5 py-2.5">Case ID</th>
                  <th className="px-3 py-2.5">Customer / Order</th>
                  <th className="px-3 py-2.5">Product</th>
                  <th className="px-3 py-2.5">Eligibility</th>
                  <th className="px-3 py-2.5">Risk score</th>
                  <th className="px-3 py-2.5">Recommended</th>
                  <th className="px-3 py-2.5 text-right">Est. recovery</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-5 py-2.5 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {filtered.map((c) => {
                  const topNet = c.recommendation.options[0]?.netValue || 0;
                  return (
                    <tr
                      key={c.id}
                      onClick={() => router.push(`/retailer/cases/${c.id}`)}
                      className="cursor-pointer transition-colors hover:bg-canvas"
                    >
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-1.5">
                          <Link
                            href={`/retailer/cases/${c.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="font-mono text-xs font-semibold text-accent-ink hover:underline"
                          >
                            {c.id}
                          </Link>
                          {c.synthetic && (
                            <span className="rounded-sm bg-surface-muted px-1.5 py-0.5 text-xs font-medium text-ink-tertiary">
                              Seed
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-ink-tertiary">
                          {formatShortDate(c.createdAt)}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="text-sm font-medium text-ink">
                          {c.order?.customerName || c.request.customerId}
                        </div>
                        <div className="font-mono text-xs text-ink-tertiary">
                          {c.request.orderId}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="max-w-[210px] truncate text-sm text-ink">
                          {c.order?.product || "—"}
                        </div>
                        <div className="text-xs text-ink-tertiary capitalize">
                          {c.damage.damageType} · sev {c.damage.severity}/10
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <EligibilityBadge verdict={c.eligibility.verdict} />
                      </td>
                      <td className="px-3 py-3">
                        <RiskPill score={c.fraud.riskScore} level={c.fraud.level} />
                      </td>
                      <td className="px-3 py-3">
                        <ActionTag action={c.recommendation.action} />
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-xs font-semibold text-ink tabular-nums">
                        {c.status === "rejected"
                          ? "—"
                          : formatCurrency(topNet, c.order?.currency || "INR")}
                      </td>
                      <td className="px-3 py-3">
                        <StatusBadge status={c.status} />
                      </td>
                      <td className="px-5 py-3 text-right">
                        <Link
                          href={`/retailer/cases/${c.id}`}
                          onClick={(e) => e.stopPropagation()}
                          aria-label={`Inspect case ${c.id}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-sm bg-surface-muted text-ink-secondary transition-colors hover:bg-accent-soft hover:text-accent-ink"
                        >
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
