"use client";

import { useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, ArrowRight, CheckCircle2, RotateCw, ShieldCheck } from "lucide-react";
import { SplitText } from "@frontend/components/ui/SplitText";
import { heroContent } from "@frontend/lib/content";

export function Hero() {
  const prefersReduced = useReducedMotion();
  const [stageView, setStageView] = useState<"invoice" | "vision">("invoice");

  return (
    <section className="relative overflow-hidden border-b border-rule-strong bg-mint">
      <div className="mx-auto grid max-w-[1360px] grid-cols-1 items-center gap-12 px-5 py-16 sm:px-8 md:py-24 lg:grid-cols-12 lg:gap-10">
        {/* Left column: Serif SplitText headline + boxed highlight + dual buttons */}
        <div className="space-y-7 lg:col-span-6">
          <h1 className="font-serif text-[46px] font-normal leading-[1.06] tracking-[-0.02em] text-ink sm:text-[64px] xl:text-[76px]">
            <SplitText text={heroContent.titleLine1} immediate />
            <br />
            <SplitText text={heroContent.titleLine2} immediate delay={0.18} />
            <br />
            <motion.span
              initial={prefersReduced ? false : { opacity: 0, y: 16, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1], delay: 0.42 }}
              className="mt-2 inline-block rounded-xl border-[1.5px] border-rule-strong px-4 pb-2 pt-0.5 sm:px-5"
            >
              {heroContent.boxedPhrase}
            </motion.span>
          </h1>

          <p className="max-w-[44ch] text-base leading-7 text-ink-secondary sm:text-lg">
            {heroContent.sub}
          </p>

          <div className="flex flex-wrap items-center gap-3.5 pt-1">
            <Link
              href={heroContent.primaryHref}
              className="inline-flex h-12 items-center justify-center rounded-md bg-lavender px-7 text-sm font-semibold text-accent-on transition-colors hover:bg-lavender-hover"
            >
              {heroContent.primaryCta}
            </Link>
            <Link
              href={heroContent.secondaryHref}
              className="inline-flex h-12 items-center justify-center rounded-md border border-rule-strong bg-transparent px-7 text-sm font-semibold text-ink transition-colors hover:bg-surface/60"
            >
              {heroContent.secondaryCta}
            </Link>
          </div>
        </div>

        {/* Right column: Floating browser mockup matching Webflow hero composition */}
        <div className="relative lg:col-span-6">
          <motion.div
            animate={prefersReduced ? undefined : { y: [0, -6, 0] }}
            transition={{ duration: 6, repeat: Infinity, ease: "easeInOut" }}
            className="relative mx-auto max-w-[600px] sm:pb-12"
          >
            {/* Main browser window */}
            <div className="overflow-hidden rounded-xl border-[1.5px] border-rule-strong bg-surface shadow-[0_18px_50px_-24px_rgba(0,0,0,0.28)]">
              {/* Sunny yellow browser chrome */}
              <div className="flex items-center gap-3 border-b border-rule-strong bg-butter px-4 py-2.5">
                <div className="flex items-center gap-2 text-ink">
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <ArrowRight className="h-3.5 w-3.5" />
                  <RotateCw className="h-3.5 w-3.5" />
                </div>
                <div
                  aria-hidden="true"
                  className="h-6 flex-1 rounded-sm border border-rule-strong bg-surface px-2.5"
                />
              </div>

              {/* Switcher strip inside mockup */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule bg-surface px-4 py-3">
                <span className="text-xs font-medium text-ink">
                  Mandatory check before refund processing:
                </span>
                <div className="inline-flex rounded-sm border border-rule bg-surface-muted p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setStageView("invoice")}
                    className={`rounded-sm px-2.5 py-1 font-medium transition-colors ${
                      stageView === "invoice"
                        ? "bg-lavender text-accent-on"
                        : "text-ink-secondary hover:text-ink"
                    }`}
                  >
                    Invoice Gate
                  </button>
                  <button
                    type="button"
                    onClick={() => setStageView("vision")}
                    className={`rounded-sm px-2.5 py-1 font-medium transition-colors ${
                      stageView === "vision"
                        ? "bg-lavender text-accent-on"
                        : "text-ink-secondary hover:text-ink"
                    }`}
                  >
                    Vision Check
                  </button>
                </div>
              </div>

              {/* Pipeline timeline */}
              <div className="border-b border-rule px-5 py-4">
                <div className="flex items-center justify-between text-xs font-medium text-ink">
                  <span>Invoice</span>
                  <span>Policy</span>
                  <span>Vision</span>
                  <span>Decision</span>
                </div>
                <div className="relative mt-2.5 flex items-center justify-between">
                  <div className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 bg-lavender" />
                  {[0, 1, 2, 3].map((dot) => (
                    <span
                      key={dot}
                      className={`relative h-3.5 w-3.5 rounded-full border-[1.5px] border-rule-strong ${
                        dot <= (stageView === "invoice" ? 1 : 3)
                          ? "bg-lavender"
                          : "bg-surface"
                      }`}
                    />
                  ))}
                </div>
              </div>

              {/* Bottom split inside mockup */}
              <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 sm:p-5">
                <div className="rounded-lg bg-lavender-soft p-4">
                  <div className="text-xs font-semibold text-ink">
                    {stageView === "invoice" ? "Invoice field match" : "Gemini Vision verdict"}
                  </div>
                  <p className="mt-1 text-xs leading-5 text-ink-secondary">
                    {stageView === "invoice"
                      ? "Invoice ID, serial/IMEI, product, and total paid checked against PostgreSQL."
                      : "Example: cracked display (6/10 severity) consistent with the written claim."}
                  </p>
                  <div className="mt-3 rounded-sm bg-lavender px-3 py-1.5 text-center text-xs font-semibold text-accent-on">
                    {stageView === "invoice" ? "Sample · Invoice Match" : "Sample · Eligible"}
                  </div>
                </div>

                <div className="rounded-lg bg-surface-muted p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-ink">Return Status</span>
                    <CheckCircle2 className="h-4 w-4 text-ok" />
                  </div>
                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-ink-secondary">Fraud risk</span>
                      <span className="font-mono font-semibold text-ok">0 Low</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-ink-secondary">dHash match</span>
                      <span className="font-mono text-ink">Unique</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-ink-secondary">Disposition</span>
                      <span className="font-semibold text-ink">Repair</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Floating evidence card positioned neatly without covering mockup copy */}
            <motion.div
              animate={prefersReduced ? undefined : { y: [0, 6, 0] }}
              transition={{ duration: 5.2, repeat: Infinity, ease: "easeInOut", delay: 0.6 }}
              className="mt-4 w-full rounded-xl border-[1.5px] border-rule-strong bg-surface p-4 shadow-[0_16px_40px_-20px_rgba(0,0,0,0.3)] sm:absolute sm:-bottom-16 sm:-left-14 sm:mt-0 sm:w-[238px]"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-ink">
                <span>SUBMITTED EVIDENCE</span>
                <ShieldCheck className="h-4 w-4 text-ok" />
              </div>
              <div className="mt-3 space-y-3 divide-y divide-rule">
                <div className="flex items-center gap-3">
                  <div className="h-12 w-14 shrink-0 overflow-hidden rounded-md bg-surface-muted">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="/demo/phone-cracked.png"
                      alt="Cracked smartphone evidence"
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 text-xs">
                    <div className="truncate font-semibold text-ink">Display Crack</div>
                    <div className="text-ink-secondary">Sample photo</div>
                  </div>
                </div>
                <div className="flex items-center gap-3 pt-3">
                  <div className="h-12 w-14 shrink-0 overflow-hidden rounded-md bg-surface-muted">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="/demo/invoice-ORD-1041.png"
                      alt="Sample purchase invoice"
                      className="h-full w-full object-cover object-top"
                    />
                  </div>
                  <div className="min-w-0 text-xs">
                    <div className="truncate font-semibold text-ink">Sample Invoice</div>
                    <div className="text-ok font-medium">Preview match</div>
                  </div>
                </div>
              </div>
            </motion.div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
