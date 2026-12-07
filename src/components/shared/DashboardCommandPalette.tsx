"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/firebase/authContext";
import { useUiStore } from "@/store/useUiStore";
import { useAccountStore } from "@/store/useAccountStore";
import { useTradeStore } from "@/store/useTradeStore";

interface PaletteItem {
  id: string;
  category: "Navigation" | "Workspace" | "Accounts" | "Recent Trades" | "Admin";
  title: string;
  subtitle?: string;
  icon: string;
  keywords?: string;
  action: () => void;
}

const NAV_ROUTES: Array<{
  title: string;
  subtitle: string;
  href: string;
  icon: string;
  keywords: string;
}> = [
  { title: "Command Center", subtitle: "/dashboard", href: "/dashboard", icon: "la-tachometer-alt", keywords: "home overview kpi" },
  { title: "Accounts", subtitle: "/dashboard/accounts", href: "/dashboard/accounts", icon: "la-wallet", keywords: "broker mt5 csv sync" },
  { title: "All Trades", subtitle: "/dashboard/trades", href: "/dashboard/trades", icon: "la-book-open", keywords: "ledger history combine" },
  { title: "Analytics", subtitle: "/dashboard/analytics", href: "/dashboard/analytics", icon: "la-chart-pie", keywords: "equity drawdown heatmap sessions" },
  { title: "Strategies", subtitle: "/dashboard/strategies", href: "/dashboard/strategies", icon: "la-chess-knight", keywords: "playbook setup sweep fib" },
  { title: "Risk Centre", subtitle: "/dashboard/risk", href: "/dashboard/risk", icon: "la-shield-alt", keywords: "position size calculator drawdown" },
  { title: "Reports & Scorecard", subtitle: "/dashboard/reports", href: "/dashboard/reports", icon: "la-file-invoice", keywords: "weekly discipline score pdf csv" },
  { title: "Charts Workspace", subtitle: "/dashboard/charts", href: "/dashboard/charts", icon: "la-chart-line", keywords: "tradingview timeframe" },
  { title: "Economic Calendar", subtitle: "/dashboard/calendar", href: "/dashboard/calendar", icon: "la-calendar-alt", keywords: "news cpi fomc nfp" },
  { title: "Goals & Milestones", subtitle: "/dashboard/goals", href: "/dashboard/goals", icon: "la-bullseye", keywords: "targets streaks" },
  { title: "Behavioral Insights", subtitle: "/dashboard/insights", href: "/dashboard/insights", icon: "la-lightbulb", keywords: "tilt psychology" },
  { title: "Prop Firms", subtitle: "/dashboard/prop-firms", href: "/dashboard/prop-firms", icon: "la-trophy", keywords: "ftmo funded challenge rules" },
  { title: "Domestic IPO Hub", subtitle: "/dashboard/ipos", href: "/dashboard/ipos", icon: "la-rocket", keywords: "gmp allotment pan india" },
  { title: "Ask AI Mentor", subtitle: "/dashboard/ask-ai", href: "/dashboard/ask-ai", icon: "la-robot", keywords: "copilot chat mentor" },
  { title: "Notifications", subtitle: "/dashboard/notifications", href: "/dashboard/notifications", icon: "la-bell", keywords: "alerts" },
  { title: "Support Tickets", subtitle: "/dashboard/support", href: "/dashboard/support", icon: "la-life-ring", keywords: "help desk" },
  { title: "Transactions", subtitle: "/dashboard/transactions", href: "/dashboard/transactions", icon: "la-receipt", keywords: "billing receipts" },
  { title: "Settings", subtitle: "/dashboard/settings", href: "/dashboard/settings", icon: "la-cog", keywords: "profile privacy security" },
];

export default function DashboardCommandPalette() {
  const [open, setOpen] = useState(false);
  const [queryText, setQueryText] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const router = useRouter();
  const { role } = useAuth();
  const { activeWorkspace, setWorkspace } = useUiStore();

  const accounts = useAccountStore((s) => s.accounts);
  const trades = useTradeStore((s) => s.trades);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    };
    const onOpenEvent = () => setOpen(true);

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("open-command-palette", onOpenEvent);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("open-command-palette", onOpenEvent);
    };
  }, []);

  useEffect(() => {
    if (open) {
      setQueryText("");
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const items: PaletteItem[] = useMemo(() => {
    const list: PaletteItem[] = [];

    // Workspace Switcher
    list.push({
      id: "ws-global",
      category: "Workspace",
      title: "Switch to Global Workspace (USD)",
      subtitle: activeWorkspace === "GLOBAL" ? "Currently active" : "Forex, Gold, Crypto, Prop Firms",
      icon: "la-globe-americas",
      keywords: "usd forex crypto xauusd",
      action: () => {
        setWorkspace("GLOBAL");
        setOpen(false);
      },
    });
    list.push({
      id: "ws-domestic",
      category: "Workspace",
      title: "Switch to Domestic Workspace (INR)",
      subtitle: activeWorkspace === "DOMESTIC" ? "Currently active" : "NSE, BSE, F&O, MCX, IPOs",
      icon: "la-rupee-sign",
      keywords: "inr nifty sensex ipo india",
      action: () => {
        setWorkspace("DOMESTIC");
        setOpen(false);
      },
    });

    // Navigation Routes
    NAV_ROUTES.forEach((r) => {
      list.push({
        id: `nav-${r.href}`,
        category: "Navigation",
        title: r.title,
        subtitle: r.subtitle,
        icon: r.icon,
        keywords: r.keywords,
        action: () => {
          router.push(r.href);
          setOpen(false);
        },
      });
    });

    // Accounts
    accounts.slice(0, 10).forEach((acc) => {
      list.push({
        id: `acc-${acc.id}`,
        category: "Accounts",
        title: acc.label,
        subtitle: `${acc.market_type === "DOMESTIC" ? "Domestic (INR)" : "Global (USD)"} · ${acc.broker || "Account"}`,
        icon: "la-university",
        keywords: `${acc.label} ${acc.broker || ""} ${acc.market_type || ""}`,
        action: () => {
          router.push(`/dashboard/accounts/${acc.id}`);
          setOpen(false);
        },
      });
    });

    // Recent Trades
    trades.slice(0, 12).forEach((t) => {
      list.push({
        id: `trade-${t.id}`,
        category: "Recent Trades",
        title: `${t.symbol} · ${t.direction}`,
        subtitle: `Replay trade · ${t.close_time ? new Date(t.close_time).toLocaleDateString() : ""}`,
        icon: "la-play-circle",
        keywords: `${t.symbol} ${t.direction} ${t.sweep_type || ""}`,
        action: () => {
          router.push(`/trade/${t.id}`);
          setOpen(false);
        },
      });
    });

    // Admin jump
    if (role === "admin") {
      list.push({
        id: "admin-dashboard",
        category: "Admin",
        title: "Admin Control Panel",
        subtitle: "/admin/dashboard",
        icon: "la-user-shield",
        keywords: "admin users billing audit",
        action: () => {
          router.push("/admin/dashboard");
          setOpen(false);
        },
      });
    }

    return list;
  }, [activeWorkspace, setWorkspace, router, accounts, trades, role]);

  const filtered = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    if (!q) return items.slice(0, 14);
    return items
      .filter((item) => {
        const hay = `${item.title} ${item.subtitle || ""} ${item.keywords || ""} ${item.category}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 16);
  }, [items, queryText]);

  useEffect(() => {
    setActiveIndex(0);
  }, [queryText]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0));
    } else if (e.key === "Enter" && filtered[activeIndex]) {
      e.preventDefault();
      filtered[activeIndex].action();
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center pt-[12vh] px-4 bg-black/60 backdrop-blur-sm animate-in fade-in"
      onClick={() => setOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette"
    >
      <div
        className="w-full max-w-xl rounded-2xl bg-surface border border-default shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        {/* Search Input */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-subtle bg-elevated/50">
          <i className="las la-search text-lg text-muted" />
          <input
            ref={inputRef}
            type="text"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Jump to page, account, symbol, or workspace..."
            className="w-full bg-transparent text-sm text-primary placeholder:text-muted outline-none"
          />
          <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono font-semibold text-muted bg-base border border-default rounded">
            ESC
          </kbd>
        </div>

        {/* Results */}
        <div className="max-h-[55vh] overflow-y-auto p-2 space-y-1">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-secondary">
              No matching pages, accounts, or trades found.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={item.action}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-blue-600/10 text-primary border border-blue-500/30"
                      : "text-secondary hover:bg-elevated/70 border border-transparent"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
                        isSelected
                          ? "bg-blue-600 text-white border-blue-500"
                          : "bg-base border-default text-muted"
                      }`}
                    >
                      <i className={`las ${item.icon} text-base`} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-primary truncate">{item.title}</p>
                      {item.subtitle && (
                        <p className="text-[11px] font-mono tabular-nums text-muted truncate">
                          {item.subtitle}
                        </p>
                      )}
                    </div>
                  </div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted shrink-0">
                    {item.category}
                  </span>
                </button>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div className="px-4 py-2.5 border-t border-subtle bg-elevated/40 flex items-center justify-between text-[11px] text-muted">
          <div className="flex items-center gap-3">
            <span>↑↓ Navigate</span>
            <span>↵ Open</span>
            <span>ESC Close</span>
          </div>
          <span className="font-mono tabular-nums">⌘K / Ctrl+K</span>
        </div>
      </div>
    </div>
  );
}
