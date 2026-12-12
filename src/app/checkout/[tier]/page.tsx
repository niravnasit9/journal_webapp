"use client";

import { useState, useEffect, Suspense } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/firebase/authContext";
import Link from "next/link";
import toast from "react-hot-toast";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import CustomSelect from "@/components/ui/CustomSelect";
import { QRCodeSVG } from 'qrcode.react';
import {
  BILLING_INTERVALS,
  BillingInterval,
  DEFAULT_PRICING_SETTINGS,
  PricingConfigSettings,
  PricingPlan,
  fetchDynamicPricingConfig,
  getDefaultDynamicPlans,
} from "@/lib/pricingConfig";
import {
  DEFAULT_UPI_CONFIG,
  UpiPaymentConfig,
  buildUpiPaymentUri,
  fetchUpiConfig,
} from "@/lib/upiConfig";
import { db } from "@/lib/firebase/config";
import { doc, getDoc, collection, query, where, getDocs, onSnapshot, addDoc } from "firebase/firestore";
import { PaymentMethod, AutoDiscount, CouponCode, GlobalSettings } from "@/lib/firebase/schema";

function CheckoutContent() {
  const { tier } = useParams();
  const searchParams = useSearchParams();
  const normalizedTier = (Array.isArray(tier) ? tier[0] : String(tier || "")).toLowerCase();
  const rawBilling = (searchParams.get("billing") || searchParams.get("cycle") || "monthly").toLowerCase();
  const validIntervals: BillingInterval[] = ["monthly", "quarterly", "halfYearly", "yearly", "lifetime"];
  const initialBilling: BillingInterval =
    rawBilling === "annual"
      ? "yearly"
      : validIntervals.includes(rawBilling as BillingInterval)
        ? (rawBilling as BillingInterval)
        : "monthly";
  const displayCurrency = searchParams.get("currency")?.toUpperCase() === "INR" ? "INR" : "USD";
  const { user, loading } = useAuth();
  const router = useRouter();

  const [pricingPlans, setPricingPlans] = useState<PricingPlan[]>(() => getDefaultDynamicPlans());
  const [pricingSettings, setPricingSettings] = useState<PricingConfigSettings>(DEFAULT_PRICING_SETTINGS);
  const [loadingPlans, setLoadingPlans] = useState<boolean>(true);
  const plan = pricingPlans.find(p => p.id.toLowerCase() === normalizedTier);

  const [billingCycle, setBillingCycle] = useState<BillingInterval>(initialBilling);
  const [paymentMethod, setPaymentMethod] = useState<"upi" | "crypto">(
    displayCurrency === "INR" ? "upi" : "upi"
  );
  const [upiConfig, setUpiConfig] = useState<UpiPaymentConfig>(DEFAULT_UPI_CONFIG);
  const [selectedUpiOptionId, setSelectedUpiOptionId] = useState<string>("primary");
  const [upiUtr, setUpiUtr] = useState("");
  const [upiNote, setUpiNote] = useState("");
  const [upiSubmitted, setUpiSubmitted] = useState<{ transactionId: string; utr: string } | null>(null);
  const [upiRejected, setUpiRejected] = useState(false);
  const [upiWaitSeconds, setUpiWaitSeconds] = useState(300); // 5-minute verification countdown
  const [cryptoOptions, setCryptoOptions] = useState<PaymentMethod[]>([]);
  const [selectedCryptoId, setSelectedCryptoId] = useState<string>("");
  const [cryptoInvoiceActive, setCryptoInvoiceActive] = useState(false);
  const [liveCryptoPrice, setLiveCryptoPrice] = useState<number | null>(null);
  const [fetchingPrice, setFetchingPrice] = useState(false);

  // UI States
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [txid, setTxid] = useState("");
  const [verificationError, setVerificationError] = useState<string | null>(null);
  const [timeLeft, setTimeLeft] = useState(900); // 15 minutes for crypto payment

  // Promo Code & Global Settings States
  const [globalSettings, setGlobalSettings] = useState<GlobalSettings | null>(null);
  const [promoCodeInput, setPromoCodeInput] = useState("");
  const [autoDiscount, setAutoDiscount] = useState<AutoDiscount | null>(null);
  const [appliedCoupon, setAppliedCoupon] = useState<CouponCode | null>(null);
  const [isApplyingPromo, setIsApplyingPromo] = useState(false);
  const [promoError, setPromoError] = useState<string | null>(null);

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const docRef = doc(db, "settings", "global");
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          setGlobalSettings(docSnap.data() as GlobalSettings);
        }

        const cfg = await fetchDynamicPricingConfig();
        setPricingPlans(cfg.plans);
        setPricingSettings(cfg.settings);
        const loadedPlan = cfg.plans.find((p) => p.id.toLowerCase() === normalizedTier);

        const upiCfg = await fetchUpiConfig();
        setUpiConfig(upiCfg);
        const firstActiveUpi = upiCfg.upiOptions.find((o) => o.isActive) || upiCfg.upiOptions[0];
        if (firstActiveUpi) {
          setSelectedUpiOptionId(firstActiveUpi.id);
        }
        if (!upiCfg.enabled || !upiCfg.upiOptions.some((o) => o.isActive)) {
          setPaymentMethod("crypto");
        }

        const gatewaysSnap = await getDocs(collection(db, "payment_methods"));
        const gateways = gatewaysSnap.docs.map(d => ({ id: d.id, ...d.data() } as PaymentMethod)).filter(g => g.isActive);
        setCryptoOptions(gateways);
        if (gateways.length > 0) {
          setSelectedCryptoId(gateways[0].id!);
        }

        if (user && loadedPlan) {
          const autoSnap = await getDocs(collection(db, "auto_discounts"));
          const autos = autoSnap.docs.map(d => ({ id: d.id, ...d.data() } as AutoDiscount)).filter(a => a.is_active);

          let bestAuto: AutoDiscount | null = null;
          for (const a of autos) {
            const planValid = a.target_plans.includes("ALL") || a.target_plans.includes(loadedPlan.id.toUpperCase() as any);
            const userValid = a.target_users === "ALL" || (Array.isArray(a.target_users) && a.target_users.some(u => u.uid === user.uid));
            const timeValid = !a.expires_at || new Date(a.expires_at).getTime() > Date.now();

            if (planValid && userValid && timeValid) {
              if (!bestAuto || a.discount_pct > bestAuto.discount_pct) {
                bestAuto = a;
              }
            }
          }
          setAutoDiscount(bestAuto);
        }

      } catch (e) {
        console.warn("Failed to load checkout settings:", e);
      } finally {
        setLoadingPlans(false);
      }
    };
    fetchSettings();
  }, [user, normalizedTier]);

  useEffect(() => {
    const fetchLivePrice = async () => {
      if (!selectedCryptoId) return;
      const selected = cryptoOptions.find(c => c.id === selectedCryptoId);
      if (!selected) return;

      // Stablecoins are generally $1
      if (selected.symbol === "USDT" || selected.symbol === "USDC") {
        setLiveCryptoPrice(1);
        return;
      }

      setFetchingPrice(true);
      try {
        const response = await fetch(`https://api.binance.com/api/v3/ticker/price?symbol=${selected.symbol}USDT`);
        const data = await response.json();
        if (data && data.price) {
          setLiveCryptoPrice(Number(data.price));
        } else {
          setLiveCryptoPrice(null); // Fallback if API fails
        }
      } catch (e) {
        console.error("Error fetching live price:", e);
        setLiveCryptoPrice(null);
      }
      setFetchingPrice(false);
    };

    fetchLivePrice();
  }, [selectedCryptoId, cryptoOptions]);

  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (cryptoInvoiceActive && timeLeft > 0) {
      timer = setInterval(() => setTimeLeft(prev => prev - 1), 1000);
    }
    return () => clearInterval(timer);
  }, [cryptoInvoiceActive, timeLeft]);

  useEffect(() => {
    if (!upiSubmitted?.transactionId) return;
    setUpiWaitSeconds(300);

    const countdown = setInterval(() => {
      setUpiWaitSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);

    const txRef = doc(db, "transactions", upiSubmitted.transactionId);

    const handleSnapData = (data: any) => {
      const status = String(data?.status || "").toLowerCase();
      if (status === "success" || status === "verified" || status === "completed") {
        setTxid(upiSubmitted.utr);
        setIsSuccess(true);
        toast.success(`Congratulations! Your ${plan?.name || "selected"} plan is now active.`);
      } else if (status === "failed" || status === "rejected") {
        setUpiRejected(true);
        toast.error("UPI payment could not be verified. Please check your UTR or contact support.");
      }
    };

    const unsub = onSnapshot(txRef, (snap) => {
      if (snap.exists()) handleSnapData(snap.data());
    });

    // Fallback poll every 5s in case WebChannel/long-polling misses a push
    const poll = setInterval(() => {
      getDoc(txRef)
        .then((snap) => {
          if (snap.exists()) handleSnapData(snap.data());
        })
        .catch(() => {});
    }, 5000);

    return () => {
      clearInterval(countdown);
      clearInterval(poll);
      unsub();
    };
  }, [upiSubmitted, plan?.name]);

  if (loading || loadingPlans) {
    return (
      <div className="min-h-screen bg-base flex items-center justify-center">
        <LoadingSpinner className="w-12 h-12 border-[4px]" />
      </div>
    );
  }

  if (!plan || plan.id === "free" || plan.isFree || plan.isActive === false) {
    return (
      <div className="min-h-screen bg-base flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl bg-surface border border-default p-8 text-center space-y-4">
          <h1 className="text-xl font-bold text-primary">Plan Not Found</h1>
          <p className="text-sm text-secondary">
            The requested subscription plan could not be found.
          </p>
          <Link
            href="/pricing"
            className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"
          >
            View All Plans
          </Link>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-base flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl bg-surface border border-default p-8 text-center space-y-4">
          <h1 className="text-xl font-bold text-primary">Sign In to Upgrade ({plan.name})</h1>
          <p className="text-sm text-secondary">
            Please log in or create an account first so your {plan.name} subscription is linked to your profile.
          </p>
          <div className="flex flex-col sm:flex-row gap-2 justify-center">
            <Link
              href="/login"
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"
            >
              Sign In
            </Link>
            <Link
              href="/register"
              className="px-5 py-2.5 rounded-xl bg-elevated border border-default text-primary text-sm font-semibold"
            >
              Create Free Account
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const availableIntervals: BillingInterval[] = (
    Object.keys(BILLING_INTERVALS) as BillingInterval[]
  ).filter((k) => typeof plan.prices?.[k] === "number");

  const activeInterval: BillingInterval = availableIntervals.includes(billingCycle)
    ? billingCycle
    : availableIntervals[0] || "monthly";

  const activeMeta = BILLING_INTERVALS[activeInterval];
  const monthlyRate = plan.prices?.monthly ?? plan.priceMonthly ?? 0;
  const baseAmount =
    plan.prices?.[activeInterval] ??
    (activeInterval === "yearly" ? plan.priceYearly ?? 0 : plan.priceMonthly ?? 0);
  const fullYearUndiscounted = monthlyRate * 12;
  const inrRate = pricingSettings.inrRate || 85;

  // Calculate Best Discount
  let discountToApply = 0;
  if (autoDiscount && autoDiscount.is_active) {
    discountToApply = autoDiscount.discount_pct;
  }
  if (appliedCoupon && appliedCoupon.is_active && appliedCoupon.discount_pct > discountToApply) {
    discountToApply = appliedCoupon.discount_pct;
  }

  const discountAmount = baseAmount * (discountToApply / 100);
  const amount = Math.max(0, baseAmount - discountAmount);

  // Live Crypto Math Calculation
  let cryptoRequired = amount;
  let isStablecoin = false;
  let cryptoDecimals = 4;

  if (selectedCryptoId) {
    const selected = cryptoOptions.find(c => c.id === selectedCryptoId);
    if (selected) {
      isStablecoin = selected.symbol === "USDT" || selected.symbol === "USDC";
      // Stablecoins only need 2 decimals, volatile coins use 4
      cryptoDecimals = isStablecoin ? 2 : 4;
    }
  }

  // Buffer of 1.5% to account for volatility during transfer (only for volatile cryptos)
  const bufferMultiplier = isStablecoin ? 1 : 1.015;
  if (liveCryptoPrice) {
    cryptoRequired = (amount / liveCryptoPrice) * bufferMultiplier;
  }

  const handleApplyPromo = async () => {
    if (!promoCodeInput.trim()) return;
    setIsApplyingPromo(true);
    setPromoError(null);
    try {
      const q = query(collection(db, "coupon_codes"), where("code", "==", promoCodeInput.trim().toUpperCase()));
      const querySnapshot = await getDocs(q);

      if (querySnapshot.empty) {
        setPromoError("Invalid coupon code.");
        setAppliedCoupon(null);
        setIsApplyingPromo(false);
        return;
      }

      const codeDoc = querySnapshot.docs[0].data() as CouponCode;

      if (!codeDoc.is_active) {
        setPromoError("This coupon code is no longer active.");
        setAppliedCoupon(null);
        setIsApplyingPromo(false);
        return;
      }

      const currentTierId = plan.id.toUpperCase();
      if (!codeDoc.target_plans.includes("ALL") && !codeDoc.target_plans.includes(currentTierId as any)) {
        setPromoError(`This code is not valid for the ${currentTierId} plan.`);
        setAppliedCoupon(null);
        setIsApplyingPromo(false);
        return;
      }

      if (codeDoc.target_users !== "ALL") {
        const isAllowed = codeDoc.target_users.some(u => u.uid === user.uid);
        if (!isAllowed) {
          setPromoError("This code is not assigned to your account.");
          setAppliedCoupon(null);
          setIsApplyingPromo(false);
          return;
        }
      }

      if (autoDiscount && autoDiscount.discount_pct >= codeDoc.discount_pct) {
        setPromoError("An equal or better auto-discount is already applied!");
        setAppliedCoupon(null);
        setIsApplyingPromo(false);
        return;
      }

      setAppliedCoupon(codeDoc);
      toast.success(`Coupon applied! ${codeDoc.discount_pct}% OFF`);
    } catch (e) {
      console.error(e);
      setPromoError("Error applying coupon code");
    }
    setIsApplyingPromo(false);
  };

  const handleCheckout = async () => {
    if (!cryptoInvoiceActive) {
      setCryptoInvoiceActive(true);
      return;
    }

    if (!txid || txid.trim().length < 10) {
      setVerificationError("Please enter a valid Transaction Hash (TxID)");
      return;
    }

    setIsProcessing(true);
    setVerificationError(null);
    try {
      const response = await fetch('/api/checkout/verify-crypto', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uid: user.uid,
          txid: txid.trim(),
          tier: tier,
          cryptoId: selectedCryptoId,
          billingCycle: billingCycle
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Payment verification failed");
      }

      setIsSuccess(true);
      toast.success(`Successfully subscribed to ${plan.name}!`);
    } catch (error: any) {
      console.error("Payment verification failed", error);
      setVerificationError(error.message || "Failed to verify transaction. Please try again.");
      toast.error(error.message || "Verification failed");
    } finally {
      setIsProcessing(false);
    }
  };

  const activeUpiOptions = upiConfig.upiOptions.filter((o) => o.isActive);
  const selectedUpiOption =
    activeUpiOptions.find((o) => o.id === selectedUpiOptionId) ||
    activeUpiOptions[0] ||
    upiConfig.upiOptions[0];

  const customInrBase = plan.pricesInr?.[activeInterval];
  const hasCustomInr = typeof customInrBase === "number" && customInrBase > 0;
  const inrAmount = hasCustomInr
    ? Math.max(1, Math.round(customInrBase! * (1 - discountToApply / 100)))
    : Math.max(1, Math.round(amount * inrRate));
  const upiUri = buildUpiPaymentUri(
    selectedUpiOption,
    inrAmount,
    `${upiConfig.notePrefix} ${plan.name} ${activeInterval}`
  );

  const handleUpiSubmit = async () => {
    const cleanUtr = upiUtr.trim().toUpperCase();
    if (!/^[A-Z0-9]{10,24}$/.test(cleanUtr)) {
      setVerificationError("Please enter a valid 12-digit UPI UTR / Reference number.");
      return;
    }

    setIsProcessing(true);
    setVerificationError(null);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch("/api/checkout/submit-upi", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          tier: plan.id,
          billingCycle: activeInterval,
          utr: cleanUtr,
          amountInr: inrAmount,
          amountUsd: amount,
          upiId: selectedUpiOption.upiId,
          payerNote: upiNote.trim(),
          couponCode: appliedCoupon?.code || null,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        setUpiSubmitted({ transactionId: data.transactionId, utr: data.utr });
        toast.success("UPI payment submitted for verification!");
      } else if (res.status >= 500) {
        // Fallback to direct Firestore pending transaction if server Admin SDK isn't configured
        const nowIso = new Date().toISOString();
        const txRef = await addDoc(collection(db, "transactions"), {
          uid: user.uid,
          user_id: user.uid,
          user_email: user.email || "",
          tier: plan.id.toLowerCase(),
          plan_id: plan.id.toLowerCase(),
          billing_cycle: activeInterval,
          payment_method: "UPI",
          method: "UPI",
          upi_id: selectedUpiOption.upiId,
          utr: cleanUtr,
          txid: cleanUtr,
          payer_note: upiNote.trim().slice(0, 120),
          coupon_code: appliedCoupon?.code || null,
          amount_inr: inrAmount,
          amount_usd: Number(amount.toFixed(2)),
          amount: Number(amount.toFixed(2)),
          currency: "INR",
          status: "pending",
          created_at: nowIso,
          timestamp: nowIso,
        });
        setUpiSubmitted({ transactionId: txRef.id, utr: cleanUtr });
        toast.success("UPI payment submitted for verification!");
      } else {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to submit UPI payment");
      }
    } catch (err: any) {
      setVerificationError(err.message || "Failed to submit UPI payment.");
      toast.error(err.message || "Submission failed");
    } finally {
      setIsProcessing(false);
    }
  };

  if (upiSubmitted) {
    return (
      <div className="min-h-screen bg-base flex flex-col items-center justify-center p-6 font-sans">
        <div className="max-w-md w-full bg-surface rounded-3xl p-8 sm:p-10 border border-default shadow-xl text-center space-y-6">
          <div className={`w-16 h-16 rounded-full flex items-center justify-center mx-auto border ${upiRejected
            ? "bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30"
            : "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30"
            }`}>
            <i className={`las ${upiRejected ? "la-times-circle" : "la-clock animate-pulse"} text-3xl`}></i>
          </div>

          <div>
            <h1 className="text-2xl font-extrabold text-primary tracking-tight mb-2">
              {upiRejected ? "UPI Payment Rejected" : "Verifying Your UPI Payment"}
            </h1>
            {!upiRejected && (
              <div className="my-4 space-y-2">
                <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-blue-500/10 border border-blue-500/25 text-blue-600 dark:text-blue-400 font-mono text-sm font-extrabold">
                  <i className="las la-hourglass-half animate-spin text-base"></i>
                  <span>
                    {Math.floor(upiWaitSeconds / 60)
                      .toString()
                      .padStart(2, "0")}
                    :{(upiWaitSeconds % 60).toString().padStart(2, "0")}
                  </span>
                </div>
                <div className="w-full h-1.5 bg-elevated rounded-full overflow-hidden">
                  <div
                    className="h-full bg-blue-600 transition-all duration-1000"
                    style={{ width: `${Math.max(4, (upiWaitSeconds / 300) * 100)}%` }}
                  />
                </div>
              </div>
            )}
            <p className="text-sm text-secondary leading-relaxed">
              {upiRejected ? (
                <>
                  UTR <strong className="font-mono text-primary">{upiSubmitted.utr}</strong> could not be verified. Please double-check your UTR or retry below.
                </>
              ) : upiWaitSeconds > 0 ? (
                <>
                  Checking your payment of <strong className="text-primary">₹{inrAmount.toLocaleString("en-IN")}</strong> automatically (usually confirms within 1–5 minutes). Keep this screen open — you will see a confirmation as soon as it&apos;s approved.
                </>
              ) : (
                <>
                  Still waiting for confirmation on <strong className="text-primary">₹{inrAmount.toLocaleString("en-IN")}</strong>. We&apos;re still checking automatically — you can keep this page open or check <strong className="text-primary">View Ledger</strong>.
                </>
              )}
            </p>
          </div>

          <div className="bg-elevated rounded-2xl p-4 text-left border border-subtle space-y-3 text-xs">
            <div className="flex justify-between items-center">
              <span className="text-muted font-semibold uppercase">Plan &amp; Cycle</span>
              <span className="font-bold text-primary capitalize">{plan.name} ({activeMeta.label})</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-muted font-semibold uppercase">UPI ID Paid</span>
              <span className="font-mono font-bold text-primary">{selectedUpiOption.upiId}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-muted font-semibold uppercase">UTR / Ref</span>
              <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">{upiSubmitted.utr}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {upiRejected ? (
              <button
                type="button"
                onClick={() => {
                  setUpiSubmitted(null);
                  setUpiRejected(false);
                }}
                className="py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-sm text-center transition-colors cursor-pointer"
              >
                Try Another UTR
              </button>
            ) : (
              <Link
                href="/dashboard/transactions"
                className="py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-sm text-center transition-colors"
              >
                View Ledger
              </Link>
            )}
            <Link
              href="/dashboard"
              className="py-3 px-4 rounded-xl bg-elevated hover:bg-base border border-default text-primary font-bold text-sm text-center transition-colors"
            >
              Dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (isSuccess) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center p-6 font-sans">
        <div className="max-w-md w-full bg-white dark:bg-slate-900 rounded-3xl p-8 sm:p-10 border border-slate-200 dark:border-slate-800 shadow-xl shadow-slate-200/40 dark:shadow-none text-center relative overflow-hidden">

          {/* Decorative Background Blob */}
          <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 w-64 h-64 bg-emerald-500/10 dark:bg-emerald-500/5 rounded-full blur-3xl pointer-events-none"></div>

          <div className="relative z-10">
            <div className="w-20 h-20 bg-emerald-100 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-400 rounded-full flex items-center justify-center mx-auto mb-6 shadow-sm ring-8 ring-emerald-50 dark:ring-emerald-900/20">
              <i className="las la-check text-4xl font-bold"></i>
            </div>

            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-primary tracking-tight mb-2">
              Congratulations! 🎉
            </h1>
            <p className="text-slate-600 dark:text-slate-300 mb-8 text-sm sm:text-base">
              Your <strong className="text-slate-900 dark:text-white">{plan.name}</strong> plan is now active and ready in your dashboard.
            </p>

            {/* Receipt Card */}
            <div className="bg-slate-50 dark:bg-slate-800/50 rounded-2xl p-5 mb-8 text-left border border-slate-100 dark:border-slate-700/50 space-y-4">
              <div className="flex justify-between items-center pb-4 border-b border-slate-200 dark:border-slate-700/50">
                <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Plan Activated</span>
                <span className="px-3 py-1 bg-indigo-100 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-400 text-xs font-bold rounded-full capitalize">
                  {plan.name} Tier
                </span>
              </div>

              <div className="flex justify-between items-center">
                <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Billing Cycle</span>
                <span className="text-sm font-bold text-slate-900 dark:text-primary capitalize">{activeMeta.label}</span>
              </div>

              <div className="flex justify-between items-center">
                <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Amount Paid</span>
                <span className="text-lg font-bold text-slate-900 dark:text-primary font-mono">
                  {paymentMethod === "upi"
                    ? `₹${inrAmount.toLocaleString("en-IN")}`
                    : `$${amount.toFixed(2)}`}
                </span>
              </div>

              {paymentMethod === "upi" ? (
                <div className="flex justify-between items-center">
                  <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Payment Method</span>
                  <span className="text-sm font-medium text-slate-700 dark:text-slate-300 font-mono">
                    UPI · {selectedUpiOption.upiId}
                  </span>
                </div>
              ) : (
                cryptoInvoiceActive && selectedCryptoId && (
                  <div className="flex justify-between items-center">
                    <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Network</span>
                    <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                      {cryptoOptions.find(c => c.id === selectedCryptoId)?.network} • {cryptoOptions.find(c => c.id === selectedCryptoId)?.symbol}
                    </span>
                  </div>
                )
              )}

              <div className="flex justify-between items-center pt-2">
                <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Transaction ID</span>
                <div className="flex items-center gap-2 max-w-[60%]">
                  <span className="font-mono text-sm text-slate-900 dark:text-primary truncate">{txid}</span>
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(txid);
                      toast.success("Transaction ID copied");
                    }}
                    className="w-7 h-7 flex items-center justify-center rounded-md bg-slate-200 dark:bg-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-primary transition-colors shrink-0"
                    title="Copy Transaction ID"
                  >
                    <i className="las la-copy"></i>
                  </button>
                </div>
              </div>
            </div>

            <Link href="/dashboard" className="w-full flex items-center justify-center py-4 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl transition-colors shadow-lg shadow-blue-600/20 group">
              Go to Dashboard
              <i className="las la-arrow-right ml-2 group-hover:translate-x-1 transition-transform"></i>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 font-sans text-slate-900 dark:text-slate-100 flex flex-col">

      {/* Simple Header */}
      <header className="h-16 border-b border-slate-200 dark:border-slate-800 bg-white/50 dark:bg-slate-900/50 backdrop-blur-md flex items-center px-6">
        <div className="max-w-5xl mx-auto w-full flex items-center justify-between">
          <Link href="/pricing" className="text-sm font-medium text-slate-500 hover:text-slate-900 dark:hover:text-primary flex items-center gap-2 transition-colors">
            <i className="las la-arrow-left"></i> Back to Plans
          </Link>
          <div className="font-bold tracking-tight text-slate-900 dark:text-primary flex items-center gap-2">
            <i className="las la-lock text-emerald-500"></i> Secure Checkout
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto p-6 py-12 flex flex-col md:flex-row gap-8">

        {/* Left Column: Order Summary & Features */}
        <div className="flex-1">
          <h1 className="text-3xl font-bold tracking-tight mb-6">Complete your upgrade</h1>

          <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm mb-6">
            <div className="flex flex-wrap justify-between items-start gap-4 mb-6 pb-6 border-b border-slate-100 dark:border-slate-800/50">
              <div className="space-y-3">
                <div>
                  <span className="inline-block px-2 py-1 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-400 text-xs font-bold uppercase tracking-widest rounded mb-2">
                    {plan.name} Plan
                  </span>
                  <p className="text-slate-500 text-sm">
                    {activeInterval === "lifetime"
                      ? "One-time lifetime access"
                      : activeMeta.months > 1
                        ? `Billed ${activeMeta.label.toLowerCase()} · $${(amount / activeMeta.months).toFixed(0)}/mo`
                        : "Billed monthly"}
                  </p>
                </div>

                {/* Billing Cycle Switcher */}
                <div className="inline-flex flex-wrap items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold gap-1">
                  {availableIntervals.map((intervalKey) => (
                    <button
                      key={intervalKey}
                      type="button"
                      onClick={() => setBillingCycle(intervalKey)}
                      className={`px-3 py-1 rounded-lg transition-colors cursor-pointer ${activeInterval === intervalKey
                        ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm"
                        : "text-slate-500 hover:text-slate-900 dark:hover:text-white"
                        }`}
                    >
                      {BILLING_INTERVALS[intervalKey].label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="text-right font-mono tabular-nums">
                {appliedCoupon || autoDiscount ? (
                  <>
                    <div className="text-sm font-bold tracking-tight text-slate-400 line-through">
                      {paymentMethod === "upi"
                        ? `₹${Math.max(1, Math.round((hasCustomInr ? customInrBase! : baseAmount * inrRate))).toLocaleString("en-IN")}`
                        : `$${baseAmount.toFixed(2)}`}
                    </div>
                    <div className="text-3xl font-bold tracking-tight text-emerald-600 dark:text-emerald-400">
                      {paymentMethod === "upi"
                        ? `₹${inrAmount.toLocaleString("en-IN")}`
                        : `$${amount.toFixed(2)}`}
                    </div>
                    <div className="text-xs font-sans font-bold text-emerald-500 mt-1 uppercase">
                      {appliedCoupon ? `${appliedCoupon.discount_pct}% OFF COUPON APPLIED` : `${autoDiscount!.discount_pct}% OFF AUTO-DISCOUNT APPLIED`}
                    </div>
                  </>
                ) : (
                  <>
                    {activeInterval === "yearly" && fullYearUndiscounted > baseAmount && (
                      <div className="text-sm font-bold tracking-tight text-slate-400 line-through">
                        {paymentMethod === "upi"
                          ? `₹${Math.round(fullYearUndiscounted * inrRate).toLocaleString("en-IN")}`
                          : `$${fullYearUndiscounted.toFixed(2)}`}
                      </div>
                    )}
                    <div className="text-3xl font-bold tracking-tight">
                      {paymentMethod === "upi"
                        ? `₹${inrAmount.toLocaleString("en-IN")}`
                        : `$${amount.toFixed(2)}`}
                    </div>
                    <div className="text-xs font-sans text-slate-500 mt-0.5">
                      {activeInterval === "lifetime"
                        ? "One-time payment"
                        : activeMeta.months > 1
                          ? `Total for ${activeMeta.months} months`
                          : "Total per month"}
                    </div>
                  </>
                )}
                <div className="text-xs text-slate-500 mt-1">
                  {paymentMethod === "upi"
                    ? `≈ $${amount.toFixed(2)} USD`
                    : `≈ ₹${inrAmount.toLocaleString("en-IN")} INR`}
                </div>
              </div>
            </div>

            <h3 className="font-bold text-sm uppercase tracking-widest text-slate-400 mb-4">Included Features</h3>
            <ul className="space-y-3">
              {plan.features.filter(f => f.included).map((feature, idx) => (
                <li key={idx} className="flex items-center gap-3 text-sm font-medium text-slate-700 dark:text-slate-300">
                  <i className="las la-check-circle text-emerald-500 text-lg"></i>
                  {feature.name}
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Right Column: Payment */}
        <div className="w-full md:w-[400px]">
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm sticky top-24">
            <h2 className="font-bold text-lg mb-4">Payment Details</h2>

            {/* PROMO CODE SECTION */}
            <div className="mb-6 pb-6 border-b border-slate-200 dark:border-slate-800">
              <label className="block text-xs font-bold text-slate-500 uppercase tracking-widest mb-2">Have a promo code?</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={promoCodeInput}
                  onChange={e => setPromoCodeInput(e.target.value.toUpperCase())}
                  placeholder="Enter code"
                  disabled={!!appliedCoupon || isApplyingPromo}
                  className="w-full h-10 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3 text-sm focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-colors outline-none font-mono disabled:opacity-50"
                />
                {!appliedCoupon ? (
                  <button
                    onClick={handleApplyPromo}
                    disabled={!promoCodeInput || isApplyingPromo}
                    className="h-10 px-4 bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 font-bold text-sm rounded-lg transition-colors disabled:bg-slate-200 disabled:text-slate-500 dark:disabled:bg-slate-800 dark:disabled:text-slate-400 shrink-0"
                  >
                    {isApplyingPromo ? "..." : "Apply"}
                  </button>
                ) : (
                  <button
                    onClick={() => {
                      setAppliedCoupon(null);
                      setPromoCodeInput("");
                    }}
                    className="h-10 px-4 bg-rose-100 text-rose-600 dark:bg-rose-900/30 dark:text-rose-400 font-bold text-sm rounded-lg transition-colors shrink-0"
                  >
                    Remove
                  </button>
                )}
              </div>
              {promoError && <p className="text-xs text-rose-500 mt-2 font-medium">{promoError}</p>}
            </div>

            {/* Payment Method Switcher */}
            {upiConfig.enabled && activeUpiOptions.length > 0 && (
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 mb-5 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => {
                    setPaymentMethod("upi");
                    setVerificationError(null);
                  }}
                  className={`py-2 px-3 rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${paymentMethod === "upi"
                    ? "bg-blue-600 text-white shadow-xs"
                    : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                    }`}
                >
                  <i className="las la-qrcode text-sm"></i>
                  <span>UPI (INR · 0% Fee)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPaymentMethod("crypto");
                    setVerificationError(null);
                  }}
                  className={`py-2 px-3 rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${paymentMethod === "crypto"
                    ? "bg-blue-600 text-white shadow-xs"
                    : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                    }`}
                >
                  <i className="lab la-bitcoin text-sm"></i>
                  <span>Crypto</span>
                </button>
              </div>
            )}

            {paymentMethod === "upi" && upiConfig.enabled && activeUpiOptions.length > 0 ? (
              <div className="space-y-4">
                {activeUpiOptions.length > 1 && (
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1.5">
                      Choose UPI App / ID
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {activeUpiOptions.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setSelectedUpiOptionId(opt.id)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${selectedUpiOption.id === opt.id
                            ? "bg-blue-600 text-white border-blue-600"
                            : "bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-blue-500/40"
                            }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25 p-3.5 flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 block">
                      Pay Exact INR Amount
                    </span>
                    <span className="text-2xl font-extrabold font-mono text-slate-900 dark:text-white">
                      ₹{inrAmount.toLocaleString("en-IN")}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-slate-600 dark:text-slate-300">
                    ${amount.toFixed(2)} @ ₹{inrRate}
                  </span>
                </div>

                {/* Dynamic UPI QR Code */}
                <div className="bg-slate-50 dark:bg-slate-950 rounded-xl p-4 border border-slate-200 dark:border-slate-800 flex flex-col items-center space-y-3">
                  <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-xs">
                    <QRCodeSVG
                      value={upiUri}
                      bgColor="#ffffff"
                      fgColor="#000000"
                      includeMargin={true}
                      level="H"
                      size={190}
                    />
                  </div>

                  <div className="w-full space-y-1.5">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                      {selectedUpiOption.label} · {selectedUpiOption.payeeName} (Tap to Copy)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        readOnly
                        value={selectedUpiOption.upiId}
                        onClick={() => {
                          navigator.clipboard.writeText(selectedUpiOption.upiId);
                          toast.success("UPI ID copied!");
                        }}
                        className="flex-1 h-10 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 text-xs font-mono font-bold text-slate-900 dark:text-white cursor-pointer outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(selectedUpiOption.upiId);
                          toast.success("UPI ID copied!");
                        }}
                        className="h-10 px-3 rounded-lg bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                      >
                        Copy
                      </button>
                    </div>
                  </div>

                  <a
                    href={upiUri}
                    className="w-full h-10 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors shadow-xs"
                  >
                    <i className="las la-mobile-alt text-base"></i>
                    <span>Pay ₹{inrAmount.toLocaleString("en-IN")} via UPI App</span>
                  </a>
                </div>

                {/* UTR Submission */}
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-widest mb-1.5">
                      12-Digit UTR / Reference Number *
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. 434712345678"
                      value={upiUtr}
                      onChange={(e) => setUpiUtr(e.target.value.toUpperCase())}
                      disabled={isProcessing}
                      className="w-full h-11 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3 text-sm font-mono uppercase focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-widest mb-1.5">
                      UPI App / Payer Note (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Paid via PhonePe / GPay"
                      value={upiNote}
                      onChange={(e) => setUpiNote(e.target.value)}
                      disabled={isProcessing}
                      className="w-full h-10 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3 text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                    />
                  </div>

                  {verificationError && (
                    <p className="text-xs text-rose-600 dark:text-rose-400 flex items-center gap-1">
                      <i className="las la-exclamation-circle"></i> {verificationError}
                    </p>
                  )}

                  <button
                    type="button"
                    onClick={handleUpiSubmit}
                    disabled={isProcessing || !upiUtr.trim()}
                    className="w-full h-12 min-h-[44px] flex items-center justify-center bg-blue-600 hover:bg-blue-500 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed text-white font-bold rounded-xl transition-colors shadow-sm cursor-pointer"
                  >
                    {isProcessing ? (
                      <span className="flex items-center gap-2">
                        <LoadingSpinner className="w-5 h-5 border-2" />
                        Submitting UTR...
                      </span>
                    ) : (
                      `Submit UPI Payment (₹${inrAmount.toLocaleString("en-IN")})`
                    )}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <p className="text-sm text-slate-600 dark:text-slate-400 mb-6 leading-relaxed">
                  We currently process payments securely via Cryptocurrency. Send <strong className="text-slate-900 dark:text-primary">${amount.toFixed(2)}</strong> to the wallet address below and provide your Transaction Hash.
                </p>

                {liveCryptoPrice && cryptoOptions.find(c => c.id === selectedCryptoId)?.symbol && (
                  <div className="bg-indigo-50 dark:bg-indigo-900/20 border border-indigo-100 dark:border-indigo-800/50 rounded-xl p-4 mb-6">
                    <div className="flex justify-between items-center mb-1">
                      <span className="text-xs font-bold text-indigo-700 dark:text-indigo-400 uppercase tracking-widest">Crypto Required</span>
                      {fetchingPrice ? (
                        <span className="text-xs text-indigo-500 animate-pulse">Live fetching...</span>
                      ) : (
                        <span className="text-xs text-indigo-500">
                          {isStablecoin ? "Pegged 1:1" : "Includes 1.5% buffer"}
                        </span>
                      )}
                    </div>
                    <div className="text-xl font-bold text-slate-900 dark:text-primary">
                      {fetchingPrice ? "..." : `~ ${cryptoRequired.toFixed(cryptoDecimals)} ${cryptoOptions.find(c => c.id === selectedCryptoId)?.symbol}`}
                    </div>
                    <div className="text-xs text-slate-500 mt-2">
                      Exchange Rate: 1 {cryptoOptions.find(c => c.id === selectedCryptoId)?.symbol} = ${liveCryptoPrice.toFixed(2)}
                    </div>
                  </div>
                )}

                <div className="space-y-4 mb-6">
                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-widest mb-1.5">Select Network</label>
                    <div className={isProcessing || cryptoInvoiceActive ? "opacity-50 pointer-events-none" : ""}>
                      <CustomSelect
                        options={cryptoOptions.map(opt => ({
                          value: opt.id!,
                          label: `${opt.name} (${opt.network})`,
                          logo: opt.logo
                        }))}
                        value={selectedCryptoId}
                        onChange={(val) => setSelectedCryptoId(val)}
                      />
                    </div>
                  </div>

                  {cryptoInvoiceActive && (
                    <div className="animate-in fade-in slide-in-from-top-4 duration-300">
                      <div className="bg-slate-50 dark:bg-slate-950 rounded-xl p-4 border border-slate-200 dark:border-slate-800 flex flex-col items-center mb-6">
                        <p className="text-xs text-slate-500 font-bold uppercase tracking-widest mb-4">
                          Time Remaining: {Math.floor(timeLeft / 60)}:{(timeLeft % 60).toString().padStart(2, '0')}
                        </p>
                        <div className="flex justify-center p-4 bg-white rounded-xl border border-gray-200 shadow-sm mx-auto w-fit mb-4">
                          <QRCodeSVG
                            value={(() => {
                              const selected = cryptoOptions.find(c => c.id === selectedCryptoId);
                              const addr = selected?.depositAddress || "";
                              const symbol = selected?.symbol.toUpperCase();
                              const finalCrypto = cryptoRequired.toFixed(cryptoDecimals);

                              if (symbol === "BTC") return `bitcoin:${addr}?amount=${finalCrypto}`;
                              if (symbol === "ETH" || symbol === "BNB") {
                                // Convert to Wei (10^18) for EIP-681 compatibility, avoiding scientific notation
                                // Fallback to raw address if BigInt isn't available, but BigInt is standard in modern JS
                                try {
                                  const weiValue = BigInt(Math.floor(parseFloat(finalCrypto) * 1e18)).toString();
                                  return `ethereum:${addr}?value=${weiValue}`;
                                } catch (e) {
                                  return `ethereum:${addr}`;
                                }
                              }
                              // For ERC20/BEP20/TRC20 tokens (USDT, USDC), just return the raw address 
                              // to prevent wallets from mistakenly sending the native gas token (ETH/BNB)
                              return addr;
                            })()}
                            bgColor="#ffffff"
                            fgColor="#000000"
                            includeMargin={true}
                            level="H"
                            size={220}
                          />
                        </div>
                        <label className="block text-xs font-bold text-slate-500 uppercase tracking-widest mb-1.5 text-left w-full">Deposit Address</label>
                        <div className="w-full relative group">
                          <input
                            readOnly
                            value={cryptoOptions.find(c => c.id === selectedCryptoId)?.depositAddress}
                            className="w-full h-11 min-h-[44px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 text-xs font-mono text-center text-slate-900 dark:text-primary focus:outline-none cursor-pointer"
                            onClick={() => {
                              const addr = cryptoOptions.find(c => c.id === selectedCryptoId)?.depositAddress;
                              if (addr) {
                                navigator.clipboard.writeText(addr);
                                toast.success("Address copied!");
                              }
                            }}
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-500 uppercase tracking-widest mb-1.5">Transaction Hash (TxID)</label>
                        <input
                          type="text"
                          placeholder="Paste your TxID here..."
                          className="w-full h-11 min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3 text-sm focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-colors outline-none font-mono"
                          value={txid}
                          onChange={(e) => setTxid(e.target.value)}
                          disabled={isProcessing}
                        />
                        {verificationError && (
                          <p className="text-xs text-red-500 mt-1.5 flex items-center gap-1">
                            <i className="las la-exclamation-circle"></i> {verificationError}
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <button
                  onClick={handleCheckout}
                  disabled={isProcessing || (cryptoInvoiceActive && !txid.trim())}
                  className="w-full h-12 min-h-[44px] flex items-center justify-center bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed text-white font-medium rounded-xl transition-colors shadow-sm shadow-indigo-600/20"
                >
                  {isProcessing ? (
                    <span className="flex items-center gap-2">
                      <LoadingSpinner className="w-5 h-5 border-2" />
                      Verifying Payment...
                    </span>
                  ) : (
                    cryptoInvoiceActive ? `Complete Order ($${amount})` : "Generate Invoice"
                  )}
                </button>
              </>
            )}
            <p className="text-[11px] text-center text-slate-400 mt-4 flex items-center justify-center gap-1">
              <i className="las la-lock"></i> Encrypted & Secure
            </p>
          </div>
        </div>

      </main>
    </div>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-base flex items-center justify-center">
          <LoadingSpinner className="w-12 h-12 border-[4px]" />
        </div>
      }
    >
      <CheckoutContent />
    </Suspense>
  );
}
