"use client";

import { useState, useMemo, useEffect } from "react";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import { TradeDoc } from "@/lib/firebase/schema";
import { Button } from "@/components/ui/Button";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import { classifyIstSession } from "@/config/sessions";
import { MISTAKE_REGISTRY } from "@/config/mistakes";
import toast from "react-hot-toast";
import {
  startOfWeek,
  endOfWeek,
  addWeeks,
  subWeeks,
  format,
  isWithinInterval,
} from "date-fns";

interface WeeklyScorecardProps {
  uid: string;
  trades: TradeDoc[];
  isDomestic: boolean;
  currencySymbol: string;
}

export default function WeeklyScorecard({
  uid,
  trades,
  isDomestic,
  currencySymbol,
}: WeeklyScorecardProps) {
  const [anchorDate, setAnchorDate] = useState<Date>(new Date());
  const [wentWell, setWentWell] = useState("");
  const [toFix, setToFix] = useState("");
  const [focusRule, setFocusRule] = useState("");
  const [saving, setSaving] = useState(false);
  const [loadingNote, setLoadingNote] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);

  const weekStart = useMemo(
    () => startOfWeek(anchorDate, { weekStartsOn: 1 }),
    [anchorDate]
  );
  const weekEnd = useMemo(
    () => endOfWeek(anchorDate, { weekStartsOn: 1 }),
    [anchorDate]
  );
  const weekKey = format(weekStart, "yyyy-MM-dd");
  const reviewDocId = `${uid}_${isDomestic ? "DOM" : "GLB"}_${weekKey}`;

  useEffect(() => {
    if (!uid) return;
    const loadReview = async () => {
      setLoadingNote(true);
      try {
        const snap = await getDoc(doc(db, "weekly_reviews", reviewDocId));
        if (snap.exists()) {
          const d = snap.data();
          setWentWell(d.went_well || "");
          setToFix(d.to_fix || "");
          setFocusRule(d.focus_rule || "");
          setLastSavedAt(d.updated_at || null);
        } else {
          setWentWell("");
          setToFix("");
          setFocusRule("");
          setLastSavedAt(null);
        }
      } catch {
        // ignore if offline or rules not yet deployed
      } finally {
        setLoadingNote(false);
      }
    };
    loadReview();
  }, [uid, reviewDocId]);

  const getNet = (t: TradeDoc) =>
    isDomestic
      ? (t as any).net_pnl ?? t.profit_loss ?? 0
      : (t.profit_loss || 0) - (t.commission || 0);

  const summary = useMemo(() => {
    const weekTrades = trades.filter((t) => {
      if (isDomestic && (t as any).domestic_segment === "IPO") return false;
      const d = new Date(t.close_time);
      if (isNaN(d.getTime())) return false;
      return isWithinInterval(d, { start: weekStart, end: weekEnd });
    });

    let netPnl = 0;
    let wins = 0;
    let losses = 0;
    let grossWin = 0;
    let grossLoss = 0;
    let reviewedCount = 0;

    let bestTrade: { symbol: string; pnl: number } | null = null;
    let worstTrade: { symbol: string; pnl: number } | null = null;

    const symbolPnl = new Map<string, number>();
    const symbolTrades = new Map<string, { count: number; pnl: number }>();
    const mistakeCost = new Map<string, { count: number; pnl: number }>();
    const emotionCount = new Map<string, number>();
    const sessionStats = new Map<string, { count: number; pnl: number }>();
    const dayStats = new Map<string, { count: number; pnl: number }>();

    let winHoldTotalMs = 0;
    let winHoldCount = 0;
    let lossHoldTotalMs = 0;
    let lossHoldCount = 0;

    // Sort chronologically for behavioral sequence detection
    const sortedTrades = [...weekTrades].sort(
      (a, b) => new Date(a.open_time || a.close_time).getTime() - new Date(b.open_time || b.close_time).getTime()
    );

    const getSize = (t: TradeDoc) =>
      Number(t.lot_size ?? t.quantity ?? t.units ?? t.lots ?? 0);

    const sizes = sortedTrades.map(getSize).filter((s) => s > 0).sort((a, b) => a - b);
    const medianSize = sizes.length > 0 ? sizes[Math.floor(sizes.length / 2)] : 0;

    sortedTrades.forEach((t) => {
      const pnl = getNet(t);
      netPnl += pnl;

      const openMs = new Date(t.open_time || t.close_time).getTime();
      const closeMs = new Date(t.close_time).getTime();
      const holdMs = !isNaN(openMs) && !isNaN(closeMs) && closeMs >= openMs ? closeMs - openMs : 0;

      if (pnl > 0) {
        wins++;
        grossWin += pnl;
        if (holdMs > 0) {
          winHoldTotalMs += holdMs;
          winHoldCount++;
        }
      } else if (pnl < 0) {
        losses++;
        grossLoss += Math.abs(pnl);
        if (holdMs > 0) {
          lossHoldTotalMs += holdMs;
          lossHoldCount++;
        }
      }

      if ((t as any).is_reviewed || t.notes || t.setup_grade) reviewedCount++;

      if (!bestTrade || pnl > bestTrade.pnl) {
        bestTrade = { symbol: t.symbol, pnl };
      }
      if (!worstTrade || pnl < worstTrade.pnl) {
        worstTrade = { symbol: t.symbol, pnl };
      }

      symbolPnl.set(t.symbol, (symbolPnl.get(t.symbol) || 0) + pnl);
      const st = symbolTrades.get(t.symbol) || { count: 0, pnl: 0 };
      symbolTrades.set(t.symbol, { count: st.count + 1, pnl: st.pnl + pnl });

      if (t.emotion) {
        emotionCount.set(t.emotion, (emotionCount.get(t.emotion) || 0) + 1);
      }

      (t.mistake_tags || []).forEach((tag) => {
        const cur = mistakeCost.get(tag) || { count: 0, pnl: 0 };
        mistakeCost.set(tag, { count: cur.count + 1, pnl: cur.pnl + pnl });
      });

      // Day bucket
      const dt = new Date(t.close_time);
      const dayKey = format(dt, "yyyy-MM-dd");
      const ds = dayStats.get(dayKey) || { count: 0, pnl: 0 };
      dayStats.set(dayKey, { count: ds.count + 1, pnl: ds.pnl + pnl });

      // IST Session bucket via centralized sessions registry
      const sess = classifyIstSession(t.close_time, isDomestic);
      const ss = sessionStats.get(sess) || { count: 0, pnl: 0 };
      sessionStats.set(sess, { count: ss.count + 1, pnl: ss.pnl + pnl });
    });

    // Auto-detect mistakes directly from user trades
    type DetectedMistake = {
      title: string;
      detail: string;
      impact: number;
      severity: "high" | "medium";
    };
    const detectedMistakes: DetectedMistake[] = [];

    // 1. Rapid re-entry after a loss (Revenge / Impulse trading)
    let rapidReentries = 0;
    let rapidReentryPnl = 0;
    for (let i = 1; i < sortedTrades.length; i++) {
      const prev = sortedTrades[i - 1];
      const curr = sortedTrades[i];
      if (getNet(prev) < 0) {
        const prevClose = new Date(prev.close_time).getTime();
        const currOpen = new Date(curr.open_time || curr.close_time).getTime();
        const gapMins = (currOpen - prevClose) / 60000;
        if (gapMins >= 0 && gapMins <= 15) {
          rapidReentries++;
          rapidReentryPnl += getNet(curr);
        }
      }
    }
    if (rapidReentries > 0 && rapidReentryPnl < 0) {
      detectedMistakes.push({
        title: "Rapid Re-Entry After Loss",
        detail: `${rapidReentries} trade${rapidReentries > 1 ? "s" : ""} opened within 15m of a losing trade`,
        impact: rapidReentryPnl,
        severity: rapidReentries >= 2 ? "high" : "medium",
      });
    }

    // 2. Oversizing (> 1.5x median position size) with negative P&L
    if (medianSize > 0) {
      let oversizedCount = 0;
      let oversizedPnl = 0;
      sortedTrades.forEach((t) => {
        const sz = getSize(t);
        if (sz >= medianSize * 1.5) {
          oversizedCount++;
          oversizedPnl += getNet(t);
        }
      });
      if (oversizedCount > 0 && oversizedPnl < 0) {
        detectedMistakes.push({
          title: "Oversized Positions",
          detail: `${oversizedCount} trade${oversizedCount > 1 ? "s" : ""} ≥ 1.5× your median size (${medianSize})`,
          impact: oversizedPnl,
          severity: "high",
        });
      }
    }

    // 3. Overtrading Days (>= 5 trades on a losing day)
    let overtradeDays = 0;
    let overtradePnl = 0;
    let maxDayCount = 0;
    dayStats.forEach((ds) => {
      if (ds.count >= 5 && ds.pnl < 0) {
        overtradeDays++;
        overtradePnl += ds.pnl;
        if (ds.count > maxDayCount) maxDayCount = ds.count;
      }
    });
    if (overtradeDays > 0) {
      detectedMistakes.push({
        title: "Overtrading on Red Days",
        detail: `${overtradeDays} day${overtradeDays > 1 ? "s" : ""} with 5+ trades (up to ${maxDayCount} trades) ended negative`,
        impact: overtradePnl,
        severity: "high",
      });
    }

    // 4. Holding Losers Longer Than Winners
    const avgWinHoldMins = winHoldCount > 0 ? winHoldTotalMs / winHoldCount / 60000 : 0;
    const avgLossHoldMins = lossHoldCount > 0 ? lossHoldTotalMs / lossHoldCount / 60000 : 0;
    if (winHoldCount >= 2 && lossHoldCount >= 2 && avgLossHoldMins > avgWinHoldMins * 1.5 && avgLossHoldMins >= 5) {
      detectedMistakes.push({
        title: "Holding Losers Too Long",
        detail: `Avg loss held ${Math.round(avgLossHoldMins)}m vs avg win ${Math.round(avgWinHoldMins)}m`,
        impact: -grossLoss,
        severity: "medium",
      });
    }

    // 5. Poor Risk-to-Reward (Avg Loss > 1.25x Avg Win)
    const avgWin = wins > 0 ? grossWin / wins : 0;
    const avgLoss = losses > 0 ? grossLoss / losses : 0;
    if (wins >= 2 && losses >= 2 && avgWin > 0 && avgLoss > avgWin * 1.25) {
      detectedMistakes.push({
        title: "Avg Loss Larger Than Avg Win",
        detail: `Avg loss is ${(avgLoss / avgWin).toFixed(1)}× larger than your avg win`,
        impact: -(avgLoss - avgWin) * losses,
        severity: "high",
      });
    }

    // 6. Bleeding Symbol (>= 2 trades & net negative)
    let worstSymbol: { sym: string; count: number; pnl: number } | null = null;
    symbolTrades.forEach((st, sym) => {
      if (st.count >= 2 && st.pnl < 0 && (!worstSymbol || st.pnl < worstSymbol.pnl)) {
        worstSymbol = { sym, count: st.count, pnl: st.pnl };
      }
    });
    if (worstSymbol) {
      const ws = worstSymbol as { sym: string; count: number; pnl: number };
      detectedMistakes.push({
        title: `Bleeding Symbol: ${ws.sym}`,
        detail: `${ws.count} trades on ${ws.sym} leaked profit this week`,
        impact: ws.pnl,
        severity: "medium",
      });
    }

    // 7. Weakest IST Session (net negative)
    let worstSession: { name: string; count: number; pnl: number } | null = null;
    sessionStats.forEach((ss, name) => {
      if (ss.pnl < 0 && (!worstSession || ss.pnl < worstSession.pnl)) {
        worstSession = { name, count: ss.count, pnl: ss.pnl };
      }
    });
    if (worstSession) {
      const wSess = worstSession as { name: string; count: number; pnl: number };
      detectedMistakes.push({
        title: `Losing Session: ${wSess.name}`,
        detail: `${wSess.count} trade${wSess.count > 1 ? "s" : ""} during this window ended net negative`,
        impact: wSess.pnl,
        severity: "medium",
      });
    }

    // 8. Dollar Risk Cap Breach
    let capBreachCount = 0;
    let capBreachPnl = 0;
    sortedTrades.forEach((t) => {
      const cap = Number(t.risk_cap_amount || 0);
      const p = getNet(t);
      if (cap > 0 && p < -cap) {
        capBreachCount++;
        capBreachPnl += p + cap;
      }
    });
    if (capBreachCount > 0) {
      detectedMistakes.push({
        title: MISTAKE_REGISTRY.RISK_CAP_BREACH.title,
        detail: `${capBreachCount} trade${capBreachCount > 1 ? "s" : ""} exceeded your fixed risk cap`,
        impact: capBreachPnl,
        severity: "high",
      });
    }

    // Sort detected mistakes by largest negative impact first
    detectedMistakes.sort((a, b) => a.impact - b.impact);

    const total = weekTrades.length;
    const winRate = total > 0 ? (wins / total) * 100 : 0;
    const pf = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : 0;
    const reviewPct = total > 0 ? (reviewedCount / total) * 100 : 0;
    const disciplineScore =
      total === 0
        ? 100
        : Math.max(
            0,
            Math.min(100, Math.round(70 + reviewPct * 0.3 - detectedMistakes.length * 10))
          );

    let bestSession: { name: string; pnl: number } | null = null;
    for (const [name, ss] of Array.from(sessionStats.entries())) {
      if (!bestSession || ss.pnl > bestSession.pnl) bestSession = { name, pnl: ss.pnl };
    }

    let bestSymbol: { sym: string; pnl: number } | null = null;
    for (const [sym, pnl] of Array.from(symbolPnl.entries())) {
      if (!bestSymbol || pnl > bestSymbol.pnl) bestSymbol = { sym, pnl };
    }

    let topMistake: { tag: string; count: number; pnl: number } | null = null;
    for (const [tag, val] of Array.from(mistakeCost.entries())) {
      if (!topMistake || val.pnl < topMistake.pnl) {
        topMistake = { tag, count: val.count, pnl: val.pnl };
      }
    }

    let topEmotion = "Neutral";
    let topEmCount = 0;
    emotionCount.forEach((cnt, em) => {
      if (cnt > topEmCount) {
        topEmCount = cnt;
        topEmotion = em;
      }
    });

    return {
      total,
      wins,
      losses,
      netPnl,
      winRate,
      pf,
      reviewPct,
      bestTrade,
      worstTrade,
      bestSession,
      bestSymbol,
      topMistake,
      topEmotion,
      detectedMistakes,
      disciplineScore,
    };
  }, [trades, weekStart, weekEnd, isDomestic]);

  const formatMoney = (val: number) =>
    `${currencySymbol}${Math.abs(val).toLocaleString(isDomestic ? "en-IN" : "en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const handleAutoDraft = () => {
    if (summary.total === 0) {
      toast.error("No trades in this week to analyze.");
      return;
    }
    const wellParts: string[] = [];
    if (summary.bestSession && summary.bestSession.pnl > 0) {
      wellParts.push(
        `Performed strongest in ${summary.bestSession.name} (+${formatMoney(summary.bestSession.pnl)})`
      );
    }
    if (summary.bestSymbol && summary.bestSymbol.pnl > 0) {
      wellParts.push(
        `${summary.bestSymbol.sym} was my top symbol (+${formatMoney(summary.bestSymbol.pnl)})`
      );
    }
    if (summary.winRate >= 50) {
      wellParts.push(`Maintained a ${summary.winRate.toFixed(0)}% win rate across ${summary.total} trades`);
    }

    const fixParts = summary.detectedMistakes
      .slice(0, 3)
      .map((m) => `${m.title}: ${m.detail}`);

    if (summary.topMistake && fixParts.length < 3) {
      fixParts.push(
        `Tagged mistake "${summary.topMistake.tag}" (${summary.topMistake.count}x, ${
          summary.topMistake.pnl >= 0 ? "+" : "-"
        }${formatMoney(summary.topMistake.pnl)})`
      );
    }

    let suggestedRule = "";
    if (summary.detectedMistakes.length > 0) {
      const top = summary.detectedMistakes[0];
      if (top.title.includes("Rapid Re-Entry")) {
        suggestedRule = "Wait at least 15 minutes after any losing trade before placing the next order.";
      } else if (top.title.includes("Oversized")) {
        suggestedRule = "Keep every trade strictly at standard median position size—no size-ups after losses.";
      } else if (top.title.includes("Overtrading")) {
        suggestedRule = "Hard cap of 4 trades per day; stop immediately if daily P&L goes red.";
      } else if (top.title.includes("Holding Losers")) {
        suggestedRule = "Honor hard stop-loss on entry—never widen or hold a loser past invalidation.";
      } else if (top.title.includes("Avg Loss Larger")) {
        suggestedRule = "Only take setups with minimum 1:1.5 R:R and cut losers at planned SL.";
      } else if (top.title.includes("Losing Session")) {
        suggestedRule = `Avoid trading during ${top.title.replace("Losing Session: ", "")} next week.`;
      } else if (top.title.includes("Bleeding Symbol")) {
        suggestedRule = `Pause trading ${top.title.replace("Bleeding Symbol: ", "")} until setup review.`;
      }
    } else if (summary.bestSession) {
      suggestedRule = `Focus strictly on ${summary.bestSession.name} where edge is strongest.`;
    }

    setWentWell(wellParts.join(". ") || "Followed my trading plan and managed risk.");
    setToFix(fixParts.join(" • ") || "No major execution mistakes detected this week.");
    setFocusRule(suggestedRule || "Stick to A+ setups and journal every trade.");
    toast.success("Drafted self-review from your trades!");
  };

  const handleSaveReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uid) return;
    setSaving(true);
    try {
      const now = new Date().toISOString();
      await setDoc(
        doc(db, "weekly_reviews", reviewDocId),
        {
          id: reviewDocId,
          owner_uid: uid,
          workspace: isDomestic ? "DOMESTIC" : "GLOBAL",
          week_start: weekKey,
          went_well: wentWell.trim(),
          to_fix: toFix.trim(),
          focus_rule: focusRule.trim(),
          net_pnl: summary.netPnl,
          win_rate: summary.winRate,
          trade_count: summary.total,
          updated_at: now,
        },
        { merge: true }
      );
      setLastSavedAt(now);
      toast.success("Weekly self-review saved!");
    } catch (err) {
      console.error("Failed to save weekly review:", err);
      toast.error("Failed to save review.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Week Selector Bar */}
      <div className="rounded-2xl bg-surface border border-default p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-wider text-muted block">
            Weekly Review Window
          </span>
          <h2 className="text-base sm:text-lg font-bold text-primary">
            {format(weekStart, "dd MMM")} – {format(weekEnd, "dd MMM yyyy")}
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setAnchorDate(new Date())}
            className="px-3 h-9 rounded-xl bg-base border border-default text-xs font-semibold text-secondary hover:text-primary transition-colors cursor-pointer"
          >
            This Week
          </button>
          <button
            type="button"
            onClick={() => setAnchorDate(subWeeks(new Date(), 1))}
            className="px-3 h-9 rounded-xl bg-base border border-default text-xs font-semibold text-secondary hover:text-primary transition-colors cursor-pointer"
          >
            Last Week
          </button>
          <button
            type="button"
            onClick={() => setAnchorDate(subWeeks(anchorDate, 1))}
            className="w-9 h-9 rounded-xl bg-base border border-default flex items-center justify-center text-secondary hover:text-primary cursor-pointer"
            title="Previous Week"
          >
            <i className="las la-angle-left" />
          </button>
          <button
            type="button"
            onClick={() => setAnchorDate(addWeeks(anchorDate, 1))}
            className="w-9 h-9 rounded-xl bg-base border border-default flex items-center justify-center text-secondary hover:text-primary cursor-pointer"
            title="Next Week"
          >
            <i className="las la-angle-right" />
          </button>
        </div>
      </div>

      {/* 4 Weekly KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div
          className={`rounded-2xl bg-surface border border-default border-t-2 p-5 ${
            summary.netPnl >= 0 ? "border-t-emerald-500" : "border-t-rose-500"
          }`}
        >
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted block">
            Weekly Net P&amp;L
          </span>
          <p
            className={`text-xl sm:text-2xl font-mono font-extrabold mt-1.5 truncate ${
              summary.netPnl >= 0
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-rose-600 dark:text-rose-400"
            }`}
          >
            {summary.netPnl >= 0 ? "+" : "-"}
            {formatMoney(summary.netPnl)}
          </p>
          <p className="text-xs text-secondary mt-1 font-mono">
            PF {summary.pf === Infinity ? "∞" : summary.pf.toFixed(2)}
          </p>
        </div>

        <div className="rounded-2xl bg-surface border border-default border-t-2 border-t-blue-500 p-5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted block">
            Win Rate &amp; Record
          </span>
          <p className="text-xl sm:text-2xl font-mono font-extrabold text-blue-600 dark:text-blue-400 mt-1.5">
            {summary.winRate.toFixed(1)}%
          </p>
          <p className="text-xs text-secondary mt-1 font-mono">
            {summary.wins}W / {summary.losses}L ({summary.total} trades)
          </p>
        </div>

        <div className="rounded-2xl bg-surface border border-default border-t-2 border-t-emerald-500 p-5 min-w-0">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted block">
            Best / Worst Trade
          </span>
          <p className="text-sm font-mono font-bold text-emerald-600 dark:text-emerald-400 mt-2 truncate">
            {summary.bestTrade
              ? `Best: ${(summary.bestTrade as { symbol: string }).symbol} (+${formatMoney(
                  (summary.bestTrade as { pnl: number }).pnl
                )})`
              : "Best: —"}
          </p>
          <p className="text-sm font-mono font-bold text-rose-600 dark:text-rose-400 mt-0.5 truncate">
            {summary.worstTrade
              ? `Worst: ${(summary.worstTrade as { symbol: string }).symbol} (${
                  (summary.worstTrade as { pnl: number }).pnl >= 0 ? "+" : "-"
                }${formatMoney((summary.worstTrade as { pnl: number }).pnl)})`
              : "Worst: —"}
          </p>
        </div>

        <div className="rounded-2xl bg-surface border border-default border-t-2 border-t-amber-500 p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted block">
              Discipline Score
            </span>
            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-base border border-default text-primary tabular-nums">
              {summary.reviewPct.toFixed(0)}% reviewed
            </span>
          </div>
          <p className="text-xl sm:text-2xl font-mono tabular-nums font-extrabold text-primary mt-1.5">
            {summary.disciplineScore} / 100
          </p>
          <p className="text-xs text-secondary mt-1">
            Top Emotion: <strong className="text-primary">{summary.topEmotion}</strong>
          </p>
        </div>
      </div>

      {/* Automated Highlights + Guided Reflection Form */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-5 rounded-2xl bg-surface border border-default p-5 space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-muted border-b border-subtle pb-2.5">
            Automated Weekly Insights
          </h3>

          <div className="rounded-xl bg-base border border-subtle p-3.5">
            <span className="text-[11px] text-muted block">Best IST Session</span>
            <span className="text-sm font-bold text-primary mt-0.5 block">
              {summary.bestSession
                ? `${(summary.bestSession as { name: string }).name}`
                : "No session data"}
            </span>
            {summary.bestSession && (
              <span className="text-xs font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                +
                {formatMoney((summary.bestSession as { pnl: number }).pnl)}
              </span>
            )}
          </div>

          <div className="rounded-xl bg-base border border-subtle p-3.5">
            <span className="text-[11px] text-muted block">Strongest Symbol</span>
            <span className="text-sm font-bold text-primary mt-0.5 block">
              {summary.bestSymbol
                ? (summary.bestSymbol as { sym: string }).sym
                : "—"}
            </span>
            {summary.bestSymbol && (
              <span
                className={`text-xs font-mono font-semibold ${
                  (summary.bestSymbol as { pnl: number }).pnl >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                }`}
              >
                {(summary.bestSymbol as { pnl: number }).pnl >= 0 ? "+" : "-"}
                {formatMoney((summary.bestSymbol as { pnl: number }).pnl)}
              </span>
            )}
          </div>

          <div className="rounded-xl bg-base border border-subtle p-3.5">
            <span className="text-[11px] text-muted block">Costliest Mistake Tag</span>
            <span className="text-sm font-bold text-primary mt-0.5 block">
              {summary.topMistake
                ? `${(summary.topMistake as { tag: string }).tag} (${
                    (summary.topMistake as { count: number }).count
                  }x)`
                : "No mistake tags logged"}
            </span>
            {summary.topMistake && (
              <span className="text-xs font-mono font-semibold text-rose-600 dark:text-rose-400">
                {(summary.topMistake as { pnl: number }).pnl >= 0 ? "+" : "-"}
                {formatMoney((summary.topMistake as { pnl: number }).pnl)}
              </span>
            )}
          </div>

          {/* Auto-Detected Behavioral & Execution Mistakes */}
          <div className="pt-1 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted">
                Auto-Detected Mistakes
              </span>
              <span className="text-[10px] font-mono text-muted">
                {summary.detectedMistakes.length} found
              </span>
            </div>

            {summary.detectedMistakes.length === 0 ? (
              <div className="rounded-xl bg-base border border-subtle p-3.5 text-xs text-secondary">
                {summary.total === 0
                  ? "No trades in this week to analyze."
                  : "Clean execution! No major behavioral leaks detected from your trades."}
              </div>
            ) : (
              <div className="space-y-2">
                {summary.detectedMistakes.map((m, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl bg-base border border-subtle p-3 flex items-start justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            m.severity === "high" ? "bg-rose-500" : "bg-amber-500"
                          }`}
                        />
                        <span className="text-xs font-bold text-primary truncate">
                          {m.title}
                        </span>
                      </div>
                      <p className="text-[11px] text-secondary mt-0.5 leading-snug">
                        {m.detail}
                      </p>
                    </div>
                    <span className="text-xs font-mono font-bold text-rose-600 dark:text-rose-400 shrink-0">
                      -{formatMoney(m.impact)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Guided 2-Minute Self-Review Form */}
        <form
          onSubmit={handleSaveReview}
          className="lg:col-span-7 rounded-2xl bg-surface border border-default p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle pb-3">
            <div>
              <h3 className="text-sm font-bold text-primary">
                2-Minute Weekend Self-Review
              </h3>
              <p className="text-xs text-secondary mt-0.5">
                Lock in your takeaways and 1 focus rule for next week.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {loadingNote && <LoadingSpinner className="w-4 h-4" />}
              <button
                type="button"
                onClick={handleAutoDraft}
                className="px-3 h-8 rounded-xl bg-base border border-default text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-surface-hover transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <i className="las la-magic" />
                Auto-Draft From Trades
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-secondary">
              What went well this week?
            </label>
            <textarea
              rows={2}
              value={wentWell}
              onChange={(e) => setWentWell(e.target.value)}
              placeholder="e.g. Waited for London open confirmation, respected stop-loss on XAUUSD..."
              className="w-full bg-base border border-default rounded-xl px-3.5 py-2.5 text-sm text-primary placeholder:text-muted focus:outline-none focus:border-blue-500 resize-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-secondary">
              What leaked profit or needs fixing?
            </label>
            <textarea
              rows={2}
              value={toFix}
              onChange={(e) => setToFix(e.target.value)}
              placeholder="e.g. Took 2 late NY impulse trades after a winning morning..."
              className="w-full bg-base border border-default rounded-xl px-3.5 py-2.5 text-sm text-primary placeholder:text-muted focus:outline-none focus:border-blue-500 resize-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-secondary">
              1 Focus Rule for Next Week
            </label>
            <input
              type="text"
              value={focusRule}
              onChange={(e) => setFocusRule(e.target.value)}
              placeholder="e.g. Max 2 trades per day; stop trading after 19:30 IST."
              className="w-full bg-base border border-default rounded-xl px-3.5 py-2.5 text-sm font-semibold text-primary placeholder:text-muted focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-[11px] text-muted">
              {lastSavedAt
                ? `Last saved ${new Date(lastSavedAt).toLocaleString()}`
                : "Not saved yet for this week"}
            </span>
            <Button type="submit" variant="primary" size="sm" disabled={saving}>
              {saving ? "Saving..." : "Save Weekly Review"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
