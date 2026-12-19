"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Bell,
  Check,
  Eye,
  EyeOff,
  FileCheck2,
  Loader2,
  Lock,
  Mail,
  ScanLine,
  ShieldCheck,
  Sparkles,
  UserRound,
} from "lucide-react";
import type { UserRole } from "@backend/services/auth";

interface DemoAccountItem {
  email: string;
  name: string;
  hint: string;
  customerId?: string;
}

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");
}

export function LoginCard({
  role,
  title,
  subtitle,
  redirectTo,
  demoAccounts,
  demoPassword,
  switchHref,
  switchLabel,
  notice,
}: {
  role: UserRole;
  title: string;
  subtitle: string;
  redirectTo: string;
  demoAccounts: DemoAccountItem[];
  demoPassword: string;
  switchHref: string;
  switchLabel: string;
  notice?: string | null;
}) {
  const router = useRouter();
  const prefersReduced = useReducedMotion();
  const isRetailer = role === "retailer";

  const [email, setEmail] = useState(demoAccounts[0]?.email || "");
  const [password, setPassword] = useState(demoPassword);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, role }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Sign-in failed");
      }
      router.push(redirectTo);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed");
    } finally {
      setLoading(false);
    }
  };

  const registerHref = isRetailer ? "/retailer/register" : "/customer/register";
  const registerLabel = isRetailer
    ? "Register retailer account"
    : "Create customer account";

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8 lg:py-10">
      <motion.div
        initial={prefersReduced ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        className="grid grid-cols-1 overflow-hidden rounded-2xl border-[1.5px] border-rule-strong bg-surface shadow-[0_24px_60px_-34px_rgba(0,0,0,0.28)] lg:grid-cols-12"
      >
        {/* Left editorial brand panel — tone shifts by portal */}
        <aside
          className={`flex flex-col justify-between gap-8 border-b border-rule-strong p-7 sm:p-9 lg:col-span-5 lg:border-b-0 lg:border-r ${
            isRetailer ? "bg-obsidian text-white" : "bg-mint text-ink"
          }`}
        >
          <div className="space-y-5">
            <Link
              href="/"
              className={`inline-flex items-center gap-1.5 text-xs font-medium transition-opacity hover:opacity-75 ${
                isRetailer ? "text-white/75" : "text-ink-secondary"
              }`}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to ReturnDesk
            </Link>

            <div className="space-y-3 pt-1">
              <span
                className={`inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-semibold ${
                  isRetailer
                    ? "border-white/25 bg-white/10 text-[#DCFFDB]"
                    : "border-rule-strong bg-butter text-ink"
                }`}
              >
                {isRetailer ? (
                  <ShieldCheck className="h-3.5 w-3.5" />
                ) : (
                  <UserRound className="h-3.5 w-3.5" />
                )}
                {isRetailer ? "Retailer Operations" : "Customer Self-Service"}
              </span>

              <h2 className="font-serif text-[32px] font-normal leading-[1.1] tracking-[-0.02em] sm:text-[36px]">
                {isRetailer
                  ? "Triage claims backed by evidence."
                  : "Track every return with clear proof."}
              </h2>

              <p
                className={`max-w-[34ch] text-sm leading-6 ${
                  isRetailer ? "text-white/75" : "text-ink-secondary"
                }`}
              >
                {isRetailer
                  ? "Inspect verified invoices, perceptual duplicate matches, damage severity, and ranked recovery options in one queue."
                  : "Upload your invoice and product photos once. Get transparent policy checks and browser alerts on every status update."}
              </p>
            </div>
          </div>

          {/* Crisp grounded mini-preview card */}
          <div
            className={`rounded-xl border p-4 ${
              isRetailer
                ? "border-white/20 bg-white/5"
                : "border-rule-strong bg-surface"
            }`}
          >
            <div className="flex items-center justify-between gap-2 pb-3 text-xs font-semibold">
              <span>{isRetailer ? "Queue checks" : "How it works"}</span>
              <span
                className={`rounded-sm px-2 py-0.5 text-[11px] font-semibold ${
                  isRetailer
                    ? "bg-[#DCFFDB] text-[#181818]"
                    : "bg-lavender-soft text-accent-ink"
                }`}
              >
                {isRetailer ? "Live DB" : "Invoice Gate"}
              </span>
            </div>

            <ul
              className={`space-y-2.5 border-t pt-3 text-xs ${
                isRetailer ? "border-white/15" : "border-rule"
              }`}
            >
              {(isRetailer
                ? [
                    {
                      icon: FileCheck2,
                      label: "Invoice field verification",
                      meta: "PostgreSQL match",
                    },
                    {
                      icon: ScanLine,
                      label: "dHash duplicate detection",
                      meta: "Threshold ≤ 8",
                    },
                    {
                      icon: Sparkles,
                      label: "Disposition recovery ranking",
                      meta: "Repair · Resell",
                    },
                  ]
                : [
                    {
                      icon: FileCheck2,
                      label: "Upload purchase invoice",
                      meta: "PDF, PNG, JPG",
                    },
                    {
                      icon: ScanLine,
                      label: "Add product photos",
                      meta: "Up to 5 images",
                    },
                    {
                      icon: Bell,
                      label: "Live status notifications",
                      meta: "Browser alerts",
                    },
                  ]
              ).map((item) => {
                const ItemIcon = item.icon;
                return (
                  <li
                    key={item.label}
                    className="flex items-center justify-between gap-3"
                  >
                    <span className="flex items-center gap-2.5">
                      <span
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-sm ${
                          isRetailer
                            ? "bg-white/10 text-[#DCFFDB]"
                            : "bg-mint text-ink"
                        }`}
                      >
                        <ItemIcon className="h-3.5 w-3.5" strokeWidth={1.9} />
                      </span>
                      <span
                        className={`font-medium ${
                          isRetailer ? "text-white/90" : "text-ink"
                        }`}
                      >
                        {item.label}
                      </span>
                    </span>
                    <span
                      className={`shrink-0 text-[11px] ${
                        isRetailer ? "text-white/55" : "text-ink-tertiary"
                      }`}
                    >
                      {item.meta}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        </aside>

        {/* Right sign-in form */}
        <section className="flex flex-col justify-between p-6 sm:p-9 lg:col-span-7 lg:p-10">
          <div>
            {/* Segmented portal switcher */}
            <div className="mb-7 flex flex-wrap items-center justify-between gap-3">
              <div
                role="tablist"
                aria-label="Choose portal"
                className="inline-flex rounded-md border border-rule-strong bg-canvas p-1 text-xs font-semibold"
              >
                <Link
                  href="/customer/login"
                  role="tab"
                  aria-selected={!isRetailer}
                  className={`inline-flex items-center gap-1.5 rounded-sm px-3 py-1.5 transition-colors ${
                    !isRetailer
                      ? "bg-mint text-ink ring-1 ring-rule-strong"
                      : "text-ink-secondary hover:text-ink"
                  }`}
                >
                  <UserRound className="h-3.5 w-3.5" />
                  Customer
                </Link>
                <Link
                  href="/retailer/login"
                  role="tab"
                  aria-selected={isRetailer}
                  className={`inline-flex items-center gap-1.5 rounded-sm px-3 py-1.5 transition-colors ${
                    isRetailer
                      ? "bg-obsidian text-white"
                      : "text-ink-secondary hover:text-ink"
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Retailer
                </Link>
              </div>

              <Link
                href={registerHref}
                className="text-xs font-semibold text-accent-ink underline decoration-accent-ink/40 underline-offset-4 hover:decoration-accent-ink"
              >
                New here? {registerLabel}
              </Link>
            </div>

            <div>
              <h1 className="font-serif text-[28px] font-normal leading-tight tracking-[-0.015em] text-ink sm:text-[32px]">
                {title}
              </h1>
              <p className="mt-1.5 max-w-[50ch] text-sm text-ink-secondary">
                {subtitle}
              </p>
            </div>

            {notice && (
              <div className="mt-5 flex items-start gap-2 rounded-md border border-warn-rule bg-warn-soft px-3.5 py-2.5 text-xs font-medium text-warn">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{notice}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor={`${role}-email`}
                  className="mb-1.5 block text-xs font-semibold text-ink"
                >
                  Email address <span className="text-bad">*</span>
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-tertiary" />
                  <input
                    id={`${role}-email`}
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={
                      isRetailer ? "ops@returndesk.local" : "maya.chen@example.com"
                    }
                    className="h-11 w-full rounded-md border border-rule-strong bg-canvas pl-10 pr-3.5 text-sm text-ink transition-colors placeholder:text-ink-tertiary focus:border-rule-strong focus:bg-surface focus:outline-none focus:ring-2 focus:ring-lavender/60"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor={`${role}-password`}
                  className="mb-1.5 block text-xs font-semibold text-ink"
                >
                  Password <span className="text-bad">*</span>
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-tertiary" />
                  <input
                    id={`${role}-password`}
                    type={showPassword ? "text" : "password"}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="h-11 w-full rounded-md border border-rule-strong bg-canvas pl-10 pr-11 text-sm text-ink transition-colors focus:border-rule-strong focus:bg-surface focus:outline-none focus:ring-2 focus:ring-lavender/60"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-sm p-1.5 text-ink-tertiary transition-colors hover:bg-surface-muted hover:text-ink"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-md border border-bad-rule bg-bad-soft px-3.5 py-2.5 text-xs font-medium text-bad"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-md border border-rule-strong bg-lavender px-5 text-sm font-semibold text-accent-on transition-colors hover:bg-lavender-hover disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Signing in...
                  </>
                ) : (
                  <>
                    Sign in to{" "}
                    {isRetailer ? "Retailer Portal" : "Customer Portal"}
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </form>
          </div>

          {/* Quick-fill demo accounts */}
          <div className="mt-7 border-t border-rule pt-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink">
                Quick-fill demo {isRetailer ? "staff" : "customer"} accounts
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-sm border border-rule bg-canvas px-2 py-0.5 text-[11px] text-ink-secondary">
                Password:
                <code className="font-mono font-semibold text-ink">
                  {demoPassword}
                </code>
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {demoAccounts.map((acc) => {
                const selected = email.toLowerCase() === acc.email.toLowerCase();
                return (
                  <button
                    key={acc.email}
                    type="button"
                    onClick={() => {
                      setEmail(acc.email);
                      setPassword(demoPassword);
                      setError(null);
                    }}
                    className={`group flex items-center gap-2.5 rounded-md border p-2.5 text-left transition-colors ${
                      selected
                        ? "border-rule-strong bg-lavender-soft"
                        : "border-rule bg-canvas hover:border-rule-strong hover:bg-surface-muted"
                    }`}
                  >
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border text-xs font-semibold ${
                        selected
                          ? "border-rule-strong bg-lavender text-accent-on"
                          : "border-rule bg-surface text-ink"
                      }`}
                    >
                      {initialsOf(acc.name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate text-xs font-semibold text-ink">
                          {acc.name}
                        </span>
                        {selected && (
                          <Check className="h-3.5 w-3.5 shrink-0 text-accent-ink" />
                        )}
                      </div>
                      <div className="truncate font-mono text-[11px] text-ink-secondary">
                        {acc.email}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-tertiary">
              <Link
                href={switchHref}
                className="font-semibold text-ink underline decoration-rule-strong underline-offset-2 hover:text-accent-ink"
              >
                {switchLabel}
              </Link>
              <span>Shared password applies to listed demo accounts</span>
            </div>
          </div>
        </section>
      </motion.div>
    </div>
  );
}
