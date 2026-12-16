"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/firebase/authContext";
import { useDemo } from "@/lib/demoContext";
import { db } from "@/lib/firebase/config";
import { collection, doc, getDocs, query, updateDoc, where } from "firebase/firestore";
import { AccountDoc, TradeDoc } from "@/lib/firebase/schema";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import toast from "react-hot-toast";

type NotificationCategory = "Risk" | "Account" | "System" | "Prop Firm" | "Goals";

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  category: NotificationCategory;
  severity: "info" | "warning" | "danger" | "success";
  read: boolean;
  createdAt: string;
  href?: string;
  ctaLabel?: string;
  source: "firestore" | "broadcast" | "live";
}

const TABS = ["All", "Unread", "Risk", "Account", "System", "Prop Firm", "Goals"] as const;

function normalizeCategory(raw?: string): NotificationCategory {
  const s = (raw || "").toLowerCase();
  if (s.includes("risk") || s.includes("drawdown")) return "Risk";
  if (s.includes("prop")) return "Prop Firm";
  if (s.includes("goal")) return "Goals";
  if (s.includes("account") || s.includes("sync")) return "Account";
  return "System";
}

export default function NotificationsPage() {
  const { user, role, loading: authLoading } = useAuth();
  const { isDemoMode } = useDemo();

  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<(typeof TABS)[number]>("All");
  const [markingAll, setMarkingAll] = useState(false);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setLoading(false);
      return;
    }
    fetchNotifications();
  }, [user, role, isDemoMode, authLoading]);

  const fetchNotifications = async () => {
    if (!user) return;
    try {
      setLoading(true);
      const collected = new Map<string, NotificationItem>();

      // 1. User-scoped notifications from Firestore
      const [nUidSnap, nUserSnap, broadcastSnap] = await Promise.all([
        getDocs(query(collection(db, "notifications"), where("uid", "==", user.uid))).catch(() => null),
        getDocs(query(collection(db, "notifications"), where("user_id", "==", user.uid))).catch(() => null),
        getDocs(collection(db, "broadcasts")).catch(() => null),
      ]);

      const addFirestoreNotif = (id: string, d: any) => {
        collected.set(id, {
          id,
          title: d.title || "Account Alert",
          message: d.message || d.body || "",
          category: normalizeCategory(d.category || d.type),
          severity: d.severity || (d.type === "warning" ? "warning" : d.type === "danger" ? "danger" : "info"),
          read: Boolean(d.read || d.is_read),
          createdAt: d.created_at?.toDate?.()?.toISOString?.() || d.created_at || new Date().toISOString(),
          href: d.href || d.link,
          ctaLabel: d.cta_label,
          source: "firestore",
        });
      };

      nUidSnap?.docs.forEach((d) => addFirestoreNotif(d.id, d.data()));
      nUserSnap?.docs.forEach((d) => addFirestoreNotif(d.id, d.data()));

      // 2. Platform broadcasts
      broadcastSnap?.docs.forEach((d) => {
        const data = d.data();
        if (data.is_active === false) return;
        collected.set(`bc_${d.id}`, {
          id: `bc_${d.id}`,
          title: data.title || "Platform Announcement",
          message: data.message || data.content || "",
          category: "System",
          severity: "info",
          read: false,
          createdAt: data.created_at?.toDate?.()?.toISOString?.() || data.created_at || new Date().toISOString(),
          source: "broadcast",
        });
      });

      // 3. Live actionable alerts from accounts & trades (unreviewed trades / drawdown warnings)
      try {
        const accSnap = await getDocs(query(collection(db, "accounts"), where("owner_uid", "==", user.uid)));
        const accounts = accSnap.docs.map((d) => ({ id: d.id, ...d.data() } as AccountDoc));

        let untaggedCount = 0;
        for (const acc of accounts) {
          const init = Number(acc.initial_balance || 0);
          const cur = Number(acc.current_balance || 0);
          if (init > 0 && cur < init) {
            const ddPct = ((init - cur) / init) * 100;
            if (ddPct >= 4) {
              collected.set(`live_dd_${acc.id}`, {
                id: `live_dd_${acc.id}`,
                title: `Drawdown Watch: ${acc.label}`,
                message: `Current balance is -${ddPct.toFixed(2)}% below initial capital. Review position sizing in Risk Centre.`,
                category: acc.prop_firm ? "Prop Firm" : "Risk",
                severity: ddPct >= 8 ? "danger" : "warning",
                read: false,
                createdAt: new Date().toISOString(),
                href: "/dashboard/risk",
                ctaLabel: "Open Risk Centre",
                source: "live",
              });
            }
          }

          const tSnap = await getDocs(query(collection(db, "trades"), where("account_id", "==", acc.id)));
          tSnap.docs.forEach((td) => {
            const t = td.data() as TradeDoc;
            if (!t.strategy_id && !t.sweep_type) untaggedCount++;
          });
        }

        if (untaggedCount > 0) {
          collected.set("live_untagged", {
            id: "live_untagged",
            title: `${untaggedCount} Trade${untaggedCount === 1 ? "" : "s"} Awaiting Strategy Tagging`,
            message: "Tagging your setups and sweep types unlocks accurate Strategy Edge & Behavioral Insights.",
            category: "Account",
            severity: "info",
            read: false,
            createdAt: new Date().toISOString(),
            href: "/dashboard/trades",
            ctaLabel: "Review Trades",
            source: "live",
          });
        }
      } catch {
        // non-fatal
      }

      const sorted = Array.from(collected.values()).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      setItems(sorted);
    } catch (err) {
      console.error("Failed to fetch notifications:", err);
    } finally {
      setLoading(false);
    }
  };

  const handleMarkRead = async (item: NotificationItem) => {
    setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, read: true } : x)));
    if (item.source === "firestore") {
      try {
        await updateDoc(doc(db, "notifications", item.id), { read: true, is_read: true });
      } catch {
        // ignore
      }
    }
  };

  const handleMarkAllRead = async () => {
    const unreadFirestore = items.filter((i) => !i.read && i.source === "firestore");
    setMarkingAll(true);
    setItems((prev) => prev.map((i) => ({ ...i, read: true })));
    try {
      await Promise.all(
        unreadFirestore.map((i) =>
          updateDoc(doc(db, "notifications", i.id), { read: true, is_read: true }).catch(() => null)
        )
      );
      toast.success("All notifications marked as read");
    } finally {
      setMarkingAll(false);
    }
  };

  const unreadCount = useMemo(() => items.filter((i) => !i.read).length, [items]);

  const filteredItems = useMemo(() => {
    if (activeTab === "All") return items;
    if (activeTab === "Unread") return items.filter((i) => !i.read);
    return items.filter((i) => i.category === activeTab);
  }, [items, activeTab]);

  const getSeverityStyles = (sev: NotificationItem["severity"]) => {
    switch (sev) {
      case "danger":
        return {
          icon: "la-exclamation-circle",
          badge: "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20",
          accent: "border-l-rose-500",
        };
      case "warning":
        return {
          icon: "la-exclamation-triangle",
          badge: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
          accent: "border-l-amber-500",
        };
      case "success":
        return {
          icon: "la-check-circle",
          badge: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
          accent: "border-l-emerald-500",
        };
      default:
        return {
          icon: "la-bell",
          badge: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20",
          accent: "border-l-blue-500",
        };
    }
  };

  if (loading || authLoading) {
    return (
      <div className="w-full min-w-0 space-y-5 max-w-5xl mx-auto animate-pulse">
        <div className="h-20 rounded-2xl bg-surface border border-default" />
        <div className="h-10 w-full rounded-xl bg-surface border border-default" />
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-24 rounded-2xl bg-surface border border-default" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="w-full min-w-0 space-y-5 max-w-5xl mx-auto font-sans animate-in fade-in pb-14">
      {/* Header Banner */}
      <div className="rounded-2xl bg-surface border border-default p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center shrink-0 text-blue-600 dark:text-blue-400 relative">
            <i className="las la-bell text-2xl" />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-mono tabular-nums font-bold flex items-center justify-center">
                {unreadCount}
              </span>
            )}
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-primary tracking-tight">
              Notifications &amp; Alerts
            </h1>
            <p className="text-secondary text-xs sm:text-sm mt-0.5">
              Risk guardrails, trade review prompts, prop firm alerts, and platform updates.
            </p>
          </div>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={unreadCount === 0 || markingAll}
          onClick={handleMarkAllRead}
          leftIcon={<i className="las la-check-double text-base" />}
        >
          {markingAll ? "Marking..." : "Mark all as read"}
        </Button>
      </div>

      {/* Category Filter Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-subtle pb-3">
        {TABS.map((tab) => {
          const isActive = activeTab === tab;
          const count =
            tab === "All"
              ? items.length
              : tab === "Unread"
              ? unreadCount
              : items.filter((i) => i.category === tab).length;

          return (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                isActive
                  ? "bg-blue-600 text-white shadow-sm"
                  : "bg-surface border border-default text-secondary hover:text-primary hover:bg-elevated"
              }`}
            >
              <span>{tab}</span>
              {count > 0 && (
                <span
                  className={`text-[10px] font-mono tabular-nums px-1.5 py-0.2 rounded-full ${
                    isActive ? "bg-white/20 text-white" : "bg-base text-muted"
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Notification List */}
      {filteredItems.length === 0 ? (
        <Card className="p-12 flex flex-col items-center justify-center text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-elevated flex items-center justify-center border border-default text-muted">
            <i className="las la-bell-slash text-3xl" />
          </div>
          <div>
            <h3 className="text-base font-bold text-primary">
              {activeTab === "All" ? "You're All Caught Up" : `No ${activeTab} Notifications`}
            </h3>
            <p className="text-secondary text-xs sm:text-sm mt-1 max-w-md">
              Alerts regarding drawdown limits, unreviewed trades, prop firm rules, and platform updates will appear here.
            </p>
          </div>
          {activeTab !== "All" ? (
            <Button type="button" variant="outline" size="sm" onClick={() => setActiveTab("All")}>
              View All Notifications
            </Button>
          ) : (
            <Link href="/dashboard">
              <Button type="button" variant="primary" size="sm">
                Back to Command Center
              </Button>
            </Link>
          )}
        </Card>
      ) : (
        <div className="space-y-3">
          {filteredItems.map((item) => {
            const st = getSeverityStyles(item.severity);
            return (
              <div
                key={item.id}
                onClick={() => !item.read && handleMarkRead(item)}
                className={`rounded-2xl bg-surface border border-default border-l-4 ${st.accent} p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
                  item.read ? "opacity-75" : "shadow-sm"
                } ${!item.read ? "cursor-pointer hover:bg-elevated/40" : ""}`}
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${st.badge}`}>
                    <i className={`las ${st.icon} text-xl`} />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-primary">{item.title}</h3>
                      <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-base border border-default text-secondary">
                        {item.category}
                      </span>
                      {!item.read && (
                        <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0" title="Unread" />
                      )}
                    </div>
                    <p className="text-xs sm:text-sm text-secondary leading-relaxed">
                      {item.message}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-muted">
                      {new Date(item.createdAt).toLocaleString()}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  {item.href && (
                    <Link
                      href={item.href}
                      onClick={(e) => e.stopPropagation()}
                      className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors"
                    >
                      {item.ctaLabel || "Open"} →
                    </Link>
                  )}
                  {!item.read && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleMarkRead(item);
                      }}
                      className="px-2.5 py-1.5 rounded-xl bg-base border border-default hover:border-strong text-xs font-semibold text-secondary hover:text-primary cursor-pointer"
                    >
                      Mark read
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
