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
  buildSingleIpoAlert,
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
  subsTotal?: string;
  subsQib?: string;
  subsNii?: string;
  subsRiis?: string;
}

function isMobileDevice(): boolean {
  if (typeof window === "undefined") return false;
  const ua = navigator.userAgent || "";
  const mobileUa = /android|iphone|ipad|ipod|blackberry|iemobile|opera mini/i.test(ua);
  const narrowScreen = window.matchMedia("(max-width: 767px)").matches;
  return mobileUa || narrowScreen;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function subscribeMobileWebPush(user: any, tier?: string | null) {
  if (typeof window === "undefined" || !user) return;
  if (!isMobileDevice()) return; // Mobile only!
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
  if (!("Notification" in window) || Notification.permission !== "granted") return;

  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();

    if (!sub) {
      const vapidRes = await fetch("/api/push/vapid");
      if (!vapidRes.ok) return;
      const { publicKey } = await vapidRes.json();
      if (!publicKey) return;

      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
    }

    const token = await user.getIdToken();
    await fetch("/api/push/subscribe", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        subscription: sub.toJSON(),
        tier: tier || "free",
      }),
    });
  } catch {
    // non-fatal
  }
}

function isNativeCapacitor(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean((window as any).Capacitor?.isNativePlatform?.());
}

async function sendNativeCapacitorNotification(item: LivePopupItem) {
  if (!isNativeCapacitor()) return false;
  try {
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display !== "granted") {
      const req = await LocalNotifications.requestPermissions();
      if (req.display !== "granted") return false;
    }
    const numericId = Math.abs(
      Array.from(item.id).reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) | 0, 1)
    ) % 2147483640;

    await LocalNotifications.schedule({
      notifications: [
        {
          id: numericId || Math.floor(Math.random() * 100000),
          title: item.title,
          body: item.message,
          smallIcon: "ic_notification",
          extra: { url: item.href || "/dashboard/notifications" },
        },
      ],
    });
    return true;
  } catch {
    return false;
  }
}

async function sendMobileSystemNotification(item: LivePopupItem) {
  if (typeof window === "undefined") return;
  if (await sendNativeCapacitorNotification(item)) return;
  if (!isMobileDevice()) return; // Mobile only! Never show OS notification on desktop.
  if (!("Notification" in window) || Notification.permission !== "granted") return;

  try {
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && typeof reg.showNotification === "function") {
        await reg.showNotification(item.title, {
          body: item.message,
          icon: "/icon-192.png",
          badge: "/icon-192.png",
          tag: item.id,
          data: { url: item.href || "/dashboard/notifications" },
        });
        return;
      }
    }
    new Notification(item.title, {
      body: item.message,
      icon: "/icon-192.png",
      tag: item.id,
    });
  } catch {
    // ignore OS notification failure
  }
}

export default function InAppNotificationListener() {
  const { user, tier } = useAuth();
  const [queue, setQueue] = useState<LivePopupItem[]>([]);
  const [canAskMobilePerm, setCanAskMobilePerm] = useState(false);
  const mountedRef = useRef(true);
  const broadcastItemsRef = useRef<BroadcastDoc[]>([]);
  const localAlertIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (typeof window === "undefined" || !user) return;
    if (isNativeCapacitor()) {
      let handle: { remove: () => Promise<void> } | null = null;
      import("@capacitor/local-notifications")
        .then(async ({ LocalNotifications }) => {
          const perm = await LocalNotifications.checkPermissions();
          if (perm.display === "prompt" || perm.display === "prompt-with-rationale") {
            await LocalNotifications.requestPermissions();
          }
          handle = await LocalNotifications.addListener(
            "localNotificationActionPerformed",
            (event) => {
              const targetUrl = event?.notification?.extra?.url;
              if (targetUrl && typeof window !== "undefined") {
                window.location.href = targetUrl;
              }
            }
          );
        })
        .catch(() => {});
      return () => {
        handle?.remove().catch(() => {});
      };
    }

    if (!isMobileDevice() || !("Notification" in window)) return;

    if (Notification.permission === "default") {
      setCanAskMobilePerm(true);
    } else if (Notification.permission === "granted") {
      setCanAskMobilePerm(false);
      subscribeMobileWebPush(user, tier);
    }
  }, [user, tier]);

  const handleEnableMobileAlerts = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    try {
      const perm = await Notification.requestPermission();
      if (perm === "granted") {
        setCanAskMobilePerm(false);
        await subscribeMobileWebPush(user, tier);
        if ("serviceWorker" in navigator) {
          const reg = await navigator.serviceWorker.ready;
          await reg.showNotification("ProfitPulse Alerts Enabled", {
            body: "You'll receive Trade Log & live IPO alerts even when the app is closed.",
            icon: "/icon-192.png",
            badge: "/badge-96.png",
            tag: "pp-enabled",
            data: { url: "/dashboard/notifications" },
          });
        }
      } else {
        setCanAskMobilePerm(false);
      }
    } catch {
      setCanAskMobilePerm(false);
    }
  };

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
          newPopups.forEach((p) => {
            sendMobileSystemNotification(p);
          });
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
                  for (const ipo of openingToday) {
                    const alert = buildSingleIpoAlert(ipo, "open");
                    const id = `ipo_open_${todayKey}_${alert.slug}`;
                    localAlertIdsRef.current.add(id);
                    if (!readIds.has(id) && !seenIds.has(id)) {
                      markToastSeen(user.uid, id);
                      pending.push({
                        id,
                        title: alert.title,
                        message: alert.message,
                        category: "ipo",
                        severity: "success",
                        href: alert.href,
                        ctaLabel: alert.ctaLabel,
                      });
                    }
                  }
                }

                if (wantClose && closingToday.length > 0) {
                  for (const ipo of closingToday) {
                    const alert = buildSingleIpoAlert(ipo, "close");
                    const id = `ipo_close_${todayKey}_${alert.slug}`;
                    localAlertIdsRef.current.add(id);
                    if (!readIds.has(id) && !seenIds.has(id)) {
                      markToastSeen(user.uid, id);
                      pending.push({
                        id,
                        title: alert.title,
                        message: alert.message,
                        category: "ipo",
                        severity: "warning",
                        href: alert.href,
                        ctaLabel: alert.ctaLabel,
                        subsTotal: alert.subsTotal,
                        subsQib: alert.subsQib,
                        subsNii: alert.subsNii,
                        subsRiis: alert.subsRiis,
                      });
                    }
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
        pending.forEach((p) => {
          sendMobileSystemNotification(p);
        });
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
        {/* App Logo + App Name header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <img
              src="/icon-192.png"
              alt="ProfitPulse"
              className="w-5 h-5 rounded-md shrink-0"
            />
            <span
              style={{ color: "var(--text-primary)" }}
              className="text-xs font-extrabold tracking-tight"
            >
              ProfitPulse
            </span>
            <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-elevated text-secondary border border-default">
              {CATEGORY_LABELS[current.category] || "Alert"}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {queue.length > 1 && (
              <span className="text-[10px] font-mono text-muted">
                1/{queue.length}
              </span>
            )}
            <button
              type="button"
              onClick={() => dismissCurrent(true)}
              aria-label="Dismiss notification"
              className="w-6 h-6 rounded-lg bg-base border border-default text-muted hover:text-primary flex items-center justify-center cursor-pointer"
            >
              <i className="las la-times text-xs" />
            </button>
          </div>
        </div>

        {/* Bold IPO / Alert Title */}
        <div className="space-y-1.5">
          <p
            style={{ color: "var(--text-primary)" }}
            className="text-sm font-extrabold leading-snug"
          >
            {current.title}
          </p>

          {current.subsTotal ? (
            <div className="space-y-2">
              <p className="text-xs text-secondary leading-snug">
                Final subscription is subscribed by{" "}
                <strong style={{ color: "var(--text-primary)" }}>
                  {current.subsTotal} times
                </strong>
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                <div className="rounded-lg bg-base border border-default px-2 py-1 text-center">
                  <span className="block text-[9px] font-bold text-muted uppercase">QIB</span>
                  <span
                    style={{ color: "var(--text-primary)" }}
                    className="text-[11px] font-mono font-bold"
                  >
                    {current.subsQib}
                  </span>
                </div>
                <div className="rounded-lg bg-base border border-default px-2 py-1 text-center">
                  <span className="block text-[9px] font-bold text-muted uppercase">NII</span>
                  <span
                    style={{ color: "var(--text-primary)" }}
                    className="text-[11px] font-mono font-bold"
                  >
                    {current.subsNii}
                  </span>
                </div>
                <div className="rounded-lg bg-base border border-default px-2 py-1 text-center">
                  <span className="block text-[9px] font-bold text-muted uppercase">RIIs</span>
                  <span
                    style={{ color: "var(--text-primary)" }}
                    className="text-[11px] font-mono font-bold"
                  >
                    {current.subsRiis}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <p className="text-[11px] sm:text-xs text-secondary leading-relaxed whitespace-pre-line line-clamp-4">
              {current.message}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 pt-1 border-t border-subtle">
          <div>
            {canAskMobilePerm && (
              <button
                type="button"
                onClick={handleEnableMobileAlerts}
                className="px-2 py-1 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 text-[10px] font-bold cursor-pointer"
              >
                <i className="las la-bell mr-1" />
                Enable Phone Alerts
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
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
    </div>
  );
}
