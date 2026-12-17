"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity, BookOpen, BriefcaseBusiness, ClipboardList,
  LayoutDashboard, Menu, NotebookPen, PanelLeftClose,
  PanelLeftOpen, Plus, ShieldCheck, Target, Trophy, X,
  Flower2, BookMarked,
} from "lucide-react";
import { useEffect, useState } from "react";
import { ThemeToggle } from "@/components/theme-toggle";
import { ProfileMenu } from "@/components/dashboard/profile-menu";
import { AccountSelector } from "@/components/dashboard/account-selector";
import { RulesQuickAccess } from "@/components/dashboard/rules-quick-access";
import { TradeCalculator } from "@/components/calculator/trade-calculator";
import { cn } from "@/lib/utils";
import { BrandMark } from "@/components/brand-mark";
import { NavigationPageLoading } from "@/components/dashboard/page-loading";
import { LogTradeDialog } from "@/components/trade-log/log-trade-dialog";
import { useOperationFeedback } from "@/components/ui/operation-feedback";
import { useActiveAccount } from "@/components/active-account-context";
import { fetchTradeListPage } from "@/lib/trade-list-client";
import type { Trade } from "@/types/trade";

const navigationGroups = [
  {
    label: "Trading Operations",
    items: [
      { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
      { label: "Journal", href: "/journal", icon: BookMarked },
      { label: "Trade Log", href: "/trade-log", icon: ClipboardList },
      { label: "Trade Review", href: "/trade-review", icon: BookOpen },
      { label: "Trading Plan", href: "/plan", icon: Target },
    ],
  },
  {
    label: "Portfolio & Risk",
    items: [
      { label: "Portfolio Hub", href: "/portfolio-hub", icon: BriefcaseBusiness },
      { label: "Prop Firm Tracker", href: "/propfirm-tracker", icon: Trophy },
      { label: "Rule Engine", href: "/rule-engine", icon: ShieldCheck },
    ],
  },
  {
    label: "Analytics & Mindset",
    items: [
      { label: "Edge", href: "/edge", icon: Activity },
      { label: "Trader Notes", href: "/trader-notes", icon: NotebookPen },
      { label: "Sanctuary", href: "/sanctuary", icon: Flower2 },
    ],
  },
];

export function DashboardShell({
  children,
  user,
}: {
  children: React.ReactNode;
  user: { name: string | null; email: string };
}) {
  const pathname = usePathname();
  const { activeAccount } = useActiveAccount();
  const { showFeedback } = useOperationFeedback();
  const [logTradeOpen, setLogTradeOpen] = useState(false);
  const [tradeCount, setTradeCount] = useState<number | null>(null);
  const [unreviewedTradeCount, setUnreviewedTradeCount] = useState<number | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  useEffect(() => setPendingHref(null), [pathname]);
  useEffect(() => {
    if (!activeAccount) {
      setTradeCount(null);
      setUnreviewedTradeCount(null);
      return;
    }

    setTradeCount(null);
    setUnreviewedTradeCount(null);
    const controller = new AbortController();
    const refreshTradeCount = async () => {
      try {
        const [allResult, unreviewedResult] = await Promise.all([
          fetchTradeListPage(
            { accountId: activeAccount.id, page: 1, pageSize: 1 },
            { signal: controller.signal },
          ),
          fetchTradeListPage(
            { accountId: activeAccount.id, reviewStatus: "unreviewed", page: 1, pageSize: 1 },
            { signal: controller.signal },
          ),
        ]);
        setTradeCount(allResult.pagination.total);
        setUnreviewedTradeCount(unreviewedResult.pagination.total);
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    };

    void refreshTradeCount();
    window.addEventListener("trade-log:updated", refreshTradeCount);
    return () => {
      controller.abort();
      window.removeEventListener("trade-log:updated", refreshTradeCount);
    };
  }, [activeAccount?.id, pathname]);
  const navigation = navigationGroups.flatMap((group) => group.items);
  const title = pathname.startsWith("/sanctuary")
    ? "Sanctuary"
    : navigation.find((item) => item.href === pathname)?.label ??
      ({ "/profile": "Profile", "/settings": "Settings" }[pathname] ?? "Dashboard");

  // Trader Notes is a self-contained, light Microsoft Loop-inspired module with
  // its own sidebar and header, so it renders outside this dark app chrome.
  if (pathname.startsWith("/trader-notes")) {
    return <>{children}</>;
  }

  return (
    <div className="apple-ui fixed inset-0 flex h-dvh min-h-0 overflow-hidden bg-background text-foreground">
      {mobileOpen && (
        <button
          aria-label="Close navigation"
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-[280px] flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width,transform] duration-200 motion-reduce:transition-none lg:static lg:relative lg:h-full lg:w-[264px] lg:shrink-0 lg:translate-x-0",
          collapsed && "lg:w-[72px]",
          mobileOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div
          className={cn(
            "flex h-14 shrink-0 items-center justify-between border-b border-sidebar-border/70 px-4",
            collapsed && "lg:justify-center lg:px-0",
          )}
        >
          <Link
            href="/dashboard"
            title={collapsed ? "EdgePro" : undefined}
            className={cn(
              "flex items-center gap-3",
              collapsed && "lg:justify-center",
            )}
            onClick={() => setMobileOpen(false)}
          >
            <BrandMark className="size-9 shrink-0 object-contain" priority />
            <span className={cn(collapsed && "lg:hidden")}>
              <span className="block text-[15px] font-semibold tracking-tight">
                Edge<span className="text-sidebar-primary">Pro</span>
              </span>
              <span className="block text-[11px] tracking-wide text-muted-foreground">
                Trading journal
              </span>
            </span>
          </Link>
          <button
            className="rounded-lg p-2 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground lg:hidden"
            onClick={() => setMobileOpen(false)}
            aria-label="Close sidebar"
          >
            <X size={17} />
          </button>
          <button
            type="button"
            className={cn(
              "hidden size-9 items-center justify-center rounded-md border border-border/70 bg-sidebar p-1.5 text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:absolute lg:-right-[18px] lg:top-[38px] lg:z-40 lg:flex",
            )}
            onClick={() => setCollapsed((value) => !value)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={16} />}
          </button>
        </div>

        <nav
          className="flex-1 space-y-5 overflow-y-auto px-3 pt-4"
          aria-label="Main navigation"
        >
          {navigationGroups.map((group) => (
            <div key={group.label}>
              <p
                className={cn(
                  "mb-1.5 px-2 text-[11px] font-medium text-muted-foreground",
                  collapsed && "lg:sr-only",
                )}
              >
                {group.label}
              </p>
              <div className="space-y-0.5">
                {group.items.map(({ label, href, icon: Icon }) => {
                  const active = href === "/trader-notes" ? pathname.startsWith(href) : pathname === href;
                  return (
                    <Link
                      key={href}
                      href={href}
                      onClick={(event) => {
                        setMobileOpen(false);
                        if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && href !== pathname) {
                          setPendingHref(href);
                        }
                      }}
                      aria-current={active ? "page" : undefined}
                      title={collapsed ? label : undefined}
                      className={cn(
                        "group relative flex h-11 items-center gap-3 rounded-md px-3 text-[13px] font-medium transition-colors motion-reduce:transition-none lg:h-9",
                        collapsed && "lg:justify-center lg:px-0",
                        active
                          ? "bg-sidebar-primary/10 text-sidebar-foreground"
                          : "text-sidebar-foreground/85 hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground",
                      )}
                    >
                      <Icon
                        size={16}
                        strokeWidth={active ? 2.1 : 1.8}
                        className={cn(
                          active
                            ? "text-sidebar-primary"
                            : "text-sidebar-foreground group-hover:text-sidebar-accent-foreground",
                        )}
                      />
                      <span className={cn(collapsed && "lg:hidden")}>{label}</span>
                      {href === "/trade-log" && !collapsed && tradeCount !== null && (
                        <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-[11px] tabular-nums text-muted-foreground">
                          {tradeCount}
                        </span>
                      )}
                      {href === "/trade-review" && unreviewedTradeCount !== null && (
                        <span
                          aria-label={`${unreviewedTradeCount} unreviewed trades`}
                          className={cn(
                            "ml-auto min-w-6 rounded-full border px-1.5 py-0.5 text-center text-[10px] font-bold tabular-nums",
                            unreviewedTradeCount > 0
                              ? "border-amber-400/40 bg-amber-400/20 text-amber-300 shadow-[0_0_12px_rgba(251,191,36,0.18)]"
                              : "border-sidebar-border/70 bg-sidebar-accent/50 text-muted-foreground",
                            collapsed && "lg:absolute lg:right-1 lg:top-0.5 lg:ml-0 lg:min-w-4 lg:border-0 lg:bg-transparent lg:px-0 lg:py-0 lg:text-[9px] lg:shadow-none",
                          )}
                        >
                          {unreviewedTradeCount > 99 ? "99+" : unreviewedTradeCount}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="mt-auto shrink-0 border-t border-sidebar-border/70 p-2">
          <ProfileMenu name={user.name} email={user.email} collapsed={collapsed} />
        </div>
      </aside>

      <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between border-b border-border/70 bg-background/90 px-3 backdrop-blur-md sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              aria-label="Open navigation"
              className="inline-flex size-10 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
              onClick={() => setMobileOpen(true)}
            >
              <Menu size={19} />
            </button>
            <h1 className="truncate text-[15px] font-semibold tracking-tight text-foreground">{title}</h1>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <TradeCalculator />
            <RulesQuickAccess />
            <AccountSelector />
            <ThemeToggle className="h-10 w-10 rounded-md border-border bg-background/70 backdrop-blur-none lg:h-9 lg:w-9" />
            <button
              type="button"
              onClick={() => setLogTradeOpen(true)}
              className="inline-flex h-10 items-center gap-1.5 rounded-md bg-primary px-3 text-[13px] font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-reduce:transition-none lg:h-9"
            >
              <Plus size={14} />
              <span className="hidden sm:inline">Log a Trade</span>
              <span className="sr-only sm:hidden">Log a Trade</span>
            </button>
          </div>
        </header>
        <main
          suppressHydrationWarning
          className={cn(
            "min-h-0 w-full flex-1 overscroll-contain transition-all duration-200",
            pathname === "/edge"
              ? "p-0 overflow-hidden"
              : pathname === "/profile" || pathname === "/settings"
              ? "p-0 overflow-y-auto"
              : pathname === "/plan"
              ? "p-4 overflow-hidden w-full max-w-none h-full"
              : pathname === "/sanctuary"
              ? "p-4 overflow-y-auto w-full max-w-none"
              : pathname === "/dashboard" || pathname === "/portfolio-hub" || pathname === "/trade-log" || pathname === "/journal" || pathname === "/trade-review" || pathname === "/rule-engine" || pathname === "/propfirm-tracker"
              ? "p-4 overflow-y-auto"
              : "mx-auto max-w-[1440px] p-4 sm:p-7 lg:p-9 overflow-y-auto",
          )}
        >
          {pendingHref ? <NavigationPageLoading href={pendingHref} /> : children}
        </main>
        <LogTradeDialog
          open={logTradeOpen}
          onOpenChange={setLogTradeOpen}
          onTradeLogged={(trade: Trade) => {
            window.dispatchEvent(new CustomEvent<Trade>("trade-log:created", { detail: trade }));
            window.dispatchEvent(new Event("trade-log:updated"));
            showFeedback({ kind: "success", title: "Trade logged", description: `${trade.side.toUpperCase()} ${trade.symbol} was added to your journal.` });
          }}
        />
      </div>
    </div>
  );
}
