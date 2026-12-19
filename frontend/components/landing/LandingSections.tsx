"use client";

import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight, CheckCircle2, FileCheck2, ShieldAlert, ShieldCheck, UserRound } from "lucide-react";
import { Reveal } from "@frontend/components/ui/Reveal";
import { SplitText } from "@frontend/components/ui/SplitText";
import { analyticsBars, footerColumns, standardsTiles } from "@frontend/lib/content";

export function StandardsSection() {
  return (
    <section id="standards" className="border-b border-rule-strong bg-surface">
      <div className="grid grid-cols-1 lg:grid-cols-2">
        {/* Left: policy tile cluster */}
        <div className="flex items-center justify-center border-b border-rule-strong bg-canvas p-8 sm:p-14 lg:border-b-0 lg:border-r">
          <div className="grid w-full max-w-[460px] grid-cols-2 gap-3.5">
            {standardsTiles.map((tile, idx) => (
              <Reveal
                key={tile.name}
                delay={idx * 0.06}
                className={`rounded-xl border border-rule-strong bg-surface p-4 ${
                  idx === 4 ? "col-span-2 bg-mint" : ""
                }`}
              >
                <div className="font-serif text-lg text-ink">{tile.name}</div>
                <div className="mt-1 text-xs text-ink-secondary">{tile.detail}</div>
              </Reveal>
            ))}
          </div>
        </div>

        {/* Right: heading & copy */}
        <div className="flex items-center p-8 sm:p-14 lg:p-20">
          <Reveal className="max-w-lg space-y-5">
            <h2 className="font-serif text-[36px] font-normal leading-[1.12] tracking-[-0.02em] text-ink sm:text-[48px]">
              <SplitText text="Deterministic, configurable" />{" "}
              <span className="inline-block rounded-lg border-[1.5px] border-rule-strong px-3 pb-1">
                policy rules
              </span>
            </h2>
            <p className="text-sm leading-7 text-ink-secondary sm:text-base">
              Eligibility rules are stored in PostgreSQL and evaluate return windows, warranty terms, category restrictions, 48-hour damage reporting, and serial checks. Sample rules are inspired by publicly posted retail guidelines — ReturnDesk is not affiliated with or certified by any marketplace or government agency.
            </p>
            <Link
              href="/retailer/login"
              className="inline-flex items-center gap-2 text-sm font-semibold text-ink underline decoration-rule-strong underline-offset-4 hover:text-accent-ink"
            >
              Inspect live rules in Retailer Portal
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

export function AnalyticsSection() {
  const prefersReduced = useReducedMotion();

  return (
    <section
      id="analytics"
      className="border-b border-rule-strong bg-obsidian text-white"
    >
      <div className="mx-auto grid max-w-[1360px] grid-cols-1 items-center gap-12 px-5 py-20 sm:px-8 md:py-28 lg:grid-cols-12">
        <Reveal className="space-y-5 lg:col-span-5">
          <h2 className="font-serif text-[38px] font-normal leading-[1.1] tracking-[-0.02em] text-white sm:text-[52px]">
            <SplitText text="A decision you can" />{" "}
            <span className="inline-block rounded-lg border-[1.5px] border-white/70 px-3 pb-1 text-[#DCFFDB]">
              measure
            </span>
          </h2>
          <p className="max-w-[44ch] text-sm leading-7 text-white/75 sm:text-base">
            Every return ranks restock, refurbish & resell, repair, and recycle by net recovery value after processing cost, paired with weighted fraud reasons and a concise Gemini staff brief.
          </p>
          <Link
            href="/retailer/login"
            className="inline-flex h-11 items-center gap-2 rounded-md bg-lavender px-6 text-sm font-semibold text-[#181818] transition-colors hover:bg-lavender-hover"
          >
            Open Retailer Queue
            <ArrowRight className="h-4 w-4" />
          </Link>
        </Reveal>

        <div className="lg:col-span-7">
          <div className="rounded-xl border border-white/20 bg-[#222622] p-6 sm:p-8">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div>
                <div className="font-serif text-xl text-white">
                  Net Recovery Comparison
                </div>
                <div className="text-xs text-white/60">
                  Ranked disposition model inside FastAPI
                </div>
              </div>
              <span className="rounded-sm bg-[#DCFFDB] px-2.5 py-1 font-mono text-xs font-semibold text-[#181818]">
                PostgreSQL
              </span>
            </div>

            <div className="mt-6 space-y-5">
              {analyticsBars.map((bar, idx) => (
                <div key={bar.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-medium text-white/90">
                    <span>{bar.label}</span>
                    <span className="font-mono text-white/65">{bar.value}</span>
                  </div>
                  <div className="h-7 w-full overflow-hidden rounded-sm bg-white/10">
                    <motion.div
                      initial={prefersReduced ? false : { scaleX: 0 }}
                      whileInView={{ scaleX: 1 }}
                      viewport={{ once: true, amount: 0.4 }}
                      transition={{
                        duration: 0.7,
                        ease: [0.22, 1, 0.36, 1],
                        delay: idx * 0.1,
                      }}
                      style={{ width: `${bar.pct}%`, transformOrigin: "left" }}
                      className={`h-full ${bar.color}`}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export function FeatureRows() {
  return (
    <section id="workflow" className="border-b border-rule-strong bg-surface">
      {/* Row 1 */}
      <div className="grid grid-cols-1 border-b border-rule-strong lg:grid-cols-2">
        <div className="flex items-center p-8 sm:p-14 lg:border-r lg:border-rule-strong lg:p-20">
          <Reveal className="max-w-lg space-y-4">
            <h2 className="font-serif text-[34px] font-normal leading-[1.12] text-ink sm:text-[44px]">
              Block mismatched invoices before processing
            </h2>
            <p className="text-sm leading-7 text-ink-secondary sm:text-base">
              Customers upload a PDF, PNG, JPG, or TXT invoice. FastAPI extracts fields using pypdf or Gemini Vision and checks them against the retailer sales table in PostgreSQL. Mismatched or unregistered invoices return HTTP 422 before damage or refund steps run.
            </p>
            <Link
              href="/customer/login"
              className="inline-flex items-center gap-2 text-sm font-semibold text-ink underline decoration-rule-strong underline-offset-4 hover:text-accent-ink"
            >
              Try invoice upload
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Reveal>
        </div>

        <div className="flex items-center justify-center bg-mint p-8 sm:p-14">
          <Reveal className="w-full max-w-[440px] rounded-xl border-[1.5px] border-rule-strong bg-surface p-5 shadow-[0_14px_32px_-20px_rgba(0,0,0,0.28)]">
            <div className="flex items-center justify-between border-b border-rule pb-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                <FileCheck2 className="h-4 w-4 text-ok" />
                <span>Invoice Gate Comparison</span>
              </div>
              <span className="rounded-sm bg-bad-soft px-2 py-0.5 text-xs font-semibold text-bad">
                Blocked
              </span>
            </div>
            <div className="mt-3 divide-y divide-rule text-xs">
              {[
                { f: "Invoice #", db: "INV-2026-1219-02", up: "INV-2026-9999", ok: false },
                { f: "Total Paid", db: "₹40,120.00", up: "₹14,999.00", ok: false },
                { f: "Serial / IMEI", db: "356789012345671", up: "356789012345671", ok: true },
                { f: "Product", db: "Nothing Phone (2)", up: "Nothing Phone (2)", ok: true },
              ].map((row) => (
                <div key={row.f} className="grid grid-cols-12 items-center gap-2 py-2.5">
                  <span className="col-span-3 font-medium text-ink">{row.f}</span>
                  <span className="col-span-4 truncate font-mono text-ink-secondary">{row.db}</span>
                  <span
                    className={`col-span-4 truncate font-mono ${
                      row.ok ? "text-ink" : "font-semibold text-bad"
                    }`}
                  >
                    {row.up}
                  </span>
                  <span className={`col-span-1 text-right font-semibold ${row.ok ? "text-ok" : "text-bad"}`}>
                    {row.ok ? "✓" : "×"}
                  </span>
                </div>
              ))}
            </div>
          </Reveal>
        </div>
      </div>

      {/* Row 2 (mirrored) */}
      <div className="grid grid-cols-1 lg:grid-cols-2">
        <div className="order-2 flex items-center justify-center bg-lavender-soft p-8 sm:p-14 lg:order-1 lg:border-r lg:border-rule-strong">
          <div className="grid w-full max-w-[460px] grid-cols-1 gap-4 sm:grid-cols-2">
            <Reveal className="rounded-xl border-[1.5px] border-rule-strong bg-surface p-5">
              <UserRound className="h-5 w-5 text-accent-ink" />
              <h3 className="mt-3 font-serif text-xl text-ink">Customer Portal</h3>
              <p className="mt-1.5 text-xs leading-5 text-ink-secondary">
                Upload invoice + photos, track live step progress, see clear policy reasons.
              </p>
              <Link
                href="/customer/login"
                className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-accent-ink hover:underline"
              >
                Sign in <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Reveal>

            <Reveal delay={0.08} className="rounded-xl border-[1.5px] border-rule-strong bg-surface p-5">
              <ShieldCheck className="h-5 w-5 text-ok" />
              <h3 className="mt-3 font-serif text-xl text-ink">Retailer Portal</h3>
              <p className="mt-1.5 text-xs leading-5 text-ink-secondary">
                Review fraud weights, dHash duplicates, AI briefs, and approve or override.
              </p>
              <Link
                href="/retailer/login"
                className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-ink hover:underline"
              >
                Sign in <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Reveal>
          </div>
        </div>

        <div className="order-1 flex items-center p-8 sm:p-14 lg:order-2 lg:p-20">
          <Reveal className="max-w-lg space-y-4">
            <h2 className="font-serif text-[34px] font-normal leading-[1.12] text-ink sm:text-[44px]">
              Two isolated portals for customers and staff
            </h2>
            <p className="text-sm leading-7 text-ink-secondary sm:text-base">
              Role-separated HMAC sessions keep internal fraud scores, perceptual image matches, and recovery margin tables strictly inside the Retailer Portal while giving customers a clear self-service experience.
            </p>
            <Link
              href="/retailer/login"
              className="inline-flex items-center gap-2 text-sm font-semibold text-ink underline decoration-rule-strong underline-offset-4 hover:text-accent-ink"
            >
              Open Retailer Portal
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

export function SupportSection() {
  return (
    <section className="border-b border-rule-strong bg-canvas">
      <div className="mx-auto max-w-[1360px] px-5 pt-20 pb-12 text-center sm:px-8">
        <h2 className="font-serif text-[36px] font-normal leading-[1.12] text-ink sm:text-[48px]">
          <SplitText text="Built for clear review workflows" />
        </h2>
        <p className="mx-auto mt-3 max-w-[54ch] text-sm leading-6 text-ink-secondary sm:text-base">
          Every automated signal stays inspectable so staff can verify the exact evidence behind each recommendation.
        </p>
      </div>

      <div className="grid grid-cols-1 border-t border-rule-strong md:grid-cols-2">
        <Reveal className="border-b border-rule-strong p-8 sm:p-14 md:border-b-0 md:border-r">
          <CheckCircle2 className="h-6 w-6 text-ok" />
          <h3 className="mt-4 font-serif text-2xl text-ink">
            Transparent rule explanations
          </h3>
          <p className="mt-2 max-w-[46ch] text-sm leading-6 text-ink-secondary">
            Every decision records which policy checks passed or failed, cites the configured clause stored in PostgreSQL, and attaches configurable review targets (48h ack / 30d target) — not legal guarantees.
          </p>
        </Reveal>

        <Reveal delay={0.08} className="p-8 sm:p-14">
          <ShieldAlert className="h-6 w-6 text-accent-ink" />
          <h3 className="mt-4 font-serif text-2xl text-ink">
            Human-in-the-loop review
          </h3>
          <p className="mt-2 max-w-[46ch] text-sm leading-6 text-ink-secondary">
            Medium and high-risk claims, photo mismatches, and wrong-product uploads route to staff instead of auto-approving. Deterministic fallbacks keep intake available if Gemini fails to respond.
          </p>
        </Reveal>
      </div>
    </section>
  );
}

export function FinalCta() {
  return (
    <section className="border-b border-rule-strong bg-mint">
      <div className="mx-auto max-w-[1000px] px-5 py-20 text-center sm:px-8 md:py-28">
        <h2 className="font-serif text-[38px] font-normal leading-[1.08] tracking-[-0.02em] text-ink sm:text-[56px]">
          Verify every return with invoice-backed confidence
        </h2>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
          <Link
            href="/customer/login"
            className="inline-flex h-12 items-center justify-center rounded-md bg-lavender px-7 text-sm font-semibold text-accent-on transition-colors hover:bg-lavender-hover"
          >
            Open Customer Portal
          </Link>
          <Link
            href="/retailer/login"
            className="inline-flex h-12 items-center justify-center rounded-md border border-rule-strong bg-transparent px-7 text-sm font-semibold text-ink transition-colors hover:bg-surface/60"
          >
            Open Retailer Portal
          </Link>
        </div>
      </div>
    </section>
  );
}

export function Footer() {
  return (
    <footer className="bg-obsidian text-white">
      <div className="mx-auto max-w-[1360px] px-5 py-16 sm:px-8">
        <div className="grid grid-cols-2 gap-10 md:grid-cols-5">
          <div className="col-span-2">
            <Link href="/" className="font-serif text-2xl tracking-tight text-white">
              ReturnDesk
            </Link>
            <p className="mt-3 max-w-[30ch] text-xs leading-6 text-white/65">
              Invoice-verified returns, Gemini Vision inspection, perceptual fraud detection, and policy-backed triage.
            </p>
          </div>

          {Object.entries(footerColumns).map(([heading, links]) => (
            <div key={heading}>
              <div className="text-xs font-semibold uppercase tracking-wide text-white/90">
                {heading}
              </div>
              <ul className="mt-3 space-y-2.5 text-xs text-white/65">
                {links.map((item) => (
                  <li key={item.label}>
                    <Link
                      href={item.href}
                      className="transition-colors hover:text-[#DCFFDB]"
                    >
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </footer>
  );
}
