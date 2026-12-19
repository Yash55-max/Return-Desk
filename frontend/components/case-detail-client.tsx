"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Fingerprint,
  Loader2,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { MarkdownReport } from "./markdown-report";
import { NetValueChart } from "./net-value-chart";
import {
  ActionTag,
  EligibilityBadge,
  RiskPill,
  StatusBadge,
} from "./status-badges";
import { formatCurrency, formatShortDate, labelAction, labelReason } from "@frontend/lib/format";
import type { Action, ReturnCase } from "@backend/types";

export function CaseDetailClient({ initialCase }: { initialCase: ReturnCase }) {
  const [data, setData] = useState<ReturnCase>(initialCase);
  const [overrideAction, setOverrideAction] = useState<Action>(
    initialCase.recommendation.action
  );
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"approve" | "override" | "escalate" | null>(null);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const submitDecision = async (decision: "approve" | "override" | "escalate") => {
    setBusy(decision);
    setFeedback(null);
    try {
      const res = await fetch(`/api/returns/${data.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          overrideAction: decision === "override" ? overrideAction : undefined,
          note: note.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save decision");
      setData(json as ReturnCase);
      setNote("");
      setFeedback({
        type: "ok",
        text:
          decision === "approve"
            ? "Case approved and logged."
            : decision === "override"
              ? `Disposition overridden to ${labelAction(overrideAction)}.`
              : "Case escalated and held for loss prevention.",
      });
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Could not update case",
      });
    } finally {
      setBusy(null);
    }
  };

  const severityPct = Math.min(100, Math.max(0, (data.damage.severity / 10) * 100));
  const severityBarColor =
    data.damage.severity >= 7
      ? "bg-bad"
      : data.damage.severity >= 4
        ? "bg-warn"
        : "bg-ok";

  return (
    <div className="space-y-5">
      {/* Header bar */}
      <div className="flex flex-col justify-between gap-4 border-b border-rule pb-4 sm:flex-row sm:items-center">
        <div className="space-y-1.5">
          <Link
            href="/retailer"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent-ink hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to triage queue
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-mono text-xl font-semibold tracking-tight text-ink">
              {data.id}
            </h1>
            <StatusBadge status={data.status} />
            <RiskPill score={data.fraud.riskScore} level={data.fraud.level} />
            {data.synthetic && (
              <span className="rounded-sm bg-surface-muted px-2 py-0.5 text-xs font-medium text-ink-tertiary">
                Seeded demo case
              </span>
            )}
          </div>
          <p className="text-xs text-ink-secondary">
            {data.order?.product} · Order{" "}
            <span className="font-mono text-ink">{data.request.orderId}</span> ·{" "}
            {data.order?.customerName} · Filed {formatShortDate(data.createdAt)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 sm:text-right">
          <div>
            <div className="text-xs text-ink-tertiary">Order value</div>
            <div className="font-mono text-sm font-semibold text-ink tabular-nums">
              {formatCurrency(data.order?.price || 0, data.order?.currency || "INR")}
            </div>
          </div>
          <div className="h-7 w-px bg-rule" aria-hidden="true" />
          <div>
            <div className="text-xs text-ink-tertiary">Recommended</div>
            <div className="mt-0.5">
              <ActionTag action={data.recommendation.action} />
            </div>
          </div>
        </div>
      </div>

      {/* Top row: balanced 2-column evidence + AI report & staff decision above the fold */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* LEFT: Uploaded images & Vision damage analysis */}
        <section className="rounded-md border border-rule bg-surface lg:col-span-5">
          <div className="flex items-center justify-between border-b border-rule px-5 py-3">
            <h2 className="text-sm font-semibold text-ink">Visual evidence</h2>
            <span className="text-xs font-medium text-ink-tertiary">
              {data.damage.source === "gemini" ? "Gemini Vision" : "Deterministic fallback"}
            </span>
          </div>

          <div className="space-y-4 p-5">
            {data.request.imageDataUrls.map((src, idx) => (
              <div key={idx} className="overflow-hidden rounded-sm bg-surface-muted">
                <div className="aspect-[4/3] w-full">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={src}
                    alt={`Evidence photo ${idx + 1} for ${data.id}`}
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="flex items-center justify-between bg-canvas px-3 py-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 text-ink-secondary">
                    <Fingerprint className="h-3.5 w-3.5 text-ink-tertiary" />
                    dHash
                  </span>
                  <span className="font-mono font-medium text-ink">
                    {data.imageHashes[idx] || "—"}
                  </span>
                </div>
              </div>
            ))}

            {data.fraud.matchedImageInfo && (
              <div className="flex items-start gap-2 rounded-sm bg-bad-soft px-3.5 py-2.5 text-xs text-bad">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <span className="font-semibold">Duplicate image detected:</span>{" "}
                  matched{" "}
                  <span className="font-mono font-semibold">
                    {data.fraud.matchedImageInfo.matchedOrderId}
                  </span>{" "}
                  (Hamming distance{" "}
                  <span className="font-mono font-semibold">
                    {data.fraud.matchedImageInfo.hammingDistance}
                  </span>
                  ).
                </div>
              </div>
            )}

            <div className="space-y-3 border-t border-rule pt-4">
              <div>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-ink">Damage severity</span>
                  <span className="font-mono font-semibold text-ink tabular-nums">
                    {data.damage.severity}/10 ·{" "}
                    <span className="capitalize">{data.damage.damageType}</span>
                  </span>
                </div>
                <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-surface-muted">
                  <div
                    className={`h-full ${severityBarColor}`}
                    style={{ width: `${severityPct}%` }}
                  />
                </div>
              </div>

              {data.invoiceVerification && (
                <div
                  className={`flex items-start gap-2 rounded-sm px-3.5 py-2.5 text-xs ${
                    data.invoiceVerification.verified
                      ? "bg-ok-soft text-ok"
                      : "bg-bad-soft text-bad"
                  }`}
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <span className="font-semibold">
                      Invoice {data.invoiceVerification.verified ? "verified" : "mismatch"}:
                    </span>{" "}
                    {data.invoiceVerification.summary}
                  </div>
                </div>
              )}

              <p className="text-sm leading-5 text-ink-secondary">
                {data.damage.summary}
              </p>

              <dl className="grid grid-cols-2 gap-3 border-t border-rule pt-3 text-xs">
                <div>
                  <dt className="text-ink-tertiary">Claim vs. photo</dt>
                  <dd
                    className={`mt-0.5 font-semibold ${
                      data.damage.descriptionMatchesImage ? "text-ok" : "text-bad"
                    }`}
                  >
                    {data.damage.descriptionMatchesImage ? "Consistent" : "Mismatch"}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-tertiary">Invoice product</dt>
                  <dd
                    className={`mt-0.5 font-semibold ${
                      data.damage.productMatchesInvoice !== false ? "text-ok" : "text-bad"
                    }`}
                  >
                    {data.damage.productMatchesInvoice !== false
                      ? "Matched"
                      : `Mismatch (${data.damage.detectedProduct || "other"})`}
                  </dd>
                </div>
                <div className="col-span-2 pt-1">
                  <dt className="text-ink-tertiary">
                    Customer claim ({labelReason(data.request.reason)})
                  </dt>
                  <dd className="mt-0.5 leading-5 text-ink">
                    &ldquo;{data.request.description}&rdquo;
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </section>

        {/* RIGHT: AI Staff report + Decision controls */}
        <section className="flex flex-col rounded-md border border-rule bg-surface lg:col-span-7">
          <div className="flex items-center justify-between border-b border-rule px-5 py-3">
            <h2 className="text-sm font-semibold text-ink">Staff inspection report</h2>
            <span className="text-xs font-medium text-ink-tertiary">
              {data.recommendation.reportSource === "gemini"
                ? "Gemini Live"
                : "Deterministic fallback"}
            </span>
          </div>

          <div className="flex-1 p-5">
            <MarkdownReport content={data.recommendation.report} />
          </div>

          <div className="border-t border-rule bg-canvas px-5 py-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-ink">Staff decision</h3>
              {data.staffDecision && (
                <span className="text-xs text-ink-secondary">
                  Last:{" "}
                  <strong className="capitalize text-ink">
                    {data.staffDecision.status.replace("_", " ")}
                  </strong>{" "}
                  · {formatShortDate(data.staffDecision.decidedAt)}
                </span>
              )}
            </div>

            {data.staffDecision?.note && (
              <p className="text-xs italic text-ink-secondary">
                &ldquo;{data.staffDecision.note}&rdquo; — {data.staffDecision.decidedBy}
              </p>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="overrideAction"
                  className="mb-1 block text-xs font-semibold text-ink"
                >
                  Override disposition
                </label>
                <select
                  id="overrideAction"
                  value={overrideAction}
                  onChange={(e) => setOverrideAction(e.target.value as Action)}
                  className="h-10 w-full rounded-sm border border-rule-strong bg-surface px-3 py-2 text-sm text-ink focus:border-accent"
                >
                  {(["restock", "refurbish_resell", "repair", "recycle"] as Action[]).map(
                    (a) => (
                      <option key={a} value={a}>
                        {labelAction(a)}
                      </option>
                    )
                  )}
                </select>
              </div>

              <div>
                <label
                  htmlFor="staffNote"
                  className="mb-1 block text-xs font-semibold text-ink"
                >
                  Audit note (optional)
                </label>
                <input
                  id="staffNote"
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Reason for decision..."
                  className="h-10 w-full rounded-sm border border-rule-strong bg-surface px-3 py-2 text-sm text-ink focus:border-accent"
                />
              </div>
            </div>

            {feedback && (
              <div
                role="status"
                className={`rounded-sm px-3 py-2 text-xs font-medium ${
                  feedback.type === "ok"
                    ? "bg-ok-soft text-ok"
                    : "bg-bad-soft text-bad"
                }`}
              >
                {feedback.text}
              </div>
            )}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => submitDecision("approve")}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-sm bg-ok-fill px-3 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
              >
                {busy === "approve" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Approve
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => submitDecision("override")}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-sm bg-accent px-3 text-xs font-semibold text-white transition-colors hover:bg-accent-hover disabled:opacity-60"
              >
                {busy === "override" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Override
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => submitDecision("escalate")}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-sm bg-bad-soft px-3 text-xs font-semibold text-bad transition-colors hover:bg-bad-fill hover:text-white disabled:opacity-60"
              >
                {busy === "escalate" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Escalate
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Bottom row: single hairline-divided 3-column inspection ledger */}
      <section className="grid grid-cols-1 divide-y divide-rule rounded-md border border-rule bg-surface lg:grid-cols-3 lg:divide-x lg:divide-y-0">
        {/* Col 1: Policy eligibility */}
        <div className="flex flex-col">
          <div className="flex items-center justify-between border-b border-rule px-5 py-3">
            <h2 className="text-sm font-semibold text-ink">Eligibility rules</h2>
            <EligibilityBadge verdict={data.eligibility.verdict} />
          </div>
          <ul className="flex-1 divide-y divide-rule">
            {data.eligibility.checks.map((chk) => (
              <li key={chk.rule} className="flex items-start gap-2.5 px-5 py-3">
                {chk.passed ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-ok" />
                ) : chk.severity === "soft" ? (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
                ) : (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-bad" />
                )}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-semibold text-ink">{chk.rule}</span>
                    {chk.source && (
                      <span className="rounded-sm bg-canvas px-1.5 py-0.5 text-[10px] font-medium text-ink-tertiary">
                        {chk.source}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-xs leading-5 text-ink-secondary">
                    {chk.detail}
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <div className="space-y-2 bg-canvas px-5 py-3.5 text-xs leading-5 text-ink-secondary">
            <div>
              <span className="font-semibold text-ink">Policy clause: </span>
              {data.eligibility.policyClause}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-tertiary">
              {data.eligibility.resolutionMode && (
                <span>
                  Resolution:{" "}
                  <strong className="text-ink-secondary">
                    {data.eligibility.resolutionMode.replaceAll("_", " ")}
                  </strong>
                </span>
              )}
              {data.eligibility.grievanceAckHours && data.eligibility.grievanceResolveDays && (
                <span>
                  Grievance SLA: {data.eligibility.grievanceAckHours}h ack ·{" "}
                  {data.eligibility.grievanceResolveDays}d resolve
                </span>
              )}
            </div>
            {data.eligibility.policySources && data.eligibility.policySources.length > 0 && (
              <div className="flex flex-wrap gap-x-3 gap-y-1 pt-0.5 text-[11px]">
                {data.eligibility.policySources.map((ref) => (
                  <a
                    key={ref.url}
                    href={ref.url}
                    target="_blank"
                    rel="noreferrer"
                    className="underline decoration-rule underline-offset-2 hover:text-ink"
                  >
                    {ref.title}
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Col 2: Fraud signals + Stage timings */}
        <div className="flex flex-col">
          <div className="flex items-center justify-between border-b border-rule px-5 py-3">
            <h2 className="text-sm font-semibold text-ink">Fraud detection signals</h2>
            <RiskPill score={data.fraud.riskScore} level={data.fraud.level} />
          </div>

          <div className="flex-1">
            {data.fraud.flags.length === 0 ? (
              <div className="flex items-center gap-2 px-5 py-4 text-xs text-ok">
                <CheckCircle2 className="h-4 w-4" />
                <span>No integrity or pattern flags triggered (0/100).</span>
              </div>
            ) : (
              <ul className="divide-y divide-rule">
                {data.fraud.flags.map((flag) => (
                  <li key={flag.code} className="flex items-start justify-between gap-3 px-5 py-3">
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-semibold text-ink">
                        {flag.code}
                      </div>
                      <p className="mt-0.5 text-xs leading-5 text-ink-secondary">
                        {flag.detail}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-sm bg-bad-soft px-1.5 py-0.5 font-mono text-xs font-semibold text-bad tabular-nums">
                      +{flag.weight}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="bg-canvas px-5 py-3.5">
            <h3 className="mb-2 text-xs font-semibold text-ink">Stage timings</h3>
            <ol className="space-y-1.5 text-xs">
              {data.timings.map((t, idx) => (
                <li key={t.stage} className="flex items-center justify-between gap-3">
                  <span className="truncate text-ink-secondary">
                    <span className="mr-1.5 font-mono text-ink-tertiary tabular-nums">
                      {idx + 1}.
                    </span>
                    <strong className="font-medium text-ink">{t.label}</strong> · {t.outcome}
                  </span>
                  <span className="shrink-0 font-mono text-ink-tertiary tabular-nums">
                    {t.durationMs}ms
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </div>

        {/* Col 3: Net recovery chart + table */}
        <div className="flex flex-col">
          <div className="flex items-center justify-between border-b border-rule px-5 py-3">
            <h2 className="text-sm font-semibold text-ink">Net recovery value</h2>
            <span className="text-xs text-ink-tertiary tabular-nums">
              Confidence {Math.round(data.recommendation.confidence * 100)}%
            </span>
          </div>
          <div className="p-4">
            <NetValueChart
              options={data.recommendation.options}
              selectedAction={data.recommendation.action}
              currency={data.order?.currency || "INR"}
            />
          </div>
          <div className="mt-auto px-4 pb-4">
            <table className="w-full text-left text-xs">
              <thead className="bg-canvas text-ink-tertiary">
                <tr>
                  <th className="px-3 py-2 font-medium">Action</th>
                  <th className="px-2 py-2 text-right font-medium">Resale</th>
                  <th className="px-2 py-2 text-right font-medium">Cost</th>
                  <th className="px-3 py-2 text-right font-medium">Net</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {data.recommendation.options.map((opt) => {
                  const selected = opt.action === data.recommendation.action;
                  return (
                    <tr
                      key={opt.action}
                      className={selected ? "bg-accent-soft/60 font-semibold" : ""}
                    >
                      <td className="px-3 py-2 text-ink">
                        {labelAction(opt.action)}
                      </td>
                      <td className="px-2 py-2 text-right font-mono text-ink-secondary tabular-nums">
                        {formatCurrency(opt.expectedResale, data.order?.currency || "INR")}
                      </td>
                      <td className="px-2 py-2 text-right font-mono text-ink-secondary tabular-nums">
                        -{formatCurrency(opt.processingCost, data.order?.currency || "INR")}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-ink tabular-nums">
                        {formatCurrency(opt.netValue, data.order?.currency || "INR")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
