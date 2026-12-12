"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/firebase/authContext";
import { useSubscriptionExpiry } from "@/hooks/useSubscriptionExpiry";
import { PRICING_PLANS, PricingPlan, fetchDynamicPricingConfig, getDefaultDynamicPlans } from "@/lib/pricingConfig";
import { Button } from "@/components/ui/Button";

export const PlanStatusCard = () => {
  const { userDoc, tier: authTier } = useAuth();
  const { daysRemaining, isExpired, isLifetime } = useSubscriptionExpiry(userDoc);
  const [plans, setPlans] = useState<PricingPlan[]>(() => getDefaultDynamicPlans());

  useEffect(() => {
    fetchDynamicPricingConfig().then((cfg) => setPlans(cfg.plans)).catch(() => {});
  }, []);

  const rawTier = (userDoc?.subscription_tier || authTier || "free").toLowerCase();
  const matchedPlan = plans.find((p) => p.id.toLowerCase() === rawTier);
  const planName = matchedPlan?.name || PRICING_PLANS[rawTier]?.name || rawTier.toUpperCase();
  const activeTier = rawTier || "free";

  const statusText =
    activeTier === "free"
      ? "Free tier"
      : isLifetime
      ? "Lifetime access"
      : isExpired
      ? "Plan expired"
      : `${daysRemaining} days remaining`;

  return (
    <div className="rounded-xl bg-surface border border-default px-4 py-3 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <div className="w-8 h-8 rounded-lg bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
          {activeTier === "free" ? (
            <svg className="w-4 h-4 text-blue-600 dark:text-blue-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polygon points="12 2 2 7 12 12 22 7 12 2" />
              <polyline points="2 17 12 22 22 17" />
              <polyline points="2 12 12 17 22 12" />
            </svg>
          ) : (
            <svg className="w-4 h-4 text-blue-600 dark:text-blue-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 3h12l4 6-10 13L2 9Z" />
              <path d="M11 3 8 9l4 13 4-13-3-6" />
              <path d="M2 9h20" />
            </svg>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-bold text-primary">{planName} Plan</span>
          <span className="text-xs text-muted">·</span>
          <span
            className={`text-xs font-medium ${
              isExpired && activeTier !== "free"
                ? "text-rose-600 dark:text-rose-400"
                : "text-secondary"
            }`}
          >
            {statusText}
          </span>
        </div>
      </div>

      <Link href="/pricing">
        <Button variant="outline" size="sm" className="text-xs font-semibold">
          {activeTier === "elite" ? "View Plans" : "Upgrade"}
        </Button>
      </Link>
    </div>
  );
};
