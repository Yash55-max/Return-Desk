"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Upload,
  X,
} from "lucide-react";
import { ActionTag, EligibilityBadge, RiskPill, StatusBadge } from "./status-badges";
import { formatCurrency, labelReason } from "@frontend/lib/format";
import { DEMO_SCENARIOS } from "@frontend/lib/scenarios";
import type { Order, ReturnCase, ReturnReason } from "@backend/types";

const STEP_META = [
  { key: "intake", title: "Intake & Perceptual Hash", sub: "Validate request, order, invoice, and compute 64-bit dHash" },
  { key: "eligibility", title: "Policy Eligibility", sub: "Check return window, warranty term, category rules, and serial" },
  { key: "damage", title: "Vision Damage Inspection", sub: "Analyze photo condition, severity, missing parts, and claim match" },
  { key: "fraud", title: "Fraud Risk Scoring", sub: "Match dHash vs. history and evaluate weighted fraud signals" },
  { key: "decision", title: "Disposition & Staff Report", sub: "Rank net recovery values and generate explainable triage brief" },
] as const;

type StepState = "idle" | "running" | "done" | "warn" | "error";

async function imageUrlToDataUrl(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load demo image ${url}`);
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Failed to encode image"));
    reader.readAsDataURL(blob);
  });
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function ReturnPortal({ orders }: { orders: Order[] }) {
  const searchParams = useSearchParams();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [orderId, setOrderId] = useState(orders[0]?.id || "ORD-1041");
  const [customerId, setCustomerId] = useState(orders[0]?.customerId || "CUST-201");
  const [invoiceNumber, setInvoiceNumber] = useState(orders[0]?.invoiceNumber || "INV-2026-4101");
  const [reason, setReason] = useState<ReturnReason>("damaged");
  const [description, setDescription] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [activeScenario, setActiveScenario] = useState<"A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I" | "J" | undefined>(undefined);
  const [loadingScenario, setLoadingScenario] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stepStates, setStepStates] = useState<StepState[]>(STEP_META.map(() => "idle"));
  const [stepNotes, setStepNotes] = useState<string[]>(STEP_META.map(() => ""));
  const [resultCase, setResultCase] = useState<ReturnCase | null>(null);

  const selectedOrder = orders.find((o) => o.id === orderId);

  const handleOrderChange = (nextOrderId: string) => {
    setOrderId(nextOrderId);
    setActiveScenario(undefined);
    const found = orders.find((o) => o.id === nextOrderId);
    if (found) {
      setCustomerId(found.customerId);
      setInvoiceNumber(found.invoiceNumber);
    }
  };

  const loadScenario = useCallback(async (key: "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I" | "J") => {
    const scenario = DEMO_SCENARIOS.find((s) => s.key === key);
    if (!scenario) return;
    setError(null);
    setResultCase(null);
    setStepStates(STEP_META.map(() => "idle"));
    setStepNotes(STEP_META.map(() => ""));
    setLoadingScenario(key);
    try {
      setOrderId(scenario.request.orderId);
      setCustomerId(scenario.request.customerId);
      setInvoiceNumber(scenario.request.invoiceNumber || "");
      setReason(scenario.request.reason);
      setDescription(scenario.request.description);
      setActiveScenario(scenario.key);
      const dataUrls = await Promise.all(
        scenario.request.imagePaths.map((p) => imageUrlToDataUrl(p))
      );
      setImages(dataUrls);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load demo scenario");
    } finally {
      setLoadingScenario(null);
    }
  }, []);

  useEffect(() => {
    const param = searchParams.get("scenario")?.toUpperCase();
    if (param && ["A", "B", "C", "D", "E"].includes(param)) {
      loadScenario(param as "A" | "B" | "C" | "D" | "E");
    }
  }, [searchParams, loadScenario]);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    const remaining = Math.max(0, 5 - images.length);
    const slice = Array.from(files).slice(0, remaining);
    const urls = await Promise.all(
      slice.map(
        (file) =>
          new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(String(reader.result));
            reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
            reader.readAsDataURL(file);
          })
      )
    );
    setImages((prev) => [...prev, ...urls]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResultCase(null);

    if (images.length === 0) {
      setError("Upload at least one product inspection photo or load a demo scenario.");
      return;
    }

    setSubmitting(true);
    setStepStates(["running", "idle", "idle", "idle", "idle"]);
    setStepNotes(["Checking order record and computing dHash...", "", "", "", ""]);

    try {
      const apiPromise = fetch("/api/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId,
          customerId,
          reason,
          description,
          invoiceNumber: invoiceNumber || undefined,
          imageDataUrls: images,
          demoScenario: activeScenario,
        }),
      }).then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Pipeline failed");
        return json as ReturnCase;
      });

      const created = await apiPromise;

      // Animate stepper sequentially (~450ms per stage) with real backend outcomes
      const outcomeFor = (idx: number): { state: StepState; note: string } => {
        const timing = created.timings[idx];
        const ms = timing ? ` (${timing.durationMs}ms)` : "";
        if (idx === 0) {
          const mismatch = created.fraud.flags.some((f) => f.code === "INVOICE_MISMATCH");
          return {
            state: mismatch ? "warn" : "done",
            note: `${mismatch ? "Invoice mismatch detected" : `${created.order?.id} verified`} · dHash ${created.imageHashes[0]?.slice(0, 8)}...${ms}`,
          };
        }
        if (idx === 1) {
          return {
            state:
              created.eligibility.verdict === "eligible"
                ? "done"
                : created.eligibility.verdict === "needs_review"
                  ? "warn"
                  : "error",
            note: `${created.eligibility.verdict.replace("_", " ")} (${created.eligibility.checks.filter((c) => c.passed).length}/${created.eligibility.checks.length} rules)${ms}`,
          };
        }
        if (idx === 2) {
          return {
            state: created.damage.descriptionMatchesImage ? "done" : "warn",
            note: `${created.damage.damageType} · severity ${created.damage.severity}/10 · ${created.damage.descriptionMatchesImage ? "claim matches photo" : "mismatch flagged"}${ms}`,
          };
        }
        if (idx === 3) {
          return {
            state:
              created.fraud.level === "low"
                ? "done"
                : created.fraud.level === "medium"
                  ? "warn"
                  : "error",
            note: `Risk ${created.fraud.riskScore}/100 (${created.fraud.level}) · ${created.fraud.flags.length} flag${created.fraud.flags.length === 1 ? "" : "s"}${ms}`,
          };
        }
        return {
          state:
            created.status === "auto_approved"
              ? "done"
              : created.status === "needs_review"
                ? "warn"
                : "error",
          note: `${created.status.replace("_", " ")} · ${created.recommendation.action.replace("_", " ")} (${formatCurrency(created.recommendation.options[0].netValue)})${ms}`,
        };
      };

      for (let i = 0; i < 5; i++) {
        setStepStates((prev) => prev.map((s, idx) => (idx === i ? "running" : s)));
        await sleep(420);
        const { state, note } = outcomeFor(i);
        setStepStates((prev) => prev.map((s, idx) => (idx === i ? state : s)));
        setStepNotes((prev) => prev.map((n, idx) => (idx === i ? note : n)));
      }

      setResultCase(created);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to run pipeline";
      setError(msg);
      setStepStates((prev) =>
        prev.map((s) => (s === "running" ? "error" : s))
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">
            Return intake portal
          </h1>
          <p className="mt-1 max-w-[65ch] text-sm text-ink-secondary">
            Submit a product return or load a test scenario to run the live five-stage inspection pipeline.
          </p>
        </div>
        <Link
          href="/dashboard"
          className="text-sm font-semibold text-accent hover:underline"
        >
          View triage queue
        </Link>
      </div>

      {/* Quick demo loader bar */}
      <div className="rounded-md border border-rule bg-surface p-3.5">
        <div className="mb-2.5 px-0.5 text-xs font-medium text-ink-tertiary">
          Load demo case
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {DEMO_SCENARIOS.map((sc) => {
            const active = activeScenario === sc.key;
            return (
              <button
                key={sc.key}
                type="button"
                disabled={loadingScenario !== null || submitting}
                onClick={() => loadScenario(sc.key)}
                className={`flex flex-col items-start rounded-sm px-3 py-2.5 text-left transition-colors disabled:opacity-60 ${
                  active
                    ? "bg-accent-soft text-accent ring-1 ring-inset ring-accent"
                    : "bg-canvas text-ink hover:bg-surface-muted"
                }`}
              >
                <span className="flex w-full items-center justify-between text-xs font-semibold">
                  <span>{sc.shortLabel}</span>
                  {loadingScenario === sc.key && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                </span>
                <span className="mt-0.5 text-xs font-medium text-ink-secondary">
                  {sc.tag}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Return request form */}
        <form
          onSubmit={handleSubmit}
          className="rounded-md border border-rule bg-surface lg:col-span-6"
        >
          <div className="border-b border-rule px-6 py-3.5">
            <h2 className="text-sm font-semibold text-ink">Claim details</h2>
          </div>

          <div className="space-y-4 p-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="orderId"
                  className="mb-1.5 block text-xs font-semibold text-ink"
                >
                  Order ID
                </label>
                <select
                  id="orderId"
                  value={orderId}
                  onChange={(e) => handleOrderChange(e.target.value)}
                  className="w-full rounded-sm border border-rule-strong bg-surface px-3 py-2 text-sm leading-5 text-ink focus:border-accent"
                >
                  {orders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.id} — {o.product} ({o.customerName})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="invoiceNumber"
                  className="mb-1.5 block text-xs font-semibold text-ink"
                >
                  Invoice number
                </label>
                <input
                  id="invoiceNumber"
                  type="text"
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  placeholder="INV-2026-4101"
                  className="h-10 w-full rounded-sm border border-rule-strong bg-surface px-3 py-2 font-mono text-sm text-ink focus:border-accent"
                />
              </div>
            </div>

            {selectedOrder && (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 rounded-sm bg-canvas px-3.5 py-2.5 text-xs text-ink-secondary">
                <span>
                  Customer: <strong className="text-ink">{selectedOrder.customerName}</strong>
                </span>
                <span>
                  Value: <strong className="text-ink tabular-nums">{formatCurrency(selectedOrder.price)}</strong>
                </span>
                <span>
                  Delivered: <strong className="font-mono text-ink">{selectedOrder.deliveryDate}</strong>
                </span>
                <span>
                  Serial: <strong className="font-mono text-ink">{selectedOrder.serial}</strong>
                </span>
              </div>
            )}

            <div>
              <label
                htmlFor="reason"
                className="mb-1.5 block text-xs font-semibold text-ink"
              >
                Return reason
              </label>
              <select
                id="reason"
                value={reason}
                onChange={(e) => setReason(e.target.value as ReturnReason)}
                className="w-full rounded-sm border border-rule-strong bg-surface px-3 py-2 text-sm leading-5 text-ink focus:border-accent"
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
                htmlFor="description"
                className="mb-1.5 block text-xs font-semibold text-ink"
              >
                Customer claim description
              </label>
              <textarea
                id="description"
                required
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe visible damage, missing accessories, or defect symptoms..."
                className="w-full rounded-sm border border-rule-strong bg-surface p-2.5 text-sm leading-5 text-ink focus:border-accent"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-semibold text-ink">
                  Inspection photos ({images.length}/5)
                </label>
                <span className="text-xs text-ink-tertiary">PNG or JPG</span>
              </div>

              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  handleFiles(e.dataTransfer.files);
                }}
                className="flex flex-col items-center justify-center rounded-sm bg-canvas px-4 py-6 text-center outline-1 outline-dashed outline-rule-strong"
              >
                <Upload className="h-5 w-5 text-ink-tertiary" strokeWidth={1.75} />
                <p className="mt-1.5 text-xs text-ink-secondary">
                  Drag photos here or{" "}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="font-semibold text-accent hover:underline"
                  >
                    browse files
                  </button>
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => handleFiles(e.target.files)}
                />
              </div>

              {images.length > 0 && (
                <div className="mt-3 grid grid-cols-3 gap-2.5 sm:grid-cols-4">
                  {images.map((src, idx) => (
                    <div
                      key={idx}
                      className="relative aspect-[4/3] overflow-hidden rounded-sm border border-rule bg-surface-muted"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={src}
                        alt={`Inspection photo ${idx + 1}`}
                        className="h-full w-full object-cover"
                      />
                      <button
                        type="button"
                        aria-label={`Remove photo ${idx + 1}`}
                        onClick={() =>
                          setImages((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-sm bg-ink/80 text-white hover:bg-bad"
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
                className="flex items-start gap-2 rounded-sm border border-bad-rule bg-bad-soft px-3 py-2.5 text-xs font-medium text-bad"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || loadingScenario !== null}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-sm bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-accent-hover disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Running 5-stage pipeline...
                </>
              ) : (
                <>
                  Submit return for inspection
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>
        </form>

        {/* Right: Live pipeline stepper & result sheet */}
        <div className="space-y-6 lg:col-span-6">
          <section className="rounded-md border border-rule bg-surface">
            <div className="flex items-center justify-between border-b border-rule px-6 py-3.5">
              <h2 className="text-sm font-semibold text-ink">Live pipeline execution</h2>
              <span className="font-mono text-xs text-ink-tertiary">
                {resultCase ? resultCase.id : submitting ? "Processing" : "Ready"}
              </span>
            </div>

            <ol className="divide-y divide-rule">
              {STEP_META.map((step, idx) => {
                const state = stepStates[idx];
                const note = stepNotes[idx];
                return (
                  <li
                    key={step.key}
                    className={`flex items-start gap-3.5 px-6 py-3.5 transition-colors ${
                      state === "running" ? "bg-accent-soft/60" : ""
                    }`}
                  >
                    <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-sm bg-canvas text-xs font-semibold tabular-nums">
                      {state === "running" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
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

          {resultCase && (
            <section className="rounded-md border border-rule-strong bg-surface">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule px-6 py-3.5">
                <div className="flex items-center gap-2.5">
                  <h2 className="text-sm font-semibold text-ink">Inspection verdict</h2>
                  <span className="font-mono text-xs text-ink-tertiary">{resultCase.id}</span>
                </div>
                <StatusBadge status={resultCase.status} />
              </div>

              <div className="space-y-4 p-6">
                <div className="grid grid-cols-3 gap-4 border-b border-rule pb-4">
                  <div>
                    <div className="text-xs text-ink-tertiary">Eligibility</div>
                    <div className="mt-1">
                      <EligibilityBadge verdict={resultCase.eligibility.verdict} />
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-ink-tertiary">Fraud risk</div>
                    <div className="mt-1">
                      <RiskPill
                        score={resultCase.fraud.riskScore}
                        level={resultCase.fraud.level}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-ink-tertiary">Recommended</div>
                    <div className="mt-1">
                      <ActionTag action={resultCase.recommendation.action} />
                    </div>
                  </div>
                </div>

                <div>
                  <div className="text-xs font-semibold text-ink">Damage analysis</div>
                  <p className="mt-1 text-sm leading-5 text-ink-secondary">
                    {resultCase.damage.summary}
                  </p>
                  <div className="mt-1.5 text-xs text-ink-tertiary">
                    Type: <strong className="capitalize text-ink">{resultCase.damage.damageType}</strong>{" "}
                    · Severity: <strong className="text-ink tabular-nums">{resultCase.damage.severity}/10</strong>{" "}
                    · Matches claim:{" "}
                    <strong className={resultCase.damage.descriptionMatchesImage ? "text-ok" : "text-bad"}>
                      {resultCase.damage.descriptionMatchesImage ? "Yes" : "No"}
                    </strong>
                  </div>
                </div>

                {resultCase.fraud.flags.length > 0 && (
                  <div className="rounded-sm bg-canvas p-3.5">
                    <div className="text-xs font-semibold text-ink">Triggered fraud signals</div>
                    <ul className="mt-1.5 space-y-1">
                      {resultCase.fraud.flags.map((f) => (
                        <li key={f.code} className="flex items-start justify-between gap-3 text-xs">
                          <span className="text-ink-secondary">
                            <span className="font-mono font-semibold text-ink">{f.code}</span>{" "}
                            — {f.detail}
                          </span>
                          <span className="shrink-0 font-mono font-semibold text-bad tabular-nums">
                            +{f.weight}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="text-xs text-ink-secondary">
                    Est. net recovery:{" "}
                    <strong className="text-sm text-ink tabular-nums">
                      {formatCurrency(resultCase.recommendation.options[0].netValue)}
                    </strong>
                  </div>
                  <Link
                    href={`/dashboard/${resultCase.id}`}
                    className="inline-flex h-9 items-center gap-1.5 rounded-sm bg-accent px-3.5 text-xs font-semibold text-white transition-colors hover:bg-accent-hover"
                  >
                    Open full staff report
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
