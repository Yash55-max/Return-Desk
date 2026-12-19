"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut, PackageCheck } from "lucide-react";
import { ThemeToggle } from "./theme-toggle";
import type { SessionUser } from "@backend/services/auth";

export function TopNav({ user }: { user: SessionUser | null }) {
  const pathname = usePathname();
  const router = useRouter();

  const navItems = user?.role === "customer"
    ? [{ href: "/customer", label: "My Returns" }]
    : user?.role === "retailer"
      ? [{ href: "/retailer", label: "Triage Queue" }]
      : [
          { href: "/customer/login", label: "Customer Portal" },
          { href: "/retailer/login", label: "Retailer Portal" },
        ];

  const isActive = (href: string) => {
    if (href === "/") return pathname === "/";
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const handleLogout = async () => {
    const target = user?.role === "retailer" ? "/retailer/login" : "/customer/login";
    await fetch("/api/auth/logout", { method: "POST" });
    router.push(target);
    router.refresh();
  };

  return (
    <header className="sticky top-0 z-30 border-b border-rule bg-surface">
      <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-5 sm:gap-7">
          <Link
            href="/"
            className="flex items-center gap-2.5 text-ink transition-colors hover:text-accent-ink"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-sm bg-accent text-white">
              <PackageCheck className="h-4 w-4" strokeWidth={2} />
            </span>
            <span className="text-[15px] font-semibold tracking-tight">
              ReturnDesk
            </span>
          </Link>

          <nav aria-label="Primary" className="flex h-14 items-center gap-1 sm:gap-2">
            {navItems.map((item) => {
              const active = isActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`relative flex h-14 items-center px-2.5 text-sm font-medium transition-colors sm:px-3 ${
                    active ? "text-ink" : "text-ink-secondary hover:text-ink"
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute inset-x-2 bottom-0 h-0.5 bg-accent" />
                  )}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2.5">
          {user && (
            <div className="hidden items-center gap-2 sm:flex">
              <span className="text-xs font-medium text-ink-secondary">
                {user.name}
                <span className="ml-1.5 rounded-sm bg-surface-muted px-1.5 py-0.5 text-xs capitalize text-ink-tertiary">
                  {user.role}
                </span>
              </span>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex h-8 items-center gap-1.5 rounded-sm bg-surface-muted px-2.5 text-xs font-semibold text-ink-secondary transition-colors hover:bg-rule hover:text-ink"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </button>
            </div>
          )}

          {user && (
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Sign out"
              className="inline-flex h-8 w-8 items-center justify-center rounded-sm bg-surface-muted text-ink-secondary hover:bg-rule hover:text-ink sm:hidden"
            >
              <LogOut className="h-4 w-4" />
            </button>
          )}

          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
