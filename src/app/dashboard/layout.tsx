"use client";

import { useState, useEffect } from "react";
import { useAuth } from "@/lib/firebase/authContext";
import { auth, db } from "@/lib/firebase/config";
import { updateProfile } from "firebase/auth";
import { doc, setDoc, getDoc, collection, query, where, getDocs } from "firebase/firestore";
import { GlobalSettings } from "@/lib/firebase/schema";
import Link from "next/link";
import ThemeToggle from "@/components/ThemeToggle";
import Logo from "@/components/ui/Logo";
import { useRouter, usePathname } from "next/navigation";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import toast from "react-hot-toast";
import { useTierTheme } from "@/hooks/useTierTheme";
import { useDemo } from "@/lib/demoContext";
import UpgradeCelebration from "@/components/ui/UpgradeCelebration";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { PlanRenewalBanner } from "@/components/subscription/PlanRenewalBanner";
import { useSubscriptionExpiry } from "@/hooks/useSubscriptionExpiry";
import { useUiStore } from "@/store/useUiStore";
import DashboardCommandPalette from "@/components/shared/DashboardCommandPalette";
import InAppNotificationListener from "@/components/shared/InAppNotificationListener";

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

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { user, role, tier, loading, userDoc } = useAuth();
  const { isDemoMode, toggleDemoMode } = useDemo();
  const { activeWorkspace, setWorkspace } = useUiStore();
  const router = useRouter();
  const pathname = usePathname();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isDrawerCollapsed, setIsDrawerCollapsed] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem("dashboard_drawer_collapsed") === "true") {
        setIsDrawerCollapsed(true);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    document.body.style.overflow = isMobileMenuOpen ? "hidden" : "";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsMobileMenuOpen(false);
    };
    if (isMobileMenuOpen) window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isMobileMenuOpen]);

  const toggleDrawerCollapsed = () => {
    setIsDrawerCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("dashboard_drawer_collapsed", String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };
  const [isEditingName, setIsEditingName] = useState(false);
  const [newDisplayName, setNewDisplayName] = useState("");
  const [globalSettings, setGlobalSettings] = useState<GlobalSettings | null>(null);
  const [unreadNotifs, setUnreadNotifs] = useState(0);

  useEffect(() => {
    const onUnread = (e: Event) => {
      const count = Number((e as CustomEvent).detail) || 0;
      setUnreadNotifs(count);
    };
    window.addEventListener("pp-unread-count", onUnread);
    return () => window.removeEventListener("pp-unread-count", onUnread);
  }, []);
  
  const { isExpired } = useSubscriptionExpiry(userDoc);

  useEffect(() => {
    const fetchGlobalSettings = async () => {
      try {
        const docRef = doc(db, "settings", "global");
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          setGlobalSettings(docSnap.data() as GlobalSettings);
        }
      } catch (e) {
        console.error("Failed to load global settings", e);
      }
    };
    fetchGlobalSettings();
  }, []);

  // Default workspace is always GLOBAL on initial load; users can toggle to DOMESTIC manually
  useEffect(() => {
    if (activeWorkspace !== "GLOBAL") {
      setWorkspace("GLOBAL");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (isMobileMenuOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => { document.body.style.overflow = ''; };
  }, [isMobileMenuOpen]);

  useEffect(() => {
    if (!loading) {
      if (!user) {
        window.location.href = "/login";
      } else if (!user.emailVerified && role !== "admin") {
        window.location.href = "/verify-email";
      }
    }
  }, [user, loading, router, role]);

  const theme = useTierTheme();

  const handleLogout = async () => {
    await auth.signOut();
    document.cookie = "userRole=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
    window.location.href = "/login";
  };

  const handleProfileImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;

    if (file.size > 30 * 1024 * 1024) {
      toast.error("Image must be less than 30MB");
      return;
    }

    try {
      setUploadingImage(true);
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onloadend = async () => {
        try {
          const base64data = reader.result;
          const idToken = user ? await user.getIdToken() : "";
          const response = await fetch('/api/upload', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
            },
            body: JSON.stringify({ image: base64data })
          });
          const data = await response.json();
          
          if (response.ok && data.url) {
            await updateProfile(user, { photoURL: data.url });
            await setDoc(doc(db, "users", user.uid), { photo_url: data.url }, { merge: true });
            window.location.reload(); 
          }
        } catch (error) {
          console.error(error);
        } finally {
          setUploadingImage(false);
        }
      };
    } catch (error) {
      console.error(error);
      setUploadingImage(false);
    }
  };

  const handleSaveName = async () => {
    if (!user || !newDisplayName.trim()) {
      setIsEditingName(false);
      return;
    }
    try {
      await updateProfile(user, { displayName: newDisplayName.trim() });
      await setDoc(doc(db, "users", user.uid), { name: newDisplayName.trim() }, { merge: true });
      setIsEditingName(false);
      toast.success("Profile name updated!");
      window.location.reload();
    } catch (error: any) {
      toast.error(error.message || "Failed to update name");
    }
  };

  if (loading || !user || (!user.emailVerified && role !== "admin")) {
    return <div className="min-h-screen bg-base flex items-center justify-center transition-colors duration-300"><LoadingSpinner className="w-12 h-12" /></div>;
  }

  const navSections: NavSection[] = [
    {
      title: "WORKSPACE",
      items: [
        { name: "Dashboard", href: "/dashboard", icon: "las la-border-all" },
        { name: "Accounts", href: "/dashboard/accounts", icon: "las la-wallet" }
      ]
    },
    {
      title: "TRADING",
      items: [
        { name: "All Trades", href: "/dashboard/trades", icon: "las la-book-open" },
        { name: "Strategies", href: "/dashboard/strategies", icon: "las la-chess-knight" },
        { name: "Economic Calendar", href: "/dashboard/calendar", icon: "las la-calendar" },
      ]
    },
    {
      title: "ANALYTICS",
      items: [
        { name: "Analytics", href: "/dashboard/analytics", icon: "las la-chart-pie" },
        { name: "Ask AI", href: "/dashboard/ask-ai", icon: "las la-robot" },
        { name: "Insights", href: "/dashboard/insights", icon: "las la-lightbulb" },
        { name: "Reports", href: "/dashboard/reports", icon: "las la-file-alt" },
      ]
    },
    {
      title: "RESOURCES",
      items: [
        ...(activeWorkspace === "GLOBAL" ? [
          { name: "Prop Firms", href: "/dashboard/prop-firms", icon: "las la-building" }
        ] : []),
        ...(activeWorkspace === "DOMESTIC" ? [
          { name: "IPOs", href: "/dashboard/ipos", icon: "las la-rocket" }
        ] : []),
        { name: "Goals", href: "/dashboard/goals", icon: "las la-bullseye" },
        { name: "Support", href: "/dashboard/support", icon: "las la-question-circle" },
      ]
    },
    {
      title: "SYSTEM",
      items: [
        { name: "Notifications", href: "/dashboard/notifications", icon: "las la-bell" },
        { name: "Transactions", href: "/dashboard/transactions", icon: "las la-receipt" },
        { name: "Settings", href: "/dashboard/settings", icon: "las la-cog" },
      ]
    }
  ];

  if (role === "admin") {
    navSections[navSections.length - 1].items.push({
      name: "Return to Admin",
      href: "/admin/dashboard",
      icon: "las la-user-shield",
      tag: "ADMIN"
    });
  }

  return (
    <div className="min-h-screen bg-base flex font-sans transition-colors duration-300">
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
          isDrawerCollapsed ? "w-[272px] md:w-[76px]" : "w-[272px]"
        } ${
          isMobileMenuOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"
        }`}
      >
        <div className="flex-1 overflow-y-auto no-scrollbar pb-6 flex flex-col">
          
          <div className={`pt-6 pb-4 flex items-center justify-between ${isDrawerCollapsed ? "px-4 md:justify-center" : "px-5"}`}>
            {(!isDrawerCollapsed || isMobileMenuOpen) && (
              <Link href="/dashboard" className="flex flex-col gap-1 min-w-0" onClick={() => setIsMobileMenuOpen(false)}>
                <Logo />
                <UpgradeCelebration tier={tier}>
                  <span className={`${theme.textHighlight} text-[10px] uppercase tracking-wider transition-colors duration-300`}>{tier ? tier.toUpperCase() : "FREE"} PLAN</span>
                </UpgradeCelebration>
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
                className="md:hidden w-8 h-8 flex items-center justify-center rounded-lg bg-base border border-default text-secondary hover:text-primary cursor-pointer"
                onClick={() => setIsMobileMenuOpen(false)}
                aria-label="Close drawer"
              >
                <i className="las la-times text-lg"></i>
              </button>
            </div>
          </div>

          <div className={`pb-5 space-y-2.5 ${isDrawerCollapsed ? "px-3 md:px-2.5" : "px-5"}`}>
            <button
              type="button"
              onClick={() => {
                setIsMobileMenuOpen(false);
                window.dispatchEvent(new Event("open-command-palette"));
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

            <div 
              onClick={() => setWorkspace(activeWorkspace === 'GLOBAL' ? 'DOMESTIC' : 'GLOBAL')}
              title={`Workspace: ${activeWorkspace === 'GLOBAL' ? 'Global (USD)' : 'Domestic (INR)'} — click to switch`}
              className={`w-full flex items-center justify-between p-1 bg-base border border-default rounded-xl cursor-pointer hover:border-strong transition-all ${
                isDrawerCollapsed ? "md:flex-col md:gap-1" : ""
              }`}
            >
              <div className={`flex-1 w-full text-center py-1.5 rounded-lg text-xs font-bold transition-all ${activeWorkspace === 'GLOBAL' ? 'bg-blue-600 text-white shadow-sm' : 'text-muted hover:text-primary'}`}>
                <i className="las la-globe-americas" />
                <span className={isDrawerCollapsed ? "md:hidden ml-1" : "ml-1"}>Global</span>
              </div>
              <div className={`flex-1 w-full text-center py-1.5 rounded-lg text-xs font-bold transition-all ${activeWorkspace === 'DOMESTIC' ? 'bg-emerald-600 text-white shadow-sm' : 'text-muted hover:text-primary'}`}>
                <i className="las la-rupee-sign" />
                <span className={isDrawerCollapsed ? "md:hidden ml-1" : "ml-1"}>Domestic</span>
              </div>
            </div>
          </div>

          <nav className="px-2.5 space-y-5 flex-1">
            {navSections.map((section, idx) => (
              <div key={idx}>
                {(!isDrawerCollapsed || isMobileMenuOpen) ? (
                  <h4 className="px-3 text-[10px] font-bold text-muted uppercase tracking-widest mb-2">
                    {section.title}
                  </h4>
                ) : (
                  <div className="mx-3 border-t border-subtle mb-2" />
                )}
                <div className="space-y-1">
                  {section.items.map((item) => {
                    const isActive = item.href === '/dashboard' 
                      ? pathname === '/dashboard' 
                      : (pathname === item.href || pathname.startsWith(`${item.href}/`));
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
                            : "border-transparent text-secondary hover:bg-elevated hover:text-primary font-medium"
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <i className={`${item.icon} text-lg shrink-0 ${isActive ? "text-blue-600 dark:text-blue-400" : "text-muted group-hover:text-primary transition-colors"}`}></i>
                          <span className={`truncate ${isDrawerCollapsed ? "md:hidden" : ""}`}>{item.name}</span>
                        </div>
                        
                        {item.tag && (
                          <Badge variant="info" size="sm" className={isDrawerCollapsed ? "md:hidden" : ""}>{item.tag}</Badge>
                        )}
                        {item.href === "/dashboard/notifications" && unreadNotifs > 0 && (
                          <span className={`min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-mono font-bold flex items-center justify-center ${isDrawerCollapsed ? "md:hidden" : ""}`}>
                            {unreadNotifs > 9 ? "9+" : unreadNotifs}
                          </span>
                        )}
                      </Link>
                    )
                  })}
                </div>
              </div>
            ))}
          </nav>
        </div>

        <div className={`mt-auto border-t border-subtle bg-elevated/30 p-3.5 ${isDrawerCollapsed ? "md:px-2.5" : ""}`}>
          <div className={`flex items-center gap-3 mb-3 ${isDrawerCollapsed ? "md:justify-center" : ""}`}>
            <label className="relative w-10 h-10 rounded-full bg-elevated flex items-center justify-center text-primary font-bold text-sm shrink-0 cursor-pointer overflow-hidden group border border-default">
              {uploadingImage ? (
                <LoadingSpinner className="w-4 h-4 border-[2px]" />
              ) : user.photoURL ? (
                <>
                  <img src={user.photoURL} alt="Profile" className="w-full h-full object-cover" />
                  <div className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                    <i className="las la-camera text-primary"></i>
                  </div>
                </>
              ) : (
                <>
                  <i className="las la-user"></i>
                  <div className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                    <i className="las la-camera text-primary"></i>
                  </div>
                </>
              )}
              <input type="file" accept="image/*" className="hidden" onChange={handleProfileImageUpload} disabled={uploadingImage} />
            </label>
            <div className={`overflow-hidden flex-1 ${isDrawerCollapsed ? "md:hidden" : ""}`}>
              {isEditingName ? (
                <div className="flex items-center gap-2">
                  <Input 
                    value={newDisplayName}
                    onChange={(e) => setNewDisplayName(e.target.value)}
                    autoFocus
                    onKeyDown={(e) => e.key === 'Enter' && handleSaveName()}
                    className="px-2 py-1 text-xs"
                  />
                  <button onClick={handleSaveName} className="text-success">
                    <i className="las la-check-circle text-lg"></i>
                  </button>
                  <button onClick={() => setIsEditingName(false)} className="text-muted hover:text-danger">
                    <i className="las la-times-circle text-lg"></i>
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between group/name cursor-pointer" onClick={() => { setNewDisplayName(user.displayName || user.email || ""); setIsEditingName(true); }}>
                  <p className="text-sm font-bold text-primary truncate" title={user.displayName || user.email || ""}>
                    {user.displayName || user.email}
                  </p>
                  <i className="las la-pen text-muted opacity-0 group-hover/name:opacity-100 transition-opacity"></i>
                </div>
              )}
              <div className={`text-xs font-bold truncate uppercase tracking-widest ${theme.textHighlight}`}>
                {tier ? tier : "FREE"} PLAN
              </div>
            </div>
          </div>
          <div className="pt-3 border-t border-subtle space-y-2">
            {role === "admin" && (
              <Button 
                variant={isDemoMode ? "primary" : "secondary"}
                size="sm"
                title="Toggle Demo Mode"
                onClick={toggleDemoMode}
                className={`w-full relative overflow-hidden group ${isDrawerCollapsed ? "md:justify-center md:px-0" : "justify-start"}`}
                leftIcon={<i className={`las text-base ${isDemoMode ? 'la-toggle-on text-white' : 'la-toggle-off'}`}></i>}
              >
                <span className={isDrawerCollapsed ? "md:hidden" : ""}>
                  {isDemoMode ? (
                    <span className="font-bold">Demo Mode Active</span>
                  ) : (
                    <span>Enable Demo Mode</span>
                  )}
                </span>
              </Button>
            )}
            {(!isDrawerCollapsed || isMobileMenuOpen) && <ThemeToggle />}
            <button
              type="button"
              title="Install App on Device"
              onClick={() => {
                setIsMobileMenuOpen(false);
                window.dispatchEvent(new Event("open-pwa-install"));
              }}
              className={`w-full flex items-center gap-2 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 dark:bg-blue-600/10 dark:hover:bg-blue-600/20 dark:border-blue-500/25 dark:text-blue-400 text-xs font-semibold py-2 transition-colors cursor-pointer ${
                isDrawerCollapsed ? "md:justify-center px-2" : "px-3"
              }`}
            >
              <i className="las la-mobile-alt text-base text-blue-700 dark:text-blue-400" />
              <span className={isDrawerCollapsed ? "md:hidden" : ""}>Install App</span>
            </button>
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

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden relative bg-base">
        {globalSettings?.global_announcement && (
          <div className="bg-blue-600/20 border-b border-blue-500/50 w-full px-4 py-2 flex items-center justify-center text-center backdrop-blur-md z-50">
            <p className="text-blue-400 text-sm font-semibold flex items-center gap-2">
              <i className="las la-bullhorn text-lg"></i>
              {globalSettings.global_announcement}
            </p>
          </div>
        )}
        {/* Desktop Custom Scrollbar Style override */}
        <style dangerouslySetInnerHTML={{__html: `
          .no-scrollbar::-webkit-scrollbar { display: none; }
          .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
        `}} />

        <div className="md:hidden h-14 border-b border-subtle bg-surface/95 backdrop-blur-md flex items-center justify-between px-3 sm:px-4 sticky top-0 z-30 shadow-xs gap-2">
          <Link href="/dashboard" onClick={() => setIsMobileMenuOpen(false)} className="shrink-0">
            <Logo />
          </Link>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event("open-pwa-install"))}
              title="Install App"
              aria-label="Install App"
              className="w-9 h-9 flex items-center justify-center rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 dark:bg-blue-600/10 dark:border-blue-500/25 dark:text-blue-400 dark:hover:bg-blue-600/20 transition-colors cursor-pointer"
            >
              <i className="las la-download text-base text-blue-700 dark:text-blue-400" />
            </button>
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event("open-command-palette"))}
              title="Quick Search (Ctrl+K)"
              aria-label="Quick Search"
              className="w-9 h-9 flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 dark:bg-elevated dark:border-default dark:text-secondary dark:hover:text-primary transition-colors cursor-pointer"
            >
              <i className="las la-search text-base text-slate-700 dark:text-secondary" />
            </button>
            <ThemeToggle variant="icon" />
            <button
              type="button"
              onClick={handleLogout}
              title="Sign Out"
              aria-label="Sign Out"
              className="w-9 h-9 flex items-center justify-center rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 dark:bg-rose-500/10 dark:border-rose-500/20 dark:text-rose-400 dark:hover:bg-rose-500/20 transition-colors cursor-pointer"
            >
              <i className="las la-sign-out-alt text-base text-rose-700 dark:text-rose-400"></i>
            </button>
          </div>
        </div>

        {/* Upgrade Banner - Only show if free */}
        {(tier === 'free' || !tier) && (
          <div className={`m-4 rounded-xl p-3 border border-default flex items-center justify-between bg-elevated shadow-sm`}>
            <div>
              <h5 className="text-xs font-bold text-primary uppercase tracking-widest mb-0.5">Upgrade Plan</h5>
              <p className="text-[10px] text-secondary font-medium">Unlock more features</p>
            </div>
            <Link href="/pricing" className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors shadow-sm bg-primary text-inverse`}>
              <i className="las la-arrow-right"></i>
            </Link>
          </div>
        )}

        {/* Page Content */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden min-w-0 p-3.5 sm:p-4 md:p-8 xl:p-10 pb-24 md:pb-8 animate-fade-in-up flex flex-col">
          <PlanRenewalBanner />
          {isExpired ? (
            <div className="premium-card text-center py-20 my-auto shadow-2xl">
              <i className="las la-lock text-6xl text-amber-500 mb-4 animate-bounce"></i>
              <h2 className="heading-page mb-2">Your Plan Has Expired</h2>
              <p className="text-secondary mb-8 max-w-md mx-auto">Renew your plan to unlock your data and maintain full access to our premium analytics command center.</p>
              <Link href="/pricing" className="btn-primary inline-flex">
                Renew Plan
              </Link>
            </div>
          ) : (
            children
          )}
        </div>

        {/* Mobile-Only Bottom Navigation Bar */}
        <nav
          aria-label="Mobile navigation"
          className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-surface/95 backdrop-blur-md border-t border-default shadow-[0_-6px_24px_rgba(0,0,0,0.08)] dark:shadow-[0_-6px_24px_rgba(0,0,0,0.35)] pb-[env(safe-area-inset-bottom)]"
        >
          <div className="grid grid-cols-5 h-16 px-1">
            {[
              { name: "Home", href: "/dashboard", icon: "la-border-all", exact: true },
              { name: "Trades", href: "/dashboard/trades", icon: "la-book-open", exact: false },
              { name: "Accounts", href: "/dashboard/accounts", icon: "la-wallet", exact: false },
              activeWorkspace === "DOMESTIC"
                ? { name: "IPOs", href: "/dashboard/ipos", icon: "la-rocket", exact: false }
                : { name: "Analytics", href: "/dashboard/analytics", icon: "la-chart-pie", exact: false },
            ].map((item) => {
              const active = item.exact
                ? pathname === item.href
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setIsMobileMenuOpen(false)}
                  className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl mx-0.5 my-1 transition-colors ${
                    active
                      ? "text-blue-600 dark:text-blue-400 bg-blue-500/10"
                      : "text-secondary hover:text-primary active:bg-elevated"
                  }`}
                >
                  {active && (
                    <span className="absolute top-0 left-1/2 -translate-x-1/2 w-6 h-0.5 rounded-full bg-blue-600 dark:bg-blue-400" />
                  )}
                  <i className={`las ${item.icon} text-[20px] leading-none`} />
                  <span className="text-[10px] font-bold tracking-tight truncate max-w-full px-1">
                    {item.name}
                  </span>
                </Link>
              );
            })}
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(true)}
              className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl mx-0.5 my-1 transition-colors cursor-pointer ${
                isMobileMenuOpen
                  ? "text-blue-600 dark:text-blue-400 bg-blue-500/10"
                  : "text-secondary hover:text-primary active:bg-elevated"
              }`}
              aria-label="Open full menu"
            >
              <i className="las la-bars text-[20px] leading-none" />
              <span className="text-[10px] font-bold tracking-tight">More</span>
            </button>
          </div>
        </nav>
      </main>
      <DashboardCommandPalette />
      <InAppNotificationListener />
    </div>
  );
}
