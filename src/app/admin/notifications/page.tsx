"use client";

import { useState, useEffect, useCallback } from "react";
import {
  collection,
  getDocs,
  addDoc,
  deleteDoc,
  doc,
  setDoc,
  updateDoc,
  query,
} from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import { useAuth } from "@/lib/firebase/authContext";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import toast from "react-hot-toast";
import {
  BroadcastCategory,
  BroadcastDoc,
  BroadcastSeverity,
  BroadcastTarget,
  CATEGORY_LABELS,
  DEFAULT_TEMPLATES,
  NotificationTemplate,
  buildSingleIpoAlert,
  extractTodayIpoAlerts,
  normalizeBroadcastCategory,
} from "@/lib/notifications";

const QUICK_LINKS = [
  { label: "None", href: "", cta: "" },
  { label: "Trade Logs", href: "/dashboard/trades", cta: "Log Trades" },
  { label: "Live IPOs", href: "/dashboard/ipos", cta: "View Live IPOs" },
  { label: "Allotment Checker", href: "/dashboard/ipos/allotment", cta: "Check Allotment" },
];

export default function AdminNotificationsPage() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<"MANUAL" | "PREDEFINED">("MANUAL");
  const [loading, setLoading] = useState(true);
  const [broadcasts, setBroadcasts] = useState<BroadcastDoc[]>([]);
  const [templates, setTemplates] = useState<NotificationTemplate[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [sendingLiveIpo, setSendingLiveIpo] = useState(false);
  const [sendingTplId, setSendingTplId] = useState<string | null>(null);
  const [userCount, setUserCount] = useState<number>(0);

  // Manual Form State
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [category, setCategory] = useState<BroadcastCategory>("custom");
  const [severity, setSeverity] = useState<BroadcastSeverity>("info");
  const [target, setTarget] = useState<BroadcastTarget>("ALL");
  const [targetUid, setTargetUid] = useState("");
  const [href, setHref] = useState("");
  const [ctaLabel, setCtaLabel] = useState("");

  const fetchAll = useCallback(async () => {
    try {
      setLoading(true);
      const [bcSnap, tplSnap, usersSnap] = await Promise.all([
        getDocs(query(collection(db, "broadcasts"))),
        getDocs(collection(db, "notification_templates")).catch(() => null),
        getDocs(collection(db, "users")).catch(() => null),
      ]);

      const bcList = bcSnap.docs.map((d) => {
        const data = d.data() as any;
        return {
          ...data,
          id: d.id,
          category: normalizeBroadcastCategory(data.category),
          severity: data.severity || "info",
          target: data.target || "ALL",
          is_active: data.is_active !== false,
          created_at:
            data.created_at?.toDate?.()?.toISOString?.() ||
            data.created_at ||
            new Date().toISOString(),
        } as BroadcastDoc;
      });
      bcList.sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
      setBroadcasts(bcList);
      if (usersSnap) setUserCount(usersSnap.size);

      if (tplSnap && !tplSnap.empty) {
        const list = tplSnap.docs.map((d) => ({
          ...(d.data() as any),
          id: d.id,
        })) as NotificationTemplate[];
        setTemplates(list);
      } else {
        // Seed defaults locally (saved to Firestore when toggled/edited)
        setTemplates(
          DEFAULT_TEMPLATES.map((t) => ({
            ...t,
            id: t.key,
          }))
        );
      }
    } catch (error) {
      console.error(error);
      toast.error("Failed to load notifications");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const triggerWebPush = useCallback(
    async (payload: {
      title: string;
      message: string;
      href?: string;
      target?: BroadcastTarget;
      target_uid?: string;
    }): Promise<{ sent: number; total: number }> => {
      if (!user) return { sent: 0, total: 0 };
      try {
        const token = await user.getIdToken();
        const res = await fetch("/api/push/send", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
        });
        if (!res.ok) return { sent: 0, total: 0 };
        const json = await res.json();
        return { sent: Number(json?.sent || 0), total: Number(json?.total || 0) };
      } catch {
        return { sent: 0, total: 0 };
      }
    },
    [user]
  );

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) {
      toast.error("Title and message are required.");
      return;
    }
    if (target === "SPECIFIC" && !targetUid.trim()) {
      toast.error("Enter a target User ID.");
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = {
        title: title.trim(),
        message: message.trim(),
        category,
        severity,
        target,
        target_uid: target === "SPECIFIC" ? targetUid.trim() : "",
        href: href.trim(),
        cta_label: ctaLabel.trim() || (href.trim() ? "Open" : ""),
        sender: user?.displayName || user?.email || "Admin",
        is_active: true,
        created_at: new Date().toISOString(),
        reach_count: target === "SPECIFIC" ? 1 : userCount || 0,
      };
      await addDoc(collection(db, "broadcasts"), payload);
      const pushStats = await triggerWebPush({
        title: payload.title,
        message: payload.message,
        href: payload.href || "/dashboard/notifications",
        target: payload.target,
        target_uid: payload.target_uid,
      });
      toast.success(
        pushStats.sent > 0
          ? `Notification sent! Push delivered to ${pushStats.sent} phone${pushStats.sent > 1 ? "s" : ""}.`
          : "Notification sent to users!"
      );
      setTitle("");
      setMessage("");
      setCategory("custom");
      setSeverity("info");
      setTarget("ALL");
      setTargetUid("");
      setHref("");
      setCtaLabel("");
      fetchAll();
    } catch {
      toast.error("Failed to publish notification.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleBroadcastActive = async (b: BroadcastDoc) => {
    const next = b.is_active === false;
    try {
      await updateDoc(doc(db, "broadcasts", b.id), { is_active: next });
      setBroadcasts((prev) =>
        prev.map((x) => (x.id === b.id ? { ...x, is_active: next } : x))
      );
      toast.success(next ? "Notification activated" : "Notification paused");
    } catch {
      toast.error("Failed to update status");
    }
  };

  const handleDeleteBroadcast = async (id: string) => {
    try {
      await deleteDoc(doc(db, "broadcasts", id));
      setBroadcasts((prev) => prev.filter((x) => x.id !== id));
      toast.success("Notification deleted");
    } catch {
      toast.error("Failed to delete notification");
    }
  };

  const handleDeleteAllCustom = async () => {
    const customList = broadcasts.filter((b) => b.category === "custom");
    if (customList.length === 0) return;
    try {
      await Promise.all(customList.map((b) => deleteDoc(doc(db, "broadcasts", b.id))));
      setBroadcasts((prev) => prev.filter((b) => b.category !== "custom"));
      toast.success(`Deleted ${customList.length} custom notification${customList.length > 1 ? "s" : ""}`);
    } catch {
      toast.error("Failed to delete custom notifications");
    }
  };

  const handleSaveTemplate = async (tpl: NotificationTemplate) => {
    try {
      await setDoc(
        doc(db, "notification_templates", tpl.id),
        {
          ...tpl,
          updated_at: new Date().toISOString(),
        },
        { merge: true }
      );
    } catch {
      toast.error("Failed to save template");
    }
  };

  const handleToggleTemplate = async (tpl: NotificationTemplate) => {
    const updated = { ...tpl, enabled: !tpl.enabled };
    setTemplates((prev) => prev.map((t) => (t.id === tpl.id ? updated : t)));
    await handleSaveTemplate(updated);
    toast.success(`${updated.title} ${updated.enabled ? "enabled" : "paused"}`);
  };

  const handleChangeTemplateFreq = async (
    tpl: NotificationTemplate,
    frequency: "daily" | "weekdays" | "weekly"
  ) => {
    const updated = { ...tpl, frequency };
    setTemplates((prev) => prev.map((t) => (t.id === tpl.id ? updated : t)));
    await handleSaveTemplate(updated);
    toast.success("Schedule updated");
  };

  const handleSendTemplateNow = async (tpl: NotificationTemplate) => {
    setSendingTplId(tpl.id);
    try {
      if (tpl.is_live_ipo) {
        const res = await fetch("/api/ipos");
        const list = res.ok ? await res.json() : [];
        const { openingToday, closingToday } = extractTodayIpoAlerts(
          Array.isArray(list) ? list : []
        );

        const isOpenTpl = tpl.key === "ipo_opening_today";
        const matched = isOpenTpl ? openingToday : closingToday;

        if (matched.length === 0) {
          toast(
            isOpenTpl
              ? "No IPOs are opening today right now."
              : "No IPOs are closing today right now."
          );
          return;
        }

        let totalPushed = 0;
        for (const ipo of matched) {
          const alert = buildSingleIpoAlert(ipo, isOpenTpl ? "open" : "close");
          await addDoc(collection(db, "broadcasts"), {
            title: alert.title,
            message: alert.message,
            category: "ipo",
            severity: isOpenTpl ? "success" : "warning",
            target: "ALL",
            href: alert.href,
            cta_label: alert.ctaLabel,
            sender: user?.displayName || user?.email || "Admin",
            is_active: true,
            created_at: new Date().toISOString(),
            reach_count: userCount || 0,
          });
          const ps = await triggerWebPush({
            title: alert.title,
            message: alert.message,
            href: alert.href,
            target: "ALL",
          });
          totalPushed = Math.max(totalPushed, ps.sent);
        }
        toast.success(
          totalPushed > 0
            ? `Sent ${matched.length} IPO alert${matched.length > 1 ? "s" : ""} (pushed to ${totalPushed} phone${totalPushed > 1 ? "s" : ""})!`
            : `Sent ${matched.length} IPO alert${matched.length > 1 ? "s" : ""}!`
        );
        fetchAll();
        return;
      } else {
        await addDoc(collection(db, "broadcasts"), {
          title: tpl.title,
          message: tpl.message,
          category: tpl.category,
          severity: tpl.severity,
          target: "ALL",
          href: tpl.href || "",
          cta_label: tpl.cta_label || "Open",
          sender: user?.displayName || user?.email || "Admin",
          is_active: true,
          created_at: new Date().toISOString(),
          reach_count: userCount || 0,
        });
        const ps = await triggerWebPush({
          title: tpl.title,
          message: tpl.message,
          href: tpl.href || "/dashboard/notifications",
          target: "ALL",
        });
        toast.success(
          ps.sent > 0
            ? `Sent! Push delivered to ${ps.sent} phone${ps.sent > 1 ? "s" : ""}.`
            : "Sent live to all active users!"
        );
        fetchAll();
        return;
      }
    } catch {
      toast.error("Failed to send template");
    } finally {
      setSendingTplId(null);
    }
  };

  const handleBroadcastLiveIposToday = async () => {
    setSendingLiveIpo(true);
    try {
      const res = await fetch("/api/ipos");
      if (!res.ok) throw new Error("Failed to load live IPOs");
      const list = await res.json();
      const { openingToday, closingToday } = extractTodayIpoAlerts(
        Array.isArray(list) ? list : []
      );

      let sent = 0;
      let totalPushed = 0;
      for (const ipo of openingToday) {
        const alert = buildSingleIpoAlert(ipo, "open");
        await addDoc(collection(db, "broadcasts"), {
          title: alert.title,
          message: alert.message,
          category: "ipo",
          severity: "success",
          target: "ALL",
          href: alert.href,
          cta_label: alert.ctaLabel,
          sender: user?.displayName || user?.email || "Admin",
          is_active: true,
          created_at: new Date().toISOString(),
          reach_count: userCount || 0,
        });
        const ps = await triggerWebPush({
          title: alert.title,
          message: alert.message,
          href: alert.href,
          target: "ALL",
        });
        totalPushed = Math.max(totalPushed, ps.sent);
        sent++;
      }

      for (const ipo of closingToday) {
        const alert = buildSingleIpoAlert(ipo, "close");
        await addDoc(collection(db, "broadcasts"), {
          title: alert.title,
          message: alert.message,
          category: "ipo",
          severity: "warning",
          target: "ALL",
          href: alert.href,
          cta_label: alert.ctaLabel,
          sender: user?.displayName || user?.email || "Admin",
          is_active: true,
          created_at: new Date().toISOString(),
          reach_count: userCount || 0,
        });
        const ps = await triggerWebPush({
          title: alert.title,
          message: alert.message,
          href: alert.href,
          target: "ALL",
        });
        totalPushed = Math.max(totalPushed, ps.sent);
        sent++;
      }

      if (sent === 0) {
        toast("No IPOs opening or closing today.");
      } else {
        toast.success(
          totalPushed > 0
            ? `Published ${sent} live IPO alert${sent > 1 ? "s" : ""} (pushed to ${totalPushed} phone${totalPushed > 1 ? "s" : ""})!`
            : `Published ${sent} live IPO alert${sent > 1 ? "s" : ""}!`
        );
        fetchAll();
      }
    } catch {
      toast.error("Could not fetch live IPO alerts");
    } finally {
      setSendingLiveIpo(false);
    }
  };

  const categoryBadge = (cat: BroadcastCategory) => {
    if (cat === "ipo")
      return "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/25";
    if (cat === "trade_logs")
      return "bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/25";
    return "bg-purple-500/15 text-purple-600 dark:text-purple-400 border-purple-500/25";
  };

  return (
    <div className="space-y-6 animate-in fade-in font-sans pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1
            style={{ color: "var(--text-primary)" }}
            className="text-xl sm:text-2xl font-extrabold tracking-tight"
          >
            In-App Notifications
          </h1>
          <p className="text-xs sm:text-sm text-secondary mt-1">
            Send manual alerts & manage predefined Trade Logs, IPO Opening/Closing, and Subscription notifications.
          </p>
        </div>

        <button
          type="button"
          onClick={handleBroadcastLiveIposToday}
          disabled={sendingLiveIpo}
          className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 shadow-xs shrink-0"
        >
          {sendingLiveIpo ? (
            <>
              <LoadingSpinner className="w-4 h-4 text-white" />
              <span>Checking Live IPOs…</span>
            </>
          ) : (
            <>
              <i className="las la-rocket text-base" />
              <span>Send Today&apos;s Live IPO Alerts</span>
            </>
          )}
        </button>
      </div>

      {/* Mode Tabs */}
      <div className="inline-flex bg-surface border border-default rounded-xl p-1 gap-1">
        <button
          type="button"
          onClick={() => setActiveTab("MANUAL")}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
            activeTab === "MANUAL"
              ? "bg-blue-600 text-white shadow-xs"
              : "text-secondary hover:text-primary"
          }`}
        >
          <i className="las la-broadcast-tower mr-1.5" />
          Manual Broadcasts
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("PREDEFINED")}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
            activeTab === "PREDEFINED"
              ? "bg-blue-600 text-white shadow-xs"
              : "text-secondary hover:text-primary"
          }`}
        >
          <i className="las la-clock mr-1.5" />
          Predefined &amp; IPO Auto-Alerts ({templates.filter((t) => t.enabled).length})
        </button>
      </div>

      {activeTab === "MANUAL" ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Manual Broadcast Form */}
          <div className="rounded-2xl bg-surface border border-default p-5 sm:p-6 shadow-sm space-y-5">
            <h2
              style={{ color: "var(--text-primary)" }}
              className="text-lg font-bold flex items-center gap-2"
            >
              <i className="las la-paper-plane text-blue-600 dark:text-blue-400" />
              New Notification
            </h2>

            <form onSubmit={handlePublish} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-bold text-muted uppercase tracking-widest block mb-1.5">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as BroadcastCategory)}
                    style={{ color: "var(--text-primary)" }}
                    className="w-full rounded-xl bg-base border border-default px-3 py-2.5 text-xs sm:text-sm font-semibold focus:outline-none focus:border-blue-500"
                  >
                    <option value="trade_logs">Trade Logs</option>
                    <option value="ipo">IPO</option>
                    <option value="custom">Custom</option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-bold text-muted uppercase tracking-widest block mb-1.5">
                    Severity
                  </label>
                  <select
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value as BroadcastSeverity)}
                    style={{ color: "var(--text-primary)" }}
                    className="w-full rounded-xl bg-base border border-default px-3 py-2.5 text-xs sm:text-sm font-semibold focus:outline-none focus:border-blue-500"
                  >
                    <option value="info">Info</option>
                    <option value="success">Success</option>
                    <option value="warning">Warning</option>
                    <option value="danger">Urgent</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-[10px] font-bold text-muted uppercase tracking-widest block mb-1.5">
                  Title
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Log your trades for today"
                  style={{ color: "var(--text-primary)" }}
                  className="w-full rounded-xl bg-base border border-default px-3.5 py-2.5 text-xs sm:text-sm focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="text-[10px] font-bold text-muted uppercase tracking-widest block mb-1.5">
                  Message
                </label>
                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Write the notification message..."
                  style={{ color: "var(--text-primary)" }}
                  className="w-full rounded-xl bg-base border border-default px-3.5 py-2.5 h-28 resize-none text-xs sm:text-sm focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-bold text-muted uppercase tracking-widest block mb-1.5">
                    Audience
                  </label>
                  <select
                    value={target}
                    onChange={(e) => setTarget(e.target.value as BroadcastTarget)}
                    style={{ color: "var(--text-primary)" }}
                    className="w-full rounded-xl bg-base border border-default px-3 py-2.5 text-xs sm:text-sm font-semibold focus:outline-none focus:border-blue-500"
                  >
                    <option value="ALL">All Users ({userCount || "All"})</option>
                    <option value="FREE">Free Plan Only</option>
                    <option value="PRO_ELITE">Pro &amp; Elite Only</option>
                    <option value="SPECIFIC">Specific User ID</option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-bold text-muted uppercase tracking-widest block mb-1.5">
                    Quick Action Link
                  </label>
                  <select
                    value={href}
                    onChange={(e) => {
                      const picked = QUICK_LINKS.find((l) => l.href === e.target.value);
                      setHref(e.target.value);
                      setCtaLabel(picked?.cta || "");
                    }}
                    style={{ color: "var(--text-primary)" }}
                    className="w-full rounded-xl bg-base border border-default px-3 py-2.5 text-xs sm:text-sm font-semibold focus:outline-none focus:border-blue-500"
                  >
                    {QUICK_LINKS.map((l) => (
                      <option key={l.label} value={l.href}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {target === "SPECIFIC" && (
                <div>
                  <label className="text-[10px] font-bold text-muted uppercase tracking-widest block mb-1.5">
                    Target User UID
                  </label>
                  <input
                    type="text"
                    value={targetUid}
                    onChange={(e) => setTargetUid(e.target.value)}
                    placeholder="Paste Firebase user UID"
                    style={{ color: "var(--text-primary)" }}
                    className="w-full rounded-xl bg-base border border-default px-3.5 py-2.5 text-xs font-mono focus:outline-none focus:border-blue-500"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 shadow-xs"
              >
                {isSubmitting ? (
                  <LoadingSpinner className="w-5 h-5 border-white" />
                ) : (
                  <>
                    <i className="las la-paper-plane text-lg" />
                    <span>Publish Notification</span>
                  </>
                )}
              </button>
            </form>
          </div>

          {/* Broadcast History */}
          <div className="rounded-2xl bg-surface border border-default overflow-hidden shadow-sm flex flex-col">
            <div className="px-5 py-4 border-b border-default bg-elevated/60 flex items-center justify-between gap-2 flex-wrap">
              <h2
                style={{ color: "var(--text-primary)" }}
                className="text-base font-bold flex items-center gap-2"
              >
                <i className="las la-history text-secondary" />
                Sent History ({broadcasts.length})
              </h2>
              {broadcasts.some((b) => b.category === "custom") && (
                <button
                  type="button"
                  onClick={handleDeleteAllCustom}
                  className="px-2.5 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/25 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <i className="las la-trash text-sm" />
                  <span>Delete Custom</span>
                </button>
              )}
            </div>

            <div className="overflow-y-auto flex-1 p-4 space-y-3 max-h-[600px]">
              {loading ? (
                <div className="flex justify-center p-12">
                  <LoadingSpinner className="w-8 h-8 border-blue-500" />
                </div>
              ) : broadcasts.length === 0 ? (
                <div className="text-center text-secondary py-12 text-xs">
                  No notifications sent yet.
                </div>
              ) : (
                broadcasts.map((b) => (
                  <div
                    key={b.id}
                    className={`rounded-xl bg-base border border-default p-4 space-y-2.5 ${
                      b.is_active === false ? "opacity-60" : ""
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                          <span
                            className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${categoryBadge(
                              b.category
                            )}`}
                          >
                            {CATEGORY_LABELS[b.category]}
                          </span>
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-elevated text-secondary border border-default">
                            {b.target}
                          </span>
                        </div>
                        <h3
                          style={{ color: "var(--text-primary)" }}
                          className="font-bold text-sm"
                        >
                          {b.title}
                        </h3>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleBroadcastActive(b)}
                          className={`px-2 py-1 rounded-lg text-[10px] font-bold border cursor-pointer ${
                            b.is_active === false
                              ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25"
                              : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25"
                          }`}
                        >
                          {b.is_active === false ? "Paused" : "Active"}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteBroadcast(b.id)}
                          aria-label="Delete notification"
                          title="Delete notification"
                          className="px-2 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/25 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <i className="las la-trash text-xs" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </div>

                    <p className="text-xs text-secondary leading-relaxed">{b.message}</p>

                    <div className="flex items-center justify-between text-[10px] text-muted pt-2 border-t border-subtle font-mono">
                      <span>{new Date(b.created_at).toLocaleString()}</span>
                      <span>by {b.sender}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Predefined & Auto-IPO Alerts Tab */
        <div className="space-y-4">
          <div className="rounded-2xl bg-blue-500/10 border border-blue-500/25 p-4 text-xs text-secondary leading-relaxed">
            <strong style={{ color: "var(--text-primary)" }}>How predefined alerts work:</strong>{" "}
            Enabled templates automatically show in-app to active users on their schedule (once per day/week, no duplicate spam). IPO Opening &amp; Closing templates pull{" "}
            <strong style={{ color: "var(--text-primary)" }}>live IPO dates, subscription multiples, and GMP</strong>{" "}
            directly from your IPO feed. You can also trigger any alert right now using{" "}
            <strong style={{ color: "var(--text-primary)" }}>Send Now</strong>.
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {templates.map((tpl) => (
              <div
                key={tpl.id}
                className={`rounded-2xl bg-surface border border-default p-5 space-y-3.5 transition-opacity ${
                  tpl.enabled ? "" : "opacity-65"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${categoryBadge(
                          tpl.category
                        )}`}
                      >
                        {CATEGORY_LABELS[tpl.category]}
                      </span>
                      {tpl.is_live_ipo && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/25">
                          Live Feed
                        </span>
                      )}
                    </div>
                    <h3
                      style={{ color: "var(--text-primary)" }}
                      className="text-sm sm:text-base font-bold"
                    >
                      {tpl.title}
                    </h3>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleToggleTemplate(tpl)}
                    className={`px-3 py-1 rounded-full text-[11px] font-bold border cursor-pointer shrink-0 ${
                      tpl.enabled
                        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                        : "bg-elevated text-secondary border-default"
                    }`}
                  >
                    {tpl.enabled ? "On" : "Off"}
                  </button>
                </div>

                <p className="text-xs text-secondary leading-relaxed">{tpl.message}</p>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-subtle">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold text-muted uppercase">Schedule:</span>
                    <select
                      value={tpl.frequency}
                      onChange={(e) =>
                        handleChangeTemplateFreq(
                          tpl,
                          e.target.value as "daily" | "weekdays" | "weekly"
                        )
                      }
                      style={{ color: "var(--text-primary)" }}
                      className="rounded-lg bg-base border border-default px-2 py-1 text-[11px] font-semibold focus:outline-none focus:border-blue-500"
                    >
                      <option value="daily">Daily</option>
                      <option value="weekdays">Weekdays</option>
                      <option value="weekly">Weekly</option>
                    </select>
                  </div>

                  <button
                    type="button"
                    disabled={sendingTplId === tpl.id}
                    onClick={() => handleSendTemplateNow(tpl)}
                    className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {sendingTplId === tpl.id ? (
                      <LoadingSpinner className="w-3.5 h-3.5 text-white" />
                    ) : (
                      <i className="las la-paper-plane text-xs" />
                    )}
                    <span>Send Now</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
