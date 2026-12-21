"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/firebase/authContext";
import { db } from "@/lib/firebase/config";
import { collection, doc, getDocs, query, updateDoc, where } from "firebase/firestore";
import { AccountDoc, TradeDoc } from "@/lib/firebase/schema";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import toast from "react-hot-toast";
import {
  buildSingleIpoAlert,
  extractTodayIpoAlerts,
  getReadNotifIds,
  markNotifIdsRead,
  matchesBroadcastTarget,
  normalizeBroadcastCategory,
} from "@/lib/notifications";

type NotificationCategory = "Trade Logs" | "IPO" | "Custom";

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
  subsTotal?: string;
  subsQib?: string;
  subsNii?: string;
  subsRiis?: string;
}

const TABS = ["All", "Unread", "Trade Logs", "IPO", "Custom"] as const;

function toCategoryLabel(raw?: string): NotificationCategory {
  const c = normalizeBroadcastCategory(raw);
  if (c === "trade_logs") return "Trade Logs";
  if (c === "ipo") return "IPO";
  return "Custom";
}

export default function NotificationsPage() {
  const { user, tier, loading: authLoading } = useAuth();

  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<(typeof TABS)[number]>("All");
  const [markingAll, setMarkingAll] = useState(false);

  const fetchNotifications = useCallback(async () => {
    if (!user) return;
    try {
      setLoading(true);
      const readIds = getReadNotifIds(user.uid);
      const todayKey = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
      const collected = new Map<string, NotificationItem>();

      // 1. User-scoped notifications + platform broadcasts
      const [nUidSnap, nUserSnap, broadcastSnap] = await Promise.all([
        getDocs(query(collection(db, "notifications"), where("uid", "==", user.uid))).catch(() => null),
        getDocs(query(collection(db, "notifications"), where("user_id", "==", user.uid))).catch(() => null),
        getDocs(collection(db, "broadcasts")).catch(() => null),
      ]);

      const addFirestoreNotif = (id: string, d: any) => {
        const isRead = Boolean(d.read || d.is_read || readIds.has(id));
        collected.set(id, {
          id,
          title: d.title || "Alert",
          message: d.message || d.body || "",
          category: toCategoryLabel(d.category || d.type),
          severity: d.severity || "info",
          read: isRead,
          createdAt:
            d.created_at?.toDate?.()?.toISOString?.() ||
            d.created_at ||
            new Date().toISOString(),
          href: d.href || d.link,
          ctaLabel: d.cta_label,
          source: "firestore",
        });
      };

      nUidSnap?.docs.forEach((d) => addFirestoreNotif(d.id, d.data()));
      nUserSnap?.docs.forEach((d) => addFirestoreNotif(d.id, d.data()));

      // 2. Admin manual & triggered broadcasts (filtered by target audience)
      broadcastSnap?.docs.forEach((d) => {
        const data = d.data() as any;
        if (
          !matchesBroadcastTarget(
            {
              target: data.target || "ALL",
              target_uid: data.target_uid,
              is_active: data.is_active !== false,
            },
            user.uid,
            tier
          )
        ) {
          return;
        }
        const id = `bc_${d.id}`;
        collected.set(id, {
          id,
          title: data.title || "Announcement",
          message: data.message || data.content || "",
          category: toCategoryLabel(data.category),
          severity: data.severity || "info",
          read: readIds.has(id),
          createdAt:
            data.created_at?.toDate?.()?.toISOString?.() ||
            data.created_at ||
            new Date().toISOString(),
          href: data.href,
          ctaLabel: data.cta_label,
          source: "broadcast",
        });
      });

      // 3. Live IPO Alerts: Opening Today & Closing Today (with Subscriptions + GMP)
      try {
        const ipoRes = await fetch("/api/ipos");
        if (ipoRes.ok) {
          const ipoList = await ipoRes.json();
          if (Array.isArray(ipoList)) {
            const { openingToday, closingToday } = extractTodayIpoAlerts(ipoList);

            for (const ipo of openingToday) {
              const alert = buildSingleIpoAlert(ipo, "open");
              const id = `ipo_open_${todayKey}_${alert.slug}`;
              collected.set(id, {
                id,
                title: alert.title,
                message: alert.message,
                category: "IPO",
                severity: "success",
                read: readIds.has(id),
                createdAt: new Date().toISOString(),
                href: alert.href,
                ctaLabel: alert.ctaLabel,
                source: "live",
              });
            }

            for (const ipo of closingToday) {
              const alert = buildSingleIpoAlert(ipo, "close");
              const id = `ipo_close_${todayKey}_${alert.slug}`;
              collected.set(id, {
                id,
                title: alert.title,
                message: alert.message,
                category: "IPO",
                severity: "warning",
                read: readIds.has(id),
                createdAt: new Date().toISOString(),
                href: alert.href,
                ctaLabel: alert.ctaLabel,
                source: "live",
                subsTotal: alert.subsTotal,
                subsQib: alert.subsQib,
                subsNii: alert.subsNii,
                subsRiis: alert.subsRiis,
              });
            }
          }
        }
      } catch {
        // non-fatal
      }

      // 4. Live Trade Logs reminder (untagged trades)
      try {
        const accSnap = await getDocs(
          query(collection(db, "accounts"), where("owner_uid", "==", user.uid))
        );
        const accounts = accSnap.docs.map((d) => ({ id: d.id, ...d.data() } as AccountDoc));
        let untaggedCount = 0;

        for (const acc of accounts) {
          const tSnap = await getDocs(
            query(collection(db, "trades"), where("account_id", "==", acc.id))
          );
          tSnap.docs.forEach((td) => {
            const t = td.data() as TradeDoc;
            if (!t.strategy_id && !t.sweep_type) untaggedCount++;
          });
        }

        if (untaggedCount > 0) {
          const id = `live_untagged_${todayKey}`;
          collected.set(id, {
            id,
            title: `${untaggedCount} Trade${untaggedCount === 1 ? "" : "s"} Awaiting Strategy Tagging`,
            message:
              "Tagging your logged trades unlocks accurate Strategy Edge & review insights.",
            category: "Trade Logs",
            severity: "info",
            read: readIds.has(id),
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
  }, [user, tier]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setLoading(false);
      return;
    }
    fetchNotifications();
  }, [user, authLoading, fetchNotifications]);

  const handleMarkRead = async (item: NotificationItem) => {
    if (!user) return;
    setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, read: true } : x)));
    markNotifIdsRead(user.uid, [item.id]);
    if (item.source === "firestore") {
      try {
        await updateDoc(doc(db, "notifications", item.id), { read: true, is_read: true });
      } catch {
        // ignore
      }
    }
  };

  const handleMarkAllRead = async () => {
    if (!user) return;
    const unread = items.filter((i) => !i.read);
    if (unread.length === 0) return;

    setMarkingAll(true);
    setItems((prev) => prev.map((i) => ({ ...i, read: true })));
    markNotifIdsRead(
      user.uid,
      unread.map((i) => i.id)
    );
    try {
      await Promise.all(
        unread
          .filter((i) => i.source === "firestore")
          .map((i) =>
            updateDoc(doc(db, "notifications", i.id), { read: true, is_read: true }).catch(
              () => null
            )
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
          icon: "la-clock",
          badge: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
          accent: "border-l-amber-500",
        };
      case "success":
        return {
          icon: "la-rocket",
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
      <div className="rounded-2xl bg-surface border border-default p-4 sm:p-6 shadow-sm flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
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
            <h1
              style={{ color: "var(--text-primary)" }}
              className="text-lg sm:text-2xl font-extrabold tracking-tight"
            >
              Notifications
            </h1>
            <p className="text-secondary text-xs sm:text-sm mt-0.5">
              Trade log reminders, live IPO openings, closing &amp; subscription alerts, and updates.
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
                  className={`text-[10px] font-mono tabular-nums px-1.5 rounded-full ${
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
        <Card className="p-10 sm:p-12 flex flex-col items-center justify-center text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-elevated flex items-center justify-center border border-default text-muted">
            <i className="las la-bell-slash text-3xl" />
          </div>
          <div>
            <h3
              style={{ color: "var(--text-primary)" }}
              className="text-base font-bold"
            >
              {activeTab === "All" ? "You're All Caught Up" : `No ${activeTab} Notifications`}
            </h3>
            <p className="text-secondary text-xs sm:text-sm mt-1 max-w-md">
              Trade log reminders, live IPO open/close &amp; subscription alerts, and custom updates will appear here.
            </p>
          </div>
          {activeTab !== "All" ? (
            <Button type="button" variant="outline" size="sm" onClick={() => setActiveTab("All")}>
              View All Notifications
            </Button>
          ) : (
            <Link href="/dashboard/ipos">
              <Button type="button" variant="primary" size="sm">
                View Live IPOs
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
                  item.read ? "opacity-70" : "shadow-sm"
                } ${!item.read ? "cursor-pointer hover:bg-elevated/40" : ""}`}
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${st.badge}`}
                  >
                    <i className={`las ${st.icon} text-xl`} />
                  </div>
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex items-center gap-2">
                      <img src="/icon-192.png" alt="ProfitPulse" className="w-4 h-4 rounded shrink-0" />
                      <span
                        style={{ color: "var(--text-primary)" }}
                        className="text-[11px] font-extrabold tracking-tight"
                      >
                        ProfitPulse
                      </span>
                      <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-base border border-default text-secondary">
                        {item.category}
                      </span>
                      {!item.read && (
                        <span
                          className="w-2 h-2 rounded-full bg-blue-600 shrink-0"
                          title="Unread"
                        />
                      )}
                    </div>

                    <h3
                      style={{ color: "var(--text-primary)" }}
                      className="text-sm sm:text-base font-extrabold"
                    >
                      {item.title}
                    </h3>

                    {item.subsTotal ? (
                      <div className="space-y-2">
                        <p className="text-xs sm:text-sm text-secondary">
                          Final subscription is subscribed by{" "}
                          <strong style={{ color: "var(--text-primary)" }}>
                            {item.subsTotal} times
                          </strong>
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <span className="px-2.5 py-1 rounded-lg bg-base border border-default text-[11px] font-mono">
                            <span className="text-muted font-sans font-bold mr-1">QIB:</span>
                            <strong style={{ color: "var(--text-primary)" }}>{item.subsQib}</strong>
                          </span>
                          <span className="px-2.5 py-1 rounded-lg bg-base border border-default text-[11px] font-mono">
                            <span className="text-muted font-sans font-bold mr-1">NII:</span>
                            <strong style={{ color: "var(--text-primary)" }}>{item.subsNii}</strong>
                          </span>
                          <span className="px-2.5 py-1 rounded-lg bg-base border border-default text-[11px] font-mono">
                            <span className="text-muted font-sans font-bold mr-1">RIIs:</span>
                            <strong style={{ color: "var(--text-primary)" }}>{item.subsRiis}</strong>
                          </span>
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs sm:text-sm text-secondary leading-relaxed whitespace-pre-line">
                        {item.message}
                      </p>
                    )}

                    <p className="text-[11px] font-mono tabular-nums text-muted">
                      {new Date(item.createdAt).toLocaleString()}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  {item.href && (
                    <Link
                      href={item.href}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!item.read) handleMarkRead(item);
                      }}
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
