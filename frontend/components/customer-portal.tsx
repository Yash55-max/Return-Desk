"use client";

import { useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Package,
  Upload,
  X,
} from "lucide-react";
import { ActionTag, EligibilityBadge, StatusBadge } from "./status-badges";
import type { CustomerReturnSummary, SessionUser } from "@backend/services/auth";
import { formatCurrency, formatShortDate, labelReason } from "@frontend/lib/format";
import { DEMO_SCENARIOS } from "@frontend/lib/scenarios";
import type { Order, ReturnReason } from "@backend/types";

const STEP_META = [
  { key: "intake", title: "Order & Photo Received", sub: "Checking order details and attached photos" },
  { key: "eligibility", title: "Policy Check", sub: "Verifying return window, warranty, and item category" },
  { key: "damage", title: "Condition Inspection", sub: "Reviewing visible product condition from your photos" },
  { key: "fraud", title: "Account Verification", sub: "Running standard claim integrity checks" },
  { key: "decision", title: "Resolution Ready", sub: "Preparing your return status and next steps" },
] as const;

type StepState = "idle" | "running" | "done" | "warn" | "error";

async function imageUrlToDataUrl(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load sample image ${url}`);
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

export function CustomerPortal({
  user,
  orders,
  initialReturns,
}: {
  user: SessionUser;
  orders: Order[];
  initialReturns: CustomerReturnSummary[];
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [myReturns, setMyReturns] = useState<CustomerReturnSummary[]>(initialReturns);
  const [orderId, setOrderId] = useState(orders[0]?.id || "");
  const [invoiceNumber, setInvoiceNumber] = useState(orders[0]?.invoiceNumber || "");
  const [reason, setReason] = useState<ReturnReason>("damaged");
  const [description, setDescription] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [loadingSample, setLoadingSample] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stepStates, setStepStates] = useState<StepState[]>(STEP_META.map(() => "idle"));
  const [stepNotes, setStepNotes] = useState<string[]>(STEP_META.map(() => ""));
  const [latestResult, setLatestResult] = useState<CustomerReturnSummary | null>(null);

  const selectedOrder = orders.find((o) => o.id === orderId);
  const matchingScenario = DEMO_SCENARIOS.find(
    (s) => s.request.orderId === orderId
  );

  const handleOrderChange = (nextId: string) => {
    setOrderId(nextId);
    const found = orders.find((o) => o.id === nextId);
    if (found) setInvoiceNumber(found.invoiceNumber);
  };

  const loadSample = async () => {
    if (!matchingScenario) return;
    setError(null);
    setLatestResult(null);
    setStepStates(STEP_META.map(() => "idle"));
    setStepNotes(STEP_META.map(() => ""));
    setLoadingSample(true);
    try {
      setInvoiceNumber(matchingScenario.request.invoiceNumber || selectedOrder?.invoiceNumber || "");
      setReason(matchingScenario.request.reason);
      setDescription(matchingScenario.request.description);
      const dataUrls = await Promise.all(
        matchingScenario.request.imagePaths.map((p) => imageUrlToDataUrl(p))
      );
      setImages(dataUrls);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load sample photo");
    } finally {
      setLoadingSample(false);
    }
  };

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
    setLatestResult(null);

    if (!orderId) {
      setError("Select an order from your account.");
      return;
    }
    if (images.length === 0) {
      setError("Upload at least one product photo so we can inspect your item.");
      return;
    }

    setSubmitting(true);
    setStepStates(["running", "idle", "idle", "idle", "idle"]);
    setStepNotes(["Receiving order details and photo...", "", "", "", ""]);

    try {
      const created = await fetch("/api/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId,
          customerId: user.customerId,
          reason,
          description,
          invoiceNumber: invoiceNumber || undefined,
          imageDataUrls: images,
          demoScenario: matchingScenario?.key,
        }),
      }).then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Failed to submit return");
        return json as CustomerReturnSummary;
      });

      const outcomeFor = (idx: number): { state: StepState; note: string } => {
        if (idx === 0) return { state: "done", note: `Order ${created.orderId} confirmed` };
        if (idx === 1) {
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
        if (idx === 2) {
          return {
            state: "done",
            note: `${created.damageType === "none" ? "No visible damage" : `${created.damageType} noted`}`,
          };
        }
        if (idx === 3) {
          return {
            state:
              created.status === "held" || created.status === "needs_review"
                ? "warn"
                : "done",
            note:
              created.status === "held" || created.status === "needs_review"
                ? "Additional verification queued"
                : "Checks complete",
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

      for (let i = 0; i < 5; i++) {
        setStepStates((prev) => prev.map((s, idx) => (idx === i ? "running" : s)));
        await sleep(360);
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
            Welcome back, {user.name}
          </h1>
          <p className="mt-1 max-w-[65ch] text-sm text-ink-secondary">
            Start a new return request for your orders or track the status of existing claims.
          </p>
        </div>
        <span className="font-mono text-xs text-ink-tertiary">
          Account {user.customerId}
        </span>
      </div>

      {/* Main 2-column submit + live status */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form
          onSubmit={handleSubmit}
          className="rounded-md border border-rule bg-surface lg:col-span-7"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule px-6 py-3.5">
            <h2 className="text-sm font-semibold text-ink">Submit a return request</h2>
            {matchingScenario && (
              <button
                type="button"
                disabled={loadingSample || submitting}
                onClick={loadSample}
                className="inline-flex items-center gap-1.5 rounded-sm bg-accent-soft px-2.5 py-1 text-xs font-semibold text-accent-ink transition-colors hover:bg-rule disabled:opacity-60"
              >
                {loadingSample && <Loader2 className="h-3 w-3 animate-spin" />}
                Fill sample claim ({matchingScenario.shortLabel})
              </button>
            )}
          </div>

          <div className="space-y-4 p-6">
            {orders.length === 0 ? (
              <div className="rounded-sm bg-canvas p-4 text-sm text-ink-secondary">
                No eligible orders were found on your account.
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="cust-orderId"
                      className="mb-1.5 block text-xs font-semibold text-ink"
                    >
                      Select order
                    </label>
                    <select
                      id="cust-orderId"
                      value={orderId}
                      onChange={(e) => handleOrderChange(e.target.value)}
                      className="w-full rounded-sm border border-rule-strong bg-surface px-3 py-2 text-sm leading-5 text-ink focus:border-accent-ink"
                    >
                      {orders.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.id} — {o.product}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="cust-invoice"
                      className="mb-1.5 block text-xs font-semibold text-ink"
                    >
                      Invoice number
                    </label>
                    <input
                      id="cust-invoice"
                      type="text"
                      value={invoiceNumber}
                      onChange={(e) => setInvoiceNumber(e.target.value)}
                      placeholder="INV-2026-..."
                      className="w-full rounded-sm border border-rule-strong bg-surface px-3 py-2 font-mono text-sm text-ink focus:border-accent-ink"
                    />
                  </div>
                </div>

                {selectedOrder && (
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1 rounded-sm bg-canvas px-3.5 py-2.5 text-xs text-ink-secondary">
                    <span className="inline-flex items-center gap-1.5">
                      <Package className="h-3.5 w-3.5 text-ink-tertiary" />
                      <strong className="text-ink">{selectedOrder.product}</strong>
                    </span>
                    <span>
                      Paid: <strong className="text-ink tabular-nums">{formatCurrency(selectedOrder.price)}</strong>
                    </span>
                    <span>
                      Delivered: <strong className="font-mono text-ink">{selectedOrder.deliveryDate}</strong>
                    </span>
                  </div>
                )}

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
                    placeholder="Describe the condition, missing items, or defect..."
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
                        className="font-semibold text-accent-ink hover:underline"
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
                    className="flex items-start gap-2 rounded-sm bg-bad-soft px-3 py-2.5 text-xs font-medium text-bad"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || loadingSample}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-sm bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-accent-hover disabled:opacity-60"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Submitting return...
                    </>
                  ) : (
                    <>
                      Submit return request
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </>
            )}
          </div>
        </form>

        {/* Right: Live status stepper + latest customer outcome */}
        <div className="space-y-6 lg:col-span-5">
          <section className="rounded-md border border-rule bg-surface">
            <div className="flex items-center justify-between border-b border-rule px-6 py-3.5">
              <h2 className="text-sm font-semibold text-ink">Request progress</h2>
              <span className="font-mono text-xs text-ink-tertiary">
                {latestResult ? latestResult.id : submitting ? "Checking" : "Ready"}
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
                <p className="rounded-sm bg-canvas px-3 py-2 text-xs leading-5 text-ink-secondary">
                  <strong className="text-ink">Policy reference: </strong>
                  {latestResult.policyClause}
                </p>
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Customer's own returns history */}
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
              Submitted requests for your orders will appear here with live status updates.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="border-b border-rule bg-canvas text-xs font-semibold text-ink-tertiary">
                <tr>
                  <th className="px-6 py-2.5">Request ID</th>
                  <th className="px-3 py-2.5">Order / Item</th>
                  <th className="px-3 py-2.5">Eligibility</th>
                  <th className="px-3 py-2.5">Condition</th>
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
                      <EligibilityBadge verdict={r.eligibilityVerdict} />
                    </td>
                    <td className="px-3 py-3 text-xs text-ink-secondary capitalize">
                      {r.damageType === "none" ? "Intact" : `${r.damageType} (sev ${r.severity}/10)`}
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
