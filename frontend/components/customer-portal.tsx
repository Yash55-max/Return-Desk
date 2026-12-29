"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Bell,
  BellOff,
  BellRing,
  CheckCheck,
  CheckCircle2,
  ClipboardList,
  FileCheck2,
  FilePlus2,
  FileText,
  Home,
  Loader2,
  RefreshCw,
  Scale,
  ShieldCheck,
  ShieldX,
  Upload,
  UserRound,
  Video,
  X,
} from "lucide-react";
import { CustomerAssistant } from "./customer-assistant";
import { PortalShell, type SidebarGroup } from "./portal-sidebar";
import { ActionTag, EligibilityBadge, StatusBadge } from "./status-badges";
import type {
  CustomerNotification,
  CustomerReturnSummary,
  SessionUser,
} from "@backend/services/auth";
import { formatShortDate, labelReason } from "@frontend/lib/format";
import {
  getNotificationPermission,
  getStoredAlertsEnabled,
  requestBrowserNotificationPermission,
  setStoredAlertsEnabled,
  showCustomerNotification,
  type BrowserNotificationPermission,
} from "@frontend/lib/notifications";
import type { InvoiceVerificationResult, ReturnReason } from "@backend/types";

const STEP_META = [
  {
    key: "invoice",
    title: "Invoice Check",
    sub: "Reading details from your invoice and matching them with store records",
  },
  {
    key: "intake",
    title: "Photo Fingerprint",
    sub: "Saving your return photos and invoice record",
  },
  {
    key: "eligibility",
    title: "Policy Check",
    sub: "Checking return window, warranty, and item type",
  },
  {
    key: "damage",
    title: "Photo & Item Match",
    sub: "Checking that your photo matches the item and your note",
  },
  {
    key: "fraud",
    title: "Safety Checks",
    sub: "Checking for reused photos and matching details",
  },
  {
    key: "decision",
    title: "Result Ready",
    sub: "Getting your return status and next steps ready",
  },
] as const;

type StepState = "idle" | "running" | "done" | "warn" | "error";
type CustomerSection =
  | "start-return"
  | "verification-progress"
  | "my-returns"
  | "notifications"
  | "return-policy"
  | "account-profile";

const POLL_INTERVAL_MS = 3000;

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
  initialNotifications = [],
}: {
  user: SessionUser;
  initialReturns: CustomerReturnSummary[];
  initialNotifications?: CustomerNotification[];
}) {
  const photoInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const invoiceInputRef = useRef<HTMLInputElement>(null);

  const [activeSection, setActiveSection] = useState<CustomerSection>("start-return");
  const [myReturns, setMyReturns] = useState<CustomerReturnSummary[]>(initialReturns);
  const [notifications, setNotifications] =
    useState<CustomerNotification[]>(initialNotifications);
  const [liveToast, setLiveToast] = useState<CustomerNotification | null>(null);
  const [highlightedCaseId, setHighlightedCaseId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [invoiceDataUrl, setInvoiceDataUrl] = useState<string | null>(null);
  const [invoiceFileName, setInvoiceFileName] = useState<string | null>(null);
  const [reason, setReason] = useState<ReturnReason>("damaged");
  const [description, setDescription] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [videos, setVideos] = useState<Array<{ dataUrl: string; name: string; sizeMb: string }>>([]);
  const [videoError, setVideoError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    invoice?: string;
    reason?: string;
    description?: string;
    photos?: string;
  }>({});
  const [stepStates, setStepStates] = useState<StepState[]>(STEP_META.map(() => "idle"));
  const [stepNotes, setStepNotes] = useState<string[]>(STEP_META.map(() => ""));
  const [invoiceResult, setInvoiceResult] = useState<InvoiceVerificationResult | null>(null);
  const [latestResult, setLatestResult] = useState<CustomerReturnSummary | null>(null);
  const [notifPermission, setNotifPermission] =
    useState<BrowserNotificationPermission>("default");
  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const seenNotifIdsRef = useRef<Set<string>>(
    new Set(initialNotifications.map((n) => n.id))
  );
  const statusMapRef = useRef<Map<string, string>>(
    new Map(initialReturns.map((r) => [r.id, r.status]))
  );
  const alertsRef = useRef({ enabled: false, permission: "default" as BrowserNotificationPermission });

  useEffect(() => {
    alertsRef.current = { enabled: alertsEnabled, permission: notifPermission };
  }, [alertsEnabled, notifPermission]);

  useEffect(() => {
    const perm = getNotificationPermission();
    setNotifPermission(perm);
    if (perm === "granted") {
      setAlertsEnabled(getStoredAlertsEnabled());
    }
  }, []);

  useEffect(() => {
    if (!liveToast) return;
    const t = window.setTimeout(() => setLiveToast(null), 7000);
    return () => window.clearTimeout(t);
  }, [liveToast]);

  useEffect(() => {
    if (!highlightedCaseId) return;
    const scrollTimer = window.setTimeout(() => {
      document.getElementById(`cust-row-${highlightedCaseId}`)?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }, 80);
    const clearTimer = window.setTimeout(() => setHighlightedCaseId(null), 8000);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [highlightedCaseId]);

  const openCaseFromNotification = useCallback((caseId: string) => {
    setActiveSection("my-returns");
    setHighlightedCaseId(caseId);
    setLiveToast(null);
  }, []);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );

  const syncPortalData = useCallback(async (opts?: { manual?: boolean; notifyNew?: boolean }) => {
    if (opts?.manual) setSyncing(true);
    try {
      const [retRes, notifRes] = await Promise.all([
        fetch("/api/returns", { cache: "no-store" }),
        fetch("/api/notifications", { cache: "no-store" }),
      ]);

      const shouldNotify = opts?.notifyNew !== false;

      if (retRes.ok) {
        const json = (await retRes.json()) as { cases?: CustomerReturnSummary[] };
        const fresh = json.cases;
        if (Array.isArray(fresh)) {
          const prevMap = statusMapRef.current;
          for (const item of fresh) {
            prevMap.set(item.id, item.status);
          }
          setMyReturns(fresh);
          setLatestResult((prev) => {
            if (!prev) return prev;
            const match = fresh.find((f) => f.id === prev.id);
            return match || prev;
          });
        }
      }

      if (notifRes.ok) {
        const json = (await notifRes.json()) as {
          notifications?: CustomerNotification[];
        };
        const freshNotifs = json.notifications;
        if (Array.isArray(freshNotifs)) {
          const seen = seenNotifIdsRef.current;
          const newlyArrived = freshNotifs.filter((n) => !seen.has(n.id));
          for (const n of freshNotifs) {
            seen.add(n.id);
          }
          setNotifications(freshNotifs);

          if (shouldNotify && newlyArrived.length > 0) {
            const newestUnread = newlyArrived.find((n) => !n.isRead) || newlyArrived[0];
            if (newestUnread) {
              setLiveToast(newestUnread);
            }
            const { enabled, permission } = alertsRef.current;
            if (enabled && permission === "granted") {
              for (const n of newlyArrived.filter((item) => !item.isRead).slice(0, 3)) {
                void showCustomerNotification({
                  title: n.title,
                  body: n.message,
                  tag: `return-notif-${n.id}`,
                  url: "/customer",
                });
              }
            }
          }
        }
      }

      setLastSyncedAt(new Date().toISOString());
    } catch {
      // Ignore transient network errors during background polling
    } finally {
      if (opts?.manual) setSyncing(false);
    }
  }, []);

  // Always auto-sync returns & notifications so retailer actions update this portal automatically
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "hidden") return;
      void syncPortalData({ notifyNew: true });
    }, POLL_INTERVAL_MS);

    const onFocusOrVisible = () => {
      if (document.visibilityState !== "hidden") {
        void syncPortalData({ notifyNew: true });
      }
    };
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
    };
  }, [syncPortalData]);

  const markNotificationsRead = useCallback(async (ids?: string[]) => {
    try {
      const res = await fetch("/api/notifications/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(ids && ids.length > 0 ? { ids } : {}),
      });
      if (!res.ok) return;
      setNotifications((prev) =>
        prev.map((n) =>
          !ids || ids.length === 0 || ids.includes(n.id) ? { ...n, isRead: true } : n
        )
      );
    } catch {
      // Ignore transient errors
    }
  }, []);

  const handleToggleAlerts = async () => {
    const current = getNotificationPermission();
    if (current === "unsupported" || current === "denied") {
      setNotifPermission(current);
      return;
    }

    if (current === "granted") {
      const next = !alertsEnabled;
      setAlertsEnabled(next);
      setStoredAlertsEnabled(next);
      if (next) {
        void showCustomerNotification({
          title: "ReturnDesk alerts enabled",
          body: "We'll notify you when your return requests are submitted or updated.",
          tag: "returndesk-alerts-enabled",
          url: "/customer",
        });
      }
      return;
    }

    const granted = await requestBrowserNotificationPermission();
    setNotifPermission(granted);
    if (granted === "granted") {
      setAlertsEnabled(true);
      setStoredAlertsEnabled(true);
      void showCustomerNotification({
        title: "ReturnDesk alerts enabled",
        body: "We'll notify you when your return requests are submitted or updated.",
        tag: "returndesk-alerts-enabled",
        url: "/customer",
      });
    }
  };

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

  const MAX_VIDEO_BYTES = 18 * 1024 * 1024;
  const handleVideoFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setVideoError(null);
    const remaining = Math.max(0, 2 - videos.length);
    if (remaining === 0) {
      setVideoError("You can attach up to 2 short videos.");
      return;
    }
    const picked = Array.from(files).slice(0, remaining);
    const added: Array<{ dataUrl: string; name: string; sizeMb: string }> = [];
    for (const file of picked) {
      if (!file.type.startsWith("video/")) {
        setVideoError(`"${file.name}" is not a supported video file. Upload MP4, WebM, or MOV.`);
        continue;
      }
      if (file.size > MAX_VIDEO_BYTES) {
        setVideoError(`"${file.name}" is larger than 18 MB. Please upload a shorter clip.`);
        continue;
      }
      try {
        const dataUrl = await readLocalFileAsDataUrl(file);
        added.push({
          dataUrl,
          name: file.name,
          sizeMb: (file.size / (1024 * 1024)).toFixed(1),
        });
      } catch (err) {
        setVideoError(err instanceof Error ? err.message : `Could not read ${file.name}`);
      }
    }
    if (added.length > 0) {
      setVideos((prev) => [...prev, ...added]);
    }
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

    const nextFieldErrors: {
      invoice?: string;
      reason?: string;
      description?: string;
      photos?: string;
    } = {};
    if (!invoiceDataUrl) {
      nextFieldErrors.invoice = "Purchase invoice is required.";
    }
    if (!reason) {
      nextFieldErrors.reason = "Please select a return reason.";
    }
    if (description.trim().length < 5) {
      nextFieldErrors.description = "Please describe the issue (at least 5 characters).";
    }
    if (images.length === 0) {
      nextFieldErrors.photos = "Upload at least 1 product photo.";
    }
    setFieldErrors(nextFieldErrors);

    if (Object.keys(nextFieldErrors).length > 0) {
      const msg = "Please fill in all required (*) fields before submitting.";
      setError(msg);
      setLiveToast({
        id: `validation-${Date.now()}`,
        customerId: user.customerId || "",
        caseId: null,
        kind: "invoice_blocked",
        title: "Required fields missing",
        message: Object.values(nextFieldErrors).join(" "),
        status: "blocked",
        isRead: true,
        createdAt: new Date().toISOString(),
      });
      return;
    }

    setActiveSection("verification-progress");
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
          videoDataUrls: videos.map((v) => v.dataUrl),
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
        void syncPortalData({ notifyNew: true });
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
      statusMapRef.current.set(created.id, created.status);
      setMyReturns((prev) => [created, ...prev.filter((r) => r.id !== created.id)]);
      void syncPortalData({ notifyNew: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not submit return";
      setError(msg);
      setStepStates((prev) => prev.map((s) => (s === "running" ? "error" : s)));
    } finally {
      setSubmitting(false);
    }
  };

  const progressBadge = latestResult
    ? latestResult.id
    : invoiceResult && !invoiceResult.verified
      ? "Blocked"
      : submitting
        ? "Live"
        : "Ready";

  const progressTone = latestResult
    ? latestResult.status === "auto_approved" || latestResult.status === "staff_approved"
      ? "ok"
      : latestResult.status === "rejected"
        ? "bad"
        : "warn"
    : invoiceResult && !invoiceResult.verified
      ? "bad"
      : submitting
        ? "accent"
        : "neutral";

  const sidebarGroups: SidebarGroup[] = useMemo(
    () => [
      {
        title: "Customer Sections",
        items: [
          {
            id: "start-return",
            label: "Start a return",
            icon: <FilePlus2 className="h-4 w-4" />,
            badge:
              images.length > 0 || videos.length > 0
                ? `${images.length}/5${videos.length > 0 ? ` · ${videos.length}v` : ""}`
                : undefined,
            badgeTone: "accent",
            active: activeSection === "start-return",
            onClick: () => setActiveSection("start-return"),
          },
          {
            id: "verification-progress",
            label: "Verification progress",
            icon: <ShieldCheck className="h-4 w-4" />,
            badge: progressBadge,
            badgeTone: progressTone,
            active: activeSection === "verification-progress",
            onClick: () => setActiveSection("verification-progress"),
          },
          {
            id: "my-returns",
            label: "My return requests",
            icon: <ClipboardList className="h-4 w-4" />,
            badge: myReturns.length,
            badgeTone: "neutral",
            active: activeSection === "my-returns",
            onClick: () => setActiveSection("my-returns"),
          },
          {
            id: "notifications",
            label: "Notifications",
            icon: <Bell className="h-4 w-4" />,
            badge: unreadCount > 0 ? unreadCount : notifications.length,
            badgeTone: unreadCount > 0 ? "accent" : "neutral",
            dotTone: unreadCount > 0 ? "accent" : undefined,
            active: activeSection === "notifications",
            onClick: () => setActiveSection("notifications"),
          },
          {
            id: "return-policy",
            label: "Policies & buyer rights",
            icon: <Scale className="h-4 w-4" />,
            active: activeSection === "return-policy",
            onClick: () => setActiveSection("return-policy"),
          },
          {
            id: "account-profile",
            label: "Account details",
            icon: <UserRound className="h-4 w-4" />,
            active: activeSection === "account-profile",
            onClick: () => setActiveSection("account-profile"),
          },
        ],
      },
    ],
    [
      activeSection,
      images.length,
      videos.length,
      myReturns.length,
      notifications.length,
      progressBadge,
      progressTone,
      unreadCount,
    ]
  );

  return (
    <PortalShell
      portalLabel="Customer Portal"
      portalTone="customer"
      userName={user.name}
      userMeta={user.customerId ? `Account ${user.customerId}` : user.email}
      groups={sidebarGroups}
      footerLinks={[
        {
          href: "/",
          label: "Platform Overview",
          icon: <Home className="h-3.5 w-3.5 text-ink-tertiary" />,
        },
      ]}
    >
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
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void syncPortalData({ manual: true, notifyNew: true })}
              title={lastSyncedAt ? `Last synced ${formatShortDate(lastSyncedAt)}` : "Refresh returns and notifications"}
              className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-rule-strong bg-surface px-2.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-canvas hover:text-ink"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
              <span>Live</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSection("notifications")}
              className={`inline-flex h-8 items-center gap-1.5 rounded-sm border px-2.5 text-xs font-semibold transition-colors ${
                unreadCount > 0
                  ? "border-accent bg-accent-soft text-accent-ink"
                  : "border-rule-strong bg-surface text-ink hover:bg-canvas"
              }`}
            >
              <Bell className="h-3.5 w-3.5" />
              <span>Updates</span>
              {unreadCount > 0 && (
                <span className="rounded-sm bg-accent px-1.5 py-0.5 font-mono text-[10px] leading-none text-accent-on tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>
            {notifPermission !== "unsupported" && (
              <button
                type="button"
                onClick={handleToggleAlerts}
                disabled={notifPermission === "denied"}
                title={
                  notifPermission === "denied"
                    ? "Notifications are blocked in your browser settings."
                    : alertsEnabled && notifPermission === "granted"
                      ? "Click to pause browser notifications"
                      : "Receive browser notifications for return updates"
                }
                className={`inline-flex h-8 items-center gap-1.5 rounded-sm border px-2.5 text-xs font-semibold transition-colors ${
                  alertsEnabled && notifPermission === "granted"
                    ? "border-ok-rule bg-ok-soft text-ok hover:opacity-90"
                    : notifPermission === "denied"
                      ? "cursor-not-allowed border-rule bg-surface-muted text-ink-tertiary"
                      : "border-rule-strong bg-surface text-ink hover:bg-canvas"
                }`}
              >
                {alertsEnabled && notifPermission === "granted" ? (
                  <>
                    <BellRing className="h-3.5 w-3.5" />
                    <span>Alerts on</span>
                  </>
                ) : notifPermission === "denied" ? (
                  <>
                    <BellOff className="h-3.5 w-3.5" />
                    <span>Alerts blocked</span>
                  </>
                ) : (
                  <>
                    <Bell className="h-3.5 w-3.5" />
                    <span>Enable alerts</span>
                  </>
                )}
              </button>
            )}
            <span className="font-mono text-xs text-ink-tertiary">
              Account {user.customerId}
            </span>
          </div>
        </div>

        {liveToast && (
          <div
            role="status"
            aria-live="assertive"
            className={`fixed top-20 right-4 z-50 flex w-[380px] max-w-[calc(100vw-2rem)] items-start justify-between gap-3 rounded-md border px-4 py-3.5 text-xs text-ink shadow-xl ${
              liveToast.status === "staff_approved" || liveToast.status === "auto_approved"
                ? "border-ok-rule bg-ok-soft"
                : liveToast.status === "rejected" || liveToast.status === "held" || liveToast.status === "blocked"
                  ? "border-bad-rule bg-bad-soft"
                  : "border-accent bg-accent-soft"
            }`}
          >
            <div className="flex items-start gap-2.5">
              {liveToast.status === "staff_approved" || liveToast.status === "auto_approved" ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-ok" />
              ) : liveToast.status === "rejected" || liveToast.status === "held" || liveToast.status === "blocked" ? (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-bad" />
              ) : (
                <BellRing className="mt-0.5 h-4 w-4 shrink-0 text-accent-ink" />
              )}
              <div>
                <div className="font-semibold text-ink">{liveToast.title}</div>
                <div className="mt-0.5 leading-5 text-ink-secondary">{liveToast.message}</div>
                {liveToast.caseId && (
                  <button
                    type="button"
                    onClick={() => openCaseFromNotification(liveToast.caseId!)}
                    className="mt-2 rounded-sm bg-surface px-2 py-1 text-[11px] font-semibold text-accent-ink hover:bg-canvas"
                  >
                    View return {liveToast.caseId}
                  </button>
                )}
              </div>
            </div>
            <button
              type="button"
              aria-label="Dismiss notification banner"
              onClick={() => setLiveToast(null)}
              className="rounded-sm p-1 text-ink-tertiary hover:bg-surface hover:text-ink"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {activeSection === "start-return" && (
          <form
            id="start-return"
            noValidate
            onSubmit={handleSubmit}
            className="rounded-md border border-rule bg-surface"
          >
          <div className="flex items-center justify-between border-b border-rule px-6 py-3.5">
            <h2 className="text-sm font-semibold text-ink">Start a return request</h2>
            <span className="text-[11px] text-ink-tertiary">
              Fields marked <span className="font-bold text-bad">*</span> are required
            </span>
          </div>

          <div className="space-y-5 p-6">
            {/* Invoice Upload (primary source of truth) */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-semibold text-ink">
                  Purchase invoice <span className="text-bad">*</span>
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
                    onChange={(e) => {
                      handleInvoiceFile(e.target.files);
                      setFieldErrors((prev) => ({ ...prev, invoice: undefined }));
                    }}
                  />
                </div>
              )}
              {fieldErrors.invoice && (
                <p className="mt-1 text-xs font-medium text-bad">{fieldErrors.invoice}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="cust-reason"
                className="mb-1.5 block text-xs font-semibold text-ink"
              >
                Reason for return <span className="text-bad">*</span>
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
                Tell us what happened <span className="text-bad">*</span>
              </label>
              <textarea
                id="cust-description"
                required
                rows={3}
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                  if (e.target.value.trim().length >= 5) {
                    setFieldErrors((prev) => ({ ...prev, description: undefined }));
                  }
                }}
                placeholder="Describe the damage, defect, or issue with the item..."
                className={`w-full rounded-sm border bg-surface p-2.5 text-sm leading-5 text-ink focus:border-accent-ink ${
                  fieldErrors.description ? "border-bad" : "border-rule-strong"
                }`}
              />
              {fieldErrors.description && (
                <p className="mt-1 text-xs font-medium text-bad">{fieldErrors.description}</p>
              )}
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-semibold text-ink">
                  Product photos ({images.length}/5) <span className="text-bad">*</span>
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
                  onChange={(e) => {
                    handlePhotoFiles(e.target.files);
                    setFieldErrors((prev) => ({ ...prev, photos: undefined }));
                  }}
                />
              </div>
              {fieldErrors.photos && (
                <p className="mt-1 text-xs font-medium text-bad">{fieldErrors.photos}</p>
              )}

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

              {/* Video proof upload (included alongside product photos) */}
              <div className="mt-4 border-t border-rule pt-4">
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
                    <Video className="h-3.5 w-3.5 text-accent-ink" />
                    <span>Unboxing / proof video ({videos.length}/2)</span>
                    <span className="rounded-sm bg-surface-muted px-1.5 py-0.5 text-[10px] font-medium text-ink-tertiary">
                      Optional · AI checked
                    </span>
                  </label>
                  <span className="text-xs text-ink-tertiary">MP4, WebM, MOV · max 18 MB</span>
                </div>

                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    void handleVideoFiles(e.dataTransfer.files);
                  }}
                  className="flex flex-col items-center justify-center rounded-sm bg-canvas px-4 py-4 text-center outline-1 outline-dashed outline-rule-strong"
                >
                  <Video className="h-5 w-5 text-accent-ink" strokeWidth={1.75} />
                  <p className="mt-1.5 text-xs text-ink-secondary">
                    Drag a short video here or{" "}
                    <button
                      type="button"
                      onClick={() => videoInputRef.current?.click()}
                      className="font-semibold text-accent-ink hover:underline"
                    >
                      upload video
                    </button>
                  </p>
                  <p className="mt-0.5 text-[11px] text-ink-tertiary">
                    Gemini AI checks your video for cuts, tampering, empty boxes, and AI-generated clips.
                  </p>
                  <input
                    ref={videoInputRef}
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime,video/*"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      void handleVideoFiles(e.target.files);
                      e.target.value = "";
                    }}
                  />
                </div>
                {videoError && (
                  <p className="mt-1 text-xs font-medium text-bad">{videoError}</p>
                )}

                {videos.length > 0 && (
                  <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {videos.map((vid, idx) => (
                      <div
                        key={`${vid.name}-${idx}`}
                        className="relative overflow-hidden rounded-sm border border-rule bg-surface-muted"
                      >
                        <video
                          src={vid.dataUrl}
                          controls
                          preload="metadata"
                          className="aspect-video w-full bg-black object-contain"
                        />
                        <div className="flex items-center justify-between gap-2 bg-canvas px-2.5 py-1.5 text-[11px]">
                          <span className="truncate font-medium text-ink">
                            {vid.name} · {vid.sizeMb} MB
                          </span>
                          <button
                            type="button"
                            aria-label={`Remove video ${idx + 1}`}
                            onClick={() =>
                              setVideos((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm bg-ink/80 text-canvas hover:bg-bad-fill hover:text-white"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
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
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-accent px-4 text-sm font-semibold text-accent-on transition-colors hover:bg-accent-hover disabled:opacity-60"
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
        )}

        {/* Verification Progress, Invoice matrix, Decision */}
        {activeSection === "verification-progress" && (
        <div
          id="verification-progress"
          className="space-y-6"
        >
          {error && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-bad-rule bg-bad-soft px-4 py-3 text-xs font-medium text-bad"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={() => setActiveSection("start-return")}
                className="rounded-sm bg-surface px-2.5 py-1 text-xs font-semibold text-ink hover:bg-canvas"
              >
                Edit return request
              </button>
            </div>
          )}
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
                {latestResult.storeName && (
                  <p className="text-xs text-ink-secondary">
                    <strong className="font-semibold text-ink">Store purchased: </strong>
                    {latestResult.storeName}
                  </p>
                )}
                {latestResult.staffNote && (
                  <p className="rounded-sm bg-accent-soft/60 px-3 py-2 text-xs text-ink">
                    <strong className="font-semibold">Retailer desk note: </strong>
                    {latestResult.staffNote}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <EligibilityBadge verdict={latestResult.eligibilityVerdict} />
                  <ActionTag action={latestResult.recommendedAction} />
                </div>
                <p className="text-xs leading-5 text-ink-secondary">
                  <strong className="text-ink">Inspection summary: </strong>
                  {latestResult.damageSummary}
                </p>
                {latestResult.videoSummary && (
                  <p className="rounded-sm bg-canvas px-3 py-2 text-xs leading-5 text-ink-secondary">
                    <strong className="text-ink">Video AI check: </strong>
                    {latestResult.videoSummary}
                  </p>
                )}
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
                        Support timeline: {latestResult.grievanceAckHours}h reply ·{" "}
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
        )}

      {/* Customer's submitted returns ONLY (starts empty — zero demo history) */}
      {activeSection === "my-returns" && (
      <section
        id="my-returns"
        className="rounded-md border border-rule bg-surface"
      >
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
              Upload an invoice to file your first return request.
            </p>
            <button
              type="button"
              onClick={() => setActiveSection("start-return")}
              className="mt-3 inline-flex items-center gap-1.5 rounded-sm bg-accent px-3 py-1.5 text-xs font-semibold text-accent-on hover:bg-accent-hover"
            >
              Start a return
            </button>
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
                {myReturns.map((r) => {
                  const isHighlighted = highlightedCaseId === r.id;
                  return (
                  <tr
                    key={r.id}
                    id={`cust-row-${r.id}`}
                    className={
                      isHighlighted
                        ? "bg-accent-soft/75 ring-2 ring-inset ring-accent transition-colors"
                        : "transition-colors"
                    }
                  >
                    <td className="px-6 py-3">
                      <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs font-semibold text-ink">
                        <span>{r.id}</span>
                        {isHighlighted && (
                          <span className="rounded-sm bg-accent px-1.5 py-0.5 font-sans text-[10px] font-semibold text-accent-on">
                            Selected
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-ink-tertiary">
                        {formatShortDate(r.createdAt)}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="text-sm font-medium text-ink">{r.product}</div>
                      <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs text-ink-tertiary">
                        <span>{r.orderId}</span>
                        {r.storeName && (
                          <span className="rounded-sm bg-canvas px-1.5 py-0.5 font-sans text-[11px] font-medium text-ink-secondary">
                            {r.storeName}
                          </span>
                        )}
                        {(r.videoCount || 0) > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-sm bg-accent-soft px-1.5 py-0.5 font-sans text-[11px] font-medium text-accent-ink">
                            <Video className="h-3 w-3" />
                            Video
                          </span>
                        )}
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
                      <div>{r.statusMessage}</div>
                      {r.staffNote && (
                        <div className="mt-1 rounded-sm bg-canvas px-2 py-1 text-[11px] text-ink">
                          <strong className="font-semibold">Desk note:</strong> {r.staffNote}
                        </div>
                      )}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      )}

      {/* DB-backed Notifications feed */}
      {activeSection === "notifications" && (
        <section
          id="notifications"
          className="rounded-md border border-rule bg-surface"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule px-6 py-3.5">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-accent-ink" />
              <h2 className="text-sm font-semibold text-ink">Notifications &amp; updates</h2>
              {unreadCount > 0 && (
                <span className="rounded-sm bg-accent-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-accent-ink tabular-nums">
                  {unreadCount} unread
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void syncPortalData({ manual: true, notifyNew: false })}
                className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-rule-strong bg-surface px-2.5 text-xs font-medium text-ink-secondary hover:bg-canvas hover:text-ink"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
                Refresh
              </button>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void markNotificationsRead()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-sm bg-accent px-2.5 text-xs font-semibold text-accent-on hover:bg-accent-hover"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Mark all read
                </button>
              )}
            </div>
          </div>

          {notifications.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <p className="text-sm font-medium text-ink">No notifications yet</p>
              <p className="mt-1 text-xs text-ink-secondary">
                Updates appear here automatically when you submit a return or when the retailer desk takes action.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-rule">
              {notifications.map((n) => (
                <li
                  key={n.id}
                  className={`flex flex-col justify-between gap-3 px-6 py-4 sm:flex-row sm:items-start ${
                    n.isRead ? "bg-surface" : "bg-accent-soft/40"
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {!n.isRead && (
                        <span
                          aria-label="Unread"
                          className="h-2 w-2 shrink-0 rounded-full bg-accent-ink"
                        />
                      )}
                      <span className="text-sm font-semibold text-ink">{n.title}</span>
                      {n.caseId && (
                        <span className="rounded-sm bg-canvas px-1.5 py-0.5 font-mono text-[11px] font-medium text-ink-secondary">
                          {n.caseId}
                        </span>
                      )}
                      <span className="font-mono text-[11px] text-ink-tertiary">
                        {formatShortDate(n.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs leading-5 text-ink-secondary">{n.message}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {n.caseId && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!n.isRead) void markNotificationsRead([n.id]);
                          openCaseFromNotification(n.caseId!);
                        }}
                        className="rounded-sm border border-rule-strong bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:bg-canvas"
                      >
                        View return
                      </button>
                    )}
                    {!n.isRead && (
                      <button
                        type="button"
                        onClick={() => void markNotificationsRead([n.id])}
                        className="rounded-sm bg-surface-muted px-2.5 py-1 text-xs font-medium text-ink-secondary hover:bg-accent-soft hover:text-accent-ink"
                      >
                        Mark read
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Return policy & statutory protection summary */}
      {activeSection === "return-policy" && (
      <section
        id="return-policy"
        className="rounded-md border border-rule bg-surface"
      >
        <div className="flex items-center justify-between border-b border-rule px-6 py-3.5">
          <h2 className="text-sm font-semibold text-ink">
            Return policies &amp; buyer rights
          </h2>
          <span className="rounded-sm bg-mint px-2 py-0.5 text-xs font-medium text-ink">
            E-Commerce Rules, 2020
          </span>
        </div>
        <div className="grid grid-cols-1 divide-y divide-rule md:grid-cols-3 md:divide-x md:divide-y-0">
          <div className="p-5 space-y-1.5">
            <div className="text-xs font-semibold text-ink">
              Category Return Windows
            </div>
            <p className="text-xs leading-5 text-ink-secondary">
              Phones, watches, audio, tablets, and accessories have 7–10 day return windows from delivery. Personal care &amp; hygiene items have a 7-day defect-only window.
            </p>
          </div>
          <div className="p-5 space-y-1.5">
            <div className="text-xs font-semibold text-ink">
              48h Damage &amp; Rule 6 Protection
            </div>
            <p className="text-xs leading-5 text-ink-secondary">
              Visible transit damage should be reported within 48 hours of delivery. Under Rule 6, defective, damaged, or wrong items cannot be unfairly refused once invoice &amp; photo checks pass.
            </p>
          </div>
          <div className="p-5 space-y-1.5">
            <div className="text-xs font-semibold text-ink">
              Support Timeline &amp; Next Steps
            </div>
            <p className="text-xs leading-5 text-ink-secondary">
              Disputes are acknowledged within 48 hours and resolved within 30 days. Electronics follow replacement-first policy (refund issued if replacement is out of stock).
            </p>
          </div>
        </div>
      </section>
      )}

      {/* Registered customer account details */}
      {activeSection === "account-profile" && (
        <section
          id="account-profile"
          className="rounded-md border border-rule bg-surface"
        >
          <div className="flex items-center justify-between border-b border-rule px-6 py-3.5">
            <div className="flex items-center gap-2">
              <UserRound className="h-4 w-4 text-accent-ink" />
              <h2 className="text-sm font-semibold text-ink">
                Customer account details
              </h2>
            </div>
            <span className="rounded-sm bg-mint px-2 py-0.5 font-mono text-xs font-semibold text-ink">
              {user.customerId || "Customer"}
            </span>
          </div>
          <dl className="grid grid-cols-1 gap-x-8 gap-y-4 p-6 text-sm sm:grid-cols-2">
            {[
              { label: "Customer ID", value: user.customerId, mono: true },
              { label: "Full name", value: user.name },
              { label: "Email address", value: user.email, mono: true },
              { label: "Phone number", value: user.phone, mono: true },
              {
                label: "Pickup / Street address",
                value: user.address
                  ? [
                      user.address,
                      [user.city, user.state].filter(Boolean).join(", "),
                      user.pincode,
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : undefined,
              },
            ].map((item) => (
              <div key={item.label} className="border-b border-rule pb-3 last:border-b-0">
                <dt className="text-xs font-medium text-ink-tertiary">{item.label}</dt>
                <dd
                  className={`mt-1 text-sm text-ink ${
                    item.mono ? "font-mono text-xs" : ""
                  }`}
                >
                  {item.value || <span className="text-ink-tertiary">Not provided</span>}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </div>
      <CustomerAssistant
        returnsCount={myReturns.length}
        unreadCount={unreadCount}
        latestReturnSummary={
          myReturns[0]
            ? `${myReturns[0].id} (${myReturns[0].product}) is ${myReturns[0].status.replaceAll("_", " ")}.`
            : null
        }
        onNavigate={(sec) => setActiveSection(sec)}
        onMarkAllRead={() => void markNotificationsRead()}
        onEnableAlerts={() => void handleToggleAlerts()}
      />
    </PortalShell>
  );
}
