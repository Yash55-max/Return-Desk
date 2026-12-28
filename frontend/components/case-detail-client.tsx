"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileText,
  Fingerprint,
  Home,
  Image as ImageIcon,
  Loader2,
  Lock,
  Scale,
  ShieldAlert,
  TrendingUp,
  Unlock,
  Video,
  X,
  XCircle,
} from "lucide-react";
import { MarkdownReport } from "./markdown-report";
import { NetValueChart } from "./net-value-chart";
import { PortalShell, type SidebarGroup } from "./portal-sidebar";
import {
  ActionTag,
  ChannelBadge,
  EligibilityBadge,
  RiskPill,
  StatusBadge,
} from "./status-badges";
import { formatCurrency, formatShortDate, labelAction, labelReason } from "@frontend/lib/format";
import type { SessionUser } from "@backend/services/auth";
import type { Action, EditLockInfo, ReturnCase } from "@backend/types";

type CaseSection =
  | "visual-evidence"
  | "staff-report"
  | "eligibility-rules"
  | "fraud-signals"
  | "recovery-value";

export function CaseDetailClient({
  initialCase,
  user,
}: {
  initialCase: ReturnCase;
  user?: SessionUser;
}) {
  const [activeSection, setActiveSection] = useState<CaseSection>("visual-evidence");
  const [data, setData] = useState<ReturnCase>(initialCase);
  const [overrideAction, setOverrideAction] = useState<Action>(
    initialCase.recommendation.action
  );
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"approve" | "reject" | "override" | "escalate" | null>(null);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [popup, setPopup] = useState<{ type: "ok" | "err"; title: string; text: string } | null>(null);
  const [fromNotif, setFromNotif] = useState(false);
  const [activeLock, setActiveLock] = useState<EditLockInfo | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("fromNotif") === "1") {
      setFromNotif(true);
      const t = window.setTimeout(() => setFromNotif(false), 8000);
      return () => window.clearTimeout(t);
    }
  }, []);
  const [lockBusy, setLockBusy] = useState(false);

  const lockedByOther = Boolean(activeLock && user && activeLock.lockedById !== user.id);
  const lockedByMe = Boolean(activeLock && user && activeLock.lockedById === user.id);

  useEffect(() => {
    if (!popup) return;
    const t = window.setTimeout(() => setPopup(null), 6000);
    return () => window.clearTimeout(t);
  }, [popup]);

  const fetchLock = useCallback(async () => {
    try {
      const res = await fetch(`/api/returns/${encodeURIComponent(data.id)}/lock`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const json = (await res.json()) as { lock: EditLockInfo | null };
      setActiveLock(json.lock || null);
    } catch {
      // ignore transient network errors
    }
  }, [data.id]);

  useEffect(() => {
    void fetchLock();
    const timer = window.setInterval(() => void fetchLock(), 4000);
    return () => window.clearInterval(timer);
  }, [fetchLock]);

  const handleToggleLock = async () => {
    setLockBusy(true);
    try {
      if (lockedByMe || (lockedByOther && user?.isSuperAdmin)) {
        const res = await fetch(`/api/returns/${encodeURIComponent(data.id)}/lock`, {
          method: "DELETE",
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Could not release lock");
        setActiveLock(null);
        setPopup({
          type: "ok",
          title: "Case unlocked",
          text: `Case ${data.id} is now open for other staff members.`,
        });
      } else {
        const res = await fetch(`/api/returns/${encodeURIComponent(data.id)}/lock`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ operation: "editing_case" }),
        });
        const json = await res.json();
        if (!res.ok) {
          if (json.lock) setActiveLock(json.lock as EditLockInfo);
          throw new Error(json.error || "Case is locked by another user");
        }
        setActiveLock(json.lock as EditLockInfo);
        setPopup({
          type: "ok",
          title: "Case locked for editing",
          text: `Case ${data.id} is locked to you until you finish.`,
        });
      }
    } catch (err) {
      setPopup({
        type: "err",
        title: "Lock action blocked",
        text: err instanceof Error ? err.message : "Could not update lock",
      });
    } finally {
      setLockBusy(false);
    }
  };

  const submitDecision = async (decision: "approve" | "reject" | "override" | "escalate") => {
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
      if (!res.ok) {
        if (res.status === 423 && json.lock) {
          setActiveLock(json.lock as EditLockInfo);
        }
        throw new Error(json.error || "Failed to save decision");
      }
      const updatedCase = json as ReturnCase;
      setData(updatedCase);
      setActiveLock(null);
      setNote("");
      const syncSuffix =
        updatedCase.channel &&
        updatedCase.channel !== "own_store" &&
        updatedCase.channelSync?.status === "synced" &&
        (decision === "approve" || decision === "reject")
          ? ` Pushed back to ${updatedCase.channel === "shopsy" ? "Shopsy" : "Flipkart"} (${updatedCase.channelSync.mode} mode).`
          : "";
      const text =
        (decision === "approve"
          ? "Refund request approved, DB updated, and customer notified immediately."
          : decision === "reject"
            ? "Case rejected, DB updated, and customer notified."
            : decision === "override"
              ? `Next step changed to ${labelAction(overrideAction)} and saved.`
              : "Case put on hold for extra checking.") + syncSuffix;
      setFeedback({ type: "ok", text });
      setPopup({
        type: "ok",
        title:
          decision === "approve"
            ? `Approved · ${updatedCase.id}`
            : decision === "reject"
              ? `Rejected · ${updatedCase.id}`
              : decision === "override"
                ? `Overridden · ${updatedCase.id}`
                : `On hold · ${updatedCase.id}`,
        text,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not update case";
      setFeedback({ type: "err", text: msg });
      setPopup({ type: "err", title: "Action failed", text: msg });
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

  const sidebarGroups: SidebarGroup[] = useMemo(
    () => [
      {
        title: "Case Sections",
        items: [
          {
            id: "case-visual",
            label: "Visual evidence",
            icon: <ImageIcon className="h-4 w-4" />,
            badge: `${data.damage.severity}/10`,
            badgeTone:
              data.damage.severity >= 7
                ? "bad"
                : data.damage.severity >= 4
                  ? "warn"
                  : "ok",
            active: activeSection === "visual-evidence",
            onClick: () => setActiveSection("visual-evidence"),
          },
          {
            id: "case-report",
            label: "Staff report & action",
            icon: <FileText className="h-4 w-4" />,
            active: activeSection === "staff-report",
            onClick: () => setActiveSection("staff-report"),
          },
          {
            id: "case-eligibility",
            label: "Eligibility rules",
            icon: <Scale className="h-4 w-4" />,
            badge: data.eligibility.verdict.replace("_", " "),
            badgeTone:
              data.eligibility.verdict === "eligible"
                ? "ok"
                : data.eligibility.verdict === "needs_review"
                  ? "warn"
                  : "bad",
            active: activeSection === "eligibility-rules",
            onClick: () => setActiveSection("eligibility-rules"),
          },
          {
            id: "case-fraud",
            label: "Fraud signals",
            icon: <ShieldAlert className="h-4 w-4" />,
            badge: `${data.fraud.riskScore}/100`,
            badgeTone:
              data.fraud.level === "high"
                ? "bad"
                : data.fraud.level === "medium"
                  ? "warn"
                  : "ok",
            active: activeSection === "fraud-signals",
            onClick: () => setActiveSection("fraud-signals"),
          },
          {
            id: "case-recovery",
            label: "Net recovery value",
            icon: <TrendingUp className="h-4 w-4" />,
            badge: labelAction(data.recommendation.action),
            badgeTone: "accent",
            active: activeSection === "recovery-value",
            onClick: () => setActiveSection("recovery-value"),
          },
        ],
      },
    ],
    [
      activeSection,
      data.damage.severity,
      data.eligibility.verdict,
      data.fraud.level,
      data.fraud.riskScore,
      data.recommendation.action,
    ]
  );

  return (
    <PortalShell
      portalLabel="Retailer Portal"
      portalTone="retailer"
      userName={user?.name || data.id}
      userMeta={user?.title || `${data.id} · ${data.request.orderId}`}
      backLink={{ href: "/retailer", label: "Back to return queue" }}
      groups={sidebarGroups}
      footerLinks={[
        {
          href: "/",
          label: "Platform Overview",
          icon: <Home className="h-3.5 w-3.5 text-ink-tertiary" />,
        },
      ]}
    >
      <div className="space-y-5">
        {popup && (
          <div
            role="status"
            aria-live="assertive"
            className={`fixed top-20 right-4 z-50 flex w-[380px] max-w-[calc(100vw-2rem)] items-start justify-between gap-3 rounded-md border px-4 py-3.5 text-xs shadow-xl ${
              popup.type === "ok"
                ? "border-ok-rule bg-ok-soft text-ok"
                : "border-bad-rule bg-bad-soft text-bad"
            }`}
          >
            <div className="flex items-start gap-2.5">
              {popup.type === "ok" ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <div>
                <div className="font-semibold text-ink">{popup.title}</div>
                <div className="mt-0.5 leading-5 text-ink-secondary">{popup.text}</div>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close popup"
              onClick={() => setPopup(null)}
              className="rounded-sm p-1 text-ink-tertiary hover:bg-surface hover:text-ink"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Header bar */}
        <div
          className={`flex flex-col justify-between gap-4 border-b pb-4 sm:flex-row sm:items-center ${
            fromNotif
              ? "rounded-md border border-accent bg-accent-soft/60 p-4 ring-2 ring-accent/30"
              : "border-rule"
          }`}
        >
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/retailer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent-ink hover:underline"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to return queue
              </Link>
              {fromNotif && (
                <span className="rounded-sm bg-accent px-2 py-0.5 text-[10px] font-semibold text-accent-on">
                  Opened from notification
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-mono text-xl font-semibold tracking-tight text-ink">
                {data.id}
              </h1>
              <StatusBadge status={data.status} />
              <ChannelBadge channel={data.channel} />
              <RiskPill score={data.fraud.riskScore} level={data.fraud.level} />
              {data.synthetic && (
                <span className="rounded-sm bg-surface-muted px-2 py-0.5 text-xs font-medium text-ink-tertiary">
                  Seeded demo case
                </span>
              )}
            </div>
            <p className="text-xs text-ink-secondary">
              {data.order?.product}
              {data.storeName ? (
                <>
                  {" "}
                  · Store: <span className="font-medium text-ink">{data.storeName}</span>
                </>
              ) : null}{" "}
              · Order{" "}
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
            <div className="h-7 w-px bg-rule" aria-hidden="true" />
            <a
              href={`/api/returns/${encodeURIComponent(data.id)}/evidence-pack.pdf`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-rule-strong bg-surface px-3 text-xs font-semibold text-ink transition-colors hover:bg-canvas"
            >
              <Download className="h-3.5 w-3.5 text-accent-ink" />
              <span>Evidence Pack (PDF)</span>
            </a>
          </div>
        </div>

        {/* Selected Section Content */}
        {activeSection === "visual-evidence" && (
          <section
            id="visual-evidence"
            className="rounded-md border border-rule bg-surface"
          >
          <div className="flex items-center justify-between border-b border-rule px-5 py-3">
            <h2 className="text-sm font-semibold text-ink">Visual evidence</h2>
            <span className="text-xs font-medium text-ink-tertiary">
              {data.damage.source === "gemini" ? "AI Photo Check" : "Backup check"}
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

            {((data.request.videoDataUrls && data.request.videoDataUrls.length > 0) || data.videoAnalysis) && (
              <div className="space-y-3 border-t border-rule pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                    <Video className="h-4 w-4 text-accent-ink" />
                    <span>Video proof &amp; AI fraud check</span>
                  </div>
                  {data.videoAnalysis && (
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-sm px-2 py-0.5 text-[11px] font-semibold uppercase ${
                          data.videoAnalysis.fraudRisk === "high"
                            ? "bg-bad-soft text-bad"
                            : data.videoAnalysis.fraudRisk === "medium"
                              ? "bg-warn-soft text-warn"
                              : "bg-ok-soft text-ok"
                        }`}
                      >
                        {data.videoAnalysis.fraudRisk} risk
                      </span>
                      <span className="text-[11px] font-medium text-ink-tertiary">
                        {data.videoAnalysis.source === "gemini" ? "Gemini Video AI" : "Backup check"}
                      </span>
                    </div>
                  )}
                </div>

                {data.request.videoDataUrls && data.request.videoDataUrls.length > 0 && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {data.request.videoDataUrls.map((vidUrl, idx) => (
                      <div key={idx} className="overflow-hidden rounded-sm border border-rule bg-surface-muted">
                        <video
                          src={vidUrl}
                          controls
                          preload="metadata"
                          className="aspect-video w-full bg-black object-contain"
                        />
                        <div className="bg-canvas px-3 py-1.5 text-[11px] font-medium text-ink-secondary">
                          Proof video #{idx + 1}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {data.videoAnalysis && (
                  <div className="space-y-3 rounded-sm border border-rule bg-canvas p-3.5 text-xs">
                    <p className="leading-5 text-ink">{data.videoAnalysis.summary}</p>
                    <dl className="grid grid-cols-2 gap-3 border-t border-rule pt-3 sm:grid-cols-3">
                      <div>
                        <dt className="text-ink-tertiary">AI-generated check</dt>
                        <dd
                          className={`mt-0.5 font-semibold ${
                            data.videoAnalysis.aiGeneratedSuspected ? "text-bad" : "text-ok"
                          }`}
                        >
                          {data.videoAnalysis.aiGeneratedSuspected
                            ? `Suspected (${Math.round(data.videoAnalysis.aiGeneratedConfidence * 100)}%)`
                            : `Clear (${Math.round(data.videoAnalysis.aiGeneratedConfidence * 100)}%)`}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-ink-tertiary">Cuts / tampering</dt>
                        <dd
                          className={`mt-0.5 font-semibold ${
                            !data.videoAnalysis.unboxingContinuous ||
                            data.videoAnalysis.tamperingIndicators.length > 0
                              ? "text-bad"
                              : "text-ok"
                          }`}
                        >
                          {!data.videoAnalysis.unboxingContinuous ||
                          data.videoAnalysis.tamperingIndicators.length > 0
                            ? "Suspicious edits"
                            : "Continuous"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-ink-tertiary">Product in video</dt>
                        <dd
                          className={`mt-0.5 font-semibold ${
                            data.videoAnalysis.productPresent ? "text-ok" : "text-bad"
                          }`}
                        >
                          {data.videoAnalysis.productPresent ? "Visible" : "Missing / empty box"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-ink-tertiary">Matches claim</dt>
                        <dd
                          className={`mt-0.5 font-semibold ${
                            data.videoAnalysis.matchesClaim ? "text-ok" : "text-bad"
                          }`}
                        >
                          {data.videoAnalysis.matchesClaim ? "Yes" : "Mismatch"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-ink-tertiary">Matches invoice</dt>
                        <dd
                          className={`mt-0.5 font-semibold ${
                            data.videoAnalysis.productMatchesInvoice ? "text-ok" : "text-bad"
                          }`}
                        >
                          {data.videoAnalysis.productMatchesInvoice
                            ? "Matched"
                            : `Mismatch (${data.videoAnalysis.detectedProduct || "other"})`}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-ink-tertiary">Video serial / IMEI</dt>
                        <dd className="mt-0.5 font-mono text-[11px] font-semibold text-ink">
                          {data.videoAnalysis.detectedSerial || "Not legible"}
                        </dd>
                      </div>
                    </dl>

                    {data.videoAnalysis.aiArtifacts.length > 0 && (
                      <div className="rounded-sm bg-bad-soft px-3 py-2 text-bad">
                        <div className="font-semibold">AI-generated video clues</div>
                        <ul className="mt-1 list-disc pl-4 text-[11px]">
                          {data.videoAnalysis.aiArtifacts.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {data.videoAnalysis.tamperingIndicators.length > 0 && (
                      <div className="rounded-sm bg-bad-soft px-3 py-2 text-bad">
                        <div className="font-semibold">Tampering / edit indicators</div>
                        <ul className="mt-1 list-disc pl-4 text-[11px]">
                          {data.videoAnalysis.tamperingIndicators.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {data.fraud.matchedImageInfo && (
              <div className="flex items-start gap-2 rounded-sm bg-bad-soft px-3.5 py-2.5 text-xs text-bad">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <span className="font-semibold">
                    {data.fraud.matchedImageInfo.crossAccount
                      ? `Cross-account duplicate image (${data.fraud.matchedImageInfo.matchedCustomerId}):`
                      : "Duplicate image detected:"}
                  </span>{" "}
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
                    data.invoiceVerification.verified &&
                    !(data.invoiceVerification.tamperFlags?.length)
                      ? "bg-ok-soft text-ok"
                      : "bg-bad-soft text-bad"
                  }`}
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <div className="space-y-1">
                    <div>
                      <span className="font-semibold">
                        Invoice{" "}
                        {!data.invoiceVerification.verified
                          ? "mismatch"
                          : data.invoiceVerification.tamperFlags?.length
                            ? "tamper alert"
                            : "verified"}
                        :
                      </span>{" "}
                      {data.invoiceVerification.summary}
                    </div>
                    {data.invoiceVerification.tamperFlags &&
                      data.invoiceVerification.tamperFlags.length > 0 && (
                        <ul className="list-disc pl-4 text-[11px] font-medium">
                          {data.invoiceVerification.tamperFlags.map((tf) => (
                            <li key={tf}>{tf}</li>
                          ))}
                        </ul>
                      )}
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
                <div>
                  <dt className="text-ink-tertiary">Box / item presence</dt>
                  <dd
                    className={`mt-0.5 font-semibold ${
                      data.damage.productPresentInPhoto === false || data.damage.boxLooksEmpty
                        ? "text-bad"
                        : "text-ok"
                    }`}
                  >
                    {data.damage.productPresentInPhoto === false || data.damage.boxLooksEmpty
                      ? "Empty box / missing item"
                      : "Product visible"}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-tertiary">Photo serial / IMEI</dt>
                  <dd className="mt-0.5 font-mono text-[11px] font-semibold text-ink">
                    {data.damage.detectedSerial || "Not legible"}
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
        )}

        {/* AI Staff report + Decision controls */}
        {activeSection === "staff-report" && (
        <section
          id="staff-report"
          className="flex flex-col rounded-md border border-rule bg-surface"
        >
          <div className="flex items-center justify-between border-b border-rule px-5 py-3">
            <h2 className="text-sm font-semibold text-ink">Staff inspection report</h2>
            <span className="text-xs font-medium text-ink-tertiary">
              {data.recommendation.reportSource === "gemini"
                ? "Gemini Live"
                : "Backup check"}
            </span>
          </div>

          <div className="flex-1 p-5">
            <MarkdownReport content={data.recommendation.report} />
          </div>

          <div className="border-t border-rule bg-canvas px-5 py-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-ink">Staff decision</h3>
                {activeLock && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-[11px] font-semibold ${
                      lockedByOther ? "bg-bad-soft text-bad" : "bg-warn-soft text-warn"
                    }`}
                  >
                    <Lock className="h-3 w-3" />
                    {lockedByOther
                      ? `Locked by ${activeLock.lockedByName}`
                      : "DB lock active (you)"}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={lockBusy || (lockedByOther && !user?.isSuperAdmin)}
                  onClick={() => void handleToggleLock()}
                  className="inline-flex h-7 items-center gap-1 rounded-sm border border-rule-strong bg-surface px-2.5 text-[11px] font-semibold text-ink hover:bg-canvas disabled:opacity-50"
                >
                  {lockBusy ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : lockedByMe || (lockedByOther && user?.isSuperAdmin) ? (
                    <Unlock className="h-3 w-3 text-accent-ink" />
                  ) : (
                    <Lock className="h-3 w-3 text-ink-tertiary" />
                  )}
                  <span>
                    {lockedByMe
                      ? "Unlock"
                      : lockedByOther && user?.isSuperAdmin
                        ? "Force unlock"
                        : "Lock for edit"}
                  </span>
                </button>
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
            </div>

            {lockedByOther && (
              <div className="rounded-sm border border-bad-rule bg-bad-soft px-3 py-2 text-xs font-medium text-bad">
                Hard lock held by <strong>{activeLock?.lockedByName}</strong> ({activeLock?.lockedByEmail}). You can edit after they finish.
              </div>
            )}

            {data.staffDecision?.note && (
              <p className="text-xs italic text-ink-secondary">
                &ldquo;{data.staffDecision.note}&rdquo; — {data.staffDecision.decidedBy}
              </p>
            )}

            {data.channelSync && data.channel && data.channel !== "own_store" && (
              <div
                className={`rounded-sm px-3 py-2 text-xs ${
                  data.channelSync.status === "synced"
                    ? "bg-ok-soft text-ok"
                    : data.channelSync.status === "failed"
                      ? "bg-bad-soft text-bad"
                      : "bg-surface-muted text-ink-secondary"
                }`}
              >
                <span className="font-semibold">
                  {data.channel === "shopsy" ? "Shopsy" : "Flipkart"} sync ({data.channelSync.mode}):
                </span>{" "}
                {data.channelSync.detail || data.channelSync.status}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="overrideAction"
                  className="mb-1 block text-xs font-semibold text-ink"
                >
                  Change next step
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

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <button
                type="button"
                disabled={busy !== null || lockedByOther}
                onClick={() => submitDecision("approve")}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-sm bg-ok-fill px-3 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
              >
                {busy === "approve" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Approve
              </button>
              <button
                type="button"
                disabled={busy !== null || lockedByOther}
                onClick={() => submitDecision("reject")}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-sm bg-bad-fill px-3 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
              >
                {busy === "reject" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Reject
              </button>
              <button
                type="button"
                disabled={busy !== null || lockedByOther}
                onClick={() => submitDecision("override")}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-md bg-accent px-3 text-xs font-semibold text-accent-on transition-colors hover:bg-accent-hover disabled:opacity-60"
              >
                {busy === "override" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Override
              </button>
              <button
                type="button"
                disabled={busy !== null || lockedByOther}
                onClick={() => submitDecision("escalate")}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-sm bg-bad-soft px-3 text-xs font-semibold text-bad transition-colors hover:bg-bad-fill hover:text-white disabled:opacity-60"
              >
                {busy === "escalate" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Hold
              </button>
            </div>
          </div>
        </section>
        )}

        {/* Policy eligibility */}
        {activeSection === "eligibility-rules" && (
        <section
          id="eligibility-rules"
          className="flex flex-col rounded-md border border-rule bg-surface"
        >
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
                  Support timeline: {data.eligibility.grievanceAckHours}h reply ·{" "}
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
        </section>
        )}

        {/* Fraud signals + Stage timings */}
        {activeSection === "fraud-signals" && (
        <section
          id="fraud-signals"
          className="flex flex-col rounded-md border border-rule bg-surface"
        >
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
            {data.fraud.anomaly && (
              <div className="border-t border-rule bg-surface px-5 py-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h3 className="text-xs font-semibold text-ink">
                      ML anomaly score ({data.fraud.anomaly.model})
                    </h3>
                    <span
                      className={`rounded-sm px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                        data.fraud.anomaly.isAnomaly
                          ? "bg-bad-soft text-bad"
                          : "bg-ok-soft text-ok"
                      }`}
                    >
                      {data.fraud.anomaly.isAnomaly ? "Unusual" : "Normal"}
                    </span>
                  </div>
                  <span className="font-mono text-xs font-semibold text-ink tabular-nums">
                    {data.fraud.anomaly.score}/100
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-muted">
                  <div
                    className={`h-full ${
                      data.fraud.anomaly.score >= 65
                        ? "bg-bad"
                        : data.fraud.anomaly.score >= 40
                          ? "bg-warn"
                          : "bg-ok"
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, data.fraud.anomaly.score))}%` }}
                  />
                </div>
                {data.fraud.anomaly.topFeatures.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[11px] font-medium text-ink-tertiary">
                      Main reasons for this score (extra info — rules make the main call):
                    </div>
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                      {data.fraud.anomaly.topFeatures.map((ft) => (
                        <div
                          key={ft.feature}
                          className="rounded-sm border border-rule bg-canvas px-2.5 py-1.5 text-[11px]"
                        >
                          <div className="truncate font-medium text-ink">{ft.label}</div>
                          <div className="mt-0.5 flex items-center justify-between font-mono text-[10px] tabular-nums">
                            <span className="text-ink-secondary">{ft.value}</span>
                            <span
                              className={
                                ft.direction === "high"
                                  ? "font-semibold text-bad"
                                  : ft.direction === "low"
                                    ? "font-semibold text-warn"
                                    : "text-ink-tertiary"
                              }
                            >
                              {ft.zScore >= 0 ? `+${ft.zScore}σ` : `${ft.zScore}σ`}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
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
        </section>
        )}

        {/* Net recovery chart + table */}
        {activeSection === "recovery-value" && (
        <section
          id="recovery-value"
          className="flex flex-col rounded-md border border-rule bg-surface"
        >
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
                      <td className="whitespace-nowrap px-2 py-2 text-right font-mono text-ink-secondary tabular-nums">
                        {formatCurrency(opt.expectedResale, data.order?.currency || "INR")}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-right font-mono text-ink-secondary tabular-nums">
                        -{formatCurrency(opt.processingCost, data.order?.currency || "INR")}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-mono text-ink tabular-nums">
                        {formatCurrency(opt.netValue, data.order?.currency || "INR")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
        )}
    </div>
    </PortalShell>
  );
}
