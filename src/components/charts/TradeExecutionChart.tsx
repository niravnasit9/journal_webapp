"use client";

import React, { useEffect, useRef, useState, useCallback, useMemo } from "react";
import {
  createChart,
  ColorType,
  LineStyle,
  CandlestickSeries,
  LineSeries,
  createSeriesMarkers,
  UTCTimestamp,
  IChartApi,
  ISeriesApi,
  IPriceLine,
  SeriesMarker,
} from "lightweight-charts";
import { TradeDoc } from "@/lib/firebase/schema";
import { getSymbolTradesCandles, CandleBar } from "@/lib/tradeCandleService";
import { IST_OFFSET_SECONDS } from "@/lib/brokerTimeUtils";
import { useAuth } from "@/lib/firebase/authContext";
import { db } from "@/lib/firebase/config";
import { doc, getDoc, setDoc } from "firebase/firestore";

interface TradeExecutionChartProps {
  trades?: TradeDoc[];
  trade?: TradeDoc;
  currency?: "USD" | "INR";
  height?: number;
  className?: string;
}

const TIMEFRAMES = [
  { label: "1m", value: 1 },
  { label: "5m", value: 5 },
  { label: "15m", value: 15 },
  { label: "1h", value: 60 },
  { label: "4h", value: 240 },
];

type IndicatorId = "ema20" | "ema50" | "ema200" | "sma20" | "bb";

const INDICATORS: Array<{ id: IndicatorId; label: string; color: string }> = [
  { id: "ema20", label: "EMA 20", color: "#3b82f6" },
  { id: "ema50", label: "EMA 50", color: "#f59e0b" },
  { id: "ema200", label: "EMA 200", color: "#ec4899" },
  { id: "sma20", label: "SMA 20", color: "#06b6d4" },
  { id: "bb", label: "Bollinger Bands", color: "#94a3b8" },
];

function calcEMA(candles: CandleBar[], period: number) {
  if (candles.length < period) return [];
  const k = 2 / (period + 1);
  let ema = candles.slice(0, period).reduce((s, c) => s + c.close, 0) / period;
  const out: Array<{ time: UTCTimestamp; value: number }> = [
    { time: candles[period - 1].time, value: ema },
  ];
  for (let i = period; i < candles.length; i++) {
    ema = candles[i].close * k + ema * (1 - k);
    out.push({ time: candles[i].time, value: ema });
  }
  return out;
}

function calcSMA(candles: CandleBar[], period: number) {
  if (candles.length < period) return [];
  const out: Array<{ time: UTCTimestamp; value: number }> = [];
  for (let i = period - 1; i < candles.length; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) sum += candles[j].close;
    out.push({ time: candles[i].time, value: sum / period });
  }
  return out;
}

function calcBB(candles: CandleBar[], period: number = 20, mult: number = 2) {
  if (candles.length < period) return { upper: [], lower: [] };
  const upper: Array<{ time: UTCTimestamp; value: number }> = [];
  const lower: Array<{ time: UTCTimestamp; value: number }> = [];
  for (let i = period - 1; i < candles.length; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) sum += candles[j].close;
    const mean = sum / period;
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) sq += Math.pow(candles[j].close - mean, 2);
    const std = Math.sqrt(sq / period);
    upper.push({ time: candles[i].time, value: mean + mult * std });
    lower.push({ time: candles[i].time, value: mean - mult * std });
  }
  return { upper, lower };
}

function toChartIstSec(iso: string): number {
  const ms = new Date(iso).getTime();
  if (isNaN(ms)) return Math.floor(Date.now() / 1000) + IST_OFFSET_SECONDS;
  return Math.floor(ms / 1000) + IST_OFFSET_SECONDS;
}

function formatIstDateTime(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "-";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}

export function TradeExecutionChart({
  trades,
  trade,
  currency = "USD",
  height = 460,
  className = "",
}: TradeExecutionChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartInstanceRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);

  const symbolTrades = useMemo(() => {
    const list = trades && trades.length > 0 ? trades : trade ? [trade] : [];
    return [...list].sort(
      (a, b) =>
        new Date(b.close_time || b.open_time).getTime() -
        new Date(a.close_time || a.open_time).getTime()
    );
  }, [trades, trade]);

  const symbolName = symbolTrades[0]?.symbol || "SYMBOL";

  // Detect proper decimal precision from trade prices (e.g. 5 decimals for FX/XAG, 2 for Gold/BTC)
  const { precision, minMove } = useMemo(() => {
    let maxDec = 2;
    for (const t of symbolTrades) {
      for (const p of [t.open_price, t.close_price]) {
        const s = String(p || "");
        const dot = s.indexOf(".");
        if (dot !== -1) {
          const dec = s.length - dot - 1;
          if (dec > maxDec) maxDec = Math.min(dec, 5);
        }
      }
    }
    if (symbolName.length === 6 && !symbolName.includes("JPY") && !symbolName.includes("BTC") && !symbolName.includes("XAU")) {
      maxDec = Math.max(maxDec, 5);
    }
    return { precision: maxDec, minMove: Number((1 / Math.pow(10, maxDec)).toFixed(maxDec)) };
  }, [symbolTrades, symbolName]);

  const { user } = useAuth();
  const [intervalMinutes, setIntervalMinutes] = useState<number>(5);
  const [activeIndicators, setActiveIndicators] = useState<IndicatorId[]>(["ema20"]);
  const [showIndMenu, setShowIndMenu] = useState(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [focusedTradeId, setFocusedTradeId] = useState<string | null>(null);
  const [candleRemaining, setCandleRemaining] = useState<string>("");

  // Live countdown to next candle close for selected timeframe
  useEffect(() => {
    const updateCountdown = () => {
      const periodSec = Math.max(60, intervalMinutes * 60);
      const nowSec = Math.floor(Date.now() / 1000);
      const rem = periodSec - (nowSec % periodSec);
      const hrs = Math.floor(rem / 3600);
      const mins = Math.floor((rem % 3600) / 60);
      const secs = rem % 60;
      const mm = String(mins).padStart(2, "0");
      const ss = String(secs).padStart(2, "0");
      setCandleRemaining(hrs > 0 ? `${String(hrs).padStart(2, "0")}:${mm}:${ss}` : `${mm}:${ss}`);
    };
    updateCountdown();
    const id = setInterval(updateCountdown, 1000);
    return () => clearInterval(id);
  }, [intervalMinutes]);

  // Load saved replay chart settings (localStorage + Firestore)
  useEffect(() => {
    try {
      const cached = localStorage.getItem("replay_chart_settings");
      if (cached) {
        const parsed = JSON.parse(cached);
        if (typeof parsed.intervalMinutes === "number") setIntervalMinutes(parsed.intervalMinutes);
        if (Array.isArray(parsed.indicators)) setActiveIndicators(parsed.indicators);
      }
    } catch {}

    if (!user) return;
    getDoc(doc(db, "users", user.uid))
      .then((snap) => {
        const saved = snap.data()?.chart_settings?.replay;
        if (saved) {
          if (typeof saved.intervalMinutes === "number") setIntervalMinutes(saved.intervalMinutes);
          if (Array.isArray(saved.indicators)) setActiveIndicators(saved.indicators);
          localStorage.setItem("replay_chart_settings", JSON.stringify(saved));
        }
      })
      .catch(() => {});
  }, [user]);

  const persistSettings = (nextInterval: number, nextIndicators: IndicatorId[]) => {
    const payload = { intervalMinutes: nextInterval, indicators: nextIndicators };
    try {
      localStorage.setItem("replay_chart_settings", JSON.stringify(payload));
    } catch {}
    if (user) {
      setDoc(
        doc(db, "users", user.uid),
        { chart_settings: { replay: payload } },
        { merge: true }
      ).catch(() => {});
    }
  };

  const toggleIndicator = (id: IndicatorId) => {
    const next = activeIndicators.includes(id)
      ? activeIndicators.filter((i) => i !== id)
      : [...activeIndicators, id];
    setActiveIndicators(next);
    persistSettings(intervalMinutes, next);
  };

  const handleIntervalChange = (val: number) => {
    setIntervalMinutes(val);
    persistSettings(val, activeIndicators);
  };

  const summary = useMemo(() => {
    let netPnl = 0;
    let wins = 0;
    let totalLots = 0;
    symbolTrades.forEach((t) => {
      const net = Number(t.profit_loss || 0) + Number(t.swap || 0) - Number(t.commission || 0);
      netPnl += net;
      if (net > 0) wins++;
      totalLots += Number(t.lot_size ?? (t as any).quantity ?? (t as any).lots ?? 0);
    });
    const winRate = symbolTrades.length > 0 ? (wins / symbolTrades.length) * 100 : 0;
    return { netPnl, wins, total: symbolTrades.length, winRate, totalLots };
  }, [symbolTrades]);

  const formatMoney = (val: number) =>
    new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(val);

  const clearPriceLines = () => {
    if (!seriesRef.current) return;
    priceLinesRef.current.forEach((line) => {
      try {
        seriesRef.current?.removePriceLine(line);
      } catch {}
    });
    priceLinesRef.current = [];
  };

  const applyFocusPriceLines = (t: TradeDoc) => {
    if (!seriesRef.current) return;
    clearPriceLines();
    const isBuy = t.direction === "BUY";
    const net = Number(t.profit_loss || 0) + Number(t.swap || 0) - Number(t.commission || 0);
    const isWin = net >= 0;

    const entryLine = seriesRef.current.createPriceLine({
      price: Number(t.open_price),
      color: isBuy ? "#3b82f6" : "#f59e0b",
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: `ENTRY ${t.direction} @ ${t.open_price}`,
    });
    const exitLine = seriesRef.current.createPriceLine({
      price: Number(t.close_price),
      color: isWin ? "#10b981" : "#ef4444",
      lineWidth: 1,
      lineStyle: LineStyle.Dotted,
      axisLabelVisible: true,
      title: `BOOKED ${net >= 0 ? "+" : ""}${formatMoney(net)}`,
    });
    priceLinesRef.current.push(entryLine, exitLine);
  };

  const handleFitAll = useCallback(() => {
    setFocusedTradeId(null);
    clearPriceLines();
    if (!chartInstanceRef.current) return;
    chartInstanceRef.current.timeScale().fitContent();
  }, []);

  const handleFocusTrade = (t: TradeDoc) => {
    setFocusedTradeId(t.id);
    applyFocusPriceLines(t);
    if (!chartInstanceRef.current) return;
    const openSec = toChartIstSec(t.open_time);
    const closeSec = toChartIstSec(t.close_time || t.open_time);
    const pad = Math.max(intervalMinutes * 60 * 14, Math.abs(closeSec - openSec) * 1.5);
    chartInstanceRef.current.timeScale().setVisibleRange({
      from: (Math.min(openSec, closeSec) - pad) as UTCTimestamp,
      to: (Math.max(openSec, closeSec) + pad) as UTCTimestamp,
    });
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container || symbolTrades.length === 0) return;

    let isSubscribed = true;
    setLoading(true);
    priceLinesRef.current = [];

    if (chartInstanceRef.current) {
      chartInstanceRef.current.remove();
      chartInstanceRef.current = null;
      seriesRef.current = null;
    }

    const chart = createChart(container, {
      layout: {
        background: { type: ColorType.Solid, color: "#090d16" },
        textColor: "#94a3b8",
        fontSize: 11,
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
      },
      grid: {
        vertLines: { color: "#161f30" },
        horzLines: { color: "#161f30" },
      },
      crosshair: {
        vertLine: { color: "#475569", width: 1, style: LineStyle.Dashed },
        horzLine: { color: "#475569", width: 1, style: LineStyle.Dashed },
      },
      localization: {
        timeFormatter: (time: number) => {
          const d = new Date(time * 1000);
          return new Intl.DateTimeFormat("en-GB", {
            timeZone: "UTC",
            day: "2-digit",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          }).format(d);
        },
      },
      timeScale: {
        borderColor: "#1e293b",
        timeVisible: true,
        secondsVisible: false,
        tickMarkFormatter: (time: number) => {
          const d = new Date(time * 1000);
          return new Intl.DateTimeFormat("en-GB", {
            timeZone: "UTC",
            day: "2-digit",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          }).format(d);
        },
      },
      rightPriceScale: {
        borderColor: "#1e293b",
        scaleMargins: { top: 0.14, bottom: 0.14 },
      },
      width: container.clientWidth || 600,
      height,
    });

    chartInstanceRef.current = chart;

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: "#10b981",
      downColor: "#ef4444",
      borderUpColor: "#10b981",
      borderDownColor: "#ef4444",
      wickUpColor: "#10b981",
      wickDownColor: "#ef4444",
      priceFormat: { type: "price", precision, minMove },
    });
    seriesRef.current = candleSeries;

    getSymbolTradesCandles(symbolTrades, intervalMinutes).then((candles: CandleBar[]) => {
      if (!isSubscribed || !candleSeries || !chartInstanceRef.current) return;

      candleSeries.setData(candles);

      const findClosestTime = (targetSec: number): UTCTimestamp => {
        if (!candles.length) return targetSec as UTCTimestamp;
        let closest = candles[0].time;
        let minDiff = Math.abs((candles[0].time as number) - targetSec);
        for (let i = 1; i < candles.length; i++) {
          const diff = Math.abs((candles[i].time as number) - targetSec);
          if (diff < minDiff) {
            minDiff = diff;
            closest = candles[i].time;
          }
        }
        return closest;
      };

      const markers: SeriesMarker<UTCTimestamp>[] = [];
      symbolTrades.forEach((t, i) => {
        const isBuy = t.direction === "BUY";
        const net = Number(t.profit_loss || 0) + Number(t.swap || 0) - Number(t.commission || 0);
        const isWin = net >= 0;
        const openSec = toChartIstSec(t.open_time);
        const closeSec = toChartIstSec(t.close_time || t.open_time);
        const entryTime = findClosestTime(openSec);
        const exitTime = findClosestTime(closeSec);
        const tradeNum = symbolTrades.length - i;

        // Exness-style Entry Arrow
        markers.push({
          time: entryTime,
          position: isBuy ? "belowBar" : "aboveBar",
          color: isBuy ? "#3b82f6" : "#f59e0b",
          shape: isBuy ? "arrowUp" : "arrowDown",
          text: `${isBuy ? "BUY" : "SELL"} #${tradeNum} @ ${t.open_price}`,
          size: 1,
        });

        // Exness-style Booked / Exit Arrow
        markers.push({
          time: exitTime,
          position: isBuy ? "aboveBar" : "belowBar",
          color: isWin ? "#10b981" : "#ef4444",
          shape: isBuy ? "arrowDown" : "arrowUp",
          text: `BOOKED ${net >= 0 ? "+" : ""}${net.toFixed(2)}`,
          size: 1,
        });

        // Exness-style dashed connector line from Entry -> Booked
        if ((entryTime as number) < (exitTime as number)) {
          const connector = chart.addSeries(LineSeries, {
            color: isWin ? "rgba(16, 185, 129, 0.75)" : "rgba(239, 68, 68, 0.75)",
            lineWidth: 2,
            lineStyle: LineStyle.Dashed,
            priceLineVisible: false,
            lastValueVisible: false,
            crosshairMarkerVisible: false,
            priceFormat: { type: "price", precision, minMove },
          });
          connector.setData([
            { time: entryTime, value: Number(t.open_price) },
            { time: exitTime, value: Number(t.close_price) },
          ]);
        }
      });

      markers.sort((a, b) => (a.time as number) - (b.time as number));
      createSeriesMarkers(candleSeries, markers);

      // Render user-selected indicators
      const addIndLine = (data: Array<{ time: UTCTimestamp; value: number }>, color: string, style = LineStyle.Solid) => {
        if (!data.length) return;
        const s = chart.addSeries(LineSeries, {
          color,
          lineWidth: 1,
          lineStyle: style,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
          priceFormat: { type: "price", precision, minMove },
        });
        s.setData(data);
      };

      if (activeIndicators.includes("ema20")) addIndLine(calcEMA(candles, 20), "#3b82f6");
      if (activeIndicators.includes("ema50")) addIndLine(calcEMA(candles, 50), "#f59e0b");
      if (activeIndicators.includes("ema200")) addIndLine(calcEMA(candles, 200), "#ec4899");
      if (activeIndicators.includes("sma20")) addIndLine(calcSMA(candles, 20), "#06b6d4");
      if (activeIndicators.includes("bb")) {
        const bb = calcBB(candles, 20, 2);
        addIndLine(bb.upper, "rgba(148,163,184,0.7)", LineStyle.Dotted);
        addIndLine(bb.lower, "rgba(148,163,184,0.7)", LineStyle.Dotted);
      }

      // Zoom to the latest trade window on initial load so Entry & Booked arrows are clearly separated (not squished across 18 days)
      const latest = symbolTrades[0];
      if (latest) {
        const openSec = toChartIstSec(latest.open_time);
        const closeSec = toChartIstSec(latest.close_time || latest.open_time);
        const pad = Math.max(intervalMinutes * 60 * 16, Math.abs(closeSec - openSec) * 2, 3600 * 2);
        chart.timeScale().setVisibleRange({
          from: (Math.min(openSec, closeSec) - pad) as UTCTimestamp,
          to: (Math.max(openSec, closeSec) + pad) as UTCTimestamp,
        });
      } else {
        chart.timeScale().fitContent();
      }
      setLoading(false);
    });

    const handleResize = () => {
      if (container && chartInstanceRef.current) {
        chartInstanceRef.current.applyOptions({ width: container.clientWidth });
      }
    };
    window.addEventListener("resize", handleResize);

    return () => {
      isSubscribed = false;
      window.removeEventListener("resize", handleResize);
      if (chartInstanceRef.current) {
        chartInstanceRef.current.remove();
        chartInstanceRef.current = null;
      }
    };
  }, [symbolTrades, intervalMinutes, height, activeIndicators, precision, minMove]);

  return (
    <div className={`space-y-4 ${className}`}>
      <div className="bg-surface border border-default rounded-xl overflow-hidden flex flex-col shadow-sm">
        {/* Symbol Header Bar */}
        <div className="px-4 py-3 border-b border-default flex flex-wrap items-center justify-between gap-3 bg-elevated/60">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono font-bold text-sm text-primary">
              {symbolName}
            </span>
            <span className="text-xs font-mono px-2 py-0.5 rounded bg-base border border-default text-secondary">
              {summary.total} Trades
            </span>
            <span className="text-xs font-mono text-secondary">
              WR: <strong className="text-primary">{summary.winRate.toFixed(1)}%</strong>
            </span>
            <span className="text-xs font-mono text-secondary">
              Lots: <strong className="text-primary">{summary.totalLots.toFixed(2)}</strong>
            </span>
            <span
              className={`text-xs font-mono font-bold px-2 py-0.5 rounded ${
                summary.netPnl >= 0
                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                  : "bg-rose-500/10 text-rose-600 dark:text-rose-400"
              }`}
            >
              {summary.netPnl >= 0 ? "+" : ""}
              {formatMoney(summary.netPnl)}
            </span>
          </div>

          <div className="flex items-center gap-2 relative">
            {candleRemaining && (
              <span
                title="Time remaining in current candle"
                className="px-2 py-1 text-[11px] font-mono rounded-lg bg-base border border-default text-secondary flex items-center gap-1"
              >
                <i className="las la-clock text-xs text-blue-500"></i>
                <span>{candleRemaining}</span>
              </span>
            )}
            <div className="flex items-center bg-base rounded-lg border border-default p-0.5">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf.value}
                  type="button"
                  onClick={() => handleIntervalChange(tf.value)}
                  className={`px-2.5 py-1 text-[11px] font-mono rounded transition-colors ${
                    intervalMinutes === tf.value
                      ? "bg-blue-600 text-white font-semibold"
                      : "text-secondary hover:text-primary"
                  }`}
                >
                  {tf.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => setShowIndMenu(!showIndMenu)}
                className="px-2.5 py-1 text-[11px] font-mono text-primary bg-base hover:bg-elevated rounded-lg border border-default transition-colors flex items-center gap-1"
              >
                <i className="las la-sliders-h text-sm text-blue-500"></i>
                <span>Indicators ({activeIndicators.length})</span>
              </button>
              {showIndMenu && (
                <div className="absolute right-0 mt-1.5 w-48 bg-surface border border-default rounded-xl shadow-lg p-2 z-30 space-y-1">
                  {INDICATORS.map((ind) => {
                    const checked = activeIndicators.includes(ind.id);
                    return (
                      <label
                        key={ind.id}
                        className="flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-elevated cursor-pointer text-xs"
                      >
                        <span className="flex items-center gap-2 text-primary font-medium">
                          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: ind.color }}></span>
                          {ind.label}
                        </span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleIndicator(ind.id)}
                          className="rounded border-default text-blue-600 focus:ring-blue-500"
                        />
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleFitAll}
              className="px-2.5 py-1 text-[11px] font-mono text-primary bg-base hover:bg-elevated rounded-lg border border-default transition-colors"
            >
              Fit All
            </button>
          </div>
        </div>

        {/* Chart Canvas */}
        <div className="relative w-full bg-[#090d16]" style={{ height }}>
          {loading && (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#090d16]/80 backdrop-blur-sm">
              <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
                <i className="las la-spinner la-spin text-base text-blue-500"></i>
                Loading {symbolName} market chart...
              </div>
            </div>
          )}
          <div ref={containerRef} className="w-full h-full" />
        </div>
      </div>

      {/* All Trades for This Symbol */}
      <div className="bg-surface border border-default rounded-xl overflow-hidden shadow-sm">
        <div className="px-4 py-3 border-b border-default flex flex-wrap items-center justify-between gap-2 bg-elevated/40">
          <span className="text-xs font-bold text-primary uppercase tracking-wider">
            All {symbolName} Trades ({symbolTrades.length})
          </span>
          <span className="text-[11px] text-secondary">
            Click any trade to zoom &amp; show Entry / Booked price lines
          </span>
        </div>
        <div className="max-h-72 overflow-y-auto overflow-x-auto">
          <table className="w-full text-left text-xs font-mono whitespace-nowrap">
            <thead className="bg-base text-muted uppercase border-b border-default sticky top-0">
              <tr>
                <th className="px-4 py-2.5">#</th>
                <th className="px-4 py-2.5">Side</th>
                <th className="px-4 py-2.5">Entry</th>
                <th className="px-4 py-2.5">Booked</th>
                <th className="px-4 py-2.5">Lots</th>
                <th className="px-4 py-2.5">Entered (IST)</th>
                <th className="px-4 py-2.5">Booked (IST)</th>
                <th className="px-4 py-2.5 text-right">Net P&amp;L</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-subtle">
              {symbolTrades.map((t, i) => {
                const net = Number(t.profit_loss || 0) + Number(t.swap || 0) - Number(t.commission || 0);
                const isFocused = focusedTradeId === t.id;
                return (
                  <tr
                    key={t.id}
                    onClick={() => handleFocusTrade(t)}
                    className={`cursor-pointer transition-colors ${
                      isFocused ? "bg-blue-500/10" : "hover:bg-elevated/50"
                    }`}
                  >
                    <td className="px-4 py-2 text-muted">#{symbolTrades.length - i}</td>
                    <td className="px-4 py-2 font-bold">
                      <span className={t.direction === "BUY" ? "text-emerald-500" : "text-rose-500"}>
                        {t.direction}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-primary">{t.open_price}</td>
                    <td className="px-4 py-2 text-primary">{t.close_price}</td>
                    <td className="px-4 py-2 text-secondary">{t.lot_size ?? (t as any).quantity ?? 0}</td>
                    <td className="px-4 py-2 text-secondary">{formatIstDateTime(t.open_time)}</td>
                    <td className="px-4 py-2 text-secondary">{formatIstDateTime(t.close_time || t.open_time)}</td>
                    <td className={`px-4 py-2 text-right font-bold ${net >= 0 ? "text-emerald-500" : "text-rose-500"}`}>
                      {net >= 0 ? "+" : ""}
                      {formatMoney(net)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
