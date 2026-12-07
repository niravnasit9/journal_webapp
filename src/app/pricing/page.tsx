"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/firebase/authContext";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import { getPricingPlanList } from "@/lib/pricingConfig";
import { db } from "@/lib/firebase/config";
import { doc, getDoc, collection, getDocs, query, where } from "firebase/firestore";
import { AutoDiscount, CouponCode } from "@/lib/firebase/schema";
import Logo from "@/components/ui/Logo";

const allPlans = getPricingPlanList();
// Render all 4 plans (Free, Starter, Pro, Elite)
const pricingPlans = allPlans;

export default function PricingPage() {
  const { user, tier, loading } = useAuth();
  const router = useRouter();
  const [billingCycle, setBillingCycle] = useState<"monthly" | "yearly">("yearly");
  const [currency, setCurrency] = useState<"USD" | "INR">("USD");
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [currentTier, setCurrentTier] = useState<string>("free");
  const [globalSettings, setGlobalSettings] = useState<any>(null);
  const [autoDiscounts, setAutoDiscounts] = useState<AutoDiscount[]>([]);
  
  // Coupon State
  const [couponCodeInput, setCouponCodeInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<CouponCode | null>(null);
  const [isApplyingPromo, setIsApplyingPromo] = useState(false);
  const [promoError, setPromoError] = useState<string | null>(null);

  useEffect(() => {
    if (user && tier) {
      setCurrentTier(tier.toLowerCase());
    }
  }, [user, tier]);

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const docRef = doc(db, "settings", "global");
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          setGlobalSettings(docSnap.data());
        }
        
        const autoSnap = await getDocs(collection(db, "auto_discounts"));
        const autos = autoSnap.docs.map(d => ({ id: d.id, ...d.data() } as AutoDiscount)).filter(a => a.is_active);
        setAutoDiscounts(autos);
      } catch (e) {
        console.error("Failed to load settings", e);
      }
    };
    fetchSettings();
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen bg-surface flex items-center justify-center">
        <LoadingSpinner className="w-12 h-12 border-[4px]" />
      </div>
    );
  }

  const handleApplyCoupon = async () => {
    if (!couponCodeInput.trim()) {
      setPromoError("Please enter a code");
      return;
    }
    
    setIsApplyingPromo(true);
    setPromoError(null);
    
    try {
      const q = query(
        collection(db, "coupon_codes"),
        where("code", "==", couponCodeInput.trim().toUpperCase())
      );
      const snapshot = await getDocs(q);
      
      if (snapshot.empty) {
        setPromoError("Invalid or expired code");
        setAppliedCoupon(null);
      } else {
        const coupon = { id: snapshot.docs[0].id, ...snapshot.docs[0].data() } as CouponCode;
        if (!coupon.is_active) {
          setPromoError("This code is no longer active");
          setAppliedCoupon(null);
        } else {
          setAppliedCoupon(coupon);
          setCouponCodeInput("");
        }
      }
    } catch (e) {
      setPromoError("Error verifying code");
    } finally {
      setIsApplyingPromo(false);
    }
  };

  const getButtonAccent = (id: string, isCurrent: boolean) => {
    if (isCurrent) return 'bg-elevated border border-default text-muted cursor-not-allowed';
    switch(id) {
      case 'free': return 'bg-transparent border border-strong text-primary hover:bg-surface';
      case 'pro': return 'bg-blue-600 text-white hover:bg-blue-500 shadow-sm border border-blue-500';
      case 'elite': return 'bg-transparent border border-strong text-primary hover:bg-surface';
      default: return 'bg-transparent border border-strong text-primary hover:bg-surface';
    }
  };

  return (
    <div className="min-h-screen bg-surface font-sans text-primary">
      
      {/* Header */}
      <header className="sticky top-0 z-50 bg-surface/80 backdrop-blur-md border-b border-default">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link href={user ? "/dashboard" : "/"} className="flex items-center gap-3">
            <Logo />
          </Link>
          <div className="flex items-center gap-4">
            {user ? (
              <Link href="/dashboard" className="text-sm font-medium hover:text-blue-500 transition-colors">
                Go to Dashboard
              </Link>
            ) : (
              <Link href="/login" className="text-sm font-medium hover:text-blue-500 transition-colors">
                Sign In
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-6 py-16 md:py-24">
        
        {/* Hero Section */}
        <div className="text-center max-w-3xl mx-auto mb-14">
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight mb-4 text-primary">
            Less than one stop-loss a month to{" "}
            <span className="text-blue-600 dark:text-blue-400">protect your entire edge.</span>
          </h1>
          <p className="text-base sm:text-lg text-secondary">
            Pay securely with Crypto (USDT/USDC/BTC/ETH) for instant activation. Cancel anytime.
          </p>

          {/* Billing & Currency Toggles */}
          <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
            <div className="flex items-center gap-3 bg-elevated border border-default rounded-2xl px-4 py-2">
              <span className={`text-xs sm:text-sm font-semibold ${billingCycle === 'monthly' ? 'text-primary' : 'text-muted'}`}>Monthly</span>
              <button 
                type="button"
                onClick={() => setBillingCycle(billingCycle === 'monthly' ? 'yearly' : 'monthly')}
                className="w-12 h-6 rounded-full bg-surface border border-default relative flex items-center p-1 transition-colors focus:outline-none cursor-pointer"
              >
                <div className={`w-4 h-4 rounded-full bg-blue-600 shadow-sm transform transition-transform duration-300 ${billingCycle === 'yearly' ? 'translate-x-6' : 'translate-x-0'}`}></div>
              </button>
              <span className={`text-xs sm:text-sm font-semibold flex items-center gap-2 ${billingCycle === 'yearly' ? 'text-primary' : 'text-muted'}`}>
                Annual <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-500/30">Save 25%</span>
              </span>
            </div>

            <div className="inline-flex bg-elevated border border-default rounded-2xl p-1 text-xs font-mono font-bold">
              {(["USD", "INR"] as const).map((curr) => (
                <button
                  key={curr}
                  type="button"
                  onClick={() => setCurrency(curr)}
                  className={`px-3 py-1.5 rounded-xl transition-colors cursor-pointer ${
                    currency === curr
                      ? "bg-blue-600 text-white"
                      : "text-secondary hover:text-primary"
                  }`}
                >
                  {curr === "USD" ? "USD ($)" : "INR (₹)"}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Pricing Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 max-w-sm md:max-w-7xl mx-auto mb-16">
          {pricingPlans.map((plan) => {
            const isCurrent = currentTier === plan.id;
            const buttonClass = getButtonAccent(plan.id, isCurrent);
            
            let displayPriceMonthly = plan.priceMonthly;
            let displayPriceYearly = plan.priceYearly;

            if (globalSettings) {
              const ratio = plan.priceYearly! / (plan.priceMonthly! * 12);
              if (plan.id === 'starter' && globalSettings.crypto_price_starter) {
                displayPriceMonthly = globalSettings.crypto_price_starter;
                displayPriceYearly = Math.round(globalSettings.crypto_price_starter * 12 * ratio);
              }
              if (plan.id === 'pro' && globalSettings.crypto_price_pro) {
                displayPriceMonthly = globalSettings.crypto_price_pro;
                displayPriceYearly = Math.round(globalSettings.crypto_price_pro * 12 * ratio);
              }
              if (plan.id === 'elite' && globalSettings.crypto_price_elite) {
                displayPriceMonthly = globalSettings.crypto_price_elite;
                displayPriceYearly = Math.round(globalSettings.crypto_price_elite * 12 * ratio);
              }
            }

            // Find best auto discount
            let bestAuto: AutoDiscount | null = null;
            for (const a of autoDiscounts) {
              const planValid = a.target_plans.includes("ALL") || a.target_plans.includes(plan.id.toUpperCase() as any);
              const userValid = user 
                ? (a.target_users === "ALL" || (Array.isArray(a.target_users) && a.target_users.some(u => u.uid === user.uid)))
                : (a.target_users === "ALL");
              const timeValid = !a.expires_at || new Date(a.expires_at).getTime() > Date.now();
              
              if (planValid && userValid && timeValid) {
                if (!bestAuto || a.discount_pct > bestAuto.discount_pct) {
                  bestAuto = a;
                }
              }
            }
            
            // Check manual coupon applicability
            let manualDiscountPct = 0;
            if (appliedCoupon) {
              const planValid = appliedCoupon.target_plans.includes("ALL") || appliedCoupon.target_plans.includes(plan.id.toUpperCase() as any);
              const userValid = user 
                ? (appliedCoupon.target_users === "ALL" || (Array.isArray(appliedCoupon.target_users) && appliedCoupon.target_users.some(u => u.uid === user.uid)))
                : (appliedCoupon.target_users === "ALL");
              if (planValid && userValid) {
                manualDiscountPct = appliedCoupon.discount_pct;
              }
            }

            const activeDiscountPct = Math.max(bestAuto?.discount_pct || 0, manualDiscountPct);
            const hasDiscount = activeDiscountPct > 0;
            
            let originalPriceMonthly = displayPriceMonthly;
            let originalPriceYearly = displayPriceYearly;
            
            if (hasDiscount) {
              displayPriceMonthly = Math.max(0, displayPriceMonthly! * (1 - (activeDiscountPct / 100)));
              displayPriceYearly = Math.max(0, displayPriceYearly! * (1 - (activeDiscountPct / 100)));
            }

            // Calculate expiration days/hours if applicable (for auto discount only)
            let expiresText = "";
            if (activeDiscountPct === (bestAuto?.discount_pct || 0) && bestAuto?.expires_at) {
              const diffMs = new Date(bestAuto.expires_at).getTime() - Date.now();
              const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
              if (diffDays > 0) expiresText = `Expires in ${diffDays} days!`;
              else {
                const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
                expiresText = `Expires in ${diffHours} hours!`;
              }
            }

            return (
              <div 
                key={plan.id}
                className={`relative flex flex-col bg-elevated rounded-2xl p-6 sm:p-8 transition-all duration-200 border ${
                  plan.isPopular 
                    ? 'border-blue-500/50 shadow-md z-10 lg:scale-105' 
                    : 'border-default'
                }`}
              >
                {plan.isPopular && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-4 py-1 bg-blue-600 text-white text-[10px] font-bold uppercase tracking-widest rounded-full shadow-md">
                    Most Popular
                  </div>
                )}

                <div className="mb-6">
                  <h3 className="text-xl font-bold text-primary mb-2">{plan.name}</h3>
                  <p className="text-sm text-secondary h-10">{plan.description}</p>
                </div>

                <div className="mb-8 font-mono tabular-nums">
                  {plan.id === "free" ? (
                    <div className="flex items-end gap-1">
                      <span className="text-4xl font-bold tracking-tight text-primary">
                        {currency === "INR" ? "₹0" : "$0"}
                      </span>
                      <span className="text-muted text-sm font-sans mb-1">/forever</span>
                    </div>
                  ) : (
                    <div className="flex flex-col">
                      {hasDiscount && (
                        <div className="mb-2">
                          <span className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 text-xs font-sans font-bold uppercase tracking-widest px-2 py-1 rounded">
                            {activeDiscountPct}% OFF {expiresText && `- ${expiresText}`}
                          </span>
                        </div>
                      )}
                      <div className="flex items-end gap-2">
                        {hasDiscount && (
                          <span className="text-2xl font-bold tracking-tight text-secondary line-through mb-1">
                            {currency === "INR"
                              ? `₹${Math.round((billingCycle === 'yearly' ? (originalPriceYearly! / 12) : originalPriceMonthly!) * 85).toLocaleString("en-IN")}`
                              : `$${billingCycle === 'yearly' ? (originalPriceYearly! / 12).toFixed(0) : originalPriceMonthly}`}
                          </span>
                        )}
                        <span className={`text-4xl font-bold tracking-tight ${hasDiscount ? 'text-emerald-600 dark:text-emerald-400' : 'text-primary'}`}>
                          {currency === "INR"
                            ? `₹${Math.round((billingCycle === 'yearly' ? (displayPriceYearly! / 12) : displayPriceMonthly!) * 85).toLocaleString("en-IN")}`
                            : `$${billingCycle === 'yearly' ? (displayPriceYearly! / 12).toFixed(0) : displayPriceMonthly}`}
                        </span>
                        <span className="text-muted text-sm font-sans mb-1">/month</span>
                      </div>
                      <span className="text-xs font-sans text-muted mt-1">
                        {currency === "INR"
                          ? `Billed ${billingCycle === 'yearly' ? 'annually' : 'monthly'} at ₹${Math.round((billingCycle === 'yearly' ? displayPriceYearly! : displayPriceMonthly!) * 85).toLocaleString("en-IN")}`
                          : `Billed ${billingCycle === 'yearly' ? 'annually' : 'monthly'} at $${billingCycle === 'yearly' ? displayPriceYearly : displayPriceMonthly}`}
                      </span>
                    </div>
                  )}
                  {plan.id === "free" && (
                     <p className="text-xs text-transparent mt-1">Spacer</p>
                  )}
                </div>

                {/* Dynamic Features List */}
                <div className="mb-8 flex-1">
                  <ul className="space-y-3.5">
                    {plan.id === "free" && (
                      <>
                        <li className="flex items-start gap-3"><i className="las la-check text-blue-500 mt-0.5"></i><span className="text-sm text-secondary">1 Trading Account (Global or Domestic)</span></li>
                        <li className="flex items-start gap-3"><i className="las la-check text-blue-500 mt-0.5"></i><span className="text-sm text-secondary">Manual &amp; CSV Trade Logging</span></li>
                        <li className="flex items-start gap-3"><i className="las la-check text-blue-500 mt-0.5"></i><span className="text-sm text-secondary">Basic P&amp;L Calendar &amp; KPIs</span></li>
                      </>
                    )}
                    {plan.id === "starter" && (
                      <>
                        <li className="flex items-start gap-3"><i className="las la-check text-blue-500 mt-0.5"></i><span className="text-sm text-secondary">Up to 3 Trading Accounts</span></li>
                        <li className="flex items-start gap-3"><i className="las la-check text-blue-500 mt-0.5"></i><span className="text-sm text-secondary">Unlimited Strategies &amp; Playbooks</span></li>
                        <li className="flex items-start gap-3"><i className="las la-check text-blue-500 mt-0.5"></i><span className="text-sm text-secondary">MFE/MAE &amp; Pre-Trade Checklist</span></li>
                      </>
                    )}
                    {plan.id === "pro" && (
                      <>
                        <li className="flex items-start gap-3"><i className="las la-check text-blue-500 mt-0.5"></i><span className="text-sm text-secondary">Unlimited Global &amp; Domestic Accounts</span></li>
                        <li className="flex items-start gap-3"><i className="las la-check text-blue-500 mt-0.5"></i><span className="text-sm text-secondary">Pyramided Tranches &amp; C2C Breakeven</span></li>
                        <li className="flex items-start gap-3"><i className="las la-check text-blue-500 mt-0.5"></i><span className="text-sm text-secondary">Interactive Trade Replay (/trade/[id])</span></li>
                        <li className="flex items-start gap-3"><i className="las la-check text-blue-500 mt-0.5"></i><span className="text-sm text-secondary">Verified Profile &amp; Prop Drawdown Guide</span></li>
                      </>
                    )}
                    {plan.id === "elite" && (
                      <>
                        <li className="flex items-start gap-3"><i className="las la-check text-blue-500 mt-0.5"></i><span className="text-sm text-secondary">Everything in Pro</span></li>
                        <li className="flex items-start gap-3"><i className="las la-check text-blue-500 mt-0.5"></i><span className="text-sm text-secondary">Unlimited AI Trading Mentor (ask-ai)</span></li>
                        <li className="flex items-start gap-3"><i className="las la-check text-blue-500 mt-0.5"></i><span className="text-sm text-secondary">Multi-PAN IPO &amp; Strategy Publishing</span></li>
                        <li className="flex items-start gap-3"><i className="las la-check text-blue-500 mt-0.5"></i><span className="text-sm text-secondary">Priority Support &amp; Diagnostics</span></li>
                      </>
                    )}
                  </ul>
                </div>

                <div className="mt-auto pt-6">
                  {isCurrent ? (
                    <div className={`w-full flex items-center justify-center py-3 rounded-xl font-bold text-sm transition-all ${buttonClass}`}>
                      Current Plan
                    </div>
                  ) : (
                    <Link 
                      href={`${plan.buttonAction}${plan.id !== 'free' ? `?billing=${billingCycle}&currency=${currency}` : ''}`}
                      className={`w-full flex items-center justify-center py-3 rounded-xl font-bold text-sm transition-all ${buttonClass}`}
                    >
                      {plan.buttonText}
                    </Link>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Promo Code Section */}
        <div className="max-w-md mx-auto mb-24">
          <div className="bg-elevated border border-default rounded-2xl p-6 shadow-lg">
            <h4 className="text-primary font-bold mb-4 flex items-center gap-2"><i className="las la-ticket-alt text-blue-500"></i> Have a promo code?</h4>
            <div className="flex gap-2">
              <input 
                type="text" 
                value={couponCodeInput}
                onChange={e => setCouponCodeInput(e.target.value.toUpperCase())}
                placeholder="Enter code" 
                className="flex-1 bg-surface border border-default rounded-lg px-4 py-2 text-sm text-primary focus:outline-none focus:border-blue-500 transition-colors uppercase font-mono"
              />
              <button 
                onClick={handleApplyCoupon}
                disabled={isApplyingPromo}
                className="bg-elevated hover:bg-surface border border-default text-primary px-4 py-2 rounded-lg text-sm font-bold transition-colors disabled:opacity-50 cursor-pointer"
              >
                {isApplyingPromo ? "..." : "Apply"}
              </button>
            </div>
            {promoError && <p className="text-rose-500 text-xs mt-2 font-medium">{promoError}</p>}
            {appliedCoupon && <p className="text-emerald-500 text-xs mt-2 font-medium">Coupon applied: {appliedCoupon.discount_pct}% OFF</p>}
          </div>
        </div>

        {/* Feature Matrix Table */}
        <div className="max-w-5xl mx-auto mb-24">
          <div className="text-center mb-10">
            <h2 className="text-3xl font-bold text-primary">Compare Plans</h2>
            <p className="text-secondary mt-2">Find the right features for your trading workflow.</p>
          </div>
          
          <div className="overflow-x-auto rounded-2xl border border-default bg-elevated">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-surface border-b border-default">
                  <th className="py-5 px-6 font-semibold text-secondary uppercase tracking-wider text-sm w-1/4">Features</th>
                  <th className="py-5 px-6 font-bold text-primary text-center text-lg w-[18%]">Free</th>
                  <th className="py-5 px-6 font-bold text-primary text-center text-lg w-[18%]">Starter</th>
                  <th className="py-5 px-6 font-bold text-blue-400 text-center text-lg w-[18%] relative">
                    Pro
                    <div className="absolute top-0 left-0 w-full h-1 bg-blue-500"></div>
                  </th>
                  <th className="py-5 px-6 font-bold text-amber-400 text-center text-lg w-[18%]">Elite</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle font-mono tabular-nums">
                <tr className="hover:bg-base/50 transition-colors">
                  <td className="py-4 px-6 text-sm font-sans text-primary font-medium">Connected Accounts</td>
                  <td className="py-4 px-6 text-center text-secondary text-sm font-bold">1</td>
                  <td className="py-4 px-6 text-center text-secondary text-sm font-bold">3</td>
                  <td className="py-4 px-6 text-center text-primary text-sm font-bold bg-blue-500/5">Unlimited</td>
                  <td className="py-4 px-6 text-center text-primary text-sm font-bold">Unlimited</td>
                </tr>
                <tr className="hover:bg-base/50 transition-colors">
                  <td className="py-4 px-6 text-sm font-sans text-primary font-medium">Pyramided Tranches &amp; C2C Breakeven</td>
                  <td className="py-4 px-6 text-center text-muted"><i className="las la-times"></i></td>
                  <td className="py-4 px-6 text-center text-blue-500"><i className="las la-check text-xl"></i></td>
                  <td className="py-4 px-6 text-center text-blue-500 bg-blue-500/5"><i className="las la-check text-xl"></i></td>
                  <td className="py-4 px-6 text-center text-amber-500"><i className="las la-check text-xl"></i></td>
                </tr>
                <tr className="hover:bg-base/50 transition-colors">
                  <td className="py-4 px-6 text-sm font-sans text-primary font-medium">Interactive Trade Replay (/trade/[id])</td>
                  <td className="py-4 px-6 text-center text-muted"><i className="las la-times"></i></td>
                  <td className="py-4 px-6 text-center text-muted"><i className="las la-times"></i></td>
                  <td className="py-4 px-6 text-center text-blue-500 bg-blue-500/5"><i className="las la-check text-xl"></i></td>
                  <td className="py-4 px-6 text-center text-amber-500"><i className="las la-check text-xl"></i></td>
                </tr>
                <tr className="hover:bg-base/50 transition-colors">
                  <td className="py-4 px-6 text-sm font-sans text-primary font-medium">Drawdown Recovery &amp; Auto-De-Risking</td>
                  <td className="py-4 px-6 text-center text-blue-500"><i className="las la-check text-xl"></i></td>
                  <td className="py-4 px-6 text-center text-blue-500"><i className="las la-check text-xl"></i></td>
                  <td className="py-4 px-6 text-center text-blue-500 bg-blue-500/5"><i className="las la-check text-xl"></i></td>
                  <td className="py-4 px-6 text-center text-amber-500"><i className="las la-check text-xl"></i></td>
                </tr>
                <tr className="hover:bg-base/50 transition-colors">
                  <td className="py-4 px-6 text-sm font-sans text-primary font-medium">Verified Track Record (/trader/[id])</td>
                  <td className="py-4 px-6 text-center text-muted"><i className="las la-times"></i></td>
                  <td className="py-4 px-6 text-center text-muted"><i className="las la-times"></i></td>
                  <td className="py-4 px-6 text-center text-blue-500 bg-blue-500/5"><i className="las la-check text-xl"></i></td>
                  <td className="py-4 px-6 text-center text-amber-500"><i className="las la-check text-xl"></i></td>
                </tr>
                <tr className="hover:bg-base/50 transition-colors">
                  <td className="py-4 px-6 text-sm font-sans text-primary font-medium">Indian Domestic IPO &amp; Multi-PAN Hub</td>
                  <td className="py-4 px-6 text-center text-muted"><i className="las la-times"></i></td>
                  <td className="py-4 px-6 text-center text-muted"><i className="las la-times"></i></td>
                  <td className="py-4 px-6 text-center text-blue-500 bg-blue-500/5"><i className="las la-check text-xl"></i></td>
                  <td className="py-4 px-6 text-center text-amber-500"><i className="las la-check text-xl"></i></td>
                </tr>
                <tr className="hover:bg-base/50 transition-colors">
                  <td className="py-4 px-6 text-sm font-sans text-primary font-medium">Unlimited AI Trading Mentor (ask-ai)</td>
                  <td className="py-4 px-6 text-center text-muted"><i className="las la-times"></i></td>
                  <td className="py-4 px-6 text-center text-muted"><i className="las la-times"></i></td>
                  <td className="py-4 px-6 text-center text-muted bg-blue-500/5"><i className="las la-times"></i></td>
                  <td className="py-4 px-6 text-center text-amber-500"><i className="las la-check text-xl"></i></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Crypto Trust Strip */}
        <div className="max-w-5xl mx-auto mb-16 rounded-2xl bg-elevated border border-default p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
              <i className="las la-lock text-2xl" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-primary">Instant Crypto Checkout &amp; Verification</h3>
              <p className="text-xs text-secondary">
                Supports USDT (TRC20/BEP20/ERC20), USDC, BTC, ETH &amp; BNB with automatic on-chain verification.
              </p>
            </div>
          </div>
          <span className="text-xs font-mono font-bold px-3 py-1.5 rounded-full bg-surface border border-default text-primary shrink-0">
            Cancel Anytime · Instant Access
          </span>
        </div>

        {/* Pricing FAQ */}
        <div className="max-w-3xl mx-auto space-y-3">
          <h2 className="text-2xl font-bold text-primary text-center mb-6">Pricing FAQ</h2>
          {[
            {
              q: "Can I start for free without a credit card?",
              a: "Yes. The Base Free plan gives you 1 trading account, manual & CSV logging, and the Drawdown Recovery guide with no card required.",
            },
            {
              q: "How does crypto payment verification work?",
              a: "On /checkout/[tier], send the exact USDT/USDC/BTC/ETH amount and paste your Transaction Hash (TxID). Our verifier checks the blockchain and upgrades your tier immediately.",
            },
            {
              q: "Can I switch between Monthly and Yearly billing?",
              a: "Yes. Yearly billing saves up to 25% (2 months free) and you can upgrade your tier anytime.",
            },
            {
              q: "Does Public Track Record (/trader/[id]) expose my balance?",
              a: "Never. Verified Track Record profiles only publish percentage returns, win rate, profit factor, and drawdown %—with granular privacy toggles.",
            },
          ].map((item, idx) => (
            <div
              key={idx}
              className="rounded-xl bg-elevated border border-default overflow-hidden"
            >
              <button
                type="button"
                onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                className="w-full px-5 py-3.5 text-left flex items-center justify-between gap-3 text-sm font-bold text-primary cursor-pointer"
              >
                <span>{item.q}</span>
                <i className={`las ${openFaq === idx ? "la-angle-up" : "la-angle-down"} text-muted`} />
              </button>
              {openFaq === idx && (
                <div className="px-5 pb-4 text-xs sm:text-sm text-secondary leading-relaxed">
                  {item.a}
                </div>
              )}
            </div>
          ))}
        </div>

      </main>
    </div>
  );
}
