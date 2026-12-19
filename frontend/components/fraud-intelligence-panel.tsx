"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  CheckCircle2,
  Loader2,
  Network,
  Play,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import { formatCurrency } from "@frontend/lib/format";

interface ScoreboardSignal {
  id: number;
  signal: string;
  codes: string[];
  mode: string;
  description: string;
  status: "triggered" | "active";
  hitCount: number;
  sampleCaseIds: string[];
}

interface GraphNode {
  id: string;
  label: string;
  kind: "account" | "address" | "device";
  riskScore: number;
  caseCount: number;
  caseIds: string[];
  shared: boolean;
}

interface GraphEdge {
  source: string;
  target: string;
  kind: "ships_to" | "uses_device";
  caseId: string;
}

interface IntelligenceSummary {
  scoreboard: {
    totalSignals: number;
    signalsActive: number;
    signalsTriggered: number;
    totalCases: number;
    signals: ScoreboardSignal[];
  };
  graph: {
    nodes: GraphNode[];
    edges: GraphEdge[];
    clusters: Array<{ hubId: string; kind: string; accounts: string[]; caseCount: number }>;
    summary: { accounts: number; addresses: number; devices: number; sharedHubs: number };
  };
  impact: {
    simulated: boolean;
    benchmarkStat: string;
    benchmarkSource: string;
    casesAnalyzed: number;
    highRiskHeldOrRejected: number;
    autoApproved: number;
    fraudPreventedInr: number;
    recoveryValueInr: number;
    avgProcessingMs: number;
    medianProcessingMs: number;
    manualBaselineHours: number;
    automatedMinutes: number;
  };
}

interface ScenarioProbeResult {
  ranAt: string;
  totalScenarios: number;
  passedCount: number;
  results: Array<{
    key: string;
    title: string;
    signalsTriggered: string[];
    riskScore: number;
    level: string;
    anomalyScore: number | null;
    isAnomaly: boolean;
    status: string;
    passed: boolean;
  }>;
}

export function FraudIntelligencePanel() {
  const [data, setData] = useState<IntelligenceSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [probe, setProbe] = useState<ScenarioProbeResult | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await fetch("/api/intelligence/summary", { cache: "no-store" });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Failed to load Fraud Intelligence");
        if (active) setData(json as IntelligenceSummary);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Could not load analytics");
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  const handleRunAllScenarios = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await fetch("/api/intelligence/run-scenarios", { method: "POST" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to run scenarios");
      setProbe(json as ScenarioProbeResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Scenario check failed");
    } finally {
      setRunning(false);
    }
  };

  // Layout graph nodes deterministically into 3 columns: Addresses | Accounts | Devices
  const layout = useMemo(() => {
    if (!data) return { positions: new Map<string, { x: number; y: number; node: GraphNode }>(), width: 820, height: 320 };
    const addresses = data.graph.nodes.filter((n) => n.kind === "address").slice(0, 12);
    const accounts = data.graph.nodes.filter((n) => n.kind === "account").slice(0, 12);
    const devices = data.graph.nodes.filter((n) => n.kind === "device").slice(0, 12);
    const maxRows = Math.max(addresses.length, accounts.length, devices.length, 3);
    const height = Math.max(260, maxRows * 48 + 70);
    const width = 820;

    const positions = new Map<string, { x: number; y: number; node: GraphNode }>();
    const placeCol = (items: GraphNode[], x: number) => {
      const step = items.length > 0 ? (height - 76) / Math.max(items.length, 1) : 48;
      items.forEach((node, idx) => {
        positions.set(node.id, { x, y: 54 + idx * step + step / 2, node });
      });
    };
    placeCol(addresses, 130);
    placeCol(accounts, 410);
    placeCol(devices, 690);
    return { positions, width, height };
  }, [data]);

  const selectedNode = selectedNodeId ? layout.positions.get(selectedNodeId)?.node || null : null;

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-md border border-rule bg-surface p-10 text-sm text-ink-secondary">
        <Loader2 className="h-4 w-4 animate-spin text-accent-ink" />
        Loading Fraud Intelligence...
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-md border border-bad-rule bg-bad-soft p-5 text-xs font-medium text-bad">
        {error}
      </div>
    );
  }

  if (!data) return null;

  const { scoreboard, graph, impact } = data;

  return (
    <div className="space-y-6">
      {/* 1. Impact Panel (Simulated) */}
      <section className="rounded-md border border-rule bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule px-5 py-3.5">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-accent-ink" />
            <h2 className="text-sm font-semibold text-ink">Impact overview</h2>
            <span className="rounded-sm bg-warn-soft px-2 py-0.5 text-[11px] font-semibold text-warn">
              Simulated · recorded demo cases
            </span>
          </div>
          <span className="font-mono text-xs text-ink-tertiary tabular-nums">
            {impact.casesAnalyzed} cases analyzed
          </span>
        </div>

        <div className="border-b border-rule bg-canvas px-5 py-3 text-xs leading-5 text-ink-secondary">
          <strong className="font-semibold text-ink">Why this matters: </strong>
          {impact.benchmarkSource}
        </div>

        <div className="grid grid-cols-2 divide-y divide-rule md:grid-cols-4 md:divide-x md:divide-y-0">
          <div className="p-5">
            <div className="text-xs text-ink-tertiary">Money saved (held / rejected)</div>
            <div className="mt-1 font-mono text-xl font-semibold text-ink tabular-nums">
              {formatCurrency(impact.fraudPreventedInr, "INR")}
            </div>
            <div className="mt-0.5 text-[11px] text-ink-secondary">
              {impact.highRiskHeldOrRejected} high-risk / rejected claims
            </div>
          </div>
          <div className="p-5">
            <div className="text-xs text-ink-tertiary">Est. recovery value</div>
            <div className="mt-1 font-mono text-xl font-semibold text-ok tabular-nums">
              {formatCurrency(impact.recoveryValueInr, "INR")}
            </div>
            <div className="mt-0.5 text-[11px] text-ink-secondary">
              {impact.autoApproved} auto-approved straight through
            </div>
          </div>
          <div className="p-5">
            <div className="text-xs text-ink-tertiary">Avg processing time</div>
            <div className="mt-1 font-mono text-xl font-semibold text-ink tabular-nums">
              {(impact.avgProcessingMs / 1000).toFixed(1)}s
            </div>
            <div className="mt-0.5 text-[11px] text-ink-secondary">
              Median {(impact.medianProcessingMs / 1000).toFixed(1)}s per case
            </div>
          </div>
          <div className="p-5">
            <div className="text-xs text-ink-tertiary">Manual vs. automated time</div>
            <div className="mt-1 font-mono text-xl font-semibold text-accent-ink tabular-nums">
              {impact.automatedMinutes}m
            </div>
            <div className="mt-0.5 text-[11px] text-ink-secondary">
              vs. ~{impact.manualBaselineHours}h manual baseline (12m/case)
            </div>
          </div>
        </div>
      </section>

      {/* 2. Fraud Intelligence Scoreboard (10 signals + Run all scenarios) */}
      <section className="rounded-md border border-rule bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-5 py-3.5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-accent-ink" />
            <h2 className="text-sm font-semibold text-ink">
              Fraud intelligence scoreboard ({scoreboard.signalsActive}/{scoreboard.totalSignals} active)
            </h2>
            <span className="rounded-sm bg-ok-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-ok tabular-nums">
              {scoreboard.signalsTriggered} triggered in DB
            </span>
          </div>
          <button
            type="button"
            disabled={running}
            onClick={() => void handleRunAllScenarios()}
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-accent px-3.5 text-xs font-semibold text-accent-on transition-colors hover:bg-accent-hover disabled:opacity-60"
          >
            {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            <span>{running ? "Running scenarios..." : "Run all scenarios"}</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] text-left text-xs">
            <thead className="border-b border-rule bg-canvas text-ink-tertiary">
              <tr>
                <th className="px-5 py-2.5 font-semibold">#</th>
                <th className="px-3 py-2.5 font-semibold">Signal</th>
                <th className="px-3 py-2.5 font-semibold">Method</th>
                <th className="px-3 py-2.5 font-semibold">Status</th>
                <th className="px-3 py-2.5 text-right font-semibold">DB hits</th>
                <th className="px-5 py-2.5 font-semibold">Sample cases</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {scoreboard.signals.map((sig) => (
                <tr key={sig.id} className="hover:bg-canvas/70">
                  <td className="px-5 py-2.5 font-mono text-ink-tertiary tabular-nums">
                    {sig.id}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="font-semibold text-ink">{sig.signal}</div>
                    <div className="mt-0.5 text-[11px] text-ink-secondary">{sig.description}</div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <span className="rounded-sm bg-surface-muted px-1.5 py-0.5 font-mono text-[11px] text-ink-secondary">
                      {sig.mode}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-[11px] font-semibold ${
                        sig.status === "triggered"
                          ? "bg-ok-soft text-ok"
                          : "bg-accent-soft text-accent-ink"
                      }`}
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      {sig.status === "triggered" ? "Live · Triggered" : "Live · Armed"}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono font-semibold text-ink tabular-nums">
                    {sig.hitCount}
                  </td>
                  <td className="px-5 py-2.5">
                    <div className="flex flex-wrap gap-1">
                      {sig.sampleCaseIds.length === 0 ? (
                        <span className="text-ink-tertiary">—</span>
                      ) : (
                        sig.sampleCaseIds.map((cid) => (
                          <Link
                            key={cid}
                            href={`/retailer/cases/${cid}`}
                            className="rounded-sm bg-accent-soft px-1.5 py-0.5 font-mono text-[11px] font-semibold text-accent-ink hover:underline"
                          >
                            {cid}
                          </Link>
                        ))
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {probe && (
          <div className="border-t border-rule bg-canvas p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-ok" />
                <h3 className="text-xs font-semibold text-ink">
                  Scenario verification suite ({probe.passedCount}/{probe.totalScenarios} passed)
                </h3>
              </div>
              <span className="font-mono text-[11px] text-ink-tertiary">
                Scenarios A–J verified live against rule engine + IsolationForest
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
              {probe.results.map((r) => (
                <div
                  key={r.key}
                  className={`flex items-start justify-between gap-3 rounded-sm border bg-surface px-3 py-2 text-xs ${
                    r.passed ? "border-ok-rule" : "border-bad-rule"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-ink">
                      {r.key} · {r.title}
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-ink-secondary">
                      {r.signalsTriggered.length > 0 ? r.signalsTriggered.join(", ") : "clean (0 flags)"}
                    </div>
                  </div>
                  <div className="shrink-0 text-right font-mono text-[10px] tabular-nums">
                    <div className={r.passed ? "font-semibold text-ok" : "font-semibold text-bad"}>
                      {r.passed ? "PASS" : "FAIL"} · {r.riskScore}/100
                    </div>
                    <div className="text-ink-tertiary">
                      ML {r.anomalyScore ?? "—"}/100{r.isAnomaly ? " (!)" : ""}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 3. Fraud-Ring Relationship Graph */}
      <section className="rounded-md border border-rule bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Network className="h-4 w-4 text-accent-ink" />
            <h2 className="text-sm font-semibold text-ink">
              Fraud-ring relationship graph (Signal #9)
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-ink-secondary tabular-nums">
            <span>{graph.summary.accounts} accounts</span>
            <span>{graph.summary.addresses} addresses</span>
            <span>{graph.summary.devices} devices</span>
            <span className="rounded-sm bg-bad-soft px-1.5 py-0.5 font-semibold text-bad">
              {graph.summary.sharedHubs} shared hub{graph.summary.sharedHubs === 1 ? "" : "s"}
            </span>
          </div>
        </div>

        <div className="overflow-x-auto p-4">
          <svg
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            className="w-full min-w-[680px] rounded-sm border border-rule bg-canvas"
            role="img"
            aria-label="Account, address, and device relationship graph"
          >
            <text x="130" y="26" textAnchor="middle" className="fill-ink-tertiary text-[11px] font-semibold">
              ADDRESSES
            </text>
            <text x="410" y="26" textAnchor="middle" className="fill-ink-tertiary text-[11px] font-semibold">
              ACCOUNTS
            </text>
            <text x="690" y="26" textAnchor="middle" className="fill-ink-tertiary text-[11px] font-semibold">
              DEVICES
            </text>

            {/* Edges */}
            {graph.edges.map((e, idx) => {
              const s = layout.positions.get(e.source);
              const t = layout.positions.get(e.target);
              if (!s || !t) return null;
              const isHighlighted =
                selectedNodeId === e.source || selectedNodeId === e.target;
              const isShared = s.node.shared || t.node.shared;
              return (
                <line
                  key={`${e.source}-${e.target}-${idx}`}
                  x1={s.x}
                  y1={s.y}
                  x2={t.x}
                  y2={t.y}
                  stroke={isHighlighted ? "#6023C7" : isShared ? "#D92D20" : "#B8C0CC"}
                  strokeOpacity={isHighlighted ? 0.95 : isShared ? 0.65 : 0.45}
                  strokeWidth={isHighlighted ? 2.2 : isShared ? 1.6 : 1}
                />
              );
            })}

            {/* Nodes */}
            {Array.from(layout.positions.values()).map(({ x, y, node }) => {
              const active = selectedNodeId === node.id;
              const fill =
                node.kind === "account"
                  ? "#6023C7"
                  : node.shared
                    ? "#D92D20"
                    : node.kind === "address"
                      ? "#0F766E"
                      : "#475467";
              return (
                <g
                  key={node.id}
                  transform={`translate(${x}, ${y})`}
                  className="cursor-pointer"
                  onClick={() => setSelectedNodeId(active ? null : node.id)}
                >
                  <rect
                    x={-88}
                    y={-15}
                    width={176}
                    height={30}
                    rx={5}
                    fill="#FFFFFF"
                    stroke={active ? "#6023C7" : fill}
                    strokeWidth={active ? 2.2 : 1.2}
                  />
                  <circle cx={-74} cy={0} r={4} fill={fill} />
                  <text
                    x={-63}
                    y={4}
                    className="fill-ink text-[10px] font-medium"
                  >
                    {node.label.length > 21 ? `${node.label.slice(0, 20)}…` : node.label}
                  </text>
                  <text
                    x={78}
                    y={4}
                    textAnchor="end"
                    className="fill-ink-tertiary text-[9px] font-mono"
                  >
                    {node.caseCount}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div className="border-t border-rule bg-canvas px-5 py-3 text-xs text-ink-secondary">
          {selectedNode ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <strong className="text-ink">{selectedNode.label}</strong>{" "}
                <span className="capitalize">({selectedNode.kind})</span> ·{" "}
                {selectedNode.caseCount} case{selectedNode.caseCount === 1 ? "" : "s"} · peak risk{" "}
                <span className="font-mono font-semibold text-ink">{selectedNode.riskScore}/100</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {selectedNode.caseIds.map((cid) => (
                  <Link
                    key={cid}
                    href={`/retailer/cases/${cid}`}
                    className="rounded-sm bg-accent-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-accent-ink hover:underline"
                  >
                    {cid}
                  </Link>
                ))}
              </div>
            </div>
          ) : (
            <span>
              Click any account, address, or device node above to inspect linked cases. Red borders indicate shared hubs or high-frequency hotspots.
            </span>
          )}
        </div>
      </section>
    </div>
  );
}
