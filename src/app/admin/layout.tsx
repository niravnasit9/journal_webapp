"use client";

import { useState, useEffect } from "react";
import { useAuth } from "@/lib/firebase/authContext";
import { auth } from "@/lib/firebase/config";
import Link from "next/link";
import ThemeToggle from "@/components/ThemeToggle";
import { useRouter, usePathname } from "next/navigation";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import CommandPalette from "@/components/admin/CommandPalette";

interface NavItem {
  name: string;
  href: string;
  icon: string;
  badge?: string;
  tag?: string;
}

interface NavSection {
  title: string;
  items: NavItem[];
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user, role, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isDrawerCollapsed, setIsDrawerCollapsed] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem("admin_drawer_collapsed") === "true") {
        setIsDrawerCollapsed(true);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    document.body.style.overflow = isMobileMenuOpen ? 'hidden' : '';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMobileMenuOpen(false);
    };
    if (isMobileMenuOpen) window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isMobileMenuOpen]);

  const toggleDrawerCollapsed = () => {
    setIsDrawerCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("admin_drawer_collapsed", String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  useEffect(() => {
    if (!loading && !user) {
      window.location.href = "/login";
    }
  }, [user, loading, router]);

  const handleLogout = async () => {
    await auth.signOut();
    document.cookie = "userRole=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
    window.location.href = "/login";
  };

  if (loading || !user) {
    return <div className="min-h-screen bg-base flex items-center justify-center transition-colors duration-300"><LoadingSpinner className="w-12 h-12" /></div>;
  }

  if (role !== "admin") {
    return (
      <div className="min-h-screen bg-base flex flex-col items-center justify-center text-primary p-6 text-center">
        <i className="las la-lock text-6xl text-danger mb-4"></i>
        <h1 className="text-3xl font-black mb-2 tracking-tight">Access Denied</h1>
        <p className="text-secondary mb-6 font-medium">You do not have permission to view the admin panel.</p>
        <Link href="/dashboard">
          <Button variant="primary">Return to Dashboard</Button>
        </Link>
      </div>
    );
  }

  const navSections: NavSection[] = [
    {
      title: "OVERVIEW",
      items: [
        { name: "Dashboard", href: "/admin/dashboard", icon: "las la-tachometer-alt" },
        { name: "Analytics", href: "/admin/analytics", icon: "las la-chart-bar" }
      ]
    },
    {
      title: "PLATFORM DATA",
      items: [
        { name: "Users", href: "/admin/users", icon: "las la-users" },
        { name: "Accounts", href: "/admin/accounts", icon: "las la-wallet" },
        { name: "Trades", href: "/admin/trades", icon: "las la-book-open" },
        { name: "Strategies", href: "/admin/strategies", icon: "las la-chess-knight" },
        { name: "Prop Firms", href: "/admin/prop-firms", icon: "las la-building" }
      ]
    },
    {
      title: "FINANCIALS",
      items: [
        { name: "Plans & Pricing", href: "/admin/plans", icon: "las la-layer-group", badge: "NEW", tag: "info" },
        { name: "Subscriptions", href: "/admin/subscriptions", icon: "las la-star" },
        { name: "Billing & Payments", href: "/admin/billing", icon: "las la-file-invoice-dollar" }
      ]
    },
    {
      title: "OPERATIONS",
      items: [
        { name: "Support", href: "/admin/support", icon: "las la-life-ring" },
        { name: "Notifications", href: "/admin/notifications", icon: "las la-bell" },
        { name: "Audit Logs", href: "/admin/audit-logs", icon: "las la-history" },
        { name: "System Health", href: "/admin/system-health", icon: "las la-heartbeat" },
        { name: "Global Settings", href: "/admin/settings", icon: "las la-cog" },
      ]
    }
  ];

  return (
    <div className="min-h-screen w-full bg-base flex font-sans overflow-x-hidden">
      {/* Mobile Menu Overlay */}
      {isMobileMenuOpen && (
        <div 
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40 md:hidden animate-in fade-in"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar (Desktop Collapsible & Mobile Slide-Over Drawer) */}
      <aside 
        className={`fixed md:sticky top-0 left-0 z-50 h-[100dvh] bg-surface border-r border-default transition-all duration-300 ease-in-out flex flex-col shadow-2xl md:shadow-none ${
          isDrawerCollapsed ? "w-[268px] md:w-[76px]" : "w-[268px]"
        } ${
          isMobileMenuOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"
        }`}
      >
        <div className="flex-1 overflow-y-auto no-scrollbar pb-6 flex flex-col">
          
          <div className={`pt-6 pb-4 flex items-center justify-between ${isDrawerCollapsed ? "px-4 md:justify-center" : "px-5"}`}>
            {(!isDrawerCollapsed || isMobileMenuOpen) && (
              <Link href="/admin/dashboard" className="flex items-center gap-3 min-w-0" onClick={() => setIsMobileMenuOpen(false)}>
                <div className="w-9 h-9 rounded-xl bg-info-bg border border-info/20 flex items-center justify-center shrink-0">
                  <i className="las la-user-shield text-lg text-info"></i>
                </div>
                <div className="flex flex-col leading-tight min-w-0">
                  <h1 className="text-base font-extrabold text-primary tracking-tight truncate">
                    PROFITPULSE
                  </h1>
                  <p className="text-[10px] text-muted font-bold uppercase tracking-widest mt-0.5">Admin Panel</p>
                </div>
              </Link>
            )}
            
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={toggleDrawerCollapsed}
                title={isDrawerCollapsed ? "Expand drawer" : "Collapse drawer"}
                aria-label={isDrawerCollapsed ? "Expand drawer" : "Collapse drawer"}
                className="hidden md:flex w-8 h-8 items-center justify-center rounded-lg bg-base border border-default text-secondary hover:text-primary hover:border-strong transition-colors cursor-pointer"
              >
                <i className={`las ${isDrawerCollapsed ? "la-angle-double-right" : "la-angle-double-left"} text-sm`} />
              </button>
              <button 
                type="button"
                className="md:hidden w-8 h-8 flex items-center justify-center rounded-lg bg-elevated text-secondary hover:text-primary border border-default cursor-pointer"
                onClick={() => setIsMobileMenuOpen(false)}
                aria-label="Close drawer"
              >
                <i className="las la-times text-lg"></i>
              </button>
            </div>
          </div>

          <div className={`pb-4 ${isDrawerCollapsed ? "px-3 md:px-2.5" : "px-5"}`}>
            <button
              type="button"
              onClick={() => {
                setIsMobileMenuOpen(false);
                window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, metaKey: true }));
              }}
              title="Quick jump (Ctrl+K)"
              className={`w-full flex items-center rounded-xl bg-base border border-default hover:border-strong text-xs text-secondary hover:text-primary transition-colors cursor-pointer ${
                isDrawerCollapsed ? "md:justify-center md:px-0 px-3 py-2 justify-between" : "justify-between px-3 py-2"
              }`}
            >
              <span className="flex items-center gap-2">
                <i className="las la-search text-sm text-muted" />
                <span className={isDrawerCollapsed ? "md:hidden" : ""}>Quick jump...</span>
              </span>
              <kbd className={`text-[10px] font-mono px-1.5 py-0.5 rounded bg-surface border border-default text-muted ${isDrawerCollapsed ? "md:hidden" : ""}`}>
                ⌘K
              </kbd>
            </button>
          </div>

          <nav className="flex-1 space-y-5 px-2.5 mt-1">
            {navSections.map((section, idx) => (
              <div key={idx}>
                {(!isDrawerCollapsed || isMobileMenuOpen) ? (
                  <h3 className="text-[10px] text-muted font-bold uppercase tracking-widest mb-2 px-3">
                    {section.title}
                  </h3>
                ) : (
                  <div className="mx-3 border-t border-subtle mb-2" />
                )}
                <div className="space-y-1">
                  {section.items.map((item) => {
                    const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
                    return (
                      <Link
                        key={item.name}
                        href={item.href}
                        title={item.name}
                        onClick={() => setIsMobileMenuOpen(false)}
                        className={`group flex items-center rounded-xl transition-all duration-200 text-sm border ${
                          isDrawerCollapsed
                            ? "md:w-11 md:h-11 md:mx-auto md:justify-center md:px-0 px-3 py-2.5 justify-between"
                            : "justify-between px-3 py-2.5"
                        } ${
                          isActive 
                            ? "bg-blue-600/10 text-blue-600 dark:text-blue-400 font-semibold border-blue-500/25 shadow-sm" 
                            : "border-transparent text-secondary font-medium hover:bg-elevated hover:text-primary"
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <i className={`${item.icon} text-lg shrink-0 ${isActive ? "text-blue-600 dark:text-blue-400" : "text-muted group-hover:text-primary transition-colors"}`}></i>
                          <span className={`truncate ${isDrawerCollapsed ? "md:hidden" : ""}`}>{item.name}</span>
                        </div>
                        {item.tag && (
                          <Badge variant="info" size="sm" className={isDrawerCollapsed ? "md:hidden" : ""}>{item.tag}</Badge>
                        )}
                      </Link>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>
        </div>
        <div className={`mt-auto shrink-0 border-t border-subtle bg-elevated/30 p-3.5 ${isDrawerCollapsed ? "md:px-2.5" : ""}`}>
          <div className={`flex items-center gap-3 mb-3 ${isDrawerCollapsed ? "md:justify-center" : ""}`}>
            <div className="w-9 h-9 rounded-full bg-elevated border border-default flex items-center justify-center shrink-0">
              <span className="text-sm font-black text-info">
                {user?.email?.charAt(0).toUpperCase() || 'A'}
              </span>
            </div>
            <div className={`overflow-hidden flex-1 ${isDrawerCollapsed ? "md:hidden" : ""}`}>
              <p className="text-xs font-bold text-primary truncate">{user?.email}</p>
              <p className="text-[10px] text-secondary font-bold uppercase tracking-widest mt-0.5">{role}</p>
            </div>
          </div>
          <div className="space-y-2 pt-3 border-t border-subtle">
            <Link
              href="/dashboard"
              title="Switch to User App"
              className={`w-full flex items-center gap-2 rounded-lg bg-base border border-default hover:border-strong text-xs font-semibold text-primary py-2 transition-colors ${
                isDrawerCollapsed ? "md:justify-center px-2" : "px-3"
              }`}
            >
              <i className="las la-exchange-alt text-sm text-blue-600 dark:text-blue-400" />
              <span className={isDrawerCollapsed ? "md:hidden" : ""}>User Dashboard</span>
            </Link>
            {(!isDrawerCollapsed || isMobileMenuOpen) && <ThemeToggle />}
            <button
              type="button"
              title="Sign Out"
              onClick={handleLogout}
              className={`w-full flex items-center gap-2 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 dark:bg-rose-500/10 dark:hover:bg-rose-500/20 dark:border-rose-500/25 dark:text-rose-400 text-xs font-semibold py-2 transition-colors cursor-pointer ${
                isDrawerCollapsed ? "md:justify-center px-2" : "px-3"
              }`}
            >
              <i className="las la-sign-out-alt text-base text-rose-700 dark:text-rose-400" />
              <span className={isDrawerCollapsed ? "md:hidden" : ""}>Sign Out</span>
            </button>
          </div>
        </div>
      </aside>

      <main className="flex-1 flex flex-col min-w-0 min-h-screen relative">
        {/* Desktop Custom Scrollbar Style override */}
        <style dangerouslySetInnerHTML={{__html: `
          .no-scrollbar::-webkit-scrollbar { display: none; }
          .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
        `}} />

        <div className="md:hidden sticky top-0 z-30 bg-surface/80 backdrop-blur-md border-b border-subtle px-4 py-3 flex items-center justify-between">
          <Link href="/admin/dashboard" className="flex items-center gap-2">
             <div className="w-8 h-8 rounded-lg bg-info flex items-center justify-center text-inverse">
                <i className="las la-user-shield text-sm"></i>
              </div>
              <h1 className="text-lg font-bold text-primary tracking-tighter leading-none">
                ADMIN<span className="text-info">PANEL</span>
              </h1>
          </Link>
          <div className="flex items-center gap-2">
            <ThemeToggle variant="icon" />
            <button
              type="button"
              onClick={handleLogout}
              title="Sign Out"
              aria-label="Sign Out"
              className="w-10 h-10 flex items-center justify-center rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 dark:bg-rose-500/10 dark:border-rose-500/20 dark:text-rose-400 dark:hover:bg-rose-500/20 transition-colors cursor-pointer"
            >
              <i className="las la-sign-out-alt text-lg text-rose-700 dark:text-rose-400"></i>
            </button>
            <button 
              className="w-10 h-10 flex items-center justify-center rounded-xl bg-elevated text-secondary hover:text-primary border border-default"
              onClick={() => setIsMobileMenuOpen(true)}
            >
              <i className="las la-bars text-xl"></i>
            </button>
          </div>
        </div>

        {/* Dynamic Page Content */}
        <div className="flex-1 p-4 md:p-8 xl:p-10 w-full animate-fade-in-up">
          {children}
        </div>
      </main>
      
      <CommandPalette />
    </div>
  );
}
