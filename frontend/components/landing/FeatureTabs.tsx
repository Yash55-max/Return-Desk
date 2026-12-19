"use client";

import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { CheckCircle2, AlertCircle } from "lucide-react";
import { SplitText } from "@frontend/components/ui/SplitText";
import { featureTabs } from "@frontend/lib/content";

export function FeatureTabs() {
  const [active, setActive] = useState(0);
  const prefersReduced = useReducedMotion();
  const current = featureTabs[active];

  return (
    <section id="features" className="border-b border-rule-strong bg-canvas">
      <div className="mx-auto max-w-[1360px] px-5 pt-20 pb-12 text-center sm:px-8">
        <h2 className="font-serif text-[36px] font-normal leading-[1.12] tracking-[-0.02em] text-ink sm:text-[52px]">
          <SplitText text="Your invoice-verified" />{" "}
          <span className="mt-1 inline-block rounded-lg border-[1.5px] border-rule-strong px-3.5 pb-1 pt-0.5">
            return experience
          </span>
        </h2>
      </div>

      {/* Architectural 2-column grid matching Webflow site */}
      <div className="grid grid-cols-1 border-t border-rule-strong lg:grid-cols-2">
        {/* Left: Accordion tabs */}
        <div
          role="tablist"
          aria-label="ReturnDesk capabilities"
          className="divide-y divide-rule-strong border-b border-rule-strong lg:border-b-0 lg:border-r"
        >
          {featureTabs.map((tab, idx) => {
            const isActive = idx === active;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActive(idx)}
                className={`block w-full px-6 py-7 text-left transition-colors sm:px-12 sm:py-8 ${
                  isActive ? "bg-mint" : "bg-surface hover:bg-surface-muted"
                }`}
              >
                <div className="flex items-center justify-between gap-4">
                  <h3 className="font-serif text-2xl font-normal text-ink sm:text-[28px]">
                    {tab.title}
                  </h3>
                  <span className="shrink-0 font-mono text-xs font-medium text-ink-secondary">
                    {tab.badge}
                  </span>
                </div>
                <AnimatePresence initial={false}>
                  {isActive && (
                    <motion.p
                      initial={prefersReduced ? false : { height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={prefersReduced ? undefined : { height: 0, opacity: 0 }}
                      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                      className="max-w-[54ch] overflow-hidden pt-3 text-sm leading-6 text-ink-secondary sm:text-[15px]"
                    >
                      {tab.body}
                    </motion.p>
                  )}
                </AnimatePresence>
              </button>
            );
          })}
        </div>

        {/* Right: Animated showcase panel */}
        <div className="flex min-h-[420px] items-center justify-center bg-surface-muted p-6 sm:p-12">
          <AnimatePresence mode="wait">
            <motion.div
              key={current.id}
              initial={prefersReduced ? false : { opacity: 0, y: 18, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={prefersReduced ? undefined : { opacity: 0, y: -12, scale: 0.98 }}
              transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
              className="w-full max-w-[460px] overflow-hidden rounded-xl border-[1.5px] border-rule-strong bg-surface shadow-[0_18px_40px_-24px_rgba(0,0,0,0.28)]"
            >
              <div className="flex items-center justify-between border-b border-rule-strong bg-butter px-4 py-2.5 text-xs font-semibold text-ink">
                <span>{current.previewTitle}</span>
                <span className="font-mono">{current.metric}</span>
              </div>
              <div className="aspect-[16/10] w-full overflow-hidden bg-surface-muted">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={current.image}
                  alt={current.title}
                  className="h-full w-full object-cover object-top"
                />
              </div>
              <ul className="divide-y divide-rule px-4 py-2">
                {current.rows.map((row) => (
                  <li
                    key={row.label}
                    className="flex items-center justify-between py-2.5 text-xs"
                  >
                    <span className="font-medium text-ink-secondary">{row.label}</span>
                    <span
                      className={`inline-flex items-center gap-1.5 font-mono font-semibold ${
                        row.ok ? "text-ok" : "text-bad"
                      }`}
                    >
                      {row.ok ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : (
                        <AlertCircle className="h-3.5 w-3.5" />
                      )}
                      {row.val}
                    </span>
                  </li>
                ))}
              </ul>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}
