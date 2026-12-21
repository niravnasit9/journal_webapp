export type BroadcastCategory = "trade_logs" | "ipo" | "custom";
export type BroadcastSeverity = "info" | "success" | "warning" | "danger";
export type BroadcastTarget = "ALL" | "FREE" | "PRO_ELITE" | "SPECIFIC";

export interface BroadcastDoc {
  id: string;
  title: string;
  message: string;
  category: BroadcastCategory;
  severity: BroadcastSeverity;
  target: BroadcastTarget;
  target_uid?: string;
  href?: string;
  cta_label?: string;
  sender: string;
  is_active?: boolean;
  created_at: string;
  reach_count?: number;
}

export interface NotificationTemplate {
  id: string;
  key: string;
  title: string;
  message: string;
  category: BroadcastCategory;
  severity: BroadcastSeverity;
  href?: string;
  cta_label?: string;
  schedule_label: string;
  frequency: "daily" | "weekdays" | "weekly";
  enabled: boolean;
  is_live_ipo?: boolean;
  updated_at?: string;
}

export const CATEGORY_LABELS: Record<BroadcastCategory, string> = {
  trade_logs: "Trade Logs",
  ipo: "IPO",
  custom: "Custom",
};

export const DEFAULT_TEMPLATES: Omit<NotificationTemplate, "id">[] = [
  {
    key: "trade_log_daily",
    title: "Log Today's Trades",
    message:
      "Take 2 minutes to log your executed trades, entry/exit notes, and screenshots while the setup is fresh.",
    category: "trade_logs",
    severity: "info",
    href: "/dashboard/trades",
    cta_label: "Log Trades",
    schedule_label: "Daily reminder",
    frequency: "weekdays",
    enabled: true,
  },
  {
    key: "trade_log_weekly_review",
    title: "Weekly Trade Review",
    message:
      "Review this week's logged trades, tag any untagged setups, and check what worked best.",
    category: "trade_logs",
    severity: "success",
    href: "/dashboard/trades",
    cta_label: "Review Trades",
    schedule_label: "Weekly (Sun/Sat)",
    frequency: "weekly",
    enabled: true,
  },
  {
    key: "ipo_opening_today",
    title: "IPO Opening Today",
    message:
      "New IPO bidding opens today. Check price band, issue size, and live GMP before applying.",
    category: "ipo",
    severity: "success",
    href: "/dashboard/ipos",
    cta_label: "View Live IPOs",
    schedule_label: "Auto-check on IPO open day",
    frequency: "daily",
    enabled: true,
    is_live_ipo: true,
  },
  {
    key: "ipo_closing_today",
    title: "IPO Closing Today — Check Live Subscriptions",
    message:
      "Final day to apply before 5:00 PM IST. Review live subscription multiples, allotment chances, and GMP.",
    category: "ipo",
    severity: "warning",
    href: "/dashboard/ipos",
    cta_label: "Check Subscriptions",
    schedule_label: "Auto-check on IPO close day",
    frequency: "daily",
    enabled: true,
    is_live_ipo: true,
  },
  {
    key: "ipo_allotment_check",
    title: "Check IPO Allotment Status",
    message:
      "Recent IPO allotments may be out. Check all your saved family PANs at once in the Allotment Checker.",
    category: "ipo",
    severity: "info",
    href: "/dashboard/ipos/allotment",
    cta_label: "Check Allotment",
    schedule_label: "Daily check",
    frequency: "daily",
    enabled: true,
  },
];

export function matchesBroadcastTarget(
  doc: Partial<BroadcastDoc>,
  uid: string,
  tier?: string | null
): boolean {
  if (doc.is_active === false) return false;
  const target = doc.target || "ALL";
  if (target === "ALL") return true;
  const normTier = (tier || "free").toLowerCase();
  if (target === "FREE") return normTier === "free";
  if (target === "PRO_ELITE") return normTier === "pro" || normTier === "elite";
  if (target === "SPECIFIC") return Boolean(doc.target_uid && doc.target_uid === uid);
  return true;
}

export function normalizeBroadcastCategory(raw?: string): BroadcastCategory {
  const s = (raw || "").toLowerCase();
  if (s.includes("ipo")) return "ipo";
  if (s.includes("trade")) return "trade_logs";
  return "custom";
}

function getReadKey(uid: string) {
  return `pp_read_notifs_${uid}`;
}

function getSeenToastKey(uid: string) {
  return `pp_seen_toast_notifs_${uid}`;
}

export function getReadNotifIds(uid: string): Set<string> {
  if (typeof window === "undefined" || !uid) return new Set();
  try {
    const raw = localStorage.getItem(getReadKey(uid));
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

export function markNotifIdsRead(uid: string, ids: string[]) {
  if (typeof window === "undefined" || !uid || ids.length === 0) return;
  try {
    const set = getReadNotifIds(uid);
    ids.forEach((id) => set.add(id));
    // Cap size so localStorage stays lean
    const trimmed = Array.from(set).slice(-300);
    localStorage.setItem(getReadKey(uid), JSON.stringify(trimmed));
    window.dispatchEvent(new Event("pp-notifs-updated"));
  } catch {
    // ignore
  }
}

export function getSeenToastIds(uid: string): Set<string> {
  if (typeof window === "undefined" || !uid) return new Set();
  try {
    const raw = localStorage.getItem(getSeenToastKey(uid));
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

export function markToastSeen(uid: string, id: string) {
  if (typeof window === "undefined" || !uid || !id) return;
  try {
    const set = getSeenToastIds(uid);
    set.add(id);
    localStorage.setItem(getSeenToastKey(uid), JSON.stringify(Array.from(set).slice(-200)));
  } catch {
    // ignore
  }
}

/**
 * Helper to extract IPOs opening today or closing today from /api/ipos response.
 */
export function extractTodayIpoAlerts(ipos: any[]): {
  openingToday: any[];
  closingToday: any[];
} {
  const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }); // YYYY-MM-DD

  const toIstDateKey = (raw?: string): string | null => {
    if (!raw || raw === "TBA" || raw === "--") return null;
    const ms = Date.parse(raw);
    if (!Number.isFinite(ms)) return null;
    return new Date(ms).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  };

  const openingToday: any[] = [];
  const closingToday: any[] = [];

  for (const ipo of ipos || []) {
    const status = String(ipo?.status || "").toLowerCase();
    const openKey = toIstDateKey(ipo?.openDate);
    const closeKey = toIstDateKey(ipo?.closeDate);

    if (openKey === todayStr && status !== "listed" && status !== "closed" && status !== "allotment out") {
      openingToday.push(ipo);
    }
    if (
      (closeKey === todayStr || status === "closing today") &&
      status !== "listed" &&
      status !== "allotment out"
    ) {
      closingToday.push(ipo);
    }
  }

  return { openingToday, closingToday };
}

export function getIpoDetailHref(ipo: any): string {
  const key = String(ipo?.symbol || ipo?.name || "").trim();
  return key ? `/dashboard/ipos/${encodeURIComponent(key)}` : "/dashboard/ipos";
}

export function getIpoSlug(ipo: any): string {
  return String(ipo?.symbol || ipo?.name || "ipo")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 40);
}

function formatSubsTimes(raw?: string): string {
  const s = String(raw || "").trim();
  if (!s || s === "--" || s === "-" || s === "0.00x" || s === "0x") return "0.00";
  return s.replace(/x$/i, "").trim();
}

export function buildSingleIpoAlert(
  ipo: any,
  mode: "open" | "close"
): {
  title: string;
  message: string;
  href: string;
  ctaLabel: string;
  slug: string;
  subsTotal?: string;
  subsQib?: string;
  subsNii?: string;
  subsRiis?: string;
} {
  const name = String(ipo?.name || "IPO").trim();
  const gmp = ipo?.gmp && ipo.gmp !== "--" ? `GMP: ${ipo.gmp}` : "";
  const price =
    ipo?.priceRange && ipo.priceRange !== "--" ? `Price: ${ipo.priceRange}` : "";
  const size =
    ipo?.issueSize && ipo.issueSize !== "--" ? `Size: ${ipo.issueSize}` : "";

  if (mode === "close") {
    const total = formatSubsTimes(ipo?.subs || ipo?.subscription);
    const qib = formatSubsTimes(ipo?.subsQib);
    const nii = formatSubsTimes(ipo?.subsNii);
    const riis = formatSubsTimes(ipo?.subsRetail);

    return {
      title: name,
      message: `Final subscription is subscribed by ${total} times\nQIB: ${qib}x  •  NII: ${nii}x  •  RIIs: ${riis}x`,
      href: getIpoDetailHref(ipo),
      ctaLabel: "View Details",
      slug: getIpoSlug(ipo),
      subsTotal: total,
      subsQib: `${qib}x`,
      subsNii: `${nii}x`,
      subsRiis: `${riis}x`,
    };
  }

  const meta = [price, size, gmp].filter(Boolean).join(" • ");
  return {
    title: `${name} — Opens Today`,
    message: meta
      ? `Bidding opens today. ${meta}`
      : "Bidding opens today. Tap to view full IPO details.",
    href: getIpoDetailHref(ipo),
    ctaLabel: "View Details",
    slug: getIpoSlug(ipo),
  };
}

export function buildIpoAlertSummary(ipoList: any[], mode: "open" | "close"): string {
  const top = ipoList.slice(0, 3);
  const parts = top.map((i) => {
    const name = String(i?.name || "IPO").trim();
    const gmp = i?.gmp && i.gmp !== "--" ? `GMP ${i.gmp}` : "";
    const subs = i?.subs && i.subs !== "--" && i.subs !== "-" ? `Subs ${i.subs}` : "";
    const price = i?.priceRange && i.priceRange !== "--" ? i.priceRange : "";
    if (mode === "close") {
      const meta = [subs, gmp].filter(Boolean).join(", ");
      return meta ? `${name} (${meta})` : name;
    }
    const meta = [price, gmp].filter(Boolean).join(", ");
    return meta ? `${name} (${meta})` : name;
  });
  const extra = ipoList.length > 3 ? ` +${ipoList.length - 3} more` : "";
  return mode === "close"
    ? `Closing today before 5:00 PM IST: ${parts.join(" • ")}${extra}`
    : `Opens for bidding today: ${parts.join(" • ")}${extra}`;
}
