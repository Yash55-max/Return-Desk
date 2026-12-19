"use client";

import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatCurrency, labelAction } from "@frontend/lib/format";
import type { Action, RecoveryOption } from "@backend/types";

export function NetValueChart({
  options,
  selectedAction,
  currency = "INR",
}: {
  options: RecoveryOption[];
  selectedAction: Action;
  currency?: string;
}) {
  const sym = currency.toUpperCase() === "INR" ? "₹" : "$";
  const chartData = options.map((opt) => ({
    name: labelAction(opt.action),
    action: opt.action,
    netValue: opt.netValue,
    expectedResale: opt.expectedResale,
    processingCost: opt.processingCost,
  }));

  return (
    <div className="h-[196px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={chartData}
          layout="vertical"
          margin={{ top: 4, right: 18, left: 4, bottom: 4 }}
        >
          <XAxis
            type="number"
            tick={{ fontSize: 11, fill: "var(--chart-axis)" }}
            axisLine={{ stroke: "var(--chart-line)" }}
            tickLine={false}
            tickFormatter={(v) => `${sym}${v}`}
          />
          <YAxis
            type="category"
            dataKey="name"
            width={118}
            tick={{ fontSize: 12, fill: "var(--chart-label)", fontWeight: 500 }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            cursor={{ fill: "var(--chart-cursor)" }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const row = payload[0].payload as (typeof chartData)[number];
              return (
                <div className="rounded-sm border border-rule-strong bg-surface px-3 py-2 text-xs shadow-sm">
                  <div className="font-semibold text-ink">{row.name}</div>
                  <div className="mt-1 space-y-0.5 text-ink-secondary tabular-nums">
                    <div>Resale: {formatCurrency(row.expectedResale, currency)}</div>
                    <div>Cost: -{formatCurrency(row.processingCost, currency)}</div>
                    <div className="border-t border-rule pt-0.5 font-semibold text-ink">
                      Net: {formatCurrency(row.netValue, currency)}
                    </div>
                  </div>
                </div>
              );
            }}
          />
          <Bar dataKey="netValue" radius={[0, 3, 3, 0]} barSize={20} isAnimationActive={false}>
            {chartData.map((entry) => (
              <Cell
                key={entry.action}
                fill={
                  entry.action === selectedAction
                    ? "var(--chart-bar-active)"
                    : "var(--chart-bar-muted)"
                }
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
