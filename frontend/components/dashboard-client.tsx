"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BarChart3,
  Bell,
  Building2,
  CheckCheck,
  CheckCircle2,
  Clock,
  Crown,
  Gavel,
  Home,
  Inbox,
  Layers,
  LayoutDashboard,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  Unlock,
  Video,
  X,
  XCircle,
} from "lucide-react";
import { PortalShell, type SidebarGroup } from "./portal-sidebar";
import { FraudIntelligencePanel } from "./fraud-intelligence-panel";
import { RetailerKpiOverview } from "./retailer-kpi-overview";
import {
  ActionTag,
  ChannelBadge,
  EligibilityBadge,
  RiskPill,
  StatusBadge,
} from "./status-badges";
import { formatCurrency, formatShortDate, labelAction } from "@frontend/lib/format";
import type { CustomerNotification, SessionUser } from "@backend/services/auth";
import type { Action, EditLockInfo, ReturnCase } from "@backend/types";

type FilterTab = "all" | "needs_review" | "held" | "auto_approved" | "rejected" | "decided";
type RetailerSection =
  | "queue-overview"
  | "triage-table"
  | "notifications"
  | "fraud-intelligence"
  | "fraud-recovery-summary"
  | "super-admin"
  | "store-profile";

export function DashboardClient({
  initialCases,
  user,
}: {
  initialCases: ReturnCase[];
  user?: SessionUser;
}) {
  const router = useRouter();
  const [cases, setCases] = useState<ReturnCase[]>(initialCases);
  const [syncingChannel, setSyncingChannel] = useState(false);
  const [syncNotice, setSyncNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [adminUsers, setAdminUsers] = useState<Array<{
    id: string;
    email: string;
    name: string;
    role: string;
    isSuperAdmin?: boolean;
    customerId?: string | null;
    title?: string | null;
  }>>([]);
  const [activeLocks, setActiveLocks] = useState<EditLockInfo[]>([]);
  const [notifications, setNotifications] = useState<CustomerNotification[]>([]);
  const [highlightedCaseId, setHighlightedCaseId] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<RetailerSection>("triage-table");
  const [tab, setTab] = useState<FilterTab>("all");
  const [query, setQuery] = useState("");

  const unreadNotifCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );

  const loadNotifications = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as { notifications?: CustomerNotification[] };
      if (Array.isArray(json.notifications)) {
        setNotifications(json.notifications);
      }
    } catch {
      // ignore transient network errors
    }
  }, []);

  useEffect(() => {
    void loadNotifications();
    const timer = window.setInterval(() => void loadNotifications(), 4000);
    return () => window.clearInterval(timer);
  }, [loadNotifications]);

  useEffect(() => {
    if (!highlightedCaseId) return;
    const scrollTimer = window.setTimeout(() => {
      document.getElementById(`ret-row-${highlightedCaseId}`)?.scrollIntoView({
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

  const markNotifsRead = useCallback(async (ids?: string[]) => {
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
      // ignore transient errors
    }
  }, []);

  const highlightRequestFromNotif = useCallback(
    (caseId: string, notifId?: string) => {
      if (notifId) void markNotifsRead([notifId]);
      setTab("all");
      setQuery("");
      setActiveSection("triage-table");
      setHighlightedCaseId(caseId);
    },
    [markNotifsRead]
  );

  useEffect(() => {
    if (!syncNotice) return;
    const t = window.setTimeout(() => setSyncNotice(null), 6000);
    return () => window.clearTimeout(t);
  }, [syncNotice]);

  const loadAdminData = useCallback(async () => {
    if (!user?.isSuperAdmin) return;
    try {
      const [uRes, lRes] = await Promise.all([
        fetch("/api/admin/users", { cache: "no-store" }),
        fetch("/api/locks", { cache: "no-store" }),
      ]);
      if (uRes.ok) {
        const uj = (await uRes.json()) as { users?: typeof adminUsers };
        setAdminUsers(uj.users || []);
      }
      if (lRes.ok) {
        const lj = (await lRes.json()) as { locks?: EditLockInfo[] };
        setActiveLocks(lj.locks || []);
      }
    } catch {
      // ignore transient errors
    }
  }, [user?.isSuperAdmin]);

  useEffect(() => {
    if (activeSection === "super-admin") {
      void loadAdminData();
    }
  }, [activeSection, loadAdminData]);

  const handleForceUnlock = async (resourceId: string) => {
    try {
      const res = await fetch(`/api/returns/${encodeURIComponent(resourceId)}/lock`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not unlock case");
      setActiveLocks((prev) => prev.filter((l) => l.resourceId !== resourceId));
      setSyncNotice({ type: "ok", text: `Force-released DB lock on ${resourceId}.` });
    } catch (err) {
      setSyncNotice({ type: "err", text: err instanceof Error ? err.message : "Unlock failed" });
    }
  };

  const handleDeleteCase = async (caseId: string) => {
    try {
      const res = await fetch(`/api/returns/${encodeURIComponent(caseId)}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not delete case");
      setCases((prev) => prev.filter((c) => c.id !== caseId));
      setActiveLocks((prev) => prev.filter((l) => l.resourceId !== caseId));
      setSyncNotice({ type: "ok", text: `Deleted case ${caseId} from PostgreSQL.` });
    } catch (err) {
      setSyncNotice({ type: "err", text: err instanceof Error ? err.message : "Delete failed" });
    }
  };

  const handleSyncReturns = async () => {
    setSyncingChannel(true);
    setSyncNotice(null);
    try {
      const res = await fetch("/api/channels/flipkart/sync", { method: "POST" });
      const json = (await res.json()) as {
        error?: string;
        mode?: string;
        syncedCount?: number;
        skippedCount?: number;
        cases?: ReturnCase[];
      };
      if (!res.ok) {
        throw new Error(json.error || "Failed to sync marketplace returns");
      }
      const added = Array.isArray(json.cases) ? json.cases : [];
      if (added.length > 0) {
        setCases((prev) => {
          const seen = new Set(added.map((c) => c.id));
          return [...added, ...prev.filter((p) => !seen.has(p.id))];
        });
      }
      const modeTag = json.mode === "live" ? "live API" : "fixture mode";
      setSyncNotice({
        type: "ok",
        text:
          (json.syncedCount || 0) > 0
            ? `Synced ${json.syncedCount} Flipkart/Shopsy return${json.syncedCount === 1 ? "" : "s"} (${modeTag})${json.skippedCount ? ` · ${json.skippedCount} already imported` : ""}.`
            : `All Flipkart/Shopsy returns are already synced (${modeTag}${json.skippedCount ? ` · ${json.skippedCount} checked` : ""}).`,
      });
    } catch (err) {
      setSyncNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Could not sync returns",
      });
    } finally {
      setSyncingChannel(false);
    }
  };

  const stats = useMemo(() => {
    const total = cases.length;
    const autoApproved = cases.filter((c) => c.status === "auto_approved").length;
    const reviewOrHeld = cases.filter(
      (c) => c.status === "held" || c.status === "needs_review"
    ).length;
    const recovery = cases
      .filter((c) => c.status !== "rejected")
      .reduce((sum, c) => sum + (c.recommendation.options[0]?.netValue || 0), 0);
    return { total, autoApproved, reviewOrHeld, recovery };
  }, [cases]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return cases.filter((c) => {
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
        (c.order?.product || "").toLowerCase().includes(q) ||
        (c.storeName || "").toLowerCase().includes(q) ||
        (c.channel || "own_store").toLowerCase().includes(q)
      );
    });
  }, [cases, tab, query]);

  const tabs: { key: FilterTab; label: string; count: number }[] = useMemo(
    () => [
      { key: "all", label: "All", count: cases.length },
      {
        key: "needs_review",
        label: "Needs review",
        count: cases.filter((c) => c.status === "needs_review").length,
      },
      {
        key: "held",
        label: "Held",
        count: cases.filter((c) => c.status === "held").length,
      },
      {
        key: "auto_approved",
        label: "Auto-approved",
        count: cases.filter((c) => c.status === "auto_approved").length,
      },
      {
        key: "rejected",
        label: "Rejected",
        count: cases.filter((c) => c.status === "rejected").length,
      },
      {
        key: "decided",
        label: "Staff decided",
        count: cases.filter(
          (c) => c.status === "staff_approved" || c.status === "staff_overridden"
        ).length,
      },
    ],
    [cases]
  );

  const fraudSummary = useMemo(() => {
    const counts = new Map<string, { code: string; count: number; totalWeight: number }>();
    for (const c of cases) {
      for (const f of c.fraud.flags) {
        const prev = counts.get(f.code) || { code: f.code, count: 0, totalWeight: 0 };
        prev.count += 1;
        prev.totalWeight += f.weight;
        counts.set(f.code, prev);
      }
    }
    return Array.from(counts.values()).sort((a, b) => b.count - a.count);
  }, [cases]);

  const dispositionSummary = useMemo(() => {
    const actions: Action[] = ["restock", "refurbish_resell", "repair", "recycle"];
    return actions.map((action) => {
      const matching = cases.filter(
        (c) => c.status !== "rejected" && c.recommendation.action === action
      );
      const net = matching.reduce(
        (sum, c) => sum + (c.recommendation.options[0]?.netValue || 0),
        0
      );
      return { action, count: matching.length, net };
    });
  }, [cases]);

  const sidebarGroups: SidebarGroup[] = useMemo(
    () => [
      {
        title: "Workspace Sections",
        items: [
          {
            id: "sec-overview",
            label: "KPI Overview",
            icon: <LayoutDashboard className="h-4 w-4" />,
            badge: stats.total,
            badgeTone: "neutral",
            active: activeSection === "queue-overview",
            onClick: () => setActiveSection("queue-overview"),
          },
          {
            id: "sec-table",
            label: "Return Queue",
            icon: <Inbox className="h-4 w-4" />,
            badge: filtered.length,
            badgeTone: "accent",
            active: activeSection === "triage-table",
            onClick: () => setActiveSection("triage-table"),
          },
          {
            id: "sec-notifications",
            label: "Notifications",
            icon: <Bell className="h-4 w-4" />,
            badge: unreadNotifCount > 0 ? unreadNotifCount : notifications.length,
            badgeTone: unreadNotifCount > 0 ? "accent" : "neutral",
            dotTone: unreadNotifCount > 0 ? "accent" : undefined,
            active: activeSection === "notifications",
            onClick: () => setActiveSection("notifications"),
          },
          {
            id: "sec-intelligence",
            label: "Fraud Intelligence",
            icon: <ShieldAlert className="h-4 w-4" />,
            badge: 10,
            badgeTone: "ok",
            active: activeSection === "fraud-intelligence",
            onClick: () => setActiveSection("fraud-intelligence"),
          },
          {
            id: "sec-analytics",
            label: "Fraud & Recovery",
            icon: <BarChart3 className="h-4 w-4" />,
            badge: fraudSummary.length,
            badgeTone: fraudSummary.length > 0 ? "warn" : "neutral",
            active: activeSection === "fraud-recovery-summary",
            onClick: () => setActiveSection("fraud-recovery-summary"),
          },
          ...(user?.isSuperAdmin
            ? [
                {
                  id: "sec-super-admin",
                  label: "Super Admin",
                  icon: <Crown className="h-4 w-4" />,
                  badge: activeLocks.length > 0 ? `${activeLocks.length} lock` : "Admin",
                  badgeTone: (activeLocks.length > 0 ? "warn" : "accent") as "warn" | "accent",
                  active: activeSection === "super-admin",
                  onClick: () => setActiveSection("super-admin"),
                },
              ]
            : []),
          {
            id: "sec-profile",
            label: "Store Profile",
            icon: <Building2 className="h-4 w-4" />,
            active: activeSection === "store-profile",
            onClick: () => setActiveSection("store-profile"),
          },
        ],
      },
      {
        title: "Queue Views",
        items: [
          {
            id: "filter-all",
            label: "All cases",
            icon: <Layers className="h-4 w-4" />,
            badge: tabs[0].count,
            active: activeSection === "triage-table" && tab === "all",
            onClick: () => {
              setTab("all");
              setActiveSection("triage-table");
            },
          },
          {
            id: "filter-review",
            label: "Needs review",
            icon: <Clock className="h-4 w-4" />,
            dotTone: "warn",
            badge: tabs[1].count,
            badgeTone: tabs[1].count > 0 ? "warn" : "neutral",
            active: activeSection === "triage-table" && tab === "needs_review",
            onClick: () => {
              setTab("needs_review");
              setActiveSection("triage-table");
            },
          },
          {
            id: "filter-held",
            label: "Held / Fraud",
            icon: <ShieldAlert className="h-4 w-4" />,
            dotTone: "bad",
            badge: tabs[2].count,
            badgeTone: tabs[2].count > 0 ? "bad" : "neutral",
            active: activeSection === "triage-table" && tab === "held",
            onClick: () => {
              setTab("held");
              setActiveSection("triage-table");
            },
          },
          {
            id: "filter-auto",
            label: "Auto-approved",
            icon: <CheckCircle2 className="h-4 w-4" />,
            dotTone: "ok",
            badge: tabs[3].count,
            badgeTone: tabs[3].count > 0 ? "ok" : "neutral",
            active: activeSection === "triage-table" && tab === "auto_approved",
            onClick: () => {
              setTab("auto_approved");
              setActiveSection("triage-table");
            },
          },
          {
            id: "filter-rejected",
            label: "Rejected",
            icon: <XCircle className="h-4 w-4" />,
            badge: tabs[4].count,
            active: activeSection === "triage-table" && tab === "rejected",
            onClick: () => {
              setTab("rejected");
              setActiveSection("triage-table");
            },
          },
          {
            id: "filter-decided",
            label: "Staff decided",
            icon: <Gavel className="h-4 w-4" />,
            badge: tabs[5].count,
            active: activeSection === "triage-table" && tab === "decided",
            onClick: () => {
              setTab("decided");
              setActiveSection("triage-table");
            },
          },
        ],
      },
    ],
    [activeLocks.length, activeSection, filtered.length, fraudSummary.length, notifications.length, stats.total, tab, tabs, unreadNotifCount, user?.isSuperAdmin]
  );

  return (
    <PortalShell
      portalLabel={user?.isSuperAdmin ? "Super Admin" : "Retailer Portal"}
      portalTone="retailer"
      userName={user?.name || "Retailer Operations"}
      userMeta={
        user?.businessName
          ? `${user.title || "Retailer"} · ${user.businessName}`
          : user?.title || `${stats.reviewOrHeld} awaiting review`
      }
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
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-ink">
              {user?.isSuperAdmin
                ? "All stores return queue"
                : user?.businessName
                  ? `${user.businessName} · Return queue`
                  : "Retailer return queue"}
            </h1>
            <p className="mt-1 text-sm text-ink-secondary">
              Check flagged returns, view photo results, and approve, reject, or change the next step.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setActiveSection("notifications")}
              className={`inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-xs font-semibold transition-colors ${
                unreadNotifCount > 0
                  ? "border-accent bg-accent-soft text-accent-ink"
                  : "border-rule-strong bg-surface text-ink hover:bg-canvas"
              }`}
            >
              <Bell className="h-3.5 w-3.5" />
              <span>Updates</span>
              {unreadNotifCount > 0 && (
                <span className="rounded-sm bg-accent px-1.5 py-0.5 font-mono text-[10px] leading-none text-accent-on tabular-nums">
                  {unreadNotifCount}
                </span>
              )}
            </button>
            <span className="text-xs font-medium text-ink-tertiary tabular-nums">
              {stats.reviewOrHeld} awaiting review
            </span>
            <button
              type="button"
              onClick={() => void handleSyncReturns()}
              disabled={syncingChannel}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-rule-strong bg-surface px-3 text-xs font-semibold text-ink transition-colors hover:bg-canvas disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingChannel ? "animate-spin" : ""}`} />
              <span>{syncingChannel ? "Syncing..." : "Sync returns"}</span>
            </button>
          </div>
        </div>

        {syncNotice && (
          <div
            role="status"
            aria-live="assertive"
            className={`fixed top-20 right-4 z-50 flex w-[380px] max-w-[calc(100vw-2rem)] items-start justify-between gap-3 rounded-md border px-4 py-3 text-xs font-medium shadow-xl ${
              syncNotice.type === "ok"
                ? "border-ok-rule bg-ok-soft text-ok"
                : "border-bad-rule bg-bad-soft text-bad"
            }`}
          >
            <div className="flex items-start gap-2">
              {syncNotice.type === "ok" ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <span className="leading-5 text-ink">{syncNotice.text}</span>
            </div>
            <button
              type="button"
              aria-label="Dismiss popup"
              onClick={() => setSyncNotice(null)}
              className="rounded-sm p-1 text-ink-tertiary hover:bg-surface hover:text-ink"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* KPI Overview section */}
        {activeSection === "queue-overview" && (
          <RetailerKpiOverview
            cases={cases}
            onOpenQueue={() => setActiveSection("triage-table")}
            onFilterStatus={(nextTab) => {
              setTab(nextTab);
              setActiveSection("triage-table");
            }}
          />
        )}

        {/* Fraud Intelligence Scoreboard + Graph + Impact Panel */}
        {activeSection === "fraud-intelligence" && <FraudIntelligencePanel />}

        {/* Triage table section */}
        {activeSection === "triage-table" && (
        <section
          id="triage-table"
          className="rounded-md border border-rule bg-surface"
        >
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
              aria-label="Search returns"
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
                  <th className="px-3 py-2.5">Channel</th>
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
                  const isHighlighted = highlightedCaseId === c.id;
                  return (
                    <tr
                      key={c.id}
                      id={`ret-row-${c.id}`}
                      onClick={() => router.push(`/retailer/cases/${c.id}`)}
                      className={`cursor-pointer transition-colors ${
                        isHighlighted
                          ? "bg-accent-soft/80 ring-2 ring-inset ring-accent"
                          : "hover:bg-canvas"
                      }`}
                    >
                      <td className="px-5 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Link
                            href={`/retailer/cases/${c.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="font-mono text-xs font-semibold text-accent-ink hover:underline"
                          >
                            {c.id}
                          </Link>
                          {isHighlighted && (
                            <span className="rounded-sm bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-accent-on">
                              From notification
                            </span>
                          )}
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
                        <ChannelBadge channel={c.channel} />
                      </td>
                      <td className="px-3 py-3">
                        <div className="text-sm font-medium text-ink">
                          {c.order?.customerName || c.request.customerId}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs text-ink-tertiary">
                          <span>{c.request.orderId}</span>
                          {user?.isSuperAdmin && c.storeName && (
                            <span className="rounded-sm bg-canvas px-1.5 py-0.5 font-sans text-[11px] font-medium text-ink-secondary">
                              {c.storeName}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="max-w-[210px] truncate text-sm text-ink">
                          {c.order?.product || "—"}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-tertiary capitalize">
                          <span>
                            {c.damage.damageType} · sev {c.damage.severity}/10
                          </span>
                          {c.videoAnalysis && (
                            <span
                              className={`inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-[10px] font-semibold normal-case ${
                                c.videoAnalysis.aiGeneratedSuspected || c.videoAnalysis.fraudRisk === "high"
                                  ? "bg-bad-soft text-bad"
                                  : "bg-accent-soft text-accent-ink"
                              }`}
                            >
                              <Video className="h-3 w-3" />
                              {c.videoAnalysis.aiGeneratedSuspected ? "AI video alert" : "Video"}
                            </span>
                          )}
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
      )}

      {/* Retailer Notifications inbox */}
      {activeSection === "notifications" && (
        <section className="rounded-md border border-rule bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-accent-ink" />
              <h2 className="text-sm font-semibold text-ink">Notifications &amp; new requests</h2>
              {unreadNotifCount > 0 && (
                <span className="rounded-sm bg-accent-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-accent-ink tabular-nums">
                  {unreadNotifCount} unread
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void loadNotifications()}
                className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-rule-strong bg-surface px-2.5 text-xs font-medium text-ink-secondary hover:bg-canvas hover:text-ink"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </button>
              {unreadNotifCount > 0 && (
                <button
                  type="button"
                  onClick={() => void markNotifsRead()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-sm bg-accent px-2.5 text-xs font-semibold text-accent-on hover:bg-accent-hover"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Mark all read
                </button>
              )}
            </div>
          </div>

          {notifications.length === 0 ? (
            <div className="px-6 py-10 text-center text-xs text-ink-secondary">
              No notifications yet for this store account.
            </div>
          ) : (
            <ul className="divide-y divide-rule">
              {notifications.map((n) => (
                <li
                  key={n.id}
                  className={`flex flex-col justify-between gap-3 px-5 py-4 sm:flex-row sm:items-start ${
                    n.isRead ? "bg-surface" : "bg-accent-soft/40"
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {!n.isRead && (
                        <span aria-label="Unread" className="h-2 w-2 shrink-0 rounded-full bg-accent-ink" />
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
                      <>
                        <button
                          type="button"
                          onClick={() => highlightRequestFromNotif(n.caseId!, !n.isRead ? n.id : undefined)}
                          className="rounded-sm bg-accent px-2.5 py-1 text-xs font-semibold text-accent-on hover:bg-accent-hover"
                        >
                          Highlight in queue
                        </button>
                        <Link
                          href={`/retailer/cases/${encodeURIComponent(n.caseId)}?fromNotif=1`}
                          onClick={() => {
                            if (!n.isRead) void markNotifsRead([n.id]);
                          }}
                          className="rounded-sm border border-rule-strong bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:bg-canvas"
                        >
                          Open case
                        </Link>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Fraud signals & disposition recovery summary */}
      {activeSection === "fraud-recovery-summary" && (
      <section
        id="fraud-recovery-summary"
        className="grid grid-cols-1 divide-y divide-rule rounded-md border border-rule bg-surface xl:grid-cols-2 xl:divide-x xl:divide-y-0"
      >
        <div className="flex flex-col">
          <div className="flex items-center justify-between border-b border-rule px-5 py-3">
            <h2 className="text-sm font-semibold text-ink">Fraud signal breakdown</h2>
            <span className="text-xs text-ink-tertiary tabular-nums">
              {fraudSummary.length} active signal type{fraudSummary.length === 1 ? "" : "s"}
            </span>
          </div>
          {fraudSummary.length === 0 ? (
            <div className="px-5 py-6 text-xs text-ink-secondary">
              No fraud flags triggered across submitted cases yet.
            </div>
          ) : (
            <ul className="divide-y divide-rule">
              {fraudSummary.map((item) => (
                <li
                  key={item.code}
                  className="flex items-center justify-between gap-3 px-5 py-2.5 text-xs"
                >
                  <span className="font-mono font-semibold text-ink">{item.code}</span>
                  <div className="flex items-center gap-3 tabular-nums">
                    <span className="text-ink-secondary">
                      {item.count} case{item.count === 1 ? "" : "s"}
                    </span>
                    <span className="rounded-sm bg-bad-soft px-1.5 py-0.5 font-mono font-semibold text-bad">
                      +{item.totalWeight} pts
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex flex-col">
          <div className="flex items-center justify-between border-b border-rule px-5 py-3">
            <h2 className="text-sm font-semibold text-ink">Recovery by next step</h2>
            <span className="text-xs text-ink-tertiary">Active &amp; approved cases</span>
          </div>
          <ul className="divide-y divide-rule">
            {dispositionSummary.map((d) => (
              <li
                key={d.action}
                className="flex items-center justify-between gap-3 px-5 py-2.5 text-xs"
              >
                <span className="font-medium text-ink">{labelAction(d.action)}</span>
                <div className="flex items-center gap-4 tabular-nums">
                  <span className="text-ink-secondary">
                    {d.count} case{d.count === 1 ? "" : "s"}
                  </span>
                  <span className="min-w-[88px] text-right font-mono font-semibold text-ink">
                    {formatCurrency(d.net)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>
      )}

      {/* Super Admin Control Panel */}
      {activeSection === "super-admin" && user?.isSuperAdmin && (
        <div className="space-y-6">
          <section className="rounded-md border border-rule bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-accent-ink" />
                <h2 className="text-sm font-semibold text-ink">Active DB hard locks</h2>
              </div>
              <button
                type="button"
                onClick={() => void loadAdminData()}
                className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-rule-strong bg-surface px-2.5 text-xs font-medium text-ink-secondary hover:bg-canvas hover:text-ink"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </button>
            </div>
            {activeLocks.length === 0 ? (
              <div className="px-5 py-6 text-xs text-ink-secondary">
                No cases are currently locked for editing.
              </div>
            ) : (
              <ul className="divide-y divide-rule">
                {activeLocks.map((lk) => (
                  <li key={lk.resourceId} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs">
                    <div>
                      <span className="font-mono font-semibold text-ink">{lk.resourceId}</span>{" "}
                      locked by <strong>{lk.lockedByName}</strong> ({lk.lockedByEmail}) · {lk.operation}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleForceUnlock(lk.resourceId)}
                      className="inline-flex h-7 items-center gap-1 rounded-sm bg-bad-soft px-2.5 font-semibold text-bad hover:bg-bad-fill hover:text-white"
                    >
                      <Unlock className="h-3 w-3" />
                      Force unlock
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-md border border-rule bg-surface">
            <div className="flex items-center justify-between border-b border-rule px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Crown className="h-4 w-4 text-accent-ink" />
                <h2 className="text-sm font-semibold text-ink">
                  Platform accounts ({adminUsers.length})
                </h2>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] text-left text-xs">
                <thead className="border-b border-rule bg-canvas text-ink-tertiary">
                  <tr>
                    <th className="px-5 py-2.5 font-semibold">Name</th>
                    <th className="px-3 py-2.5 font-semibold">Email</th>
                    <th className="px-3 py-2.5 font-semibold">Role</th>
                    <th className="px-5 py-2.5 font-semibold">ID / Title</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {adminUsers.map((u) => (
                    <tr key={u.id}>
                      <td className="px-5 py-2.5 font-medium text-ink">{u.name}</td>
                      <td className="px-3 py-2.5 font-mono text-ink-secondary">{u.email}</td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`rounded-sm px-2 py-0.5 text-[11px] font-semibold ${
                            u.isSuperAdmin
                              ? "bg-accent-soft text-accent-ink"
                              : u.role === "retailer"
                                ? "bg-surface-muted text-ink"
                                : "bg-mint text-ink"
                          }`}
                        >
                          {u.isSuperAdmin ? "Super Admin" : u.role}
                        </span>
                      </td>
                      <td className="px-5 py-2.5 font-mono text-ink-tertiary">
                        {u.customerId || u.title || u.id}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-md border border-rule bg-surface">
            <div className="border-b border-rule px-5 py-3.5">
              <h2 className="text-sm font-semibold text-ink">Manage return records ({cases.length})</h2>
            </div>
            <ul className="max-h-72 divide-y divide-rule overflow-y-auto">
              {cases.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-xs">
                  <div className="min-w-0 truncate">
                    <span className="font-mono font-semibold text-ink">{c.id}</span> ·{" "}
                    <span className="text-ink-secondary">{c.order?.product || c.request.orderId}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteCase(c.id)}
                    className="inline-flex h-7 shrink-0 items-center gap-1 rounded-sm bg-bad-soft px-2.5 font-semibold text-bad hover:bg-bad-fill hover:text-white"
                  >
                    <Trash2 className="h-3 w-3" />
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}

      {/* Retailer store & contact profile */}
      {activeSection === "store-profile" && (
        <section
          id="store-profile"
          className="rounded-md border border-rule bg-surface"
        >
          <div className="flex items-center justify-between border-b border-rule px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-accent-ink" />
              <h2 className="text-sm font-semibold text-ink">Store &amp; account details</h2>
            </div>
            <span className="rounded-sm bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent-ink">
              Retailer
            </span>
          </div>
          <dl className="grid grid-cols-1 gap-x-8 gap-y-4 p-5 text-sm sm:grid-cols-2">
            {[
              { label: "Business / Store name", value: user?.businessName },
              { label: "Role / Job title", value: user?.title },
              { label: "Primary contact name", value: user?.name },
              { label: "Login email", value: user?.email, mono: true },
              { label: "Phone number", value: user?.phone, mono: true },
              { label: "Support email", value: user?.supportEmail, mono: true },
              { label: "GSTIN", value: user?.gstin, mono: true },
              {
                label: "Store / Warehouse address",
                value: user?.storeAddress
                  ? [
                      user.storeAddress,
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
    </PortalShell>
  );
}
