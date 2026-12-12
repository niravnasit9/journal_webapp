export type BillingInterval = "monthly" | "quarterly" | "halfYearly" | "yearly" | "lifetime";

export interface BillingIntervalMeta {
  id: BillingInterval;
  label: string;
  shortLabel: string;
  suffix: string;
  months: number; // 0 = lifetime
}

export const BILLING_INTERVALS: Record<BillingInterval, BillingIntervalMeta> = {
  monthly: { id: "monthly", label: "Monthly", shortLabel: "Monthly", suffix: "/mo", months: 1 },
  quarterly: { id: "quarterly", label: "Quarterly", shortLabel: "3 Months", suffix: "/qtr", months: 3 },
  halfYearly: { id: "halfYearly", label: "Half-Yearly", shortLabel: "6 Months", suffix: "/6mo", months: 6 },
  yearly: { id: "yearly", label: "Yearly", shortLabel: "Annual", suffix: "/yr", months: 12 },
  lifetime: { id: "lifetime", label: "Lifetime", shortLabel: "One-Time", suffix: "one-time", months: 0 },
};

export interface PricingConfigSettings {
  enabledIntervals: BillingInterval[];
  inrRate: number;
  autoInrRate?: boolean;
}

export const DEFAULT_PRICING_SETTINGS: PricingConfigSettings = {
  enabledIntervals: ["monthly", "yearly"],
  inrRate: 85,
  autoInrRate: true,
};

export interface PlanFeature {
  name: string;
  included: boolean;
}

export interface PricingPlan {
  id: string;
  name: string;
  description: string;
  isActive?: boolean;
  isFree?: boolean;
  sortOrder?: number;
  badgeText?: string;
  priceMonthly?: number;
  priceYearly?: number;
  prices?: Partial<Record<BillingInterval, number>>;
  pricesInr?: Partial<Record<BillingInterval, number>>;
  isPopular?: boolean;
  features: PlanFeature[];
  buttonText: string;
  buttonAction: string;
}

export const PRICING_PLANS: Record<string, PricingPlan> = {
  free: {
    id: "free",
    name: "Base",
    description: "Perfect for beginners testing the waters.",
    features: [
      { name: "Manual Trade Logging", included: true },
      { name: "Up to 3 Strategies", included: true },
      { name: "Basic Analytics Calendar", included: true },
      { name: "Automated Broker Sync", included: false },
      { name: "AI Edge Discovery", included: false },
      { name: "Video Uploads", included: false },
    ],
    buttonText: "Start Free",
    buttonAction: "/dashboard"
  },
  starter: {
    id: "starter",
    name: "Starter",
    description: "For disciplined traders scaling their edge.",
    priceMonthly: 15,
    priceYearly: 144, // Equivalent to 12/month
    features: [
      { name: "Manual Trade Logging", included: true },
      { name: "Unlimited Strategies", included: true },
      { name: "Advanced Analytics", included: true },
      { name: "Pre-Trade Strict Checklist", included: true },
      { name: "Automated Broker Sync", included: false },
      { name: "Video Uploads", included: false },
    ],
    buttonText: "Upgrade to Starter",
    buttonAction: "/checkout/starter"
  },
  pro: {
    id: "pro",
    name: "Pro",
    description: "The complete suite for professional traders.",
    priceMonthly: 39,
    priceYearly: 348, // Equivalent to 29/month
    isPopular: true,
    features: [
      { name: "Unlimited Strategies", included: true },
      { name: "Advanced Analytics", included: true },
      { name: "Pre-Trade Strict Checklist", included: true },
      { name: "Automated Broker Sync", included: true },
      { name: "Strategy Backtesting Engine", included: true },
      { name: "AI Edge Discovery", included: false },
    ],
    buttonText: "Upgrade to Pro",
    buttonAction: "/checkout/pro"
  },
  elite: {
    id: "elite",
    name: "Elite",
    description: "Maximum performance, AI insights, and unlimited media.",
    priceMonthly: 99,
    priceYearly: 948, // Equivalent to 79/month
    features: [
      { name: "Automated Broker Sync", included: true },
      { name: "Strategy Backtesting Engine", included: true },
      { name: "AI Edge Discovery", included: true },
      { name: "AI Trade Sentiment Analysis", included: true },
      { name: "Unlimited Video Uploads", included: true },
      { name: "1-on-1 Trading Psychologist", included: true },
    ],
    buttonText: "Go Elite",
    buttonAction: "/checkout/elite"
  }
};

export const getPricingPlanList = (): PricingPlan[] => {
  return [PRICING_PLANS.free, PRICING_PLANS.starter, PRICING_PLANS.pro, PRICING_PLANS.elite];
};

const PLAN_ORDER: Tier[] = ["free", "starter", "pro", "elite"];

/**
 * Merges Firestore-stored plan overrides onto the default PRICING_PLANS.
 */
export function mergePricingPlans(
  overrides?: Record<string, Partial<PricingPlan>> | null
): Record<string, PricingPlan> {
  const merged: Record<string, PricingPlan> = {};
  for (const key of PLAN_ORDER) {
    const base = PRICING_PLANS[key];
    const over = overrides?.[key];
    if (!over) {
      merged[key] = { ...base, features: base.features.map((f) => ({ ...f })) };
      continue;
    }
    merged[key] = {
      ...base,
      name: typeof over.name === "string" && over.name.trim() ? over.name.trim() : base.name,
      description:
        typeof over.description === "string" && over.description.trim()
          ? over.description.trim()
          : base.description,
      priceMonthly:
        key === "free"
          ? undefined
          : typeof over.priceMonthly === "number" && !Number.isNaN(over.priceMonthly)
          ? Math.max(0, over.priceMonthly)
          : base.priceMonthly,
      priceYearly:
        key === "free"
          ? undefined
          : typeof over.priceYearly === "number" && !Number.isNaN(over.priceYearly)
          ? Math.max(0, over.priceYearly)
          : base.priceYearly,
      isPopular: typeof over.isPopular === "boolean" ? over.isPopular : Boolean(base.isPopular),
      buttonText:
        typeof over.buttonText === "string" && over.buttonText.trim()
          ? over.buttonText.trim()
          : base.buttonText,
      buttonAction: base.buttonAction,
      features:
        Array.isArray(over.features) && over.features.length > 0
          ? over.features
              .filter((f) => f && typeof f.name === "string" && f.name.trim().length > 0)
              .map((f) => ({ name: f.name.trim(), included: Boolean(f.included) }))
          : base.features.map((f) => ({ ...f })),
    };
  }
  return merged;
}

export function normalizePlan(raw: Partial<PricingPlan>, fallbackIndex = 0): PricingPlan {
  const id = (raw.id || `plan-${fallbackIndex}`).trim().toLowerCase();
  const isFree = Boolean(raw.isFree ?? id === "free");

  const prices: Partial<Record<BillingInterval, number>> = {};
  const pricesInr: Partial<Record<BillingInterval, number>> = {};
  if (!isFree) {
    const monthly = raw.prices?.monthly ?? raw.priceMonthly;
    const quarterly = raw.prices?.quarterly;
    const halfYearly = raw.prices?.halfYearly;
    const yearly = raw.prices?.yearly ?? raw.priceYearly;
    const lifetime = raw.prices?.lifetime;

    if (typeof monthly === "number" && !Number.isNaN(monthly)) prices.monthly = Math.max(0, monthly);
    if (typeof quarterly === "number" && !Number.isNaN(quarterly)) prices.quarterly = Math.max(0, quarterly);
    if (typeof halfYearly === "number" && !Number.isNaN(halfYearly)) prices.halfYearly = Math.max(0, halfYearly);
    if (typeof yearly === "number" && !Number.isNaN(yearly)) prices.yearly = Math.max(0, yearly);
    if (typeof lifetime === "number" && !Number.isNaN(lifetime)) prices.lifetime = Math.max(0, lifetime);

    (["monthly", "quarterly", "halfYearly", "yearly", "lifetime"] as BillingInterval[]).forEach((k) => {
      const inrVal = raw.pricesInr?.[k];
      if (typeof inrVal === "number" && !Number.isNaN(inrVal) && inrVal > 0) {
        pricesInr[k] = Math.round(inrVal);
      }
    });
  }

  const normalized: PricingPlan = {
    id,
    name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : id.toUpperCase(),
    description: typeof raw.description === "string" ? raw.description.trim() : "",
    isActive: raw.isActive !== false,
    isFree,
    sortOrder: typeof raw.sortOrder === "number" ? raw.sortOrder : fallbackIndex,
    isPopular: Boolean(raw.isPopular),
    prices,
    pricesInr,
    buttonText:
      typeof raw.buttonText === "string" && raw.buttonText.trim()
        ? raw.buttonText.trim()
        : isFree
        ? "Start Free"
        : `Upgrade to ${raw.name || id}`,
    buttonAction:
      typeof raw.buttonAction === "string" && raw.buttonAction.trim()
        ? raw.buttonAction.trim()
        : isFree
        ? "/dashboard"
        : `/checkout/${id}`,
    features: Array.isArray(raw.features)
      ? raw.features
          .filter((f) => f && typeof f.name === "string" && f.name.trim().length > 0)
          .map((f) => ({ name: f.name.trim(), included: Boolean(f.included) }))
      : [],
  };

  if (typeof raw.badgeText === "string" && raw.badgeText.trim()) {
    normalized.badgeText = raw.badgeText.trim();
  }
  if (typeof prices.monthly === "number") {
    normalized.priceMonthly = prices.monthly;
  }
  if (typeof prices.yearly === "number") {
    normalized.priceYearly = prices.yearly;
  }

  return normalized;
}

export function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, any> = {};
    Object.entries(value as Record<string, any>).forEach(([k, v]) => {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    });
    return out as T;
  }
  return value;
}

export function getDefaultDynamicPlans(): PricingPlan[] {
  return PLAN_ORDER.map((key, idx) =>
    normalizePlan(
      {
        ...PRICING_PLANS[key],
        isActive: true,
        isFree: key === "free",
        sortOrder: idx,
        prices:
          key === "free"
            ? {}
            : {
                monthly: PRICING_PLANS[key].priceMonthly,
                yearly: PRICING_PLANS[key].priceYearly,
              },
      },
      idx
    )
  );
}

/**
 * Fetches the live USD -> INR exchange rate from /api/fx/usd-inr.
 */
export async function fetchLiveUsdInrRate(): Promise<number | null> {
  if (typeof window === "undefined") return null;
  try {
    const res = await fetch("/api/fx/usd-inr");
    if (!res.ok) return null;
    const data = await res.json();
    if (typeof data?.rate === "number" && data.rate > 40 && data.rate < 200) {
      return data.rate;
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Fetches full dynamic pricing plans & interval settings from Firestore (`settings/pricing_plans`),
 * supporting runtime creation, editing, toggling (on/off), deletion, and custom intervals.
 */
export async function fetchDynamicPricingConfig(): Promise<{
  plans: PricingPlan[];
  settings: PricingConfigSettings;
}> {
  let plans: PricingPlan[] = getDefaultDynamicPlans();
  let settings: PricingConfigSettings = { ...DEFAULT_PRICING_SETTINGS };

  try {
    const { doc, getDoc } = await import("firebase/firestore");
    const { db } = await import("@/lib/firebase/config");
    const snap = await getDoc(doc(db, "settings", "pricing_plans"));
    if (snap.exists()) {
      const data = snap.data();
      const rawPlans = data?.plansList || data?.plans;

      if (Array.isArray(rawPlans)) {
        plans = rawPlans.map((p, idx) => normalizePlan(p, idx));
      } else if (rawPlans && typeof rawPlans === "object") {
        const merged = mergePricingPlans(rawPlans);
        plans = PLAN_ORDER.map((k, idx) => normalizePlan({ ...merged[k], sortOrder: idx }, idx));
      }

      plans.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));

      const validIntervals = (Array.isArray(data?.settings?.enabledIntervals)
        ? data.settings.enabledIntervals.filter((x: string) => x in BILLING_INTERVALS)
        : DEFAULT_PRICING_SETTINGS.enabledIntervals) as BillingInterval[];

      settings = {
        enabledIntervals: validIntervals.length > 0 ? validIntervals : DEFAULT_PRICING_SETTINGS.enabledIntervals,
        inrRate:
          typeof data?.settings?.inrRate === "number" && data.settings.inrRate > 0
            ? data.settings.inrRate
            : DEFAULT_PRICING_SETTINGS.inrRate,
        autoInrRate: data?.settings?.autoInrRate !== false,
      };
    }
  } catch (err) {
    console.warn("Using default dynamic pricing config:", err);
  }

  if (settings.autoInrRate !== false) {
    const liveRate = await fetchLiveUsdInrRate();
    if (liveRate !== null) {
      settings = { ...settings, inrRate: liveRate };
    }
  }

  return { plans, settings };
}

/**
 * Fetches live plan configuration from Firestore (`settings/pricing_plans`),
 * falling back cleanly to default PRICING_PLANS.
 */
export async function fetchMergedPricingPlans(): Promise<Record<string, PricingPlan>> {
  try {
    const { doc, getDoc } = await import("firebase/firestore");
    const { db } = await import("@/lib/firebase/config");
    const snap = await getDoc(doc(db, "settings", "pricing_plans"));
    if (snap.exists()) {
      const data = snap.data();
      return mergePricingPlans(data?.plans || data);
    }
  } catch (err) {
    console.warn("Using default pricing plans (Firestore fetch skipped/failed):", err);
  }
  return mergePricingPlans(null);
}

export type Tier = 'free' | 'starter' | 'pro' | 'elite';

export interface TierPermissions {
  maxStrategies: number;
  autoBrokerSync: boolean;
  preTradeChecklist: boolean;
  analyticsLevel: 'basic' | 'advanced';
  aiEdgeDiscovery: boolean;
  aiTradeSentiment: boolean;
  backtestingEngine: boolean;
  videoUploads: 'none' | 'standard' | 'unlimited';
  psychologistBooking: boolean;
  mfeMaeAnalytics: boolean;
  macroNewsOverlay: boolean;
  propFirmGuardian: boolean;
  aiTiltAnalysis: 'none' | 'basic' | 'full';
  playbookAbTesting: boolean;
  publicTrackRecord: boolean;
}

export const TIER_PERMISSIONS: Record<Tier, TierPermissions> = {
  free: {
    maxStrategies: 1,
    autoBrokerSync: false,
    preTradeChecklist: false,
    analyticsLevel: 'basic',
    aiEdgeDiscovery: false,
    aiTradeSentiment: false,
    backtestingEngine: false,
    videoUploads: 'none',
    psychologistBooking: false,
    mfeMaeAnalytics: false,
    macroNewsOverlay: false,
    propFirmGuardian: false,
    aiTiltAnalysis: 'none',
    playbookAbTesting: false,
    publicTrackRecord: false,
  },
  starter: {
    maxStrategies: 3,
    autoBrokerSync: true,
    preTradeChecklist: true,
    analyticsLevel: 'basic',
    aiEdgeDiscovery: false,
    aiTradeSentiment: false,
    backtestingEngine: false,
    videoUploads: 'none',
    psychologistBooking: false,
    mfeMaeAnalytics: false,
    macroNewsOverlay: true,
    propFirmGuardian: false,
    aiTiltAnalysis: 'none',
    playbookAbTesting: false,
    publicTrackRecord: false,
  },
  pro: {
    maxStrategies: Infinity,
    autoBrokerSync: true,
    preTradeChecklist: true,
    analyticsLevel: 'advanced',
    aiEdgeDiscovery: true,
    aiTradeSentiment: false,
    backtestingEngine: false,
    videoUploads: 'standard',
    psychologistBooking: false,
    mfeMaeAnalytics: true,
    macroNewsOverlay: true,
    propFirmGuardian: true,
    aiTiltAnalysis: 'basic',
    playbookAbTesting: true,
    publicTrackRecord: true,
  },
  elite: {
    maxStrategies: Infinity,
    autoBrokerSync: true,
    preTradeChecklist: true,
    analyticsLevel: 'advanced',
    aiEdgeDiscovery: true,
    aiTradeSentiment: true,
    backtestingEngine: true,
    videoUploads: 'unlimited',
    psychologistBooking: true,
    mfeMaeAnalytics: true,
    macroNewsOverlay: true,
    propFirmGuardian: true,
    aiTiltAnalysis: 'full',
    playbookAbTesting: true,
    publicTrackRecord: true,
  },
};
