"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";

export interface SidebarItem {
  id: string;
  label: string;
  sectionId?: string;
  href?: string;
  icon: ReactNode;
  badge?: string | number;
  badgeTone?: "neutral" | "accent" | "ok" | "warn" | "bad";
  dotTone?: "ok" | "warn" | "bad" | "accent" | "neutral";
  active?: boolean;
  onClick?: () => void;
}

export interface SidebarGroup {
  title: string;
  items: SidebarItem[];
}

export interface PortalSidebarProps {
  portalLabel: string;
  portalTone: "customer" | "retailer";
  userName?: string;
  userMeta?: string;
  backLink?: { href: string; label: string };
  groups: SidebarGroup[];
  footerLinks?: { href: string; label: string; icon?: ReactNode }[];
  children: ReactNode;
}

const BADGE_STYLES: Record<NonNullable<SidebarItem["badgeTone"]>, string> = {
  neutral: "bg-surface-muted text-ink-secondary",
  accent: "bg-accent-soft text-accent-ink",
  ok: "bg-ok-soft text-ok",
  warn: "bg-warn-soft text-warn",
  bad: "bg-bad-soft text-bad",
};

const DOT_STYLES: Record<NonNullable<SidebarItem["dotTone"]>, string> = {
  neutral: "bg-ink-tertiary",
  accent: "bg-accent-ink",
  ok: "bg-ok-fill",
  warn: "bg-warn",
  bad: "bg-bad-fill",
};

export function PortalShell({
  portalLabel,
  portalTone,
  userName,
  userMeta,
  backLink,
  groups,
  footerLinks,
  children,
}: PortalSidebarProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [activeSectionId, setActiveSectionId] = useState<string | null>(() => {
    for (const g of groups) {
      for (const item of g.items) {
        if (item.sectionId) return item.sectionId;
      }
    }
    return null;
  });

  // Track visible section anchors with IntersectionObserver
  useEffect(() => {
    const sectionIds = groups
      .flatMap((g) => g.items)
      .map((i) => i.sectionId)
      .filter((id): id is string => Boolean(id));

    if (sectionIds.length === 0) return;

    const elements = sectionIds
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => el !== null);

    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length > 0 && visible[0].target.id) {
          setActiveSectionId(visible[0].target.id);
        }
      },
      { rootMargin: "-90px 0px -55% 0px", threshold: [0.05, 0.25] }
    );

    for (const el of elements) observer.observe(el);
    return () => observer.disconnect();
  }, [groups]);

  const scrollToSection = (sectionId: string) => {
    setActiveSectionId(sectionId);
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const handleItemPress = (item: SidebarItem) => {
    setMobileOpen(false);
    if (item.onClick) {
      item.onClick();
    }
    if (item.sectionId) {
      scrollToSection(item.sectionId);
    }
  };

  const isItemActive = (item: SidebarItem) => {
    if (typeof item.active === "boolean") return item.active;
    if (item.sectionId) return activeSectionId === item.sectionId;
    return false;
  };

  const allItems = groups.flatMap((g) => g.items);
  const currentActive = allItems.find(isItemActive) || allItems[0];

  const renderItem = (item: SidebarItem, compact: boolean) => {
    const active = isItemActive(item);
    const baseClasses = `group relative flex w-full items-center gap-2.5 rounded-sm px-2.5 py-2 text-left text-xs font-medium transition-colors ${
      active
        ? "bg-accent-soft text-accent-ink font-semibold"
        : "text-ink-secondary hover:bg-canvas hover:text-ink"
    }`;

    const content = (
      <>
        {active && (
          <span
            aria-hidden="true"
            className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-full bg-accent-ink"
          />
        )}
        <span
          className={`flex h-5 w-5 shrink-0 items-center justify-center ${
            active ? "text-accent-ink" : "text-ink-tertiary group-hover:text-ink"
          }`}
        >
          {item.icon}
        </span>
        {!compact && (
          <>
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {item.dotTone && (
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT_STYLES[item.dotTone]}`}
              />
            )}
            {item.badge !== undefined && (
              <span
                className={`shrink-0 rounded-sm px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                  BADGE_STYLES[item.badgeTone || (active ? "accent" : "neutral")]
                }`}
              >
                {item.badge}
              </span>
            )}
          </>
        )}
      </>
    );

    if (item.href && !item.onClick && !item.sectionId) {
      return (
        <Link
          key={item.id}
          href={item.href}
          title={compact ? item.label : undefined}
          onClick={() => setMobileOpen(false)}
          className={baseClasses}
        >
          {content}
        </Link>
      );
    }

    return (
      <button
        key={item.id}
        type="button"
        title={compact ? item.label : undefined}
        onClick={() => handleItemPress(item)}
        aria-current={active ? "location" : undefined}
        className={baseClasses}
      >
        {content}
      </button>
    );
  };

  return (
    <div className="flex min-h-[calc(100vh-69px)] w-full flex-col lg:flex-row lg:items-stretch">
      {/* Mobile / Tablet compact section bar */}
      <div className="border-b border-rule bg-surface lg:hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={`shrink-0 rounded-sm px-2 py-0.5 text-[11px] font-semibold ${
                portalTone === "customer"
                  ? "bg-mint text-ink"
                  : "bg-accent-soft text-accent-ink"
              }`}
            >
              {portalLabel}
            </span>
            {currentActive && (
              <span className="truncate text-xs font-semibold text-ink">
                {currentActive.label}
              </span>
            )}
          </div>
          <button
            type="button"
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((prev) => !prev)}
            className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-rule-strong bg-canvas px-2.5 py-1 text-xs font-semibold text-ink"
          >
            Sections
            {mobileOpen ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {/* Horizontal quick-jump pills on mobile */}
        <div className="flex gap-1.5 overflow-x-auto border-t border-rule px-4 py-2">
          {allItems.map((item) => {
            const active = isItemActive(item);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleItemPress(item)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? "bg-accent-soft font-semibold text-accent-ink"
                    : "bg-canvas text-ink-secondary hover:text-ink"
                }`}
              >
                <span>{item.label}</span>
                {item.badge !== undefined && (
                  <span className="font-mono text-[11px] tabular-nums opacity-80">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {mobileOpen && (
          <div className="space-y-4 border-t border-rule p-4">
            {backLink && (
              <Link
                href={backLink.href}
                onClick={() => setMobileOpen(false)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent-ink hover:underline"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {backLink.label}
              </Link>
            )}
            {groups.map((group) => (
              <div key={group.title}>
                <div className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-ink-tertiary">
                  {group.title}
                </div>
                <nav aria-label={group.title} className="space-y-0.5">
                  {group.items.map((item) => renderItem(item, false))}
                </nav>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Desktop sidebar docked flush to left edge */}
      <aside
        aria-label={`${portalLabel} navigation`}
        className={`hidden shrink-0 border-r border-rule bg-surface transition-[width] duration-200 lg:sticky lg:top-[69px] lg:flex lg:h-[calc(100vh-69px)] lg:flex-col ${
          collapsed ? "lg:w-[62px]" : "lg:w-64"
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-rule px-3.5 py-3">
          {!collapsed && (
            <div className="min-w-0">
              <span
                className={`inline-block rounded-sm px-2 py-0.5 text-[11px] font-semibold ${
                  portalTone === "customer"
                    ? "bg-mint text-ink"
                    : "bg-accent-soft text-accent-ink"
                }`}
              >
                {portalLabel}
              </span>
              {userName && (
                <div className="mt-1.5 truncate text-sm font-semibold text-ink">
                  {userName}
                </div>
              )}
              {userMeta && (
                <div className="truncate font-mono text-[11px] text-ink-tertiary">
                  {userMeta}
                </div>
              )}
            </div>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-sm text-ink-tertiary transition-colors hover:bg-canvas hover:text-ink"
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>

        {/* Optional back link */}
        {backLink && (
          <div className="border-b border-rule px-2.5 py-2">
            <Link
              href={backLink.href}
              title={collapsed ? backLink.label : undefined}
              className="flex items-center gap-2 rounded-sm px-2 py-1.5 text-xs font-semibold text-accent-ink transition-colors hover:bg-accent-soft/60"
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
              {!collapsed && <span className="truncate">{backLink.label}</span>}
            </Link>
          </div>
        )}

        {/* Section groups */}
        <div className="flex-1 space-y-4 overflow-y-auto px-2.5 py-3">
          {groups.map((group) => (
            <div key={group.title}>
              {!collapsed && (
                <div className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-ink-tertiary">
                  {group.title}
                </div>
              )}
              <nav aria-label={group.title} className="space-y-0.5">
                {group.items.map((item) => renderItem(item, collapsed))}
              </nav>
            </div>
          ))}
        </div>

        {/* Footer links */}
        {footerLinks && footerLinks.length > 0 && !collapsed && (
          <div className="border-t border-rule bg-canvas px-3 py-2.5 space-y-1">
            {footerLinks.map((lnk) => (
              <Link
                key={lnk.href}
                href={lnk.href}
                className="flex items-center gap-2 rounded-sm px-2 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface hover:text-ink"
              >
                {lnk.icon}
                <span>{lnk.label}</span>
              </Link>
            ))}
          </div>
        )}
      </aside>

      {/* Main portal workspace */}
      <div className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">{children}</div>
    </div>
  );
}
