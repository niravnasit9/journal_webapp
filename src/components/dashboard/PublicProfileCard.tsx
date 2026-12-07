"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { db } from "@/lib/firebase/config";
import { collection, doc, getDoc, getDocs, query, setDoc, where } from "firebase/firestore";
import { AccountDoc, StrategyDoc, TradeDoc } from "@/lib/firebase/schema";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import toast from "react-hot-toast";

interface PublicProfileCardProps {
  uid: string;
  displayName: string;
  photoUrl?: string;
}

export default function PublicProfileCard({
  uid,
  displayName,
  photoUrl,
}: PublicProfileCardProps) {
  const [isPublic, setIsPublic] = useState(false);
  const [bio, setBio] = useState("");
  const [showTopStrategy, setShowTopStrategy] = useState(true);
  const [showSymbols, setShowSymbols] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [publishing, setPublishing] = useState(false);

  useEffect(() => {
    if (!uid) return;
    const loadProfile = async () => {
      try {
        const snap = await getDoc(doc(db, "public_profiles", uid));
        if (snap.exists()) {
          const d = snap.data();
          setIsPublic(Boolean(d.is_public));
          setBio(d.bio || "");
          setShowTopStrategy(d.top_strategy !== null);
          setShowSymbols(Array.isArray(d.top_symbols) ? d.top_symbols.length > 0 : true);
          setLastUpdated(d.updated_at || null);
        }
      } catch {
        // ignore if rules not yet deployed
      } finally {
        setLoading(false);
      }
    };
    loadProfile();
  }, [uid]);

  const computeAndSave = async (nextPublic: boolean) => {
    if (!uid) return;
    setPublishing(true);
    try {
      const [accSnap, stratSnap] = await Promise.all([
        getDocs(query(collection(db, "accounts"), where("owner_uid", "==", uid))),
        getDocs(query(collection(db, "strategies"), where("owner_uid", "==", uid))),
      ]);

      const accounts = accSnap.docs.map((d) => ({ id: d.id, ...d.data() } as AccountDoc));
      const strategies = stratSnap.docs.map((d) => ({ id: d.id, ...d.data() } as StrategyDoc));
      const stratMap = new Map<string, string>();
      strategies.forEach((s) => stratMap.set(s.id, s.name));

      const allTrades: TradeDoc[] = [];
      for (const acc of accounts) {
        const tSnap = await getDocs(
          query(collection(db, "trades"), where("account_id", "==", acc.id))
        );
        allTrades.push(...tSnap.docs.map((d) => ({ id: d.id, ...d.data() } as TradeDoc)));
      }

      const closedTrades = allTrades
        .filter((t) => (t as any).domestic_segment !== "IPO")
        .sort((a, b) => new Date(a.close_time).getTime() - new Date(b.close_time).getTime());

      const accInitMap = new Map<string, number>();
      let totalInitial = 0;
      accounts.forEach((a) => {
        const init = Number(a.initial_balance || 0);
        accInitMap.set(a.id, init);
        totalInitial += init;
      });
      const baseline = totalInitial > 0 ? totalInitial : 10000;

      let wins = 0;
      let losses = 0;
      let grossWin = 0;
      let grossLoss = 0;
      let totalNet = 0;

      let runningPct = 0;
      let peakPct = 0;
      let maxDrawdownPct = 0;
      const equityCurvePct: number[] = [0];

      const symCounts = new Map<string, number>();
      const stratStats = new Map<string, { name: string; trades: number; wins: number; pnl: number }>();

      closedTrades.forEach((t) => {
        const acc = accounts.find((a) => a.id === t.account_id);
        const isDom = acc?.market_type === "DOMESTIC" || Boolean((t as any).domestic_segment);
        const pnl = isDom
          ? (t as any).net_pnl ?? t.profit_loss ?? 0
          : (t.profit_loss || 0) - (t.commission || 0);

        totalNet += pnl;
        if (pnl > 0) {
          wins++;
          grossWin += pnl;
        } else if (pnl < 0) {
          losses++;
          grossLoss += Math.abs(pnl);
        }

        const stepPct = (pnl / baseline) * 100;
        runningPct += stepPct;
        equityCurvePct.push(Number(runningPct.toFixed(2)));
        if (runningPct > peakPct) peakPct = runningPct;
        const dd = peakPct - runningPct;
        if (dd > maxDrawdownPct) maxDrawdownPct = dd;

        if (t.symbol) {
          symCounts.set(t.symbol, (symCounts.get(t.symbol) || 0) + 1);
        }

        if (t.strategy_id && stratMap.has(t.strategy_id)) {
          const sName = stratMap.get(t.strategy_id)!;
          const prev = stratStats.get(t.strategy_id) || {
            name: sName,
            trades: 0,
            wins: 0,
            pnl: 0,
          };
          prev.trades++;
          if (pnl > 0) prev.wins++;
          prev.pnl += pnl;
          stratStats.set(t.strategy_id, prev);
        }
      });

      const totalTrades = closedTrades.length;
      const winRate = totalTrades > 0 ? (wins / totalTrades) * 100 : 0;
      const profitFactor =
        grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? 99 : 0;
      const returnPct = (totalNet / baseline) * 100;

      // Downsample curve to max 60 points for clean rendering
      const sampledCurve =
        equityCurvePct.length > 60
          ? equityCurvePct.filter(
              (_, i) =>
                i === 0 ||
                i === equityCurvePct.length - 1 ||
                i % Math.ceil(equityCurvePct.length / 60) === 0
            )
          : equityCurvePct;

      let topStrategy: { name: string; win_rate: number; trades: number } | null = null;
      for (const st of Array.from(stratStats.values())) {
        if (!topStrategy || st.pnl > 0) {
          const wr = st.trades > 0 ? (st.wins / st.trades) * 100 : 0;
          if (!topStrategy || st.trades >= topStrategy.trades) {
            topStrategy = {
              name: st.name,
              win_rate: Number(wr.toFixed(1)),
              trades: st.trades,
            };
          }
        }
      }

      const topSymbols = Array.from(symCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([sym]) => sym);

      const now = new Date().toISOString();
      await setDoc(
        doc(db, "public_profiles", uid),
        {
          uid,
          display_name: displayName || "Verified Trader",
          photo_url: photoUrl || "",
          bio: bio.trim(),
          is_public: nextPublic,
          total_trades: totalTrades,
          wins,
          losses,
          win_rate: Number(winRate.toFixed(1)),
          profit_factor: Number(profitFactor.toFixed(2)),
          return_pct: Number(returnPct.toFixed(2)),
          max_drawdown_pct: Number(maxDrawdownPct.toFixed(2)),
          equity_curve_pct: sampledCurve,
          top_strategy: showTopStrategy ? topStrategy : null,
          top_symbols: showSymbols ? topSymbols : [],
          updated_at: now,
        },
        { merge: true }
      );

      setIsPublic(nextPublic);
      setLastUpdated(now);
      toast.success(
        nextPublic
          ? "Verified Track Record published!"
          : "Public Track Record hidden."
      );
    } catch (err) {
      console.error("Failed to publish track record:", err);
      toast.error("Failed to update public track record.");
    } finally {
      setPublishing(false);
    }
  };

  const handleCopyLink = async () => {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}/trader/${uid}`;
    await navigator.clipboard.writeText(url);
    toast.success("Public profile link copied!");
  };

  return (
    <Card className="border-default shadow-sm overflow-hidden">
      <div className="p-6 border-b border-subtle flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-primary flex items-center gap-2 tracking-tight">
            <i className="las la-certificate text-xl text-blue-600 dark:text-blue-400" />
            Verified Track Record Profile
          </h2>
          <p className="text-xs text-secondary mt-0.5">
            Share your Win Rate, Profit Factor, and Equity Curve in % only—never exposing ₹/$ balances.
          </p>
        </div>

        <button
          type="button"
          disabled={loading || publishing}
          onClick={() => computeAndSave(!isPublic)}
          className={`px-3.5 py-1.5 rounded-full text-xs font-bold border transition-colors cursor-pointer ${
            isPublic
              ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
              : "bg-base text-secondary border-default hover:text-primary"
          }`}
        >
          {isPublic ? "Public: ON" : "Public: OFF"}
        </button>
      </div>

      <div className="p-6 space-y-4">
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-secondary">
            Trader Bio / Trading Style (Optional)
          </label>
          <input
            type="text"
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="e.g. Intraday XAUUSD & Nifty Options · Rule-based SMC trader"
            className="w-full bg-base border border-default rounded-xl px-3.5 py-2.5 text-sm text-primary placeholder:text-muted focus:outline-none focus:border-blue-500"
          />
        </div>

        <div className="flex flex-wrap gap-4 text-xs font-semibold text-secondary">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={showTopStrategy}
              onChange={(e) => setShowTopStrategy(e.target.checked)}
              className="rounded border-default text-blue-600 focus:ring-blue-500"
            />
            Show Top Strategy
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={showSymbols}
              onChange={(e) => setShowSymbols(e.target.checked)}
              className="rounded border-default text-blue-600 focus:ring-blue-500"
            />
            Show Traded Symbols
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-[11px] text-muted">
            {lastUpdated
              ? `Last published ${new Date(lastUpdated).toLocaleString()}`
              : "Not published yet"}
          </span>

          <div className="flex flex-wrap items-center gap-2">
            {isPublic && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleCopyLink}
                >
                  Copy Link
                </Button>
                <Link
                  href={`/trader/${uid}`}
                  target="_blank"
                  className="px-3 h-8 rounded-lg bg-base border border-default text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-surface-hover inline-flex items-center gap-1"
                >
                  View Profile <i className="las la-external-link-alt" />
                </Link>
              </>
            )}
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={publishing}
              onClick={() => computeAndSave(true)}
            >
              {publishing ? "Publishing..." : "Publish / Refresh Stats"}
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}
