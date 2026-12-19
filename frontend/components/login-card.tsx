"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import type { UserRole } from "@backend/services/auth";

interface DemoAccountItem {
  email: string;
  name: string;
  hint: string;
  customerId?: string;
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

  const Icon = role === "retailer" ? ShieldCheck : UserRound;

  return (
    <div className="mx-auto grid max-w-4xl grid-cols-1 gap-6 py-4 md:grid-cols-12 md:py-10">
      <section className="rounded-md border border-rule bg-surface p-6 sm:p-8 md:col-span-7">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-sm bg-accent-soft text-accent-ink">
            <Icon className="h-5 w-5" strokeWidth={1.8} />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-ink">
              {title}
            </h1>
            <p className="text-xs text-ink-secondary">{subtitle}</p>
          </div>
        </div>

        {notice && (
          <div className="mt-5 flex items-start gap-2 rounded-sm bg-warn-soft px-3.5 py-2.5 text-xs font-medium text-warn">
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
              Email address
            </label>
            <input
              id={`${role}-email`}
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-sm border border-rule-strong bg-surface px-3 py-2 text-sm text-ink focus:border-accent-ink"
            />
          </div>

          <div>
            <label
              htmlFor={`${role}-password`}
              className="mb-1.5 block text-xs font-semibold text-ink"
            >
              Password
            </label>
            <div className="relative">
              <input
                id={`${role}-password`}
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-sm border border-rule-strong bg-surface px-3 py-2 pr-10 text-sm text-ink focus:border-accent-ink"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-sm p-1 text-ink-tertiary hover:text-ink"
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
              className="flex items-start gap-2 rounded-sm bg-bad-soft px-3 py-2.5 text-xs font-medium text-bad"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-sm bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-accent-hover disabled:opacity-60"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Signing in...
              </>
            ) : (
              <>
                Sign in to {role === "retailer" ? "Retailer Portal" : "Customer Portal"}
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </form>

        <div className="mt-6 flex items-center justify-between border-t border-rule pt-4 text-xs text-ink-secondary">
          <Link href="/" className="hover:text-ink hover:underline">
            All portals
          </Link>
          <Link href={switchHref} className="font-semibold text-accent-ink hover:underline">
            {switchLabel}
          </Link>
        </div>
      </section>

      <aside className="rounded-md border border-rule bg-surface md:col-span-5">
        <div className="border-b border-rule px-5 py-3.5">
          <h2 className="text-sm font-semibold text-ink">
            Demo {role === "retailer" ? "staff" : "customer"} accounts
          </h2>
          <p className="mt-0.5 text-xs text-ink-tertiary">
            Password for all demo accounts:{" "}
            <span className="font-mono font-semibold text-ink">{demoPassword}</span>
          </p>
        </div>
        <ul className="divide-y divide-rule">
          {demoAccounts.map((acc) => {
            const selected = email.toLowerCase() === acc.email.toLowerCase();
            return (
              <li key={acc.email}>
                <button
                  type="button"
                  onClick={() => {
                    setEmail(acc.email);
                    setPassword(demoPassword);
                    setError(null);
                  }}
                  className={`flex w-full flex-col items-start px-5 py-3 text-left transition-colors ${
                    selected ? "bg-accent-soft" : "hover:bg-canvas"
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-ink">
                      {acc.name}
                    </span>
                    <span className="text-xs font-medium text-accent-ink">
                      {selected ? "Selected" : "Fill"}
                    </span>
                  </div>
                  <span className="mt-0.5 font-mono text-xs text-ink-secondary">
                    {acc.email}
                  </span>
                  <span className="mt-0.5 text-xs text-ink-tertiary">
                    {acc.hint}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>
    </div>
  );
}
