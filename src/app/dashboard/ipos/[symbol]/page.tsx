"use client";

import React, { useEffect, useState, useMemo } from "react";
import { useParams, useRouter } from "next/navigation";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import toast from "react-hot-toast";
import MultiPanAllotmentModal from "@/components/dashboard/MultiPanAllotmentModal";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";

interface QuotaItem {
  category: string;
  shares: string;
  percentage: string;
  maxAllottees: string;
  eligibleLimit: string;
  rules: string;
  isShareholder?: boolean;
  isEmployee?: boolean;
}

interface FinancialItem {
  period: string;
  revenue: string;
  pat: string;
  netWorth: string;
  borrowings: string;
}

export default function IpoDetailPage() {
  const params = useParams();
  const router = useRouter();
  const symbol = params.symbol as string;

  const [loading, setLoading] = useState(true);
  const [ipoData, setIpoData] = useState<any>(null);
  const [deepData, setDeepData] = useState<any>(null);
  const [isCheckerOpen, setIsCheckerOpen] = useState(false);
  const [selectedQuota, setSelectedQuota] = useState<"RETAIL" | "SHAREHOLDER" | "SNII" | "BNII">("RETAIL");
  const [selectedLots, setSelectedLots] = useState(1);

  useEffect(() => {
    fetchIpoDetails();
  }, [symbol]);

  const fetchIpoDetails = async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/ipos");
      if (!res.ok) throw new Error("Failed to fetch IPO data");

      const allIpos = await res.json();
      const decodedSymbol = decodeURIComponent(symbol);
      const specificIpo = allIpos.find(
        (i: any) =>
          i.symbol === decodedSymbol ||
          i.name?.toLowerCase().includes(decodedSymbol.toLowerCase()) ||
          decodedSymbol.toLowerCase().includes(i.name?.toLowerCase() || "")
      );

      if (!specificIpo) {
        toast.error("IPO details not found");
        router.push("/dashboard/ipos");
        return;
      }

      setIpoData(specificIpo);

      try {
        const detailRes = await fetch(
          `/api/ipos/details?url=${encodeURIComponent(specificIpo.detailUrl || "")}&name=${encodeURIComponent(specificIpo.name || "")}`
        );
        if (detailRes.ok) {
          const dData = await detailRes.json();
          setDeepData(dData);
        }
      } catch (e) {
        console.error("Failed to load deep data", e);
      }
    } catch (error) {
      console.error(error);
      toast.error("Error loading IPO details");
    } finally {
      setLoading(false);
    }
  };

  // Base Calculations
  const minAmt = ipoData?.minAmount || 15000;
  const minLt = ipoData?.minLot || 1;
  const isSme =
    ipoData?.exchange?.includes("SME") || ipoData?.name?.includes("SME");
  const isLive = ipoData?.status === "Live";

  // Tier Calculation for Retail, Shareholders, sHNI and bHNI
  const maxRetailLots = isSme ? 1 : Math.max(1, Math.floor(200000 / minAmt));
  const minSHNILots = isSme ? 1 : Math.ceil(200000 / minAmt);
  const maxSHNILots = isSme ? 5 : Math.max(minSHNILots, Math.floor(1000000 / minAmt));
  const minBHNILots = isSme ? 6 : Math.ceil(1000000 / minAmt);

  // Sync selected lots on quota change
  useEffect(() => {
    if (selectedQuota === "RETAIL" || selectedQuota === "SHAREHOLDER") {
      setSelectedLots(1);
    } else if (selectedQuota === "SNII") {
      setSelectedLots(minSHNILots);
    } else {
      setSelectedLots(minBHNILots);
    }
  }, [selectedQuota, minSHNILots, minBHNILots]);

  // Quota & Reservations logic - 100% dynamic from live scraped details
  const quotaReservations: QuotaItem[] = useMemo(() => {
    return deepData?.quotas || [];
  }, [deepData?.quotas]);

  // Check if Shareholders Quota is present in this IPO
  const shareholderQuotaItem = useMemo(() => {
    return quotaReservations.find(
      (q) =>
        q.isShareholder ||
        q.category.toLowerCase().includes("shareholder") ||
        q.category.toLowerCase().includes("share holder")
    );
  }, [quotaReservations]);

  if (loading) {
    return (
      <div className="flex flex-col h-[65vh] items-center justify-center gap-3">
        <LoadingSpinner className="w-8 h-8 text-purple-600" />
        <p className="text-xs text-secondary font-medium">
          Loading Live IPO Intelligence & Quotas...
        </p>
      </div>
    );
  }

  if (!ipoData) return null;

  // Timeline Step Tracker
  const parseDate = (dStr: string) => {
    if (!dStr || dStr === "TBA") return Infinity;
    const d = new Date(dStr);
    return isNaN(d.getTime()) ? Infinity : d.getTime();
  };

  const today = new Date().getTime();
  const timelineSteps = [
    {
      label: "Bidding Open",
      date: ipoData.date,
      time: parseDate(ipoData.date),
      icon: "la-door-open",
    },
    {
      label: "Bidding Close",
      date: ipoData.closeDate,
      time: parseDate(ipoData.closeDate),
      icon: "la-door-closed",
    },
    {
      label: "Allotment Finalized",
      date: deepData?.allotmentDate || ipoData.allotmentDate || "TBA",
      time: parseDate(deepData?.allotmentDate || ipoData.allotmentDate),
      icon: "la-award",
    },
    {
      label: "Refunds / Unblocking",
      date: deepData?.refundsDate || "1 Day after Allotment",
      time: parseDate(deepData?.refundsDate),
      icon: "la-undo",
    },
    {
      label: "Demat Transfer",
      date: deepData?.dematDate || "Prior to Listing",
      time: parseDate(deepData?.dematDate),
      icon: "la-wallet",
    },
    {
      label: "Listing on Exchange",
      date: deepData?.listingDate || ipoData.listingDate || "TBA",
      time: parseDate(deepData?.listingDate || ipoData.listingDate),
      icon: "la-flag-checkered",
    },
  ];

  let currentStepIndex = -1;
  timelineSteps.forEach((s, i) => {
    if (today >= s.time && s.date !== "TBA") {
      currentStepIndex = i;
    }
  });

  if (ipoData.status === "Closed" && currentStepIndex < 1) currentStepIndex = 1;
  if (ipoData.status === "Allotment Awaited" && currentStepIndex < 2) currentStepIndex = 1;
  if (ipoData.status === "Allotment Out" && currentStepIndex < 3) currentStepIndex = 2;
  if (ipoData.status === "Listed" && currentStepIndex < 5) currentStepIndex = 5;

  const getProgressWidth = (idx: number) => {
    if (idx === -1) return 0;
    if (idx >= timelineSteps.length - 1) return 100;
    return idx * (100 / (timelineSteps.length - 1));
  };
  const timelineWidth = getProgressWidth(currentStepIndex);

  // Computed Current Investment for interactive calculator
  const computedShares = selectedLots * minLt;
  const computedAmount = selectedLots * minAmt;

  const latestGmpItem =
    deepData?.gmpHistory && deepData.gmpHistory.length > 0
      ? deepData.gmpHistory[deepData.gmpHistory.length - 1]
      : null;

  const displayGmp = latestGmpItem
    ? `₹${latestGmpItem.gmp} (${latestGmpItem.gmpPct >= 0 ? "+" : ""}${latestGmpItem.gmpPct}%)`
    : ipoData.gmp || "₹0 (0%)";

  const hasPositiveGmp =
    (latestGmpItem && latestGmpItem.gmp > 0) ||
    Boolean(
      ipoData.gmp &&
        !ipoData.gmp.startsWith("₹0") &&
        !ipoData.gmp.includes("--")
    );

  const retailSubStr =
    deepData?.subsRetail && deepData.subsRetail !== "--"
      ? deepData.subsRetail
      : ipoData.subsRetail && ipoData.subsRetail !== "--"
        ? ipoData.subsRetail
        : deepData?.subsTotal && deepData.subsTotal !== "--"
          ? deepData.subsTotal
          : ipoData.subs || ipoData.subscription || "";

  const retailSubNum = Number(String(retailSubStr).replace(/[^0-9.]/g, "")) || 0;
  const retailChancePct =
    ipoData.status === "Upcoming"
      ? null
      : retailSubNum <= 0
        ? null
        : retailSubNum <= 1
          ? 100
          : Math.min(99, Math.max(0.5, (1 / retailSubNum) * 100));

  return (
    <div className="w-full max-w-7xl mx-auto min-w-0 space-y-5 sm:space-y-8 pb-24 animate-fade-in text-primary">
      {/* 1. Header Navigation Bar */}
      <div className="flex items-center justify-between gap-2 sticky top-0 bg-base/85 backdrop-blur-xl z-40 py-3 border-b border-default">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
          <button
            onClick={() => router.back()}
            className="w-9 h-9 shrink-0 flex items-center justify-center rounded-xl bg-surface hover:bg-elevated text-secondary hover:text-primary transition-all border border-default shadow-xs"
            aria-label="Back to IPOs"
          >
            <i className="las la-arrow-left text-lg"></i>
          </button>
          <div className="min-w-0 flex-1">
            <h1
              style={{ color: "var(--text-primary)" }}
              className="text-base sm:text-2xl font-extrabold tracking-tight leading-tight truncate"
            >
              {ipoData.name}
            </h1>
            <p className="text-[10px] sm:text-[11px] text-muted font-mono tracking-wider uppercase mt-0.5 truncate">
              {ipoData.symbol || "MAINBOARD"} &bull; {ipoData.exchange || "NSE/BSE"} &bull;{" "}
              {deepData?.issueType || "Book Built Issue"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <Badge
            variant="neutral"
            className="bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20 text-xs hidden sm:inline-flex"
          >
            <i className="las la-building mr-1"></i> {isSme ? "SME ISSUE" : "MAINBOARD"}
          </Badge>

          <span
            className={`inline-flex items-center rounded-lg px-2.5 py-1 text-xs font-bold uppercase tracking-wider whitespace-nowrap border ${
              isLive
                ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                : ipoData.status === "Upcoming"
                ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20"
                : ipoData.status === "Allotment Out"
                ? "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20"
                : ipoData.status === "Listed"
                ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                : "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20"
            }`}
          >
            {isLive && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse mr-1.5"></span>
            )}
            {ipoData.status || "Upcoming"}
          </span>

          {ipoData.status === "Allotment Out" && (
            <Button
              onClick={() => router.push(`/dashboard/ipos/allotment?ipo=${encodeURIComponent(ipoData.name)}`)}
              className="text-xs py-1.5 px-3 bg-purple-600 hover:bg-purple-700 text-white font-bold rounded-xl flex items-center gap-1.5 shadow-xs"
            >
              <i className="las la-poll-h text-sm"></i>
              <span className="hidden sm:inline">Check Allotment</span>
            </Button>
          )}
        </div>
      </div>

      {/* 2. Hero Header Card */}
      <div className="relative rounded-3xl overflow-hidden border border-default shadow-sm bg-surface">
        <div className="p-5 sm:p-7 flex flex-col lg:flex-row lg:items-center gap-6">
          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-elevated border border-default flex items-center justify-center font-extrabold text-2xl sm:text-3xl text-purple-600 dark:text-purple-400 shrink-0">
            {ipoData.name.charAt(0).toUpperCase()}
          </div>

          <div className="flex-1 w-full flex flex-col md:flex-row justify-between gap-5">
            <div className="space-y-3 min-w-0">
              <div>
                <p className="text-[10px] text-secondary uppercase tracking-widest font-bold mb-1">
                  Issue Bidding Window
                </p>
                <p
                  style={{ color: "var(--text-primary)" }}
                  className="text-sm sm:text-base font-semibold bg-elevated px-3 py-1.5 rounded-xl inline-block border border-default"
                >
                  <i className="las la-calendar-day text-purple-500 mr-2"></i>
                  {ipoData.date} <span className="text-secondary mx-1.5">&rarr;</span>{" "}
                  {ipoData.closeDate}
                </p>
              </div>

              <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2.5 sm:gap-3">
                <div className="bg-elevated px-3.5 py-2.5 rounded-xl border border-default min-w-0">
                  <p className="text-[10px] text-secondary uppercase tracking-wider mb-0.5 truncate">
                    Price Band
                  </p>
                  <p
                    style={{ color: "var(--text-primary)" }}
                    className="text-sm sm:text-base font-bold font-mono truncate"
                  >
                    {ipoData.priceRange || ipoData.issuePrice || "TBA"}
                  </p>
                </div>
                <div className="bg-elevated px-3.5 py-2.5 rounded-xl border border-default min-w-0">
                  <p className="text-[10px] text-secondary uppercase tracking-wider mb-0.5 truncate">
                    Lot Size
                  </p>
                  <p
                    style={{ color: "var(--text-primary)" }}
                    className="text-sm sm:text-base font-bold font-mono truncate"
                  >
                    {minLt} Shares
                  </p>
                </div>
                <div className="bg-elevated px-3.5 py-2.5 rounded-xl border border-default min-w-0">
                  <p className="text-[10px] text-secondary uppercase tracking-wider mb-0.5 truncate">
                    Min. Retail Bid
                  </p>
                  <p
                    style={{ color: "var(--text-primary)" }}
                    className="text-sm sm:text-base font-bold font-mono truncate"
                  >
                    ₹{minAmt.toLocaleString()}
                  </p>
                </div>
                <div className="bg-elevated px-3.5 py-2.5 rounded-xl border border-default min-w-0">
                  <p className="text-[10px] text-secondary uppercase tracking-wider mb-0.5 truncate">
                    Total Issue Size
                  </p>
                  <p
                    style={{ color: "var(--text-primary)" }}
                    className="text-sm sm:text-base font-bold font-mono truncate"
                  >
                    {ipoData.issueSize || deepData?.issueSize || "TBA"}
                  </p>
                </div>
                {deepData?.employeeDiscount && (
                  <div className="col-span-2 sm:col-span-1 bg-purple-500/10 border border-purple-500/20 px-3.5 py-2.5 rounded-xl min-w-0">
                    <p className="text-[10px] text-purple-600 dark:text-purple-400 uppercase tracking-wider font-bold mb-0.5">
                      Employee Discount
                    </p>
                    <p className="text-sm sm:text-base font-bold font-mono text-purple-600 dark:text-purple-400">
                      ₹{deepData.employeeDiscount} / share
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Premium / LTP Box + Quick Bid */}
            <div className="bg-elevated p-4 sm:p-5 rounded-2xl border border-default shadow-xs flex flex-col justify-center items-center w-full md:w-auto md:min-w-[230px] shrink-0 gap-2">
              <p className="text-[10px] text-secondary uppercase tracking-widest font-bold">
                {ipoData.status === "Listed" ? "Current LTP" : "Expected Premium (GMP)"}
              </p>
              <div
                className={`text-xl sm:text-2xl font-extrabold font-mono tracking-tight text-center ${
                  ipoData.status === "Listed" || hasPositiveGmp
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-secondary"
                }`}
              >
                {ipoData.status === "Listed" ? ipoData.currentLtp || "--" : displayGmp}
              </div>
              <p className="text-[10px] text-secondary font-medium text-center">
                {latestGmpItem
                  ? `Est. Listing: ${latestGmpItem.estListing} (${latestGmpItem.estGain}/lot)`
                  : ipoData.status === "Listed"
                    ? "Exchange Traded"
                    : "Grey Market Estimate"}
              </p>

              {(isLive || ipoData.status === "Closing Today") && (
                <Button
                  onClick={() =>
                    router.push(
                      `/dashboard/ipos?log=true&symbol=${encodeURIComponent(
                        ipoData.symbol || ipoData.name
                      )}&lots=${selectedLots}&amount=${computedAmount}`
                    )
                  }
                  className="w-full mt-1 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5"
                >
                  <i className="las la-plus-circle text-sm"></i>
                  <span>Log Bid Now</span>
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 3. PRIMARY ANALYTICS: GMP TREND CHART & LIVE RUNNING SUBSCRIPTIONS */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* GMP Trend Chart (Left 7 cols) */}
        <div className="lg:col-span-7 rounded-3xl border border-default bg-surface p-5 sm:p-6 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-default">
            <div>
              <h2
                style={{ color: "var(--text-primary)" }}
                className="font-bold flex items-center gap-2 text-sm sm:text-base"
              >
                <i className="las la-chart-area text-emerald-600 dark:text-emerald-400 text-xl"></i>
                <span>Grey Market Premium (GMP) Trend</span>
              </h2>
              <p className="text-[11px] text-secondary">
                Daily GMP movement &amp; estimated listing gain
              </p>
            </div>
            <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
              {displayGmp}
            </span>
          </div>

          {deepData?.gmpHistory && deepData.gmpHistory.length > 0 ? (
            <>
              <div className="h-56 sm:h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={deepData.gmpHistory} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                    <defs>
                      <linearGradient id="gmpFillHero" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-default)" vertical={false} />
                    <XAxis
                      dataKey="date"
                      tick={{ fontSize: 11, fill: "var(--text-secondary)" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: "var(--text-secondary)" }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => `₹${v}`}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "var(--bg-surface)",
                        borderColor: "var(--border-default)",
                        borderRadius: "12px",
                        fontSize: "12px",
                        color: "var(--text-primary)",
                      }}
                      formatter={(value: any, _name: any, props: any) => [
                        `₹${value} (${props?.payload?.gmpPct ?? 0}%) • Est: ${props?.payload?.estListing || "--"}`,
                        "GMP",
                      ]}
                    />
                    <Area
                      type="monotone"
                      dataKey="gmp"
                      stroke="#10b981"
                      strokeWidth={2.5}
                      fill="url(#gmpFillHero)"
                      activeDot={{ r: 5 }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>

              {latestGmpItem && (
                <div className="grid grid-cols-3 gap-2 p-3 rounded-2xl bg-elevated border border-default text-xs text-center">
                  <div>
                    <span className="text-[10px] text-secondary uppercase font-bold block">Latest GMP</span>
                    <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                      ₹{latestGmpItem.gmp} ({latestGmpItem.gmpPct}%)
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-secondary uppercase font-bold block">Est. Listing</span>
                    <span style={{ color: "var(--text-primary)" }} className="font-mono font-bold">
                      {latestGmpItem.estListing}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-secondary uppercase font-bold block">Est. Lot Gain</span>
                    <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                      {latestGmpItem.estGain}
                    </span>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="p-8 rounded-2xl bg-elevated border border-dashed border-default text-center text-xs text-secondary flex flex-col items-center justify-center min-h-[200px]">
              <i className="las la-chart-line text-3xl text-secondary mb-2"></i>
              <p>Daily GMP history chart is not published yet for this IPO.</p>
              <p style={{ color: "var(--text-primary)" }} className="font-mono font-bold mt-1">
                Current GMP: {displayGmp}
              </p>
            </div>
          )}
        </div>

        {/* Live Running Subscriptions (Right 5 cols) */}
        <div className="lg:col-span-5 rounded-3xl border border-default bg-surface overflow-hidden shadow-xs flex flex-col justify-between">
          <div>
            <div className="p-4 sm:p-5 border-b border-default bg-elevated flex flex-wrap justify-between items-center gap-2">
              <h2
                style={{ color: "var(--text-primary)" }}
                className="font-bold flex items-center gap-2 text-sm sm:text-base"
              >
                <i className="las la-fire text-orange-500 text-lg"></i> Live Running Subscriptions
              </h2>
              <span
                className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                  ipoData.status === "Upcoming"
                    ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20"
                    : ipoData.status === "Live" || ipoData.status === "Closing Today"
                      ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                      : "bg-surface text-secondary border-default"
                }`}
              >
                {ipoData.status === "Upcoming"
                  ? "Not Opened Yet"
                  : ipoData.status === "Live" || ipoData.status === "Closing Today"
                    ? "Live Bidding Open"
                    : "Bidding Closed"}
              </span>
            </div>

            <div className="grid grid-cols-2 divide-x divide-y divide-default">
              <div className="p-4 sm:p-5 flex flex-col justify-center items-center text-center">
                <p className="text-[10px] uppercase text-secondary mb-1 font-bold">QIB Quota</p>
                <p style={{ color: "var(--text-primary)" }} className="text-xl font-bold font-mono">
                  {ipoData.status === "Upcoming"
                    ? "Not Opened"
                    : deepData?.subsQib && deepData.subsQib !== "--"
                      ? deepData.subsQib
                      : ipoData.subsQib && ipoData.subsQib !== "--"
                        ? ipoData.subsQib
                        : "--"}
                </p>
              </div>
              <div className="p-4 sm:p-5 flex flex-col justify-center items-center text-center">
                <p className="text-[10px] uppercase text-secondary mb-1 font-bold">NII / HNI Quota</p>
                <p style={{ color: "var(--text-primary)" }} className="text-xl font-bold font-mono">
                  {ipoData.status === "Upcoming"
                    ? "Not Opened"
                    : deepData?.subsNii && deepData.subsNii !== "--"
                      ? deepData.subsNii
                      : ipoData.subsNii && ipoData.subsNii !== "--"
                        ? ipoData.subsNii
                        : "--"}
                </p>
              </div>
              <div className="p-4 sm:p-5 flex flex-col justify-center items-center text-center">
                <p className="text-[10px] uppercase text-purple-600 dark:text-purple-400 mb-1 font-bold">
                  Retail Quota
                </p>
                <p style={{ color: "var(--text-primary)" }} className="text-xl font-bold font-mono">
                  {ipoData.status === "Upcoming"
                    ? "Not Opened"
                    : deepData?.subsRetail && deepData.subsRetail !== "--"
                      ? deepData.subsRetail
                      : ipoData.subsRetail && ipoData.subsRetail !== "--"
                        ? ipoData.subsRetail
                        : "--"}
                </p>
              </div>
              <div className="p-4 sm:p-5 flex flex-col justify-center items-center text-center">
                <p className="text-[10px] uppercase text-emerald-600 dark:text-emerald-400 mb-1 font-bold">
                  Total Subscription
                </p>
                <p className="text-xl font-extrabold font-mono text-emerald-600 dark:text-emerald-400">
                  {ipoData.status === "Upcoming"
                    ? "Not Opened"
                    : deepData?.subsTotal && deepData.subsTotal !== "--"
                      ? deepData.subsTotal
                      : ipoData.subs || ipoData.subscription || "--"}
                </p>
              </div>
            </div>
          </div>

          <div className="p-4 bg-elevated border-t border-default flex items-center justify-between gap-2 text-xs">
            <span className="text-secondary font-semibold">Est. Retail Allotment Chance:</span>
            <span
              className={`font-mono font-extrabold ${
                retailChancePct === null
                  ? "text-secondary"
                  : retailChancePct >= 25
                    ? "text-emerald-600 dark:text-emerald-400"
                    : retailChancePct >= 8
                      ? "text-amber-600 dark:text-amber-400"
                      : "text-rose-600 dark:text-rose-400"
              }`}
            >
              {ipoData.status === "Upcoming"
                ? "Not Opened Yet"
                : retailChancePct === null
                  ? "Awaiting Data"
                  : retailChancePct === 100
                    ? "~100% (Easy)"
                    : `${retailChancePct >= 10 ? retailChancePct.toFixed(0) : retailChancePct.toFixed(1)}% (1 in ${retailSubNum.toFixed(1)}x)`}
            </span>
          </div>
        </div>
      </div>

      {/* 3. SPECIAL SHAREHOLDERS QUOTA CALLOUT BANNER (When Applicable) */}
      {shareholderQuotaItem && (
        <div className="rounded-3xl border border-amber-500/30 bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-transparent p-5 sm:p-6 shadow-xs space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-600 dark:text-amber-400 text-lg">
                <i className="las la-crown"></i>
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-amber-600 dark:text-amber-400 flex flex-wrap items-center gap-2">
                  <span>Shareholders Quota Available ({shareholderQuotaItem.percentage})</span>
                  <span className="text-[10px] font-bold bg-amber-500/20 text-amber-700 dark:text-amber-300 px-2 py-0.5 rounded-full uppercase">
                    Double Application Allowed
                  </span>
                </h3>
                <p className="text-xs text-secondary mt-0.5">
                  Reserved Shares: <span className="font-mono font-bold text-primary">{shareholderQuotaItem.shares}</span> &bull; Eligible limit: <span className="font-semibold text-primary">{shareholderQuotaItem.eligibleLimit}</span>
                </p>
              </div>
            </div>

            <Button
              onClick={() => {
                setSelectedQuota("SHAREHOLDER");
                setSelectedLots(1);
              }}
              className="py-1.5 px-3 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-xl shadow-xs shrink-0"
            >
              <i className="las la-calculator mr-1"></i> Apply as Shareholder
            </Button>
          </div>

          <div className="p-3 rounded-xl bg-surface/80 border border-amber-500/20 text-xs text-secondary space-y-1">
            <p className="font-bold text-primary flex items-center gap-1.5">
              <i className="las la-info-circle text-amber-500"></i>
              <span>Insider Application Strategy:</span>
            </p>
            <p className="leading-relaxed">
              If you held shares of the parent company on the record date, you can apply in <strong>BOTH</strong> the <strong>Retail Quota</strong> (up to ₹2 Lakh) AND the <strong>Shareholders Quota</strong> (up to ₹2 Lakh) using the <strong>SAME PAN card</strong>! Both applications will be treated as separate valid bids.
            </p>
            {deepData?.reservationNote && (
              <p className="text-[11px] text-muted pt-1 border-t border-default/50 italic">
                &ldquo;{deepData.reservationNote}&rdquo;
              </p>
            )}
          </div>
        </div>
      )}

      {/* 4. ELIGIBLE QUOTA & RESERVATION BREAKDOWN */}
      <div className="rounded-3xl border border-default bg-surface p-5 sm:p-6 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-default">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-primary flex items-center gap-2">
              <i className="las la-pie-chart text-purple-600 dark:text-purple-400 text-xl"></i>
              <span>Eligible Quota & Investor Reservations</span>
            </h2>
            <p className="text-xs text-muted mt-0.5">
              SEBI statutory allocation limits, shares reserved, and allotment methodology
            </p>
          </div>
          <span className="text-[11px] font-bold uppercase text-purple-600 dark:text-purple-400 bg-purple-500/10 px-2.5 py-1 rounded-lg border border-purple-500/20 w-fit">
            {isSme ? "SEBI SME Quota" : "SEBI Mainboard Quota"}
          </span>
        </div>

        {/* Quota Cards Grid */}
        {quotaReservations.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {quotaReservations.map((quota, idx) => {
              const isRetail = quota.category.toLowerCase().includes("retail");
              const isSHNI =
                quota.category.toLowerCase().includes("snii") ||
                quota.category.toLowerCase().includes("s-hni") ||
                quota.category.toLowerCase().includes("< ₹10l");
              const isBHNI =
                quota.category.toLowerCase().includes("bnii") ||
                quota.category.toLowerCase().includes("b-hni") ||
                quota.category.toLowerCase().includes("> ₹10l");
              const isShareholder =
                quota.isShareholder ||
                quota.category.toLowerCase().includes("shareholder");
              const isEmployee =
                quota.isEmployee ||
                quota.category.toLowerCase().includes("employee");

              return (
                <div
                  key={idx}
                  className={`p-4 rounded-2xl bg-elevated border transition-all flex flex-col justify-between space-y-3 ${
                    isShareholder
                      ? "border-amber-500/50 bg-amber-500/5"
                      : isRetail
                      ? "border-purple-500/30"
                      : "border-default hover:border-purple-500/30"
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span
                        className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded border ${
                          isShareholder
                            ? "bg-amber-500/20 text-amber-600 dark:text-amber-400 border-amber-500/30"
                            : isRetail
                            ? "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20"
                            : isSHNI
                            ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20"
                            : isBHNI
                            ? "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/20"
                            : isEmployee
                            ? "bg-pink-500/10 text-pink-600 dark:text-pink-400 border-pink-500/20"
                            : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                        }`}
                      >
                        {quota.percentage}
                      </span>
                      {quota.maxAllottees && quota.maxAllottees !== "--" && (
                        <span className="text-[10px] text-muted font-medium">
                          Max: {quota.maxAllottees}
                        </span>
                      )}
                    </div>

                    <h3 className="font-bold text-sm text-primary leading-snug flex items-center gap-1.5">
                      {isShareholder && <i className="las la-crown text-amber-500"></i>}
                      <span>{quota.category}</span>
                    </h3>

                    <div className="mt-2.5 pt-2 border-t border-default space-y-1.5 text-xs">
                      <div className="flex justify-between items-center">
                        <span className="text-muted text-[11px]">Investment Limit:</span>
                        <span className="font-semibold text-primary text-[11px] truncate max-w-[150px]">
                          {quota.eligibleLimit}
                        </span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-muted text-[11px]">Reserved Shares:</span>
                        <span className="font-mono font-semibold text-primary text-[11px]">
                          {quota.shares}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="p-2.5 rounded-xl bg-surface border border-default text-[11px] text-muted space-y-1">
                    <span className="font-bold text-primary block text-[10px] uppercase">
                      Allotment Rule:
                    </span>
                    <p className="line-clamp-2 leading-relaxed">{quota.rules}</p>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="p-8 rounded-2xl bg-elevated border border-dashed border-default text-center">
            <p className="text-xs text-secondary font-medium">
              Official quota reservations will appear here once published by the registrar & company in the Final RHP.
            </p>
          </div>
        )}
      </div>

      {/* 5. INTERACTIVE QUOTA APPLICATION CALCULATOR */}
      <div className="rounded-3xl border border-default bg-surface p-5 sm:p-6 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-default">
          <div>
            <h2
              style={{ color: "var(--text-primary)" }}
              className="text-base sm:text-lg font-extrabold flex items-center gap-2"
            >
              <i className="las la-calculator text-emerald-600 dark:text-emerald-400 text-xl"></i>
              <span>Interactive Application &amp; Quota Calculator</span>
            </h2>
            <p className="text-xs text-secondary mt-0.5">
              Select your application category to calculate required UPI mandate amount, max lots, and eligibility
            </p>
          </div>

          {/* Tier Selector Buttons */}
          <div className="flex items-center gap-1 bg-elevated p-1 rounded-xl border border-default text-xs font-bold flex-wrap">
            <button
              onClick={() => setSelectedQuota("RETAIL")}
              className={`px-3 py-1.5 rounded-lg transition-all ${
                selectedQuota === "RETAIL"
                  ? "bg-purple-600 text-white shadow-xs"
                  : "text-muted hover:text-primary"
              }`}
            >
              Retail (&lt; ₹2L)
            </button>
            {shareholderQuotaItem && (
              <button
                onClick={() => setSelectedQuota("SHAREHOLDER")}
                className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1 ${
                  selectedQuota === "SHAREHOLDER"
                    ? "bg-amber-600 text-white shadow-xs"
                    : "text-amber-600 dark:text-amber-400 hover:text-amber-700"
                }`}
              >
                <i className="las la-crown"></i>
                <span>Shareholders</span>
              </button>
            )}
            <button
              onClick={() => setSelectedQuota("SNII")}
              className={`px-3 py-1.5 rounded-lg transition-all ${
                selectedQuota === "SNII"
                  ? "bg-purple-600 text-white shadow-xs"
                  : "text-muted hover:text-primary"
              }`}
            >
              sHNI (₹2L - ₹10L)
            </button>
            <button
              onClick={() => setSelectedQuota("BNII")}
              className={`px-3 py-1.5 rounded-lg transition-all ${
                selectedQuota === "BNII"
                  ? "bg-purple-600 text-white shadow-xs"
                  : "text-muted hover:text-primary"
              }`}
            >
              bHNI (&gt; ₹10L)
            </button>
          </div>
        </div>

        {/* Calculator Display */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 p-4 rounded-2xl bg-elevated border border-default items-center">
          <div>
            <span className="text-[10px] text-muted uppercase font-bold block mb-1">
              Select Lots to Apply
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={() =>
                  setSelectedLots((prev) =>
                    Math.max(
                      selectedQuota === "RETAIL" || selectedQuota === "SHAREHOLDER"
                        ? 1
                        : selectedQuota === "SNII"
                        ? minSHNILots
                        : minBHNILots,
                      prev - 1
                    )
                  )
                }
                style={{ color: "var(--text-primary)" }}
                className="w-9 h-9 rounded-xl bg-surface border border-default hover:border-purple-500/50 hover:bg-elevated flex items-center justify-center font-bold text-lg transition-colors cursor-pointer"
              >
                -
              </button>
              <input
                type="number"
                min={
                  selectedQuota === "RETAIL" || selectedQuota === "SHAREHOLDER"
                    ? 1
                    : selectedQuota === "SNII"
                    ? minSHNILots
                    : minBHNILots
                }
                max={
                  selectedQuota === "RETAIL" || selectedQuota === "SHAREHOLDER"
                    ? maxRetailLots
                    : selectedQuota === "SNII"
                    ? maxSHNILots
                    : 100
                }
                value={selectedLots}
                onChange={(e) => setSelectedLots(Number(e.target.value) || 1)}
                style={{ color: "var(--text-primary)" }}
                className="w-20 text-center font-bold font-mono text-base py-1.5 bg-surface border border-default rounded-xl focus:outline-none focus:border-purple-500"
              />
              <button
                onClick={() =>
                  setSelectedLots((prev) =>
                    Math.min(
                      selectedQuota === "RETAIL" || selectedQuota === "SHAREHOLDER"
                        ? maxRetailLots
                        : selectedQuota === "SNII"
                        ? maxSHNILots
                        : 100,
                      prev + 1
                    )
                  )
                }
                style={{ color: "var(--text-primary)" }}
                className="w-9 h-9 rounded-xl bg-surface border border-default hover:border-purple-500/50 hover:bg-elevated flex items-center justify-center font-bold text-lg transition-colors cursor-pointer"
              >
                +
              </button>
            </div>
            <span className="text-[10px] text-muted mt-1 block">
              {selectedQuota === "RETAIL" || selectedQuota === "SHAREHOLDER"
                ? `1 to ${maxRetailLots} lots permitted`
                : selectedQuota === "SNII"
                ? `${minSHNILots} to ${maxSHNILots} lots permitted`
                : `Min ${minBHNILots} lots`}
            </span>
          </div>

          <div>
            <span className="text-[10px] text-muted uppercase font-bold block mb-1">
              Total Shares
            </span>
            <p className="text-xl sm:text-2xl font-bold font-mono text-primary">
              {computedShares.toLocaleString()} Shares
            </p>
            <span className="text-[10px] text-muted mt-0.5 block">
              {selectedLots} Lot(s) &times; {minLt} shares
            </span>
          </div>

          <div>
            <span className="text-[10px] text-muted uppercase font-bold block mb-1">
              Required Cut-off Amount
            </span>
            <p className="text-xl sm:text-2xl font-extrabold font-mono text-purple-600 dark:text-purple-400">
              ₹{computedAmount.toLocaleString()}
            </p>
            <span className="text-[10px] text-muted mt-0.5 block">
              Blocked via UPI / ASBA
            </span>
          </div>

          <div className="flex flex-col gap-2">
            {(isLive || ipoData.status === "Closing Today") ? (
              <Button
                onClick={() =>
                  router.push(
                    `/dashboard/ipos?log=true&symbol=${encodeURIComponent(
                      ipoData.symbol || ipoData.name
                    )}&lots=${selectedLots}&amount=${computedAmount}`
                  )
                }
                className="w-full py-2.5 bg-purple-600 hover:bg-purple-700 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-xs"
              >
                <i className="las la-plus-circle text-base"></i>
                <span>
                  Apply as {selectedQuota === "SHAREHOLDER" ? "Shareholder" : selectedQuota}
                </span>
              </Button>
            ) : (
              <div className="w-full py-2.5 rounded-xl border border-default bg-surface text-secondary font-bold text-xs flex items-center justify-center gap-1.5 cursor-not-allowed">
                <i className="las la-clock text-base"></i>
                <span>
                  {ipoData.status === "Upcoming" ? `Not Opened (Opens ${ipoData.date})` : "Bidding Closed"}
                </span>
              </div>
            )}
            {ipoData.status === "Allotment Out" && (
              <button
                onClick={() => router.push(`/dashboard/ipos/allotment?ipo=${encodeURIComponent(ipoData.name)}`)}
                className="w-full py-1.5 text-xs text-secondary hover:text-primary font-semibold flex items-center justify-center gap-1 cursor-pointer"
              >
                <i className="las la-users"></i> Check Multi-PAN Allotment
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 6. Timeline & Financials */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="space-y-6 lg:col-span-2">

          {/* Timeline Schedule */}
          <Card className="p-5 sm:p-6 bg-surface border-default shadow-xs rounded-3xl">
            <h3 className="font-bold text-primary flex items-center gap-2 mb-6 text-sm sm:text-base">
              <i className="las la-project-diagram text-purple-500 text-lg"></i> Complete IPO Schedule & Milestones
            </h3>

            {/* Mobile Timeline Grid */}
            <div className="grid grid-cols-2 gap-3 sm:hidden">
              {timelineSteps.map((step, idx) => {
                const isCompleted = currentStepIndex >= idx;
                return (
                  <div
                    key={idx}
                    className={`p-3 rounded-2xl border flex items-start gap-2.5 ${
                      isCompleted
                        ? "bg-purple-500/5 border-purple-500/30"
                        : "bg-elevated border-default"
                    }`}
                  >
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center border text-[11px] shrink-0 mt-0.5 ${
                        isCompleted
                          ? "bg-purple-600 text-white border-purple-600"
                          : "bg-surface text-muted border-default"
                      }`}
                    >
                      <i className={`las ${isCompleted ? "la-check" : step.icon}`}></i>
                    </div>
                    <div className="min-w-0">
                      <p
                        className={`text-[11px] font-bold leading-tight ${
                          isCompleted ? "text-primary" : "text-muted"
                        }`}
                      >
                        {step.label}
                      </p>
                      <p className="text-[10px] text-muted mt-0.5 truncate">
                        {step.date}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Timeline */}
            <div className="hidden sm:block relative px-4">
              <div className="absolute top-3 left-6 w-[calc(100%-3rem)] h-1 bg-elevated rounded-full overflow-hidden">
                <div
                  className="h-full bg-purple-600 transition-all duration-700 ease-in-out"
                  style={{ width: `${timelineWidth}%` }}
                ></div>
              </div>

              <div className="flex justify-between relative z-10 gap-2">
                {timelineSteps.map((step, idx) => {
                  const isCompleted = currentStepIndex >= idx;

                  return (
                    <div key={idx} className="flex flex-col items-center min-w-[85px]">
                      <div
                        className={`w-7 h-7 rounded-full flex items-center justify-center border-2 mb-2 text-xs shadow-xs transition-colors shrink-0 ${
                          isCompleted
                            ? "bg-purple-600 text-white border-purple-600"
                            : "bg-surface text-muted border-default"
                        }`}
                      >
                        <i className={`las ${isCompleted ? "la-check" : step.icon}`}></i>
                      </div>
                      <p
                        className={`text-xs font-bold text-center leading-tight ${
                          isCompleted ? "text-primary" : "text-muted"
                        }`}
                      >
                        {step.label}
                      </p>
                      <p className="text-[10px] text-muted text-center mt-0.5 whitespace-nowrap">
                        {step.date}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="mt-8 grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 bg-elevated rounded-2xl border border-default text-xs">
              <div>
                <p className="text-[10px] text-muted uppercase font-bold">Issue Size</p>
                <p className="text-xs sm:text-sm font-semibold text-primary mt-0.5">
                  {ipoData.issueSize || deepData?.issueSize || "--"}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-muted uppercase font-bold">Face Value</p>
                <p className="text-xs sm:text-sm font-semibold text-primary mt-0.5">
                  {deepData?.faceValue || "₹10 per share"}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-muted uppercase font-bold">Listing Exchanges</p>
                <p className="text-xs sm:text-sm font-semibold text-primary mt-0.5">
                  {ipoData.exchange || "NSE / BSE"}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-muted uppercase font-bold">Registrar</p>
                <p className="text-xs sm:text-sm font-semibold text-primary mt-0.5 truncate">
                  {deepData?.registrar || "Link Intime / KFintech"}
                </p>
              </div>
            </div>
          </Card>

          {/* Company Financials (Dynamic Multi-Year Table) */}
          {deepData?.financials && deepData.financials.length > 0 && (
            <div className="rounded-3xl border border-default bg-surface p-5 sm:p-6 shadow-xs space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-default">
                <div>
                  <h3 className="font-bold text-primary flex items-center gap-2 text-sm sm:text-base">
                    <i className="las la-chart-bar text-emerald-500 text-lg"></i> Financial Performance Overview
                  </h3>
                  <p className="text-[11px] text-muted">Consolidated figures in ₹ Crore</p>
                </div>
                <span className="text-[10px] text-secondary bg-elevated px-2 py-1 rounded-md border border-default font-mono">
                  Audited SEBI RHP
                </span>
              </div>

              <div className="overflow-x-auto no-scrollbar">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-default text-[10px] text-muted uppercase">
                      <th className="py-2.5 px-3">Metric</th>
                      {deepData.financials.map((f: FinancialItem, idx: number) => (
                        <th key={idx} className="py-2.5 px-3 text-right">
                          {f.period}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-default">
                    <tr>
                      <td className="py-2.5 px-3 font-semibold text-primary">Total Revenue / Income</td>
                      {deepData.financials.map((f: FinancialItem, idx: number) => (
                        <td key={idx} className="py-2.5 px-3 text-right font-mono font-bold text-primary">
                          ₹{f.revenue}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 font-semibold text-emerald-600 dark:text-emerald-400">
                        Profit After Tax (PAT)
                      </td>
                      {deepData.financials.map((f: FinancialItem, idx: number) => (
                        <td key={idx} className="py-2.5 px-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                          ₹{f.pat}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 font-semibold text-primary">Net Worth</td>
                      {deepData.financials.map((f: FinancialItem, idx: number) => (
                        <td key={idx} className="py-2.5 px-3 text-right font-mono text-primary">
                          ₹{f.netWorth}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 font-semibold text-muted">Total Borrowings / Debt</td>
                      {deepData.financials.map((f: FinancialItem, idx: number) => (
                        <td key={idx} className="py-2.5 px-3 text-right font-mono text-muted">
                          ₹{f.borrowings}
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Key Valuation & Quick Actions */}
        <div className="space-y-6">
          {/* Key Valuation Metrics */}
          {deepData?.valuation && Object.keys(deepData.valuation).length > 0 && (
            <Card className="p-5 bg-surface border-default rounded-3xl shadow-xs space-y-3.5">
              <h4 className="text-xs font-bold text-primary uppercase tracking-wider flex items-center gap-2">
                <i className="las la-balance-scale text-purple-600"></i> Valuation & Shareholding
              </h4>
              <div className="divide-y divide-default text-xs">
                {Object.entries(deepData.valuation).map(([metric, val]: [string, any], i) => (
                  <div key={i} className="py-2.5 flex justify-between items-center gap-3">
                    <span className="text-muted font-medium min-w-0 truncate">{metric}</span>
                    <div className="text-right shrink-0">
                      <span className="font-mono font-bold text-primary">{val.post || val.pre}</span>
                      {val.pre && val.post && val.pre !== val.post && (
                        <span className="text-[10px] text-muted block">Pre: {val.pre}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Quick Actions Card */}
          <Card className="p-5 bg-surface border-default rounded-3xl shadow-xs space-y-3">
            <h4 className="text-xs font-bold text-secondary uppercase tracking-wider">
              Actions
            </h4>

            {ipoData.status === "Allotment Out" && (
              <Button
                onClick={() => router.push(`/dashboard/ipos/allotment?ipo=${encodeURIComponent(ipoData.name)}`)}
                className="w-full py-2.5 bg-purple-600 hover:bg-purple-700 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5"
              >
                <i className="las la-poll-h text-base"></i>
                <span>Multi-PAN Allotment Checker</span>
              </Button>
            )}

            {ipoData.status === "Upcoming" ? (
              <div className="w-full py-2.5 rounded-xl border border-default bg-elevated text-secondary text-xs font-bold flex items-center justify-center gap-1.5 cursor-not-allowed">
                <i className="las la-clock text-base"></i>
                <span>Not Opened Yet (Opens {ipoData.date})</span>
              </div>
            ) : (
              <Button
                variant="outline"
                onClick={() =>
                  router.push(
                    `/dashboard/ipos?log=true&symbol=${encodeURIComponent(
                      ipoData.symbol || ipoData.name
                    )}&lots=${selectedLots}&amount=${computedAmount}`
                  )
                }
                className="w-full py-2.5 bg-elevated border-default text-primary hover:bg-surface rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <i className="las la-plus text-base"></i>
                <span>Log Application in Portfolio</span>
              </Button>
            )}
          </Card>
        </div>
      </div>

      {/* Multi-PAN Allotment Checker Modal */}
      <MultiPanAllotmentModal
        isOpen={isCheckerOpen}
        onClose={() => setIsCheckerOpen(false)}
        initialIpoName={ipoData.name}
      />
    </div>
  );
}
