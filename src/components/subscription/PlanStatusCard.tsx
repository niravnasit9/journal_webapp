"use client";

import Link from "next/link";
import { useAuth } from "@/lib/firebase/authContext";
import { useSubscriptionExpiry } from "@/hooks/useSubscriptionExpiry";
import { PRICING_PLANS, Tier } from "@/lib/pricingConfig";
import { Button } from "@/components/ui/Button";

export const PlanStatusCard = () => {
  const { userDoc, tier: authTier } = useAuth();
  const { daysRemaining, isExpired, isLifetime } = useSubscriptionExpiry(userDoc);

  const rawTier = (userDoc?.subscription_tier || authTier || "free").toLowerCase();
  const activeTier: Tier =
    rawTier === "starter" || rawTier === "pro" || rawTier === "elite" ? rawTier : "free";

  const plan = PRICING_PLANS[activeTier] || PRICING_PLANS.free;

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
          <i className={`las ${activeTier === "free" ? "la-layer-group" : "la-gem"} text-base`} />
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-bold text-primary">{plan.name} Plan</span>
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
