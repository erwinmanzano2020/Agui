"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ReactNode, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import ThemeToggle from "@/components/ui/theme-toggle";
import { useUiTerms } from "@/lib/ui-terms-context";
import { useSession } from "@/lib/auth/session-context";
import { ViewAsSwitcher } from "@/components/auth/view-as";
import { useActualUserRoles } from "@/lib/auth/user-roles-context";
import {
  CalendarClockIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  LayoutDashboardIcon,
  MenuIcon,
  NetworkIcon,
  ScrollTextIcon,
  ShieldIcon,
  StorefrontIcon,
  UsersIcon,
} from "@/components/icons/lucide";
import { pluralize } from "@/lib/utils";
import { isPublicShellBypassPath, operationsStationHome } from "@/components/layout/app-shell-visibility";

import entryTheme from "@/styles/entry-theme.module.css";

type NavItem = { name: string; href: string; icon: ReactNode };

export function AppShell({
  children,
  posEnabled = false,
}: {
  children: ReactNode;
  posEnabled?: boolean;
}) {
  const terms = useUiTerms();
  const { status: sessionStatus, user } = useSession();
  const roles = useActualUserRoles();
  const baseNav = useMemo<NavItem[]>(
    () => [
      { name: "Dashboard", href: "/", icon: <LayoutDashboardIcon className="h-5 w-5" /> },
      {
        name: pluralize(terms.alliance),
        href: "/alliances",
        icon: <NetworkIcon className="h-5 w-5" />,
      },
      {
        name: pluralize(terms.guild),
        href: "/guilds",
        icon: <ShieldIcon className="h-5 w-5" />,
      },
      { name: terms.team, href: "/employees", icon: <UsersIcon className="h-5 w-5" /> },
      {
        name: "DTR Bulk",
        href: "/payroll/dtr-bulk",
        icon: <CalendarClockIcon className="h-5 w-5" />,
      },
      { name: "Payroll", href: "/payroll", icon: <ScrollTextIcon className="h-5 w-5" /> },
    ],
    [terms.alliance, terms.guild, terms.team]
  );
  const pathname = usePathname();
  const isPersonalDashboard = pathname === "/me";
  const isWorkspaceLauncher = /^\/company\/[^/]+\/?$/.test(pathname) && pathname.replace(/\/$/, "") !== "/company/new";
  const usesEntryTheme = isPersonalDashboard || isWorkspaceLauncher;
  const isPublicRoute = isPublicShellBypassPath(pathname);
  const stationHome = operationsStationHome(pathname);

  // responsive + collapsible
  const [sidebarOpen, setSidebarOpen] = useState(false); // mobile
  const [collapsed, setCollapsed] = useState(false); // desktop collapse

  const nav = useMemo(() => {
    if (!posEnabled) {
      return baseNav;
    }

    return [
      ...baseNav,
      { name: "POS", href: "/pos", icon: <StorefrontIcon className="h-5 w-5" /> },
    ];
  }, [baseNav, posEnabled]);
  const activeNav = nav.find((item) => item.href === pathname);
  const headerTitle = pathname === "/" ? "Home" : activeNav?.name ?? "Agui Dashboard";
  const isGM = roles.PLATFORM.includes("game_master");

  if (isPublicRoute) {
    return <>{children}</>;
  }

  if (stationHome) {
    return (
      <div data-hq-shell data-movement-station={/\/inventory\/?$/.test(pathname ?? "") ? undefined : ""}
        className="agui-hq min-h-screen">
        <header data-hq-header className="sticky top-0 z-20 border-b border-border bg-card text-[color:hsl(var(--fg-hsl))]">
          <div className="mx-auto flex min-h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
            <Link href={stationHome} className="inline-flex min-h-11 items-center gap-2 !text-[color:hsl(var(--fg-hsl))]">
              <span aria-hidden="true" className="grid size-8 place-items-center rounded-lg bg-[hsl(var(--fg-hsl))] text-sm font-bold text-[color:hsl(var(--bg-hsl))]">A</span>
              <span className="font-semibold">Inventory Control Center</span>
            </Link>
            <div className="flex items-center gap-2 sm:gap-3">
              <ThemeToggle className="size-11 p-0" />
              {user && <Button asChild variant="ghost" className="min-h-11 !text-[color:hsl(var(--fg-hsl))]">
                <Link href="/signout">Sign out</Link>
              </Button>}
            </div>
          </div>
        </header>
        {children}
      </div>
    );
  }

  if (usesEntryTheme) {
    return (
      <div className={`${entryTheme.surface} min-h-dvh bg-background text-foreground`}>
        <header className={entryTheme.topbar}>
          <div className={entryTheme.topbarContent}>
            <Link className={entryTheme.brand} href="/me" aria-label="Agui workspaces">
              <span className={entryTheme.brandMark} aria-hidden="true">A</span>
              <span>Agui</span>
            </Link>
            <div className="flex items-center gap-2">
              <ThemeToggle className="size-11 p-0" />
              {user && <Button asChild variant="ghost" className="min-h-11 px-3">
                <Link href="/signout">Sign out</Link>
              </Button>}
            </div>
          </div>
        </header>
        <main>{children}</main>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-background text-foreground transition-colors">
      {/* Sidebar (desktop) */}
      <aside
        className={`hidden md:flex flex-col transition-all duration-200 shadow-soft border-r border-border bg-card text-card-foreground ${
          collapsed ? "w-16" : "w-60"
        }`}
      >
        <div className="h-14 flex items-center justify-between px-3">
          <div className="flex items-center gap-2">
            <div className="h-7 w-7 rounded-[var(--agui-radius)] bg-[var(--agui-primary)] text-[var(--agui-on-primary)] flex items-center justify-center font-bold">
              A
            </div>
            {!collapsed && (
              <div className="font-bold text-card-foreground text-lg leading-none">
                Agui
              </div>
            )}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="px-2 py-1"
            title={collapsed ? "Expand" : "Collapse"}
            onClick={() => setCollapsed((v) => !v)}
          >
            {collapsed ? (
              <ChevronRightIcon className="h-4 w-4" />
            ) : (
              <ChevronLeftIcon className="h-4 w-4" />
            )}
          </Button>
        </div>

        <nav className="flex-1 px-2 py-2 space-y-1">
          {nav.map((item) => {
            const active = activeNav === item;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`group flex items-center gap-3 rounded-[var(--agui-radius)] px-3 py-2 text-sm transition-colors ${
                  active
                    ? "bg-[var(--agui-primary)] text-[var(--agui-on-primary)] shadow-soft"
                    : "text-[color-mix(in_srgb,_var(--agui-on-surface)_70%,_var(--agui-surface)_30%)] hover:bg-[color-mix(in_srgb,_var(--agui-primary)_12%,_transparent)] hover:text-[var(--agui-on-surface)]"
                }`}
              >
                <span className="text-current opacity-80">{item.icon}</span>
                {!collapsed && <span className="truncate">{item.name}</span>}
              </Link>
            );
          })}
        </nav>

        {/* removed legacy theme toggle in sidebar to avoid duplicates */}
        {/* Use the global ThemeToggle in layout instead */}
      </aside>

      {/* Sidebar (mobile drawer) */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 md:hidden"
          role="dialog"
          aria-modal="true"
        >
          <div
            className="absolute inset-0 bg-black/30"
            onClick={() => setSidebarOpen(false)}
          />
          <div className="absolute left-0 top-0 bottom-0 w-64 bg-card text-card-foreground shadow-lifted p-3 border-r border-border">
            <div className="h-12 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="h-7 w-7 rounded-[var(--agui-radius)] bg-[var(--agui-primary)] text-[var(--agui-on-primary)] flex items-center justify-center font-bold">
                  A
                </div>
                <div className="font-bold text-card-foreground text-lg leading-none">
                  Agui
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="px-2 py-1"
                onClick={() => setSidebarOpen(false)}
              >
                ✕
              </Button>
            </div>
            <nav className="mt-3 space-y-1">
              {nav.map((item) => {
                const active = activeNav === item;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setSidebarOpen(false)}
                    className={`flex items-center gap-3 rounded-[var(--agui-radius)] px-3 py-2 text-sm transition-colors ${
                      active
                        ? "bg-[var(--agui-primary)] text-[var(--agui-on-primary)] shadow-soft"
                        : "text-[color-mix(in_srgb,_var(--agui-on-surface)_70%,_var(--agui-surface)_30%)] hover:bg-[color-mix(in_srgb,_var(--agui-primary)_12%,_transparent)] hover:text-[var(--agui-on-surface)]"
                    }`}
                  >
                    <span className="text-current opacity-80">{item.icon}</span>
                    <span>{item.name}</span>
                  </Link>
                );
              })}
            </nav>
            {/* removed legacy mobile toggle; use the shared ThemeToggle in layout/header instead */}
          </div>
        </div>
      )}

      {/* Main Area */}
      <div className="flex-1 flex flex-col">
        {/* Topbar */}
        <header className="h-14 border-b border-border bg-card text-card-foreground flex items-center justify-between px-3 md:px-6 shadow-soft">
          {/* Left: mobile menu */}
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="px-2 py-1 md:hidden"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
            >
              <MenuIcon className="h-5 w-5" />
            </Button>
            <span className="font-medium text-sm text-muted-foreground hidden md:inline">
              {headerTitle}
            </span>
          </div>

          {/* Right: actions (theme + user) */}
          <div className="flex items-center gap-3">
            {isGM ? (
              <>
                <Button asChild size="sm" variant="outline" className="hidden md:inline-flex">
                  <Link href="/company/new">➕ New Business</Link>
                </Button>
                <Button asChild size="sm" variant="ghost" className="md:hidden">
                  <Link href="/company/new">➕</Link>
                </Button>
              </>
            ) : null}
            <ViewAsSwitcher />
            {/* icon-only shared toggle */}
            <ThemeToggle className="h-9 w-9 p-0 rounded-2xl" />
            {sessionStatus === "initializing" ? (
              <div className="h-8 w-8 animate-pulse rounded-full bg-[color-mix(in_srgb,_var(--agui-on-surface)_12%,_transparent)]" />
            ) : user ? (
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[color-mix(in_srgb,_var(--agui-primary)_18%,_transparent)] text-sm font-medium text-[var(--agui-on-surface)]">
                  {user.email?.[0]?.toUpperCase() ?? user.phone?.[0]?.toUpperCase() ?? "U"}
                </div>
                <Button asChild size="sm" variant="ghost" className="h-8">
                  <Link href="/signout">Sign out</Link>
                </Button>
              </div>
            ) : (
              <Button asChild size="sm" variant="outline" className="h-8">
                <Link href="/">Sign in</Link>
              </Button>
            )}
          </div>
        </header>

        {/* Content */}
        <main className="flex-1 overflow-y-auto bg-[color-mix(in_srgb,_var(--agui-surface)_96%,_white_4%)]">
          {children}
        </main>
      </div>
    </div>
  );
}
