"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import Link from "next/link";
import { collection, getDocs, onSnapshot, query } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import { useAuth } from "@/lib/firebase/authContext";
import {
  BroadcastDoc,
  CATEGORY_LABELS,
  DEFAULT_TEMPLATES,
  NotificationTemplate,
  buildIpoAlertSummary,
  extractTodayIpoAlerts,
  getReadNotifIds,
  getSeenToastIds,
  markNotifIdsRead,
  markToastSeen,
  matchesBroadcastTarget,
  normalizeBroadcastCategory,
} from "@/lib/notifications";

interface LivePopupItem {
  id: string;
  title: string;
  message: string;
  category: "trade_logs" | "ipo" | "custom";
  severity: "info" | "success" | "warning" | "danger";
  href?: string;
  ctaLabel?: string;
}

export default function InAppNotificationListener() {
  const { user, tier } = useAuth();
  const [queue, setQueue] = useState<LivePopupItem[]>([]);
  const mountedRef = useRef(true);
  const broadcastItemsRef = useRef<BroadcastDoc[]>([]);
  const localAlertIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const emitUnreadCount = useCallback(() => {
    if (!user) return;
    const readIds = getReadNotifIds(user.uid);
    let unread = 0;

    for (const b of broadcastItemsRef.current) {
      if (!readIds.has(`bc_${b.id}`)) unread++;
    }
    for (const lid of localAlertIdsRef.current) {
      if (!readIds.has(lid)) unread++;
    }

    window.dispatchEvent(new CustomEvent("pp-unread-count", { detail: unread }));
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const onUpdated = () => emitUnreadCount();
    window.addEventListener("pp-notifs-updated", onUpdated);
    return () => window.removeEventListener("pp-notifs-updated", onUpdated);
  }, [user, emitUnreadCount]);

  // 1. Real-time Firestore listener for manual & admin-triggered broadcasts
  useEffect(() => {
    if (!user) return;

    const q = query(collection(db, "broadcasts"));
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        if (!mountedRef.current) return;
        const readIds = getReadNotifIds(user.uid);
        const seenIds = getSeenToastIds(user.uid);
        const matching: BroadcastDoc[] = [];
        const newPopups: LivePopupItem[] = [];

        const nowMs = Date.now();
        const maxAgeMs = 48 * 60 * 60 * 1000; // Only auto-popup broadcasts from last 48h

        snap.docs.forEach((d) => {
          const data = d.data() as any;
          const b: BroadcastDoc = {
            id: d.id,
            title: data.title || "Notification",
            message: data.message || data.content || "",
            category: normalizeBroadcastCategory(data.category),
            severity: data.severity || "info",
            target: data.target || "ALL",
            target_uid: data.target_uid,
            href: data.href,
            cta_label: data.cta_label,
            sender: data.sender || "Admin",
            is_active: data.is_active !== false,
            created_at:
              data.created_at?.toDate?.()?.toISOString?.() ||
              data.created_at ||
              new Date().toISOString(),
            reach_count: data.reach_count,
          };

          if (!matchesBroadcastTarget(b, user.uid, tier)) return;
          matching.push(b);

          const notifId = `bc_${b.id}`;
          const createdMs = Date.parse(b.created_at) || 0;
          const isRecent = nowMs - createdMs <= maxAgeMs;

          if (isRecent && !readIds.has(notifId) && !seenIds.has(notifId)) {
            markToastSeen(user.uid, notifId);
            newPopups.push({
              id: notifId,
              title: b.title,
              message: b.message,
              category: b.category,
              severity: b.severity,
              href: b.href || "/dashboard/notifications",
              ctaLabel: b.cta_label || "View",
            });
          }
        });

        broadcastItemsRef.current = matching;
        emitUnreadCount();

        if (newPopups.length > 0) {
          setQueue((prev) => {
            const existing = new Set(prev.map((x) => x.id));
            return [...prev, ...newPopups.filter((x) => !existing.has(x.id))];
          });
        }
      },
      () => {
        // Silently ignore listener permission issues
      }
    );

    return () => unsubscribe();
  }, [user, tier, emitUnreadCount]);

  // 2. Predefined Trade Logs & Live IPO Opening/Closing Auto-Alerts (once per day/week)
  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    const runScheduledChecks = async () => {
      const todayKey = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
      const dayOfWeek = new Date().getDay(); // 0 = Sun, 6 = Sat
      const isWeekday = dayOfWeek >= 1 && dayOfWeek <= 5;
      const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

      // Load templates from Firestore (fall back to defaults)
      let templates: NotificationTemplate[] = DEFAULT_TEMPLATES.map((t, i) => ({
        ...t,
        id: `default_${i}`,
      }));

      try {
        const snap = await getDocs(collection(db, "notification_templates"));
        if (!snap.empty) {
          templates = snap.docs.map((d) => ({
            ...(d.data() as any),
            id: d.id,
          }));
        }
      } catch {
        // Use defaults
      }

      if (cancelled || !mountedRef.current) return;

      const readIds = getReadNotifIds(user.uid);
      const seenIds = getSeenToastIds(user.uid);
      const pending: LivePopupItem[] = [];

      // Check Trade Log predefined templates
      for (const tpl of templates) {
        if (!tpl.enabled || tpl.is_live_ipo) continue;
        if (tpl.key === "ipo_allotment_check") continue; // Shown on notifications page, not spam popup

        const shouldRun =
          tpl.frequency === "daily" ||
          (tpl.frequency === "weekdays" && isWeekday) ||
          (tpl.frequency === "weekly" && isWeekend);

        if (!shouldRun) continue;

        const id = `tpl_${tpl.key}_${todayKey}`;
        localAlertIdsRef.current.add(id);

        if (!readIds.has(id) && !seenIds.has(id)) {
          markToastSeen(user.uid, id);
          pending.push({
            id,
            title: tpl.title,
            message: tpl.message,
            category: tpl.category,
            severity: tpl.severity,
            href: tpl.href,
            ctaLabel: tpl.cta_label,
          });
        }
      }

      // Check Live IPO Opening Today & Closing Today (with subscriptions)
      const openTpl = templates.find((t) => t.key === "ipo_opening_today");
      const closeTpl = templates.find((t) => t.key === "ipo_closing_today");
      const wantOpen = openTpl ? openTpl.enabled : true;
      const wantClose = closeTpl ? closeTpl.enabled : true;

      if (wantOpen || wantClose) {
        const cacheKey = `pp_ipo_alert_checked_${todayKey}`;
        try {
          const alreadyChecked = sessionStorage.getItem(cacheKey) === "1";
          if (!alreadyChecked) {
            sessionStorage.setItem(cacheKey, "1");
            const res = await fetch("/api/ipos");
            if (res.ok) {
              const list = await res.json();
              if (Array.isArray(list)) {
                const { openingToday, closingToday } = extractTodayIpoAlerts(list);

                if (wantOpen && openingToday.length > 0) {
                  const id = `ipo_open_${todayKey}`;
                  localAlertIdsRef.current.add(id);
                  if (!readIds.has(id) && !seenIds.has(id)) {
                    markToastSeen(user.uid, id);
                    pending.push({
                      id,
                      title: `${openingToday.length} IPO${openingToday.length > 1 ? "s" : ""} Open${openingToday.length === 1 ? "s" : ""} Today`,
                      message: buildIpoAlertSummary(openingToday, "open"),
                      category: "ipo",
                      severity: "success",
                      href: "/dashboard/ipos",
                      ctaLabel: "View Live IPOs",
                    });
                  }
                }

                if (wantClose && closingToday.length > 0) {
                  const id = `ipo_close_${todayKey}`;
                  localAlertIdsRef.current.add(id);
                  if (!readIds.has(id) && !seenIds.has(id)) {
                    markToastSeen(user.uid, id);
                    pending.push({
                      id,
                      title: `${closingToday.length} IPO${closingToday.length > 1 ? "s" : ""} Closing Today`,
                      message: buildIpoAlertSummary(closingToday, "close"),
                      category: "ipo",
                      severity: "warning",
                      href: "/dashboard/ipos",
                      ctaLabel: "Check Subscriptions",
                    });
                  }
                }
              }
            }
          }
        } catch {
          // Non-fatal
        }
      }

      if (cancelled || !mountedRef.current) return;
      emitUnreadCount();

      if (pending.length > 0) {
        setQueue((prev) => {
          const existing = new Set(prev.map((x) => x.id));
          return [...prev, ...pending.filter((x) => !existing.has(x.id))];
        });
      }
    };

    const timer = setTimeout(runScheduledChecks, 2500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [user, emitUnreadCount]);

  const current = queue[0];
  if (!current || !user) return null;

  const dismissCurrent = (markRead = false) => {
    if (markRead) {
      markNotifIdsRead(user.uid, [current.id]);
    }
    setQueue((prev) => prev.slice(1));
  };

  const sevStyles =
    current.severity === "warning"
      ? {
          border: "border-l-amber-500",
          iconBg: "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/25",
          icon: "la-clock",
        }
      : current.severity === "success"
        ? {
            border: "border-l-emerald-500",
            iconBg: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/25",
            icon: "la-rocket",
          }
        : current.severity === "danger"
          ? {
              border: "border-l-rose-500",
              iconBg: "bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/25",
              icon: "la-exclamation-circle",
            }
          : {
              border: "border-l-blue-500",
              iconBg: "bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/25",
              icon: "la-bell",
            };

  return (
    <div className="fixed bottom-20 md:bottom-5 left-3 right-3 sm:left-auto sm:right-5 sm:max-w-sm z-40 animate-in fade-in">
      <div
        className={`rounded-2xl bg-surface border border-default border-l-4 ${sevStyles.border} shadow-2xl p-3.5 space-y-2.5`}
      >
        <div className="flex items-start gap-3">
          <div
            className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${sevStyles.iconBg}`}
          >
            <i className={`las ${sevStyles.icon} text-lg`} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded bg-elevated text-secondary border border-default">
                {CATEGORY_LABELS[current.category] || "Alert"}
              </span>
              {queue.length > 1 && (
                <span className="text-[10px] font-mono text-muted">
                  1 of {queue.length}
                </span>
              )}
            </div>
            <p
              style={{ color: "var(--text-primary)" }}
              className="text-xs sm:text-sm font-bold mt-1 leading-snug"
            >
              {current.title}
            </p>
            <p className="text-[11px] sm:text-xs text-secondary mt-0.5 leading-relaxed line-clamp-3">
              {current.message}
            </p>
          </div>
          <button
            type="button"
            onClick={() => dismissCurrent(true)}
            aria-label="Dismiss notification"
            className="w-7 h-7 rounded-lg bg-base border border-default text-muted hover:text-primary flex items-center justify-center shrink-0 cursor-pointer"
          >
            <i className="las la-times text-xs" />
          </button>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1 border-t border-subtle">
          <button
            type="button"
            onClick={() => dismissCurrent(true)}
            className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-secondary hover:text-primary cursor-pointer"
          >
            Mark read
          </button>
          {current.href && (
            <Link
              href={current.href}
              onClick={() => dismissCurrent(true)}
              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold transition-colors"
            >
              {current.ctaLabel || "Open"} →
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
