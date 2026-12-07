"use client";

import { useState, useEffect, useMemo } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { collection, doc, getDoc, getDocs, limit, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import { useAuth } from "@/lib/firebase/authContext";
import { publishPublicProfileStats, slugifyUsername } from "@/lib/publicProfileStats";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import ThemeToggle from "@/components/ThemeToggle";
import Logo from "@/components/ui/Logo";
import toast from "react-hot-toast";

interface ScopeStats {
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
}

interface AccountScopeStats extends ScopeStats {
  id: string;
  label: string;
  market_type: "GLOBAL" | "DOMESTIC";
}

interface PublicProfileData extends ScopeStats {
  uid: string;
  username?: string;
  display_name: string;
  photo_url?: string;
  bio?: string;
  is_public: boolean;
  default_scope?: "GLOBAL" | "DOMESTIC";
  global_stats?: ScopeStats;
  domestic_stats?: ScopeStats;
  account_stats?: AccountScopeStats[];
  updated_at?: string;
}

export default function PublicTraderProfilePage() {
  const params = useParams();
  const router = useRouter();
  const id = decodeURIComponent(String(params.id || ""));
  const { user } = useAuth();

  const [profile, setProfile] = useState<PublicProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [scopeFilter, setScopeFilter] = useState<"GLOBAL" | "DOMESTIC">("GLOBAL");
  const [selectedAccountId, setSelectedAccountId] = useState<string>("ALL");
  const [chartMode, setChartMode] = useState<"equity" | "drawdown">("equity");
  const [chartRange, setChartRange] = useState<"all" | "50" | "25">("all");
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);
  const [syncing, setSyncing] = useState(false);

  const handleSyncProfile = async (currentProfile: PublicProfileData, silent = false) => {
    if (!user?.uid || user.uid !== currentProfile.uid) return;
    setSyncing(true);
    try {
      const updated = await publishPublicProfileStats({
        uid: currentProfile.uid,
        username: currentProfile.username || currentProfile.display_name,
        displayName: currentProfile.display_name || "Verified Trader",
        photoUrl: currentProfile.photo_url || "",
        bio: currentProfile.bio || "",
        isPublic: currentProfile.is_public,
        showTopStrategy: currentProfile.top_strategy !== null,
        showSymbols: Array.isArray(currentProfile.top_symbols) ? currentProfile.top_symbols.length > 0 : true,
        defaultScope: currentProfile.default_scope === "DOMESTIC" ? "DOMESTIC" : "GLOBAL",
      });
      setProfile(updated);
      if (updated.username && id !== updated.username) {
        router.replace(`/trader/${updated.username}`);
      }
      if (!silent) toast.success("Track record synced across Global & Domestic!");
    } catch {
      if (!silent) toast.error("Failed to sync stats.");
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    if (!id) return;
    const load = async () => {
      try {
        let data: PublicProfileData | null = null;

        // 1. Try lookup by public username handle
        try {
          const byUsernameSnap = await getDocs(
            query(
              collection(db, "public_profiles"),
              where("username", "==", id.toLowerCase()),
              where("is_public", "==", true),
              limit(1)
            )
          );
          if (!byUsernameSnap.empty) {
            data = byUsernameSnap.docs[0].data() as PublicProfileData;
          }
        } catch {
          // ignore query error and try direct UID / owner fallback
        }

        // 2. Fallback to direct UID lookup for backward compatibility
        if (!data) {
          try {
            const snap = await getDoc(doc(db, "public_profiles", id));
            if (snap.exists()) {
              data = snap.data() as PublicProfileData;
            }
          } catch {
            // ignore
          }
        }

        // 3. Fallback for logged-in owner visiting /trader/<their-slug> before username was saved
        if (!data && user?.uid) {
          try {
            const ownerSnap = await getDoc(doc(db, "public_profiles", user.uid));
            if (ownerSnap.exists()) {
              const ownerData = ownerSnap.data() as PublicProfileData;
              const ownerSlug = slugifyUsername(ownerData.username || ownerData.display_name || "");
              if (ownerSlug === id.toLowerCase()) {
                data = ownerData;
              }
            }
          } catch {
            // ignore
          }
        }

        if (!data) {
          setError("This trader profile does not exist or is private.");
          return;
        }
        if (!data.is_public) {
          setError("This trader has set their track record to private.");
          return;
        }
        setProfile(data);
        if (data.username && id === data.uid && id !== data.username) {
          router.replace(`/trader/${data.username}`);
        }
        if (data.default_scope === "DOMESTIC") {
          setScopeFilter("DOMESTIC");
        } else if (data.default_scope === "GLOBAL") {
          setScopeFilter("GLOBAL");
        } else if ((data.global_stats?.total_trades || 0) === 0 && (data.domestic_stats?.total_trades || 0) > 0) {
          setScopeFilter("DOMESTIC");
        } else {
          setScopeFilter("GLOBAL");
        }
        if (user?.uid === data.uid && (!data.global_stats || !data.account_stats || !data.username)) {
          handleSyncProfile(data, true);
        }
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
  }, [id, user?.uid]);

  const activeStats: ScopeStats | null = useMemo(() => {
    if (!profile) return null;
    if (selectedAccountId !== "ALL" && profile.account_stats) {
      const found = profile.account_stats.find((a) => a.id === selectedAccountId);
      if (found) return found;
    }
    const emptyScope: ScopeStats = {
      total_trades: 0,
      wins: 0,
      losses: 0,
      win_rate: 0,
      profit_factor: 0,
      return_pct: 0,
      max_drawdown_pct: 0,
      equity_curve_pct: [],
      top_strategy: null,
      top_symbols: [],
    };
    if (scopeFilter === "DOMESTIC") return profile.domestic_stats || emptyScope;
    return profile.global_stats || emptyScope;
  }, [profile, scopeFilter, selectedAccountId]);

  const chartSeries = useMemo(() => {
    const rawPts = activeStats?.equity_curve_pct || [];
    if (rawPts.length < 2) return null;

    const sliced =
      chartRange === "25" && rawPts.length > 25
        ? rawPts.slice(-25)
        : chartRange === "50" && rawPts.length > 50
        ? rawPts.slice(-50)
        : rawPts;

    const startOffset = rawPts.length - sliced.length;

    // Compute underwater drawdown series (%)
    let peak = sliced[0];
    const ddPts = sliced.map((v) => {
      if (v > peak) peak = v;
      return Math.min(0, v - peak);
    });

    const pts = chartMode === "drawdown" ? ddPts : sliced;
    const rawMin = Math.min(...pts);
    const rawMax = Math.max(...pts);
    const min =
      chartRange === "all" && chartMode === "equity"
        ? Math.min(0, rawMin)
        : rawMin === rawMax
        ? rawMin - 1
        : rawMin - (rawMax - rawMin) * 0.08;
    const max =
      chartRange === "all" && chartMode === "equity"
        ? Math.max(0, rawMax)
        : chartMode === "drawdown"
        ? 0
        : rawMin === rawMax
        ? rawMax + 1
        : rawMax + (rawMax - rawMin) * 0.08;
    const range = max - min || 1;
    const w = 720;
    const h = 220;
    const padLeft = 52;
    const padRight = 16;
    const padTop = 20;
    const padBottom = 26;
    const plotW = w - padLeft - padRight;
    const plotH = h - padTop - padBottom;

    const points = pts.map((v, i) => {
      const x = padLeft + (i / (pts.length - 1)) * plotW;
      const y = padTop + plotH - ((v - min) / range) * plotH;
      const eqVal = sliced[i];
      const prevEq = i > 0 ? sliced[i - 1] : eqVal;
      const stepDelta = i > 0 ? eqVal - prevEq : eqVal;
      return {
        index: startOffset + i + 1,
        x,
        y,
        value: v,
        eqVal,
        ddVal: ddPts[i],
        stepDelta,
      };
    });

    const zeroY = padTop + plotH - ((0 - min) / range) * plotH;
    const baselineY = Math.min(padTop + plotH, Math.max(padTop, zeroY));
    const yTicks = [max, min + range * 0.5, min].map((val) => ({
      val,
      y: padTop + plotH - ((val - min) / range) * plotH,
    }));
    const line = `M ${points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" L ")}`;
    const area = `${line} L ${points[points.length - 1].x.toFixed(1)},${baselineY.toFixed(1)} L ${points[0].x.toFixed(1)},${baselineY.toFixed(1)} Z`;

    return {
      w,
      h,
      padLeft,
      padRight,
      padTop,
      padBottom,
      plotW,
      plotH,
      min,
      max,
      range,
      zeroY,
      yTicks,
      line,
      area,
      points,
    };
  }, [activeStats, chartMode, chartRange]);

  const activeIdx = pinnedIdx !== null ? pinnedIdx : hoveredIdx;
  const activePoint =
    chartSeries && activeIdx !== null && chartSeries.points[activeIdx]
      ? chartSeries.points[activeIdx]
      : chartSeries
      ? chartSeries.points[chartSeries.points.length - 1]
      : null;

  const findNearestPointIdx = (clientX: number, rect: DOMRect) => {
    if (!chartSeries || chartSeries.points.length === 0) return null;
    const relX = ((clientX - rect.left) / rect.width) * chartSeries.w;
    let bestIdx = 0;
    let bestDist = Infinity;
    chartSeries.points.forEach((p, idx) => {
      const d = Math.abs(p.x - relX);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
    });
    return bestIdx;
  };

  const handleCopy = async () => {
    if (typeof window === "undefined") return;
    await navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    toast.success("Profile link copied!");
    setTimeout(() => setCopied(false), 2000);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-base p-4 sm:p-8">
        <div className="max-w-4xl mx-auto space-y-5 animate-pulse">
          <div className="h-32 rounded-2xl bg-surface border border-default" />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-24 rounded-2xl bg-surface border border-default" />
            ))}
          </div>
          <div className="h-72 rounded-2xl bg-surface border border-default" />
        </div>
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

  const displayStats = activeStats || profile;
  const isPositive = displayStats.return_pct >= 0;
  const isOwner = Boolean(user?.uid && profile && user.uid === profile.uid);
  const needsResync = !profile.global_stats && !profile.domestic_stats;
  const filteredAccounts = (profile.account_stats || []).filter(
    (a) => a.market_type === scopeFilter
  );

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
                {displayStats.return_pct.toFixed(2)}%
              </span>
            </div>
          </div>

          <div className="px-5 sm:px-7 py-3 bg-base/60 border-t border-subtle flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted mr-1">
                Workspace
              </span>
              <div className="inline-flex items-center bg-surface border border-default rounded-xl p-0.5 text-xs font-semibold">
                {(
                  [
                    { id: "GLOBAL", label: "Global (USD)", count: profile.global_stats?.total_trades ?? "—" },
                    { id: "DOMESTIC", label: "Domestic (INR)", count: profile.domestic_stats?.total_trades ?? "—" },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setScopeFilter(s.id);
                      setSelectedAccountId("ALL");
                      setPinnedIdx(null);
                      setHoveredIdx(null);
                    }}
                    className={`px-3 py-1 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 ${
                      scopeFilter === s.id
                        ? s.id === "DOMESTIC"
                          ? "bg-emerald-600 text-white"
                          : "bg-blue-600 text-white"
                        : "text-secondary hover:text-primary"
                    }`}
                  >
                    <span>{s.label}</span>
                    <span className={`text-[10px] font-mono tabular-nums ${scopeFilter === s.id ? "text-white/80" : "text-muted"}`}>
                      {s.count}
                    </span>
                  </button>
                ))}
              </div>

              {filteredAccounts.length > 0 && (
                <select
                  value={selectedAccountId}
                  onChange={(e) => {
                    setSelectedAccountId(e.target.value);
                    setPinnedIdx(null);
                    setHoveredIdx(null);
                  }}
                  aria-label="Filter by account"
                  className="bg-surface border border-default rounded-xl px-3 py-1.5 text-xs font-semibold text-primary outline-none focus:border-blue-500 cursor-pointer"
                >
                  <option value="ALL">All Accounts ({filteredAccounts.length})</option>
                  {filteredAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.label} ({acc.total_trades}t)
                    </option>
                  ))}
                </select>
              )}
            </div>

            {isOwner && (
              <button
                type="button"
                disabled={syncing}
                onClick={() => handleSyncProfile(profile, false)}
                className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <i className={`las la-sync text-sm ${syncing ? "animate-spin" : ""}`} />
                {syncing ? "Syncing..." : needsResync ? "Sync Global & Domestic Stats" : "Refresh Stats"}
              </button>
            )}
          </div>
        </div>

        {/* 4 Percentage / Ratio KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="rounded-2xl bg-surface border border-default p-4 sm:p-5">
            <span className="text-[11px] font-bold uppercase text-muted block">
              Win Rate
            </span>
            <p className="text-xl sm:text-2xl font-mono font-extrabold text-blue-600 dark:text-blue-400 mt-1">
              {displayStats.win_rate.toFixed(1)}%
            </p>
            <p className="text-xs font-mono text-secondary mt-0.5">
              {displayStats.wins}W / {displayStats.losses}L ({displayStats.total_trades})
            </p>
          </div>

          <div className="rounded-2xl bg-surface border border-default p-4 sm:p-5">
            <span className="text-[11px] font-bold uppercase text-muted block">
              Profit Factor
            </span>
            <p className="text-xl sm:text-2xl font-mono font-extrabold text-primary mt-1">
              {displayStats.profit_factor >= 99 ? "∞" : displayStats.profit_factor.toFixed(2)}
            </p>
            <p className="text-xs text-secondary mt-0.5">Gross Win / Loss</p>
          </div>

          <div className="rounded-2xl bg-surface border border-default p-4 sm:p-5">
            <span className="text-[11px] font-bold uppercase text-muted block">
              Max Drawdown
            </span>
            <p className="text-xl sm:text-2xl font-mono font-extrabold text-rose-600 dark:text-rose-400 mt-1">
              -{displayStats.max_drawdown_pct.toFixed(2)}%
            </p>
            <p className="text-xs text-secondary mt-0.5">Peak-to-trough</p>
          </div>

          <div className="rounded-2xl bg-surface border border-default p-4 sm:p-5">
            <span className="text-[11px] font-bold uppercase text-muted block">
              Top Strategy
            </span>
            <p className="text-sm sm:text-base font-extrabold text-primary mt-1 truncate">
              {displayStats.top_strategy ? displayStats.top_strategy.name : "—"}
            </p>
            <p className="text-xs font-mono text-secondary mt-0.5">
              {displayStats.top_strategy
                ? `${displayStats.top_strategy.win_rate}% WR (${displayStats.top_strategy.trades}t)`
                : "No tagged strategy"}
            </p>
          </div>
        </div>

        {/* Interactive Percentage Equity & Drawdown Chart */}
        <div className="rounded-2xl bg-surface border border-default p-5 space-y-4 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-primary">
                  {chartMode === "drawdown" ? "Underwater Drawdown (%)" : "Equity Return Curve (%)"}
                </h2>
                {pinnedIdx !== null && (
                  <button
                    type="button"
                    onClick={() => setPinnedIdx(null)}
                    className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 cursor-pointer hover:bg-blue-500/20"
                  >
                    Pinned #{activePoint?.index} · Clear
                  </button>
                )}
              </div>
              <p className="text-xs text-secondary mt-0.5">
                Hover or click any point to inspect trade-by-trade % performance (balances hidden)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex bg-base p-0.5 rounded-lg border border-default text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => {
                    setChartMode("equity");
                    setPinnedIdx(null);
                  }}
                  className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                    chartMode === "equity"
                      ? "bg-blue-600 text-white"
                      : "text-secondary hover:text-primary"
                  }`}
                >
                  Return %
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setChartMode("drawdown");
                    setPinnedIdx(null);
                  }}
                  className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                    chartMode === "drawdown"
                      ? "bg-rose-600 text-white"
                      : "text-secondary hover:text-primary"
                  }`}
                >
                  Drawdown %
                </button>
              </div>

              <div className="inline-flex bg-base p-0.5 rounded-lg border border-default text-[11px] font-mono font-semibold">
                {(["all", "50", "25"] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => {
                      setChartRange(r);
                      setPinnedIdx(null);
                    }}
                    className={`px-2 py-1 rounded-md cursor-pointer transition-colors uppercase ${
                      chartRange === r
                        ? "bg-elevated text-primary border border-default"
                        : "text-muted hover:text-primary"
                    }`}
                  >
                    {r === "all" ? "All" : `${r}T`}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Live Hover / Click Telemetry Bar */}
          {activePoint && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 rounded-xl bg-base border border-subtle px-3.5 py-2.5 text-xs font-mono tabular-nums">
              <div>
                <span className="text-[10px] font-sans font-bold uppercase text-muted block">Point</span>
                <span className="font-bold text-primary">Trade #{activePoint.index}</span>
              </div>
              <div>
                <span className="text-[10px] font-sans font-bold uppercase text-muted block">Cumulative</span>
                <span className={`font-bold ${activePoint.eqVal >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
                  {activePoint.eqVal >= 0 ? "+" : ""}{activePoint.eqVal.toFixed(2)}%
                </span>
              </div>
              <div>
                <span className="text-[10px] font-sans font-bold uppercase text-muted block">Step Delta</span>
                <span className={`font-bold ${activePoint.stepDelta >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
                  {activePoint.stepDelta >= 0 ? "+" : ""}{activePoint.stepDelta.toFixed(2)}%
                </span>
              </div>
              <div>
                <span className="text-[10px] font-sans font-bold uppercase text-muted block">Drawdown</span>
                <span className="font-bold text-rose-600 dark:text-rose-400">
                  {activePoint.ddVal.toFixed(2)}%
                </span>
              </div>
            </div>
          )}

          {chartSeries ? (
            <div className="relative">
              <svg
                viewBox={`0 0 ${chartSeries.w} ${chartSeries.h}`}
                className="w-full h-52 sm:h-60 overflow-visible cursor-crosshair select-none touch-none"
                onMouseMove={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const idx = findNearestPointIdx(e.clientX, rect);
                  if (idx !== null) setHoveredIdx(idx);
                }}
                onMouseLeave={() => setHoveredIdx(null)}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const idx = findNearestPointIdx(e.clientX, rect);
                  if (idx !== null) {
                    setPinnedIdx((prev) => (prev === idx ? null : idx));
                  }
                }}
              >
                <defs>
                  <linearGradient
                    id="traderCurveStroke"
                    gradientUnits="userSpaceOnUse"
                    x1="0"
                    y1={chartSeries.padTop}
                    x2="0"
                    y2={chartSeries.h - chartSeries.padBottom}
                  >
                    {chartSeries.min >= 0 && chartMode !== "drawdown" ? (
                      <stop offset="0%" stopColor="#10b981" />
                    ) : chartSeries.max <= 0 || chartMode === "drawdown" ? (
                      <stop offset="0%" stopColor="#f43f5e" />
                    ) : (
                      <>
                        <stop offset="0%" stopColor="#10b981" />
                        <stop
                          offset={`${((chartSeries.zeroY - chartSeries.padTop) / chartSeries.plotH) * 100}%`}
                          stopColor="#10b981"
                        />
                        <stop
                          offset={`${((chartSeries.zeroY - chartSeries.padTop) / chartSeries.plotH) * 100}%`}
                          stopColor="#f43f5e"
                        />
                        <stop offset="100%" stopColor="#f43f5e" />
                      </>
                    )}
                  </linearGradient>

                  <linearGradient
                    id="traderCurveFill"
                    gradientUnits="userSpaceOnUse"
                    x1="0"
                    y1={chartSeries.padTop}
                    x2="0"
                    y2={chartSeries.h - chartSeries.padBottom}
                  >
                    {chartSeries.min >= 0 && chartMode !== "drawdown" ? (
                      <>
                        <stop offset="0%" stopColor="#10b981" stopOpacity="0.22" />
                        <stop offset="100%" stopColor="#10b981" stopOpacity="0.02" />
                      </>
                    ) : chartSeries.max <= 0 || chartMode === "drawdown" ? (
                      <>
                        <stop offset="0%" stopColor="#f43f5e" stopOpacity="0.04" />
                        <stop offset="100%" stopColor="#f43f5e" stopOpacity="0.24" />
                      </>
                    ) : (
                      <>
                        <stop offset="0%" stopColor="#10b981" stopOpacity="0.22" />
                        <stop
                          offset={`${((chartSeries.zeroY - chartSeries.padTop) / chartSeries.plotH) * 100}%`}
                          stopColor="#10b981"
                          stopOpacity="0.02"
                        />
                        <stop
                          offset={`${((chartSeries.zeroY - chartSeries.padTop) / chartSeries.plotH) * 100}%`}
                          stopColor="#f43f5e"
                          stopOpacity="0.02"
                        />
                        <stop offset="100%" stopColor="#f43f5e" stopOpacity="0.22" />
                      </>
                    )}
                  </linearGradient>
                </defs>

                {/* Horizontal Y-Axis Gridlines & Labels */}
                {chartSeries.yTicks.map((t, idx) => (
                  <g key={idx}>
                    <line
                      x1={chartSeries.padLeft}
                      y1={t.y}
                      x2={chartSeries.w - chartSeries.padRight}
                      y2={t.y}
                      stroke="currentColor"
                      className="text-border-subtle opacity-60"
                      strokeDasharray={Math.abs(t.val) < 0.01 ? "4 4" : "2 4"}
                      strokeWidth={1}
                    />
                    <text
                      x={chartSeries.padLeft - 8}
                      y={t.y + 3.5}
                      textAnchor="end"
                      className="fill-muted text-[10px] font-mono tabular-nums"
                    >
                      {t.val >= 0 && Math.abs(t.val) >= 0.01 ? "+" : ""}
                      {chartSeries.range < 10 ? t.val.toFixed(1) : t.val.toFixed(0)}%
                    </text>
                  </g>
                ))}

                {/* Zero baseline (only when 0% is within the visible Y range) */}
                {chartSeries.zeroY >= chartSeries.padTop &&
                  chartSeries.zeroY <= chartSeries.padTop + chartSeries.plotH && (
                    <line
                      x1={chartSeries.padLeft}
                      y1={chartSeries.zeroY}
                      x2={chartSeries.w - chartSeries.padRight}
                      y2={chartSeries.zeroY}
                      stroke="currentColor"
                      className="text-border-default opacity-80"
                      strokeDasharray="4 4"
                      strokeWidth={1}
                    />
                  )}

                {/* X-Axis Trade Labels */}
                {[
                  chartSeries.points[0],
                  chartSeries.points[Math.floor(chartSeries.points.length / 2)],
                  chartSeries.points[chartSeries.points.length - 1],
                ].map((pt, idx) => (
                  <text
                    key={idx}
                    x={pt.x}
                    y={chartSeries.h - 6}
                    textAnchor={idx === 0 ? "start" : idx === 2 ? "end" : "middle"}
                    className="fill-muted text-[10px] font-mono tabular-nums"
                  >
                    #{pt.index}
                  </text>
                ))}

                <path d={chartSeries.area} fill="url(#traderCurveFill)" />
                <path
                  d={chartSeries.line}
                  fill="none"
                  stroke="url(#traderCurveStroke)"
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />

                {/* Active / Hover / Pinned Crosshair & Dot */}
                {activePoint && (
                  <g>
                    <line
                      x1={activePoint.x}
                      y1={chartSeries.padTop}
                      x2={activePoint.x}
                      y2={chartSeries.h - chartSeries.padBottom}
                      stroke="currentColor"
                      className="text-blue-500/50"
                      strokeDasharray="3 3"
                      strokeWidth={1.2}
                    />
                    <circle
                      cx={activePoint.x}
                      cy={activePoint.y}
                      r={7}
                      fill={activePoint.value >= 0 && chartMode !== "drawdown" ? "rgba(16,185,129,0.22)" : "rgba(244,63,94,0.22)"}
                    />
                    <circle
                      cx={activePoint.x}
                      cy={activePoint.y}
                      r={3.8}
                      fill={activePoint.value >= 0 && chartMode !== "drawdown" ? "#10b981" : "#f43f5e"}
                      stroke="#ffffff"
                      strokeWidth={1.5}
                    />
                  </g>
                )}
              </svg>
            </div>
          ) : (
            <div className="py-10 text-center text-xs text-muted">
              Not enough trades to plot curve yet.
            </div>
          )}
        </div>

        {/* Top Traded Symbols */}
        {displayStats.top_symbols && displayStats.top_symbols.length > 0 && (
          <div className="rounded-2xl bg-surface border border-default p-5 space-y-2.5">
            <span className="text-xs font-bold uppercase tracking-wider text-muted block">
              Most Traded Markets
            </span>
            <div className="flex flex-wrap gap-2">
              {displayStats.top_symbols.map((sym) => (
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
