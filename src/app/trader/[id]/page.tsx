"use client";

import { useState, useEffect, useMemo } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import ThemeToggle from "@/components/ThemeToggle";
import Logo from "@/components/ui/Logo";
import toast from "react-hot-toast";

interface PublicProfileData {
  uid: string;
  display_name: string;
  photo_url?: string;
  bio?: string;
  is_public: boolean;
  total_trades: number;
  wins: number;
  losses: number;
  win_rate: number;
  profit_factor: number;
  return_pct: number;
  max_drawdown_pct: number;
  equity_curve_pct: number[];
  top_strategy?: { name: string; win_rate: number; trades: number } | null;
  top_symbols?: string[];
  updated_at?: string;
}

export default function PublicTraderProfilePage() {
  const params = useParams();
  const id = params.id as string;

  const [profile, setProfile] = useState<PublicProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!id) return;
    const load = async () => {
      try {
        const snap = await getDoc(doc(db, "public_profiles", id));
        if (!snap.exists()) {
          setError("This trader profile does not exist or is private.");
          return;
        }
        const data = snap.data() as PublicProfileData;
        if (!data.is_public) {
          setError("This trader has set their track record to private.");
          return;
        }
        setProfile(data);
      } catch (err: any) {
        if (err?.code === "permission-denied") {
          setError("This trader has not enabled their public track record.");
        } else {
          setError("Unable to load trader profile.");
        }
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [id]);

  const curveSvg = useMemo(() => {
    const pts = profile?.equity_curve_pct || [];
    if (pts.length < 2) return null;
    const min = Math.min(0, ...pts);
    const max = Math.max(0, ...pts);
    const range = max - min || 1;
    const w = 680;
    const h = 180;
    const pad = 12;

    const coords = pts.map((v, i) => {
      const x = pad + (i / (pts.length - 1)) * (w - pad * 2);
      const y = h - pad - ((v - min) / range) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });

    const zeroY = h - pad - ((0 - min) / range) * (h - pad * 2);
    const line = `M ${coords.join(" L ")}`;
    const area = `${line} L ${(w - pad).toFixed(1)},${zeroY.toFixed(1)} L ${pad},${zeroY.toFixed(1)} Z`;

    return { w, h, pad, zeroY, line, area };
  }, [profile]);

  const handleCopy = async () => {
    if (typeof window === "undefined") return;
    await navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    toast.success("Profile link copied!");
    setTimeout(() => setCopied(false), 2000);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-base flex flex-col items-center justify-center p-6">
        <LoadingSpinner className="w-10 h-10 border-[3px]" />
        <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-secondary">
          Loading verified track record...
        </p>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="min-h-screen bg-base flex items-center justify-center p-4 sm:p-6">
        <div className="max-w-md w-full rounded-2xl bg-surface border border-default p-8 text-center space-y-4 shadow-sm">
          <div className="w-14 h-14 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
            <i className="las la-user-lock text-3xl" />
          </div>
          <h1 className="text-xl font-bold text-primary">Profile Unavailable</h1>
          <p className="text-sm text-secondary leading-relaxed">
            {error || "This profile could not be loaded."}
          </p>
          <Link
            href="/"
            className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors"
          >
            Return to ProfitPulse
          </Link>
        </div>
      </div>
    );
  }

  const isPositive = profile.return_pct >= 0;

  return (
    <div className="min-h-screen bg-base text-primary transition-colors pb-14">
      <header className="border-b border-default bg-surface/90 backdrop-blur-md sticky top-0 z-20">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-2">
            <Logo />
          </Link>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-elevated border border-default text-secondary hover:text-primary transition-colors cursor-pointer"
            >
              <i className={`las ${copied ? "la-check text-emerald-500" : "la-link"} text-sm`} />
              <span>{copied ? "Copied" : "Copy Link"}</span>
            </button>
            <ThemeToggle variant="icon" />
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8 space-y-5">
        {/* Trader Identity Header */}
        <div className="rounded-2xl bg-surface border border-default overflow-hidden shadow-sm">
          <div className={`h-1.5 w-full ${isPositive ? "bg-emerald-500" : "bg-rose-500"}`} />
          <div className="p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-4 min-w-0">
              {profile.photo_url ? (
                <img
                  src={profile.photo_url}
                  alt={profile.display_name}
                  className="w-14 h-14 rounded-2xl object-cover border border-default shrink-0"
                />
              ) : (
                <div className="w-14 h-14 rounded-2xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-600 dark:text-blue-400 text-2xl font-extrabold shrink-0">
                  {(profile.display_name || "T")[0].toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl sm:text-2xl font-extrabold text-primary truncate">
                    {profile.display_name}
                  </h1>
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                    <i className="las la-check-circle" />
                    Verified Journal Stats
                  </span>
                </div>
                {profile.bio && (
                  <p className="text-xs sm:text-sm text-secondary mt-1">
                    {profile.bio}
                  </p>
                )}
                {profile.updated_at && (
                  <p className="text-[11px] text-muted mt-1 font-mono">
                    Last updated {new Date(profile.updated_at).toLocaleDateString()}
                  </p>
                )}
              </div>
            </div>

            <div className="sm:text-right shrink-0">
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted block">
                Cumulative Return
              </span>
              <span
                className={`text-2xl sm:text-3xl font-mono font-extrabold ${
                  isPositive
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                }`}
              >
                {isPositive ? "+" : ""}
                {profile.return_pct.toFixed(2)}%
              </span>
            </div>
          </div>
        </div>

        {/* 4 Percentage / Ratio KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="rounded-2xl bg-surface border border-default p-4 sm:p-5">
            <span className="text-[11px] font-bold uppercase text-muted block">
              Win Rate
            </span>
            <p className="text-xl sm:text-2xl font-mono font-extrabold text-blue-600 dark:text-blue-400 mt-1">
              {profile.win_rate.toFixed(1)}%
            </p>
            <p className="text-xs font-mono text-secondary mt-0.5">
              {profile.wins}W / {profile.losses}L ({profile.total_trades})
            </p>
          </div>

          <div className="rounded-2xl bg-surface border border-default p-4 sm:p-5">
            <span className="text-[11px] font-bold uppercase text-muted block">
              Profit Factor
            </span>
            <p className="text-xl sm:text-2xl font-mono font-extrabold text-primary mt-1">
              {profile.profit_factor >= 99 ? "∞" : profile.profit_factor.toFixed(2)}
            </p>
            <p className="text-xs text-secondary mt-0.5">Gross Win / Loss</p>
          </div>

          <div className="rounded-2xl bg-surface border border-default p-4 sm:p-5">
            <span className="text-[11px] font-bold uppercase text-muted block">
              Max Drawdown
            </span>
            <p className="text-xl sm:text-2xl font-mono font-extrabold text-rose-600 dark:text-rose-400 mt-1">
              -{profile.max_drawdown_pct.toFixed(2)}%
            </p>
            <p className="text-xs text-secondary mt-0.5">Peak-to-trough</p>
          </div>

          <div className="rounded-2xl bg-surface border border-default p-4 sm:p-5">
            <span className="text-[11px] font-bold uppercase text-muted block">
              Top Strategy
            </span>
            <p className="text-sm sm:text-base font-extrabold text-primary mt-1 truncate">
              {profile.top_strategy ? profile.top_strategy.name : "—"}
            </p>
            <p className="text-xs font-mono text-secondary mt-0.5">
              {profile.top_strategy
                ? `${profile.top_strategy.win_rate}% WR (${profile.top_strategy.trades}t)`
                : "No tagged strategy"}
            </p>
          </div>
        </div>

        {/* Percentage Equity Curve */}
        <div className="rounded-2xl bg-surface border border-default p-5 space-y-3 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-primary">
                Equity Return Curve (%)
              </h2>
              <p className="text-xs text-secondary">
                Account balances are hidden for privacy — percentage performance only
              </p>
            </div>
          </div>

          {curveSvg ? (
            <svg
              viewBox={`0 0 ${curveSvg.w} ${curveSvg.h}`}
              className="w-full h-44 sm:h-52 overflow-visible"
            >
              <line
                x1={curveSvg.pad}
                y1={curveSvg.zeroY}
                x2={curveSvg.w - curveSvg.pad}
                y2={curveSvg.zeroY}
                stroke="currentColor"
                className="text-border-default opacity-50"
                strokeDasharray="4 4"
                strokeWidth={1}
              />
              <path
                d={curveSvg.area}
                fill={isPositive ? "rgba(16, 185, 129, 0.14)" : "rgba(244, 63, 94, 0.14)"}
              />
              <path
                d={curveSvg.line}
                fill="none"
                stroke={isPositive ? "#10b981" : "#f43f5e"}
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          ) : (
            <div className="py-10 text-center text-xs text-muted">
              Not enough trades to plot curve yet.
            </div>
          )}
        </div>

        {/* Top Traded Symbols */}
        {profile.top_symbols && profile.top_symbols.length > 0 && (
          <div className="rounded-2xl bg-surface border border-default p-5 space-y-2.5">
            <span className="text-xs font-bold uppercase tracking-wider text-muted block">
              Most Traded Markets
            </span>
            <div className="flex flex-wrap gap-2">
              {profile.top_symbols.map((sym) => (
                <span
                  key={sym}
                  className="px-3 py-1 rounded-xl bg-base border border-default text-xs font-mono font-bold text-primary"
                >
                  {sym}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Footer CTA */}
        <div className="rounded-2xl bg-surface border border-default p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs sm:text-sm text-secondary">
            Verified track record powered by <strong className="text-primary">ProfitPulse</strong>
          </p>
          <Link
            href="/register"
            className="inline-flex items-center justify-center px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors"
          >
            Create Your Free Journal
          </Link>
        </div>
      </main>
    </div>
  );
}
