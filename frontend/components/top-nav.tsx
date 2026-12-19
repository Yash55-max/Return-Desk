"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChevronDown, LogOut, Menu, X } from "lucide-react";
import { ThemeToggle } from "./theme-toggle";
import { landingNav } from "@frontend/lib/content";
import type { SessionUser } from "@backend/services/auth";

export function TopNav({ user }: { user: SessionUser | null }) {
  const pathname = usePathname();
  const router = useRouter();
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenMenu(null);
        setMobileOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const handleLogout = async () => {
    const target = user?.role === "retailer" ? "/retailer/login" : "/customer/login";
    await fetch("/api/auth/logout", { method: "POST" });
    setMobileOpen(false);
    router.push(target);
    router.refresh();
  };

  const isLanding = pathname === "/";

  return (
    <header
      ref={navRef}
      className="sticky top-0 z-40 border-b border-rule-strong bg-surface"
    >
      <div className="flex h-[68px] w-full items-stretch justify-between">
        {/* Left brand cell with crisp vertical divider */}
        <Link
          href="/"
          onClick={() => setMobileOpen(false)}
          className="flex shrink-0 items-center border-r border-rule-strong px-5 font-serif text-[23px] tracking-tight text-ink transition-colors hover:bg-mint sm:px-8"
        >
          ReturnDesk
        </Link>

        {/* Center navigation */}
        <nav
          aria-label="Primary"
          className="hidden flex-1 items-center justify-center gap-6 px-4 lg:flex xl:gap-8"
        >
          {user ? (
            <>
              <Link
                href={user.role === "retailer" ? "/retailer" : "/customer"}
                className="text-sm font-medium text-ink transition-colors hover:text-accent-ink"
              >
                {user.role === "retailer" ? "Triage Queue" : "My Returns"}
              </Link>
              <Link
                href="/"
                className="text-sm font-medium text-ink-secondary transition-colors hover:text-ink"
              >
                Overview
              </Link>
            </>
          ) : (
            <>
              {landingNav.menus.map((menu) => {
                const isOpen = openMenu === menu.label;
                return (
                  <div
                    key={menu.label}
                    className="relative"
                    onMouseEnter={() => setOpenMenu(menu.label)}
                    onMouseLeave={() => setOpenMenu(null)}
                  >
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenMenu(isOpen ? null : menu.label)}
                      className="inline-flex items-center gap-1 py-2 text-sm font-medium text-ink transition-colors hover:text-accent-ink"
                    >
                      <span>{menu.label}</span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform ${
                          isOpen ? "rotate-180" : ""
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="absolute left-0 top-full w-56 border border-rule-strong bg-surface py-1.5 shadow-lg">
                        {menu.items.map((item) => (
                          <Link
                            key={item.label}
                            href={item.href}
                            onClick={() => setOpenMenu(null)}
                            className="block px-4 py-2 text-sm text-ink transition-colors hover:bg-mint hover:text-[#181818] dark:hover:text-ink"
                          >
                            {item.label}
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
              {landingNav.links.map((link) => (
                <Link
                  key={link.label}
                  href={link.href}
                  className="text-sm font-medium text-ink transition-colors hover:text-accent-ink"
                >
                  {link.label}
                </Link>
              ))}
            </>
          )}
        </nav>

        {/* Right architectural action cells matching reference Login | CTA block */}
        <div className="hidden items-stretch lg:flex">
          <div className="flex items-center border-l border-rule-strong px-4">
            <ThemeToggle />
          </div>

          {user ? (
            <>
              <div className="flex items-center gap-2 border-l border-rule-strong px-5 text-xs font-medium text-ink">
                <span>{user.name}</span>
                <span className="rounded-sm bg-mint px-1.5 py-0.5 text-xs capitalize text-ink">
                  {user.role}
                </span>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="flex items-center gap-2 border-l border-rule-strong bg-lavender px-6 text-sm font-medium text-accent-on transition-colors hover:bg-lavender-hover"
              >
                <LogOut className="h-4 w-4" />
                Sign out
              </button>
            </>
          ) : (
            <>
              <Link
                href="/customer/login"
                className={`flex items-center border-l border-rule-strong px-7 text-sm font-medium text-ink transition-colors hover:bg-surface-muted ${
                  !isLanding && pathname.startsWith("/customer") ? "bg-surface-muted" : ""
                }`}
              >
                Customer Login
              </Link>
              <Link
                href="/retailer/login"
                className="flex items-center border-l border-rule-strong bg-lavender px-7 text-sm font-medium text-accent-on transition-colors hover:bg-lavender-hover"
              >
                Retailer Portal
              </Link>
            </>
          )}
        </div>

        {/* Mobile controls */}
        <div className="flex items-center lg:hidden">
          <div className="flex h-full items-center border-l border-rule-strong px-3">
            <ThemeToggle />
          </div>
          <button
            type="button"
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((p) => !p)}
            className="flex h-full items-center border-l border-rule-strong px-4 text-ink hover:bg-surface-muted"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="border-t border-rule-strong bg-surface lg:hidden">
          <div className="divide-y divide-rule">
            {user ? (
              <div className="space-y-1 p-4">
                <Link
                  href={user.role === "retailer" ? "/retailer" : "/customer"}
                  onClick={() => setMobileOpen(false)}
                  className="block rounded-md px-3 py-2.5 text-sm font-medium text-ink hover:bg-mint"
                >
                  {user.role === "retailer" ? "Triage Queue" : "My Returns"}
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex w-full items-center gap-2 rounded-md bg-lavender px-3 py-2.5 text-sm font-medium text-accent-on"
                >
                  <LogOut className="h-4 w-4" />
                  Sign out ({user.name})
                </button>
              </div>
            ) : (
              <>
                <div className="space-y-1 p-4">
                  {landingNav.links.map((link) => (
                    <Link
                      key={link.label}
                      href={link.href}
                      onClick={() => setMobileOpen(false)}
                      className="block rounded-md px-3 py-2 text-sm font-medium text-ink hover:bg-surface-muted"
                    >
                      {link.label}
                    </Link>
                  ))}
                  {landingNav.menus.map((m) => (
                    <div key={m.label} className="pt-2">
                      <div className="px-3 pb-1 text-xs font-semibold text-ink-tertiary">
                        {m.label}
                      </div>
                      {m.items.map((item) => (
                        <Link
                          key={item.label}
                          href={item.href}
                          onClick={() => setMobileOpen(false)}
                          className="block rounded-md px-3 py-1.5 text-sm text-ink-secondary hover:bg-surface-muted hover:text-ink"
                        >
                          {item.label}
                        </Link>
                      ))}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-2 divide-x divide-rule-strong">
                  <Link
                    href="/customer/login"
                    onClick={() => setMobileOpen(false)}
                    className="flex h-12 items-center justify-center text-sm font-medium text-ink hover:bg-surface-muted"
                  >
                    Customer Login
                  </Link>
                  <Link
                    href="/retailer/login"
                    onClick={() => setMobileOpen(false)}
                    className="flex h-12 items-center justify-center bg-lavender text-sm font-medium text-accent-on hover:bg-lavender-hover"
                  >
                    Retailer Portal
                  </Link>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
