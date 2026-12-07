"use client";

import { useState, useEffect, useMemo } from "react";
import { TradeDoc } from "@/lib/firebase/schema";
import { getLocalJsDate, formatTradeDate } from "@/lib/dateUtils";
import { PrivacyGuardWrapper } from "@/components/shared/PrivacyGuardWrapper";

interface Candle {
  time: number; // unix seconds (IST-shifted from /api/candles, or UTC sec)
  open: number;
  high: number;
  low: number;
  close: number;
}

interface InteractiveTradeReplayProps {
  trade: TradeDoc;
  isDomestic: boolean;
  currencySymbol: string;
}

const IST_OFFSET_SECONDS = 5.5 * 3600;

function generateSimulatedCandles(trade: TradeDoc): Candle[] {
  const openDate =
    getLocalJsDate(trade.open_time) ?? getLocalJsDate(trade.close_time) ?? new Date();
  const closeDate =
    getLocalJsDate(trade.close_time) ?? getLocalJsDate(trade.open_time) ?? new Date();

  let startSec = Math.floor(openDate.getTime() / 1000) + IST_OFFSET_SECONDS;
  let endSec = Math.floor(closeDate.getTime() / 1000) + IST_OFFSET_SECONDS;
  if (endSec <= startSec) {
    endSec = startSec + 3600;
  }

  const totalBars = 36;
  const stepSec = Math.max(60, Math.floor((endSec - startSec) / (totalBars - 8)));
  const bufferStart = startSec - stepSec * 4;

  const openP = Number(trade.open_price || 100);
  const closeP = Number(trade.close_price || openP);
  const highBound =
    trade.highest_price_reached && trade.highest_price_reached > 0
      ? trade.highest_price_reached
      : Math.max(openP, closeP) * 1.003;
  const lowBound =
    trade.lowest_price_reached && trade.lowest_price_reached > 0
      ? trade.lowest_price_reached
      : Math.min(openP, closeP) * 0.997;

  const range = Math.max(Math.abs(highBound - lowBound), openP * 0.004, 0.0005);
  const candles: Candle[] = [];
  let prevClose = openP - (closeP - openP) * 0.15;

  // Deterministic pseudo-noise from trade id
  const seedBase = (trade.id || "trade")
    .split("")
    .reduce((acc, ch) => acc + ch.charCodeAt(0), 0);

  for (let i = 0; i < totalBars; i++) {
    const t = bufferStart + i * stepSec;
    const progress = Math.max(0, Math.min(1, (i - 4) / (totalBars - 8)));
    const target =
      i < 4
        ? openP
        : i >= totalBars - 4
        ? closeP
        : openP + (closeP - openP) * progress;

    const wave =
      Math.sin((i + (seedBase % 7)) * 0.85) * range * 0.22 +
      Math.cos((i + (seedBase % 5)) * 1.4) * range * 0.12;

    const open = i === 4 ? openP : prevClose;
    const rawClose =
      i === totalBars - 5
        ? closeP
        : i < 4
        ? openP + wave * 0.25
        : i > totalBars - 5
        ? closeP + wave * 0.15
        : target + wave;

    const wickUp = Math.abs(Math.sin(i * 1.9 + seedBase)) * range * 0.15;
    const wickDown = Math.abs(Math.cos(i * 2.3 + seedBase)) * range * 0.15;
    const high = Math.max(open, rawClose) + wickUp;
    const low = Math.min(open, rawClose) - wickDown;

    candles.push({
      time: t,
      open,
      high,
      low,
      close: rawClose,
    });
    prevClose = rawClose;
  }

  return candles;
}

export default function InteractiveTradeReplay({
  trade,
  isDomestic,
  currencySymbol,
}: InteractiveTradeReplayProps) {
  const openDate = getLocalJsDate(trade.open_time) ?? getLocalJsDate(trade.close_time);
  const closeDate = getLocalJsDate(trade.close_time) ?? getLocalJsDate(trade.open_time);
  const durationMins =
    openDate && closeDate
      ? Math.max(1, (closeDate.getTime() - openDate.getTime()) / 60000)
      : 60;

  const defaultInterval =
    durationMins <= 45 ? 1 : durationMins <= 240 ? 5 : durationMins <= 1440 ? 15 : 60;

  const [intervalMins, setIntervalMins] = useState<number>(defaultInterval);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [feedSource, setFeedSource] = useState<"live" | "simulated">("live");
  const [loading, setLoading] = useState(true);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<0.5 | 1 | 2 | 5>(1);

  const priceDecimals = isDomestic ? 2 : 5;

  useEffect(() => {
    let active = true;
    const loadCandles = async () => {
      setLoading(true);
      setIsPlaying(false);
      try {
        const oMs = openDate ? openDate.getTime() : Date.now() - 3600 * 1000;
        const cMs = closeDate ? closeDate.getTime() : Date.now();
        const padSec = intervalMins * 60 * 10;
        const fromSec = Math.floor(oMs / 1000) - padSec;
        const toSec = Math.ceil(cMs / 1000) + padSec;

        const res = await fetch(
          `/api/candles?symbol=${encodeURIComponent(
            trade.symbol
          )}&interval=${intervalMins}&from=${fromSec}&to=${toSec}`
        );
        const data = await res.json();

        if (!active) return;

        if (data?.success && Array.isArray(data.candles) && data.candles.length >= 5) {
          setCandles(data.candles);
          setFeedSource("live");
          setCurrentIndex(data.candles.length - 1);
        } else {
          const sim = generateSimulatedCandles(trade);
          setCandles(sim);
          setFeedSource("simulated");
          setCurrentIndex(sim.length - 1);
        }
      } catch {
        if (!active) return;
        const sim = generateSimulatedCandles(trade);
        setCandles(sim);
        setFeedSource("simulated");
        setCurrentIndex(sim.length - 1);
      } finally {
        if (active) setLoading(false);
      }
    };

    loadCandles();
    return () => {
      active = false;
    };
  }, [trade.id, trade.symbol, intervalMins]);

  // Playback timer
  useEffect(() => {
    if (!isPlaying || candles.length === 0) return;
    if (currentIndex >= candles.length - 1) {
      setIsPlaying(false);
      return;
    }

    const delay =
      speed === 5 ? 100 : speed === 2 ? 260 : speed === 0.5 ? 900 : 500;
    const timer = setTimeout(() => {
      setCurrentIndex((prev) => Math.min(candles.length - 1, prev + 1));
    }, delay);

    return () => clearTimeout(timer);
  }, [isPlaying, currentIndex, candles.length, speed]);

  // Keyboard shortcuts: Space (play/pause), ArrowLeft / ArrowRight (step bar)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.code === "Space") {
        e.preventDefault();
        setIsPlaying((prev) => {
          if (!prev && currentIndex >= candles.length - 1) {
            setCurrentIndex(0);
            return true;
          }
          return !prev;
        });
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        setIsPlaying(false);
        setCurrentIndex((p) => Math.max(0, p - 1));
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        setIsPlaying(false);
        setCurrentIndex((p) => Math.min(Math.max(0, candles.length - 1), p + 1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [candles.length, currentIndex]);

  // Map entry, exit, and pyramided entries onto bar indices
  const markers = useMemo(() => {
    if (candles.length === 0) return { entryIdx: 0, exitIdx: 0, legs: [] as { idx: number; price: number; label: string }[] };

    const findNearestIdx = (iso?: string) => {
      const d = getLocalJsDate(iso);
      if (!d) return 0;
      const targetIstSec = Math.floor(d.getTime() / 1000) + IST_OFFSET_SECONDS;
      let bestIdx = 0;
      let bestDiff = Infinity;
      candles.forEach((c, idx) => {
        const diff = Math.abs(c.time - targetIstSec);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestIdx = idx;
        }
      });
      return bestIdx;
    };

    const entryIdx =
      feedSource === "simulated"
        ? Math.min(4, candles.length - 1)
        : findNearestIdx(trade.open_time || trade.close_time);
    const exitIdx =
      feedSource === "simulated"
        ? Math.max(entryIdx + 1, candles.length - 5)
        : Math.max(entryIdx, findNearestIdx(trade.close_time));

    const legs: { idx: number; price: number; label: string }[] = [];
    if (trade.combined_entries && trade.combined_entries.length > 1) {
      trade.combined_entries.forEach((leg, i) => {
        const idx =
          feedSource === "simulated"
            ? Math.min(
                exitIdx - 1,
                entryIdx + Math.round((i / trade.combined_entries!.length) * Math.max(1, exitIdx - entryIdx - 2))
              )
            : findNearestIdx(leg.open_time || leg.close_time);
        legs.push({ idx, price: leg.open_price, label: `#${i + 1}` });
      });
    }

    return { entryIdx, exitIdx, legs };
  }, [candles, trade, feedSource]);

  const visibleCandles = useMemo(
    () => candles.slice(0, Math.max(1, currentIndex + 1)),
    [candles, currentIndex]
  );

  const currentCandle = candles[currentIndex] || candles[candles.length - 1];

  // Calculate live simulated floating P&L at current bar
  const livePnlEstimate = useMemo(() => {
    if (!currentCandle) return 0;
    const openP = Number(trade.open_price || 0);
    const closeP = Number(trade.close_price || 0);
    const totalNet = isDomestic
      ? (trade as any).net_pnl ?? trade.profit_loss ?? 0
      : (trade.profit_loss || 0) - (trade.commission || 0);

    if (currentIndex < markers.entryIdx) return 0;
    if (currentIndex >= markers.exitIdx) return totalNet;

    const totalMove = closeP - openP;
    if (Math.abs(totalMove) < 1e-8) return totalNet;
    const curMove = currentCandle.close - openP;
    return (curMove / totalMove) * totalNet;
  }, [currentCandle, currentIndex, markers, trade, isDomestic]);

  // SVG Chart Geometry
  const chartGeom = useMemo(() => {
    const w = 720;
    const h = 250;
    const padX = 16;
    const padY = 20;

    if (visibleCandles.length === 0) {
      return { w, h, padX, padY, minP: 0, maxP: 1, yOf: () => h / 2, xOf: () => w / 2 };
    }

    const prices = visibleCandles.flatMap((c) => [c.high, c.low]);
    if (trade.open_price) prices.push(trade.open_price);
    if (currentIndex >= markers.exitIdx && trade.close_price) prices.push(trade.close_price);

    let minP = Math.min(...prices);
    let maxP = Math.max(...prices);
    const padRange = Math.max((maxP - minP) * 0.12, minP * 0.0005, 0.0001);
    minP -= padRange;
    maxP += padRange;
    const range = maxP - minP || 1;

    const totalSlots = Math.max(candles.length, 10);
    const xOf = (idx: number) =>
      padX + (idx / Math.max(1, totalSlots - 1)) * (w - padX * 2);
    const yOf = (price: number) =>
      h - padY - ((price - minP) / range) * (h - padY * 2);

    return { w, h, padX, padY, minP, maxP, xOf, yOf };
  }, [visibleCandles, candles.length, trade.open_price, trade.close_price, currentIndex, markers.exitIdx]);

  const formatBarTime = (istSec: number) => {
    const utcMs = (istSec - IST_OFFSET_SECONDS) * 1000;
    return formatTradeDate(utcMs);
  };

  const handleTogglePlay = () => {
    if (currentIndex >= candles.length - 1) {
      setCurrentIndex(0);
      setIsPlaying(true);
    } else {
      setIsPlaying((p) => !p);
    }
  };

  return (
    <div className="rounded-2xl bg-surface border border-default p-4 sm:p-5 space-y-4 shadow-sm">
      {/* Header + Timeframe Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-subtle pb-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-primary flex items-center gap-2">
              <i className="las la-play-circle text-blue-600 dark:text-blue-400 text-lg" />
              Interactive Trade Replay
            </h2>
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                feedSource === "live"
                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                  : "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20"
              }`}
            >
              {feedSource === "live" ? "Market OHLC Feed" : "Simulated Price Path"}
            </span>
          </div>
          <p className="text-xs text-muted mt-0.5">
            Step through each candle bar-by-bar from entry to exit
          </p>
        </div>

        <div className="grid grid-cols-4 sm:inline-flex bg-base p-1 rounded-xl border border-default w-full sm:w-auto">
          {[1, 5, 15, 60].map((tf) => (
            <button
              key={tf}
              type="button"
              onClick={() => setIntervalMins(tf)}
              className={`px-2.5 py-1 rounded-lg text-xs font-mono font-semibold transition-all cursor-pointer text-center ${
                intervalMins === tf
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-secondary hover:text-primary"
              }`}
            >
              {tf === 60 ? "1h" : `${tf}m`}
            </button>
          ))}
        </div>
      </div>

      {/* Live Telemetry Bar */}
      {currentCandle && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-base border border-subtle rounded-xl p-3 text-xs font-mono">
          <div className="min-w-0">
            <span className="text-[10px] text-muted uppercase block">Bar Time</span>
            <span className="text-primary font-semibold truncate block">
              {formatBarTime(currentCandle.time)}
            </span>
          </div>
          <div className="min-w-0">
            <span className="text-[10px] text-muted uppercase block">Price (C)</span>
            <span className="text-primary font-bold">
              {currentCandle.close.toFixed(priceDecimals)}
            </span>
          </div>
          <div className="min-w-0">
            <span className="text-[10px] text-muted uppercase block">High / Low</span>
            <span className="text-secondary truncate block">
              {currentCandle.high.toFixed(priceDecimals)} / {currentCandle.low.toFixed(priceDecimals)}
            </span>
          </div>
          <div className="min-w-0 sm:text-right">
            <span className="text-[10px] text-muted uppercase block">
              {currentIndex >= markers.exitIdx ? "Final P&L" : "Floating P&L"}
            </span>
            <span
              className={`font-extrabold tabular-nums ${
                livePnlEstimate >= 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-rose-600 dark:text-rose-400"
              }`}
            >
              <PrivacyGuardWrapper hideAmounts={Boolean(trade.hide_monetary_amounts)} maskedPlaceholder="Hidden (Privacy)">
                {livePnlEstimate >= 0 ? "+" : "-"}
                {currencySymbol}
                {Math.abs(livePnlEstimate).toLocaleString("en-IN", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </PrivacyGuardWrapper>
            </span>
          </div>
        </div>
      )}

      {/* Candlestick SVG Canvas */}
      <div className="rounded-xl bg-base border border-subtle p-2 sm:p-3 overflow-hidden relative">
        {loading ? (
          <div className="h-[230px] flex items-center justify-center text-xs text-secondary">
            Loading candlestick replay...
          </div>
        ) : (
          <svg
            viewBox={`0 0 ${chartGeom.w} ${chartGeom.h}`}
            className="w-full h-[210px] sm:h-[260px] select-none"
          >
            {/* Stop-Loss Dashed Line */}
            {trade.stop_loss_price && trade.stop_loss_price > 0 && (
              <line
                x1={chartGeom.padX}
                y1={chartGeom.yOf(trade.stop_loss_price)}
                x2={chartGeom.w - chartGeom.padX}
                y2={chartGeom.yOf(trade.stop_loss_price)}
                stroke="#f43f5e"
                strokeWidth={1}
                strokeDasharray="3 3"
                opacity={0.75}
              />
            )}

            {/* Breakeven (C2C) Shift Line */}
            {trade.breakeven_c2c?.moved && (
              <line
                x1={chartGeom.padX}
                y1={chartGeom.yOf(trade.breakeven_c2c.moved_price || trade.open_price)}
                x2={chartGeom.w - chartGeom.padX}
                y2={chartGeom.yOf(trade.breakeven_c2c.moved_price || trade.open_price)}
                stroke="#f59e0b"
                strokeWidth={1.25}
                strokeDasharray="5 3"
                opacity={0.85}
              />
            )}

            {/* Entry Price Dashed Line */}
            {trade.open_price > 0 && (
              <line
                x1={chartGeom.padX}
                y1={chartGeom.yOf(trade.open_price)}
                x2={chartGeom.w - chartGeom.padX}
                y2={chartGeom.yOf(trade.open_price)}
                stroke="#3b82f6"
                strokeWidth={1}
                strokeDasharray="4 4"
                opacity={0.7}
              />
            )}

            {/* Exit Price Dashed Line (shown once exit bar reached) */}
            {currentIndex >= markers.exitIdx && trade.close_price > 0 && (
              <line
                x1={chartGeom.padX}
                y1={chartGeom.yOf(trade.close_price)}
                x2={chartGeom.w - chartGeom.padX}
                y2={chartGeom.yOf(trade.close_price)}
                stroke={livePnlEstimate >= 0 ? "#10b981" : "#f43f5e"}
                strokeWidth={1}
                strokeDasharray="4 4"
                opacity={0.7}
              />
            )}

            {/* Candlesticks */}
            {visibleCandles.map((c, idx) => {
              const x = chartGeom.xOf(idx);
              const yOpen = chartGeom.yOf(c.open);
              const yClose = chartGeom.yOf(c.close);
              const yHigh = chartGeom.yOf(c.high);
              const yLow = chartGeom.yOf(c.low);
              const isBull = c.close >= c.open;
              const color = isBull ? "#10b981" : "#f43f5e";
              const barW = Math.max(
                3,
                Math.min(12, ((chartGeom.w - chartGeom.padX * 2) / Math.max(candles.length, 10)) * 0.6)
              );
              const bodyTop = Math.min(yOpen, yClose);
              const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));

              return (
                <g key={idx}>
                  <line x1={x} y1={yHigh} x2={x} y2={yLow} stroke={color} strokeWidth={1.25} />
                  <rect
                    x={x - barW / 2}
                    y={bodyTop}
                    width={barW}
                    height={bodyH}
                    rx={1}
                    fill={color}
                  />
                </g>
              );
            })}

            {/* Entry / Pyramided Entry Markers */}
            {markers.legs.length > 0 ? (
              markers.legs.map((leg, i) =>
                currentIndex >= leg.idx ? (
                  <g key={i}>
                    <circle
                      cx={chartGeom.xOf(leg.idx)}
                      cy={chartGeom.yOf(leg.price)}
                      r={6}
                      fill="#2563eb"
                      stroke="#ffffff"
                      strokeWidth={1.5}
                    />
                    <text
                      x={chartGeom.xOf(leg.idx)}
                      y={chartGeom.yOf(leg.price) - 10}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="bold"
                      fill="#3b82f6"
                    >
                      {leg.label}
                    </text>
                  </g>
                ) : null
              )
            ) : currentIndex >= markers.entryIdx ? (
              <g>
                <circle
                  cx={chartGeom.xOf(markers.entryIdx)}
                  cy={chartGeom.yOf(trade.open_price)}
                  r={6}
                  fill="#2563eb"
                  stroke="#ffffff"
                  strokeWidth={1.5}
                />
                <text
                  x={chartGeom.xOf(markers.entryIdx)}
                  y={chartGeom.yOf(trade.open_price) - 10}
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight="bold"
                  fill="#3b82f6"
                >
                  ENTRY
                </text>
              </g>
            ) : null}

            {/* Exit Marker */}
            {currentIndex >= markers.exitIdx && (
              <g>
                <circle
                  cx={chartGeom.xOf(markers.exitIdx)}
                  cy={chartGeom.yOf(trade.close_price)}
                  r={6}
                  fill={livePnlEstimate >= 0 ? "#10b981" : "#f43f5e"}
                  stroke="#ffffff"
                  strokeWidth={1.5}
                />
                <text
                  x={chartGeom.xOf(markers.exitIdx)}
                  y={chartGeom.yOf(trade.close_price) - 10}
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight="bold"
                  fill={livePnlEstimate >= 0 ? "#10b981" : "#f43f5e"}
                >
                  EXIT
                </text>
              </g>
            )}
          </svg>
        )}
      </div>

      {/* Playback Controls & Scrubber */}
      <div className="space-y-3">
        <div className="flex items-center gap-3">
          <span className="text-[11px] font-mono text-muted w-12">
            {candles.length > 0 ? `${currentIndex + 1}/${candles.length}` : "0/0"}
          </span>
          <input
            type="range"
            min={0}
            max={Math.max(0, candles.length - 1)}
            value={currentIndex}
            onChange={(e) => {
              setIsPlaying(false);
              setCurrentIndex(Number(e.target.value));
            }}
            className="flex-1 accent-blue-600 cursor-pointer"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setIsPlaying(false);
                setCurrentIndex(0);
              }}
              className="px-2.5 h-9 rounded-xl bg-base border border-default text-xs font-semibold text-secondary hover:text-primary cursor-pointer"
              title="Reset to start"
            >
              <i className="las la-fast-backward" />
            </button>
            <button
              type="button"
              onClick={() => {
                setIsPlaying(false);
                setCurrentIndex((p) => Math.max(0, p - 1));
              }}
              className="px-2.5 h-9 rounded-xl bg-base border border-default text-xs font-semibold text-secondary hover:text-primary cursor-pointer"
              title="Previous bar"
            >
              <i className="las la-step-backward" />
            </button>
            <button
              type="button"
              onClick={handleTogglePlay}
              className="px-4 h-9 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <i className={`las ${isPlaying ? "la-pause" : "la-play"} text-sm`} />
              <span>{isPlaying ? "Pause" : currentIndex >= candles.length - 1 ? "Replay" : "Play"}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsPlaying(false);
                setCurrentIndex((p) => Math.min(candles.length - 1, p + 1));
              }}
              className="px-2.5 h-9 rounded-xl bg-base border border-default text-xs font-semibold text-secondary hover:text-primary cursor-pointer"
              title="Next bar"
            >
              <i className="las la-step-forward" />
            </button>
          </div>

          <div className="inline-flex bg-base p-1 rounded-xl border border-default">
            {([0.5, 1, 2, 5] as const).map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => setSpeed(sp)}
                className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold cursor-pointer transition-colors ${
                  speed === sp
                    ? "bg-blue-600 text-white"
                    : "text-secondary hover:text-primary"
                }`}
              >
                {sp}x
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
