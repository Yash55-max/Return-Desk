"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import type { UserRole } from "@backend/services/auth";

function extractApiError(json: unknown, fallback: string): string {
  if (!json || typeof json !== "object") return fallback;
  const obj = json as { error?: string; detail?: string | Array<{ loc?: string[]; msg?: string }> };
  if (typeof obj.error === "string" && obj.error.trim()) return obj.error;
  if (typeof obj.detail === "string" && obj.detail.trim()) return obj.detail;
  if (Array.isArray(obj.detail) && obj.detail.length > 0) {
    const first = obj.detail[0];
    const field = first?.loc?.[first.loc.length - 1];
    const msg = first?.msg || fallback;
    return field ? `${field}: ${msg}` : msg;
  }
  return fallback;
}

export function RegisterCard({ role }: { role: UserRole }) {
  const router = useRouter();
  const isRetailer = role === "retailer";

  // Shared fields
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // Location fields
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [stateName, setStateName] = useState("");
  const [pincode, setPincode] = useState("");

  // Retailer-only fields
  const [businessName, setBusinessName] = useState("");
  const [title, setTitle] = useState("");
  const [gstin, setGstin] = useState("");
  const [supportEmail, setSupportEmail] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    const endpoint = isRetailer
      ? "/api/auth/register/retailer"
      : "/api/auth/register/customer";

    const payload = isRetailer
      ? {
          name,
          email,
          password,
          phone,
          businessName,
          title,
          gstin: gstin.trim() || null,
          storeAddress: address,
          city,
          state: stateName,
          pincode,
          supportEmail: supportEmail.trim() || null,
        }
      : {
          name,
          email,
          password,
          phone,
          address,
          city,
          state: stateName,
          pincode,
        };

    setLoading(true);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(extractApiError(json, "Registration failed"));
      }
      router.push(isRetailer ? "/retailer" : "/customer");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed");
    } finally {
      setLoading(false);
    }
  };

  const Icon = isRetailer ? ShieldCheck : UserRound;
  const inputCls =
    "w-full rounded-sm border border-rule-strong bg-surface px-3 py-2 text-sm text-ink focus:border-accent-ink";
  const labelCls = "mb-1.5 block text-xs font-semibold text-ink";

  return (
    <div className="mx-auto grid max-w-5xl grid-cols-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-12 lg:px-8 lg:py-8">
      <section className="rounded-md border border-rule bg-surface p-6 sm:p-8 lg:col-span-8">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-sm bg-accent-soft text-accent-ink">
            <Icon className="h-5 w-5" strokeWidth={1.8} />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-ink">
              {isRetailer ? "Register retailer account" : "Create customer account"}
            </h1>
            <p className="text-xs text-ink-secondary">
              {isRetailer
                ? "Add your store and staff details to access the triage queue and KPI dashboard."
                : "Register your contact and pickup address details to submit and track returns."}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-5">
          {/* Retailer Business Details */}
          {isRetailer && (
            <fieldset className="space-y-4 rounded-sm border border-rule bg-canvas/50 p-4">
              <legend className="inline-flex items-center gap-1.5 px-1 text-xs font-semibold text-ink">
                <Building2 className="h-3.5 w-3.5 text-accent-ink" />
                Business &amp; store details
              </legend>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="ret-business" className={labelCls}>
                    Business / Store name *
                  </label>
                  <input
                    id="ret-business"
                    type="text"
                    required
                    minLength={2}
                    placeholder="Apex Electronics India"
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor="ret-title" className={labelCls}>
                    Role / Job title *
                  </label>
                  <input
                    id="ret-title"
                    type="text"
                    required
                    minLength={2}
                    placeholder="Operations Manager"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className={inputCls}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="ret-gstin" className={labelCls}>
                    GSTIN (optional)
                  </label>
                  <input
                    id="ret-gstin"
                    type="text"
                    maxLength={15}
                    placeholder="29ABCDE1234F1Z5"
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value.toUpperCase())}
                    className={`${inputCls} font-mono uppercase`}
                  />
                </div>
                <div>
                  <label htmlFor="ret-support-email" className={labelCls}>
                    Support email (optional)
                  </label>
                  <input
                    id="ret-support-email"
                    type="email"
                    placeholder="returns@store.in"
                    value={supportEmail}
                    onChange={(e) => setSupportEmail(e.target.value)}
                    className={inputCls}
                  />
                </div>
              </div>
            </fieldset>
          )}

          {/* Account / Contact details */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={`${role}-reg-name`} className={labelCls}>
                {isRetailer ? "Primary contact name *" : "Full name *"}
              </label>
              <input
                id={`${role}-reg-name`}
                type="text"
                required
                minLength={2}
                autoComplete="name"
                placeholder={isRetailer ? "Rohan Sharma" : "Aarav Mehta"}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={inputCls}
              />
            </div>

            <div>
              <label htmlFor={`${role}-reg-phone`} className={labelCls}>
                Phone number *
              </label>
              <input
                id={`${role}-reg-phone`}
                type="tel"
                required
                minLength={7}
                autoComplete="tel"
                placeholder="+91 98765 43210"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className={inputCls}
              />
            </div>
          </div>

          <div>
            <label htmlFor={`${role}-reg-email`} className={labelCls}>
              {isRetailer ? "Work / login email *" : "Email address *"}
            </label>
            <input
              id={`${role}-reg-email`}
              type="email"
              required
              autoComplete="email"
              placeholder={isRetailer ? "rohan@store.in" : "aarav@example.com"}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={inputCls}
            />
          </div>

          {/* Address details */}
          <div>
            <label htmlFor={`${role}-reg-address`} className={labelCls}>
              {isRetailer ? "Store / Warehouse address *" : "Pickup / Street address *"}
            </label>
            <input
              id={`${role}-reg-address`}
              type="text"
              required
              minLength={5}
              autoComplete="street-address"
              placeholder={
                isRetailer
                  ? "Plot 14, Industrial Estate, Phase II"
                  : "42 MG Road, Apt 3B, Indiranagar"
              }
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className={inputCls}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor={`${role}-reg-city`} className={labelCls}>
                City *
              </label>
              <input
                id={`${role}-reg-city`}
                type="text"
                required
                minLength={2}
                autoComplete="address-level2"
                placeholder="Bengaluru"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label htmlFor={`${role}-reg-state`} className={labelCls}>
                State *
              </label>
              <input
                id={`${role}-reg-state`}
                type="text"
                required
                minLength={2}
                autoComplete="address-level1"
                placeholder="Karnataka"
                value={stateName}
                onChange={(e) => setStateName(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label htmlFor={`${role}-reg-pincode`} className={labelCls}>
                PIN / Postal code *
              </label>
              <input
                id={`${role}-reg-pincode`}
                type="text"
                required
                minLength={4}
                maxLength={12}
                autoComplete="postal-code"
                placeholder="560038"
                value={pincode}
                onChange={(e) => setPincode(e.target.value)}
                className={`${inputCls} font-mono`}
              />
            </div>
          </div>

          {/* Passwords */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={`${role}-reg-password`} className={labelCls}>
                Password *
              </label>
              <div className="relative">
                <input
                  id={`${role}-reg-password`}
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  placeholder="Min. 6 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={`${inputCls} pr-10`}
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

            <div>
              <label htmlFor={`${role}-reg-confirm`} className={labelCls}>
                Confirm password *
              </label>
              <input
                id={`${role}-reg-confirm`}
                type={showPassword ? "text" : "password"}
                required
                minLength={6}
                autoComplete="new-password"
                placeholder="Re-enter password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className={inputCls}
              />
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
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-accent px-4 text-sm font-semibold text-accent-on transition-colors hover:bg-accent-hover disabled:opacity-60"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Creating account...
              </>
            ) : (
              <>
                {isRetailer ? "Register & open Retailer Portal" : "Create account & continue"}
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </form>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-rule pt-4 text-xs text-ink-secondary">
          <Link
            href={isRetailer ? "/retailer/login" : "/customer/login"}
            className="font-semibold text-accent-ink hover:underline"
          >
            Already have an account? Sign in
          </Link>
          <Link
            href={isRetailer ? "/customer/register" : "/retailer/register"}
            className="hover:text-ink hover:underline"
          >
            {isRetailer ? "Register as Customer" : "Register as Retailer"}
          </Link>
        </div>
      </section>

      <aside className="rounded-md border border-rule bg-surface lg:col-span-4">
        <div className="border-b border-rule px-5 py-3.5">
          <h2 className="text-sm font-semibold text-ink">
            {isRetailer ? "What you get" : "Customer account benefits"}
          </h2>
          <p className="mt-0.5 text-xs text-ink-tertiary">
            Saved securely in PostgreSQL with salted scrypt password hashing.
          </p>
        </div>
        <ul className="space-y-3 p-5 text-xs text-ink-secondary">
          {(isRetailer
            ? [
                "Access the full triage queue, fraud scores, and perceptual dHash matches.",
                "View live KPI rings, status & risk donuts, and recovery bar charts.",
                "Approve, override, or escalate return dispositions with audit notes.",
                "Your store name, GSTIN, and address remain stored in your retailer profile.",
              ]
            : [
                "Auto-assigned Customer ID linked to all your submitted return cases.",
                "Upload invoices and damage photos with instant verification checks.",
                "Track live pipeline progress and transparent policy decisions.",
                "Your saved phone and address details stay attached to your profile.",
              ]
          ).map((line) => (
            <li key={line} className="flex items-start gap-2.5 leading-5">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-ok" />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
