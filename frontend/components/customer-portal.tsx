"use client";

import { useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  FileCheck2,
  FileText,
  Loader2,
  ShieldX,
  Upload,
  X,
} from "lucide-react";
import { ActionTag, EligibilityBadge, StatusBadge } from "./status-badges";
import type { CustomerReturnSummary, SessionUser } from "@backend/services/auth";
import { formatShortDate, labelReason } from "@frontend/lib/format";
import type { InvoiceVerificationResult, ReturnReason } from "@backend/types";

const STEP_META = [
  {
    key: "invoice",
    title: "Invoice Extraction & Verification",
    sub: "Reading details from your invoice and verifying with retailer records",
  },
  {
    key: "intake",
    title: "Evidence Hashing",
    sub: "Registering your return photos and invoice record",
  },
  {
    key: "eligibility",
    title: "Policy Check",
    sub: "Checking return window, warranty, and item category",
  },
  {
    key: "damage",
    title: "Visual & Product Match",
    sub: "Confirming photo matches invoice product and described condition",
  },
  {
    key: "fraud",
    title: "Integrity Screening",
    sub: "Running duplicate-image and claim consistency checks",
  },
  {
    key: "decision",
    title: "Resolution Ready",
    sub: "Preparing your return status and next steps",
  },
] as const;

type StepState = "idle" | "running" | "done" | "warn" | "error";

function readLocalFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function CustomerPortal({
  user,
  initialReturns,
}: {
  user: SessionUser;
  initialReturns: CustomerReturnSummary[];
}) {
  const photoInputRef = useRef<HTMLInputElement>(null);
  const invoiceInputRef = useRef<HTMLInputElement>(null);

  const [myReturns, setMyReturns] = useState<CustomerReturnSummary[]>(initialReturns);
  const [invoiceDataUrl, setInvoiceDataUrl] = useState<string | null>(null);
  const [invoiceFileName, setInvoiceFileName] = useState<string | null>(null);
  const [reason, setReason] = useState<ReturnReason>("damaged");
  const [description, setDescription] = useState("");
  const [images, setImages] = useState<string[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stepStates, setStepStates] = useState<StepState[]>(STEP_META.map(() => "idle"));
  const [stepNotes, setStepNotes] = useState<string[]>(STEP_META.map(() => ""));
  const [invoiceResult, setInvoiceResult] = useState<InvoiceVerificationResult | null>(null);
  const [latestResult, setLatestResult] = useState<CustomerReturnSummary | null>(null);

  const resetProgress = () => {
    setError(null);
    setInvoiceResult(null);
    setLatestResult(null);
    setStepStates(STEP_META.map(() => "idle"));
    setStepNotes(STEP_META.map(() => ""));
  };

  const handlePhotoFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    const remaining = Math.max(0, 5 - images.length);
    const urls = await Promise.all(
      Array.from(files).slice(0, remaining).map(readLocalFileAsDataUrl)
    );
    setImages((prev) => [...prev, ...urls]);
  };

  const handleInvoiceFile = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    resetProgress();
    try {
      const dataUrl = await readLocalFileAsDataUrl(file);
      setInvoiceDataUrl(dataUrl);
      setInvoiceFileName(file.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read invoice file");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetProgress();

    if (!invoiceDataUrl) {
      setError("Upload your purchase invoice (PDF, PNG, JPG, or TXT). All order details are read directly from the invoice.");
      return;
    }
    if (images.length === 0) {
      setError("Upload at least one product photo so we can inspect your item.");
      return;
    }

    setSubmitting(true);
    setStepStates(["running", "idle", "idle", "idle", "idle", "idle"]);
    setStepNotes([
      "Extracting fields and checking against retailer sales DB...",
      "",
      "",
      "",
      "",
      "",
    ]);

    try {
      const res = await fetch("/api/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: user.customerId,
          reason,
          description,
          invoiceDataUrl,
          invoiceFileName: invoiceFileName || "invoice",
          imageDataUrls: images,
        }),
      });
      const json = await res.json();

      if (res.status === 422 && json.code === "INVOICE_VERIFICATION_FAILED") {
        const verification = json.invoiceVerification as InvoiceVerificationResult;
        setInvoiceResult(verification);
        setStepStates(["error", "idle", "idle", "idle", "idle", "idle"]);
        setStepNotes([
          "Mismatch detected — return request blocked",
          "Skipped (invoice not verified)",
          "Skipped (invoice not verified)",
          "Skipped (invoice not verified)",
          "Skipped (invoice not verified)",
          "Skipped (invoice not verified)",
        ]);
        setError(verification.summary);
        return;
      }

      if (!res.ok) {
        throw new Error(json.detail || json.error || "Failed to submit return");
      }

      const created = json as CustomerReturnSummary;
      if (created.invoiceVerification) {
        setInvoiceResult(created.invoiceVerification);
      }

      const outcomeFor = (idx: number): { state: StepState; note: string } => {
        if (idx === 0) {
          return {
            state: "done",
            note: `Matched retailer DB · ${created.orderId}`,
          };
        }
        if (idx === 1) return { state: "done", note: `${created.product} registered` };
        if (idx === 2) {
          return {
            state:
              created.eligibilityVerdict === "eligible"
                ? "done"
                : created.eligibilityVerdict === "needs_review"
                  ? "warn"
                  : "error",
            note: created.eligibilityVerdict.replace("_", " "),
          };
        }
        if (idx === 3) {
          return {
            state:
              created.status === "needs_review" || created.status === "held"
                ? "warn"
                : "done",
            note:
              created.damageType === "none"
                ? "No visible damage detected"
                : `${created.damageType} · severity ${created.severity}/10`,
          };
        }
        if (idx === 4) {
          return {
            state:
              created.status === "held" || created.status === "needs_review"
                ? "warn"
                : "done",
            note:
              created.status === "held" || created.status === "needs_review"
                ? "Routed to specialist verification"
                : "All checks passed",
          };
        }
        return {
          state:
            created.status === "auto_approved" || created.status === "staff_approved"
              ? "done"
              : created.status === "rejected"
                ? "error"
                : "warn",
          note: created.status.replace("_", " "),
        };
      };

      for (let i = 0; i < 6; i++) {
        setStepStates((prev) => prev.map((s, idx) => (idx === i ? "running" : s)));
        await sleep(260);
        const { state, note } = outcomeFor(i);
        setStepStates((prev) => prev.map((s, idx) => (idx === i ? state : s)));
        setStepNotes((prev) => prev.map((n, idx) => (idx === i ? note : n)));
      }

      setLatestResult(created);
      setMyReturns((prev) => [created, ...prev]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not submit return";
      setError(msg);
      setStepStates((prev) => prev.map((s) => (s === "running" ? "error" : s)));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">
            Welcome, {user.name}
          </h1>
          <p className="mt-1 max-w-[65ch] text-sm text-ink-secondary">
            Upload your purchase invoice and product photos. All order details are read directly from your invoice and verified against retailer records before processing.
          </p>
        </div>
        <span className="font-mono text-xs text-ink-tertiary">
          Account {user.customerId}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form
          onSubmit={handleSubmit}
          className="rounded-md border border-rule bg-surface lg:col-span-7"
        >
          <div className="border-b border-rule px-6 py-3.5">
            <h2 className="text-sm font-semibold text-ink">Start a return request</h2>
          </div>

          <div className="space-y-5 p-6">
            {/* Invoice Upload (primary source of truth) */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-semibold text-ink">
                  Purchase invoice (required)
                </label>
                <span className="text-xs text-ink-tertiary">PDF, PNG, JPG, or TXT</span>
              </div>

              {invoiceDataUrl ? (
                <div className="flex items-center justify-between gap-3 rounded-sm bg-canvas px-3.5 py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-accent-soft text-accent-ink">
                      <FileText className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-ink">
                        {invoiceFileName || "Uploaded invoice"}
                      </div>
                      <div className="text-xs text-ink-secondary">
                        Order, serial/IMEI, and total will be extracted and verified automatically
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Remove invoice file"
                    onClick={() => {
                      setInvoiceDataUrl(null);
                      setInvoiceFileName(null);
                      resetProgress();
                    }}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-surface-muted text-ink-secondary hover:bg-bad-fill hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleInvoiceFile(e.dataTransfer.files);
                  }}
                  className="flex flex-col items-center justify-center rounded-sm bg-canvas px-4 py-6 text-center outline-1 outline-dashed outline-rule-strong"
                >
                  <FileText className="h-5 w-5 text-accent-ink" strokeWidth={1.75} />
                  <p className="mt-1.5 text-xs text-ink-secondary">
                    Drop your invoice here or{" "}
                    <button
                      type="button"
                      onClick={() => invoiceInputRef.current?.click()}
                      className="font-semibold text-accent-ink hover:underline"
                    >
                      upload invoice
                    </button>
                  </p>
                  <input
                    ref={invoiceInputRef}
                    type="file"
                    accept="application/pdf,image/*,text/plain"
                    className="hidden"
                    onChange={(e) => handleInvoiceFile(e.target.files)}
                  />
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="cust-reason"
                className="mb-1.5 block text-xs font-semibold text-ink"
              >
                Reason for return
              </label>
              <select
                id="cust-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value as ReturnReason)}
                className="w-full rounded-sm border border-rule-strong bg-surface px-3 py-2 text-sm leading-5 text-ink focus:border-accent-ink"
              >
                {(
                  [
                    "damaged",
                    "defective",
                    "wrong_item",
                    "changed_mind",
                    "warranty",
                  ] as ReturnReason[]
                ).map((r) => (
                  <option key={r} value={r}>
                    {labelReason(r)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="cust-description"
                className="mb-1.5 block text-xs font-semibold text-ink"
              >
                Tell us what happened
              </label>
              <textarea
                id="cust-description"
                required
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe the damage, defect, or issue with the item..."
                className="w-full rounded-sm border border-rule-strong bg-surface p-2.5 text-sm leading-5 text-ink focus:border-accent-ink"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-semibold text-ink">
                  Product photos ({images.length}/5)
                </label>
                <span className="text-xs text-ink-tertiary">PNG or JPG</span>
              </div>

              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  handlePhotoFiles(e.dataTransfer.files);
                }}
                className="flex flex-col items-center justify-center rounded-sm bg-canvas px-4 py-5 text-center outline-1 outline-dashed outline-rule-strong"
              >
                <Upload className="h-5 w-5 text-ink-tertiary" strokeWidth={1.75} />
                <p className="mt-1.5 text-xs text-ink-secondary">
                  Drag photos here or{" "}
                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    className="font-semibold text-accent-ink hover:underline"
                  >
                    browse files
                  </button>
                </p>
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => handlePhotoFiles(e.target.files)}
                />
              </div>

              {images.length > 0 && (
                <div className="mt-3 grid grid-cols-3 gap-2.5 sm:grid-cols-4">
                  {images.map((src, idx) => (
                    <div
                      key={idx}
                      className="relative aspect-[4/3] overflow-hidden rounded-sm bg-surface-muted"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={src}
                        alt={`Uploaded item photo ${idx + 1}`}
                        className="h-full w-full object-cover"
                      />
                      <button
                        type="button"
                        aria-label={`Remove photo ${idx + 1}`}
                        onClick={() =>
                          setImages((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-sm bg-ink/80 text-canvas hover:bg-bad-fill hover:text-white"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-sm bg-bad-soft px-3.5 py-2.5 text-xs font-medium text-bad"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-sm bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-accent-hover disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Verifying invoice & inspecting...
                </>
              ) : (
                <>
                  Verify invoice & submit return
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>
        </form>

        {/* Right: Stepper, Invoice verification matrix, Decision */}
        <div className="space-y-6 lg:col-span-5">
          <section className="rounded-md border border-rule bg-surface">
            <div className="flex items-center justify-between border-b border-rule px-6 py-3.5">
              <h2 className="text-sm font-semibold text-ink">Request progress</h2>
              <span className="font-mono text-xs text-ink-tertiary">
                {latestResult
                  ? latestResult.id
                  : invoiceResult && !invoiceResult.verified
                    ? "Blocked"
                    : submitting
                      ? "Checking"
                      : "Ready"}
              </span>
            </div>
            <ol className="divide-y divide-rule">
              {STEP_META.map((step, idx) => {
                const state = stepStates[idx];
                const note = stepNotes[idx];
                return (
                  <li
                    key={step.key}
                    className={`flex items-start gap-3 px-6 py-3.5 ${
                      state === "running" ? "bg-accent-soft/60" : ""
                    }`}
                  >
                    <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-sm bg-canvas text-xs font-semibold tabular-nums">
                      {state === "running" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-accent-ink" />
                      ) : state === "done" ? (
                        <CheckCircle2 className="h-4 w-4 text-ok" />
                      ) : state === "warn" ? (
                        <AlertCircle className="h-4 w-4 text-warn" />
                      ) : state === "error" ? (
                        <AlertCircle className="h-4 w-4 text-bad" />
                      ) : (
                        <span className="font-mono text-ink-tertiary">{idx + 1}</span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-ink">{step.title}</div>
                      <div
                        className={`mt-0.5 text-xs ${
                          state === "error"
                            ? "font-medium text-bad"
                            : state === "warn"
                              ? "font-medium text-warn"
                              : state === "done"
                                ? "font-medium text-ok"
                                : "text-ink-secondary"
                        }`}
                      >
                        {note || step.sub}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>

          {invoiceResult && (
            <section
              className={`rounded-md border bg-surface ${
                invoiceResult.verified ? "border-ok-rule" : "border-bad-rule"
              }`}
            >
              <div className="flex items-center justify-between gap-2 border-b border-rule px-5 py-3">
                <div className="flex items-center gap-2">
                  {invoiceResult.verified ? (
                    <FileCheck2 className="h-4 w-4 text-ok" />
                  ) : (
                    <ShieldX className="h-4 w-4 text-bad" />
                  )}
                  <h2 className="text-sm font-semibold text-ink">
                    {invoiceResult.verified
                      ? "Invoice verified"
                      : "Invoice mismatch — blocked"}
                  </h2>
                </div>
                <span
                  className={`rounded-sm px-2 py-0.5 text-xs font-semibold ${
                    invoiceResult.verified
                      ? "bg-ok-soft text-ok"
                      : "bg-bad-soft text-bad"
                  }`}
                >
                  {invoiceResult.verified ? "Matched" : "Rejected"}
                </span>
              </div>

              {invoiceResult.checks.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-canvas text-ink-tertiary">
                      <tr>
                        <th className="px-4 py-2 font-medium">Field</th>
                        <th className="px-2 py-2 font-medium">Retailer DB</th>
                        <th className="px-2 py-2 font-medium">Invoice</th>
                        <th className="px-4 py-2 text-right font-medium">Match</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-rule">
                      {invoiceResult.checks.map((chk) => (
                        <tr key={chk.field}>
                          <td className="px-4 py-2 font-medium text-ink">{chk.label}</td>
                          <td className="px-2 py-2 font-mono text-ink-secondary">
                            {chk.expected}
                          </td>
                          <td
                            className={`px-2 py-2 font-mono ${
                              chk.matched ? "text-ink" : "font-semibold text-bad"
                            }`}
                          >
                            {chk.extracted || "Not found"}
                          </td>
                          <td className="px-4 py-2 text-right">
                            <span
                              className={
                                chk.matched
                                  ? "font-semibold text-ok"
                                  : "font-semibold text-bad"
                              }
                            >
                              {chk.matched ? "Pass" : "Fail"}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {latestResult && (
            <section className="rounded-md border border-rule-strong bg-surface">
              <div className="flex items-center justify-between gap-2 border-b border-rule px-6 py-3.5">
                <h2 className="text-sm font-semibold text-ink">
                  Decision · <span className="font-mono">{latestResult.id}</span>
                </h2>
                <StatusBadge status={latestResult.status} />
              </div>
              <div className="space-y-3 p-6">
                <p className="text-sm leading-6 text-ink">
                  {latestResult.statusMessage}
                </p>
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <EligibilityBadge verdict={latestResult.eligibilityVerdict} />
                  <ActionTag action={latestResult.recommendedAction} />
                </div>
                <p className="text-xs leading-5 text-ink-secondary">
                  <strong className="text-ink">Inspection summary: </strong>
                  {latestResult.damageSummary}
                </p>
                <div className="space-y-2 rounded-sm bg-canvas px-3 py-2.5 text-xs leading-5 text-ink-secondary">
                  <p>
                    <strong className="text-ink">Policy reference: </strong>
                    {latestResult.policyClause}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-tertiary">
                    {latestResult.resolutionMode && (
                      <span>
                        Resolution:{" "}
                        <strong className="text-ink-secondary">
                          {latestResult.resolutionMode.replaceAll("_", " ")}
                        </strong>
                      </span>
                    )}
                    {latestResult.grievanceAckHours && latestResult.grievanceResolveDays && (
                      <span>
                        Grievance SLA: {latestResult.grievanceAckHours}h ack ·{" "}
                        {latestResult.grievanceResolveDays}d resolve
                      </span>
                    )}
                  </div>
                  {latestResult.policySources && latestResult.policySources.length > 0 && (
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
                      {latestResult.policySources.map((ref) => (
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
            </section>
          )}
        </div>
      </div>

      {/* Customer's submitted returns ONLY (starts empty — zero demo history) */}
      <section className="rounded-md border border-rule bg-surface">
        <div className="flex items-center justify-between border-b border-rule px-6 py-3.5">
          <h2 className="text-sm font-semibold text-ink">My return requests</h2>
          <span className="text-xs text-ink-tertiary tabular-nums">
            {myReturns.length} total
          </span>
        </div>

        {myReturns.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <p className="text-sm font-medium text-ink">No returns submitted yet</p>
            <p className="mt-1 text-xs text-ink-secondary">
              Upload an invoice above to file your first return request.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="border-b border-rule bg-canvas text-xs font-semibold text-ink-tertiary">
                <tr>
                  <th className="px-6 py-2.5">Request ID</th>
                  <th className="px-3 py-2.5">Invoice / Item</th>
                  <th className="px-3 py-2.5">Invoice Check</th>
                  <th className="px-3 py-2.5">Eligibility</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-6 py-2.5">Next step</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {myReturns.map((r) => (
                  <tr key={r.id}>
                    <td className="px-6 py-3">
                      <div className="font-mono text-xs font-semibold text-ink">
                        {r.id}
                      </div>
                      <div className="text-xs text-ink-tertiary">
                        {formatShortDate(r.createdAt)}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="text-sm font-medium text-ink">{r.product}</div>
                      <div className="font-mono text-xs text-ink-tertiary">
                        {r.orderId}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={`inline-flex items-center rounded-sm px-2 py-0.5 text-xs font-medium ${
                          r.invoiceVerification?.verified
                            ? "bg-ok-soft text-ok"
                            : "bg-surface-muted text-ink-secondary"
                        }`}
                      >
                        {r.invoiceVerification?.verified ? "Verified" : "Pending"}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <EligibilityBadge verdict={r.eligibilityVerdict} />
                    </td>
                    <td className="px-3 py-3">
                      <StatusBadge status={r.status} />
                    </td>
                    <td className="max-w-[260px] px-6 py-3 text-xs leading-5 text-ink-secondary">
                      {r.statusMessage}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
