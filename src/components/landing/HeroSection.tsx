"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";

const REPLAY_CANDLES = [
  { o: 2642.1, h: 2643.8, l: 2640.5, c: 2641.2 },
  { o: 2641.2, h: 2642.0, l: 2638.4, c: 2639.0 }, // Sweep below PDL
  { o: 2639.0, h: 2644.6, l: 2638.7, c: 2644.1 }, // #1 Initial Entry
  { o: 2644.1, h: 2646.2, l: 2643.2, c: 2645.8 },
  { o: 2645.8, h: 2646.4, l: 2643.9, c: 2644.5 }, // #2 1m Pullback Add-On (0.618 Fib)
  { o: 2644.5, h: 2649.8, l: 2644.2, c: 2649.1 }, // C2C Breakeven Shift
  { o: 2649.1, h: 2653.4, l: 2648.6, c: 2652.8 },
  { o: 2652.8, h: 2656.5, l: 2651.9, c: 2655.9 }, // Exit @ +2.4R
];

export default function HeroSection() {
  const [heroTab, setHeroTab] = useState<"replay" | "workspace" | "verified">("replay");
  const [replayStep, setReplayStep] = useState<number>(REPLAY_CANDLES.length - 1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState<1 | 2>(1);

  const [previewMode, setPreviewMode] = useState<"global" | "domestic">("global");
  const [unitMode, setUnitMode] = useState<"CURRENCY" | "PERCENT" | "R">("CURRENCY");
  const [privacyMasked, setPrivacyMasked] = useState(true);

  useEffect(() => {
    if (!isPlaying || heroTab !== "replay") return;
    if (replayStep >= REPLAY_CANDLES.length - 1) {
      setIsPlaying(false);
      return;
    }
    const timer = setTimeout(() => {
      setReplayStep((s) => Math.min(REPLAY_CANDLES.length - 1, s + 1));
    }, replaySpeed === 2 ? 320 : 600);
    return () => clearTimeout(timer);
  }, [isPlaying, replayStep, replaySpeed, heroTab]);

  const handleTogglePlay = () => {
    if (replayStep >= REPLAY_CANDLES.length - 1) {
      setReplayStep(0);
      setIsPlaying(true);
    } else {
      setIsPlaying((p) => !p);
    }
  };

  const minP = 2637;
  const maxP = 2658;
  const yOf = (p: number) => 136 - ((p - minP) / (maxP - minP)) * 116;

  return (
    <section className="pt-10 pb-14 sm:pt-16 sm:pb-24 bg-base transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          {/* Left Copy */}
          <div className="lg:col-span-5 space-y-6 text-center lg:text-left">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-surface border border-default text-xs font-semibold text-secondary">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span>Global (USD/USDT) &amp; Domestic (INR/NSE)</span>
            </div>

            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-primary leading-[1.1]">
              Institutional{" "}
              <span className="text-blue-600 dark:text-blue-400">
                Execution Telemetry
              </span>{" "}
              for Serious Traders
            </h1>

            <p className="text-sm sm:text-base text-secondary leading-relaxed max-w-xl mx-auto lg:mx-0">
              Built for <strong className="text-primary">Global Markets</strong> (`XAUUSD`, `BTCUSD`, `USOIL`, Prop Firms in USD) and{" "}
              <strong className="text-primary">Indian Domestic Markets</strong> (`NIFTY`, `BANKNIFTY`, Equities, MCX &amp; IPOs in INR). Replay pyramided entries, track C2C breakevens, and verify your edge.
            </p>

            <div className="flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-3">
              <Link href="/register" className="w-full sm:w-auto">
                <Button variant="primary" className="w-full sm:w-auto px-6 py-3 font-bold">
                  Start Free — No Card Required
                </Button>
              </Link>
              <a
                href="#live-preview"
                onClick={() => setHeroTab("replay")}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-surface border border-default text-sm font-semibold text-primary hover:bg-elevated transition-colors text-center"
              >
                Explore Live Trade Replay →
              </a>
            </div>

            <div className="flex flex-wrap items-center justify-center lg:justify-start gap-4 pt-1 text-xs font-mono tabular-nums text-muted">
              <span>• Multi-Tranche Pyramiding</span>
              <span>• C2C Breakeven Tracking</span>
              <span>• Zero-Balance Proof</span>
            </div>
          </div>

          {/* Right Interactive Hero Showcase */}
          <div id="live-preview" className="lg:col-span-7">
            <div className="rounded-2xl bg-surface border border-default shadow-xl overflow-hidden">
              {/* Showcase Top Tabs */}
              <div className="p-2.5 sm:p-3 border-b border-subtle bg-base/60 flex flex-wrap items-center justify-between gap-2">
                <div className="grid grid-cols-3 sm:inline-flex bg-surface p-1 rounded-xl border border-default w-full sm:w-auto gap-1">
                  <button
                    type="button"
                    onClick={() => setHeroTab("replay")}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition-colors cursor-pointer ${
                      heroTab === "replay"
                        ? "bg-blue-600 text-white"
                        : "text-secondary hover:text-primary"
                    }`}
                  >
                    1. Trade Replay
                  </button>
                  <button
                    type="button"
                    onClick={() => setHeroTab("workspace")}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition-colors cursor-pointer ${
                      heroTab === "workspace"
                        ? "bg-blue-600 text-white"
                        : "text-secondary hover:text-primary"
                    }`}
                  >
                    2. Workspaces
                  </button>
                  <button
                    type="button"
                    onClick={() => setHeroTab("verified")}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition-colors cursor-pointer ${
                      heroTab === "verified"
                        ? "bg-blue-600 text-white"
                        : "text-secondary hover:text-primary"
                    }`}
                  >
                    3. Verified %
                  </button>
                </div>

                <span className="text-[10px] font-mono uppercase tracking-wider text-muted hidden sm:inline">
                  Interactive Preview
                </span>
              </div>

              {/* TAB 1: INTERACTIVE TRADE REPLAY */}
              {heroTab === "replay" && (
                <div className="p-4 sm:p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-extrabold text-primary">XAUUSD</span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                        LONG · 2 Tranches
                      </span>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20">
                        PDL Sweep
                      </span>
                      <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border border-cyan-500/20">
                        0.618 Fib
                      </span>
                    </div>
                    <span className="text-sm font-mono tabular-nums font-extrabold text-emerald-600 dark:text-emerald-400">
                      {replayStep >= 7 ? "+2.40R (+$240.00)" : replayStep >= 5 ? "C2C Breakeven" : "Running..."}
                    </span>
                  </div>

                  {/* SVG Mini Candlestick Replay */}
                  <div className="rounded-xl bg-base border border-subtle p-3">
                    <svg viewBox="0 0 360 150" className="w-full h-40 sm:h-44 overflow-visible">
                      {/* Stop Loss Line */}
                      <line
                        x1={12}
                        y1={yOf(2638.0)}
                        x2={348}
                        y2={yOf(2638.0)}
                        stroke="#f43f5e"
                        strokeWidth={1}
                        strokeDasharray="3 3"
                        opacity={0.7}
                      />
                      {/* C2C Breakeven Line */}
                      {replayStep >= 5 && (
                        <line
                          x1={12}
                          y1={yOf(2644.1)}
                          x2={348}
                          y2={yOf(2644.1)}
                          stroke="#f59e0b"
                          strokeWidth={1.2}
                          strokeDasharray="5 3"
                        />
                      )}

                      {REPLAY_CANDLES.slice(0, replayStep + 1).map((c, idx) => {
                        const x = 32 + idx * 42;
                        const isBull = c.c >= c.o;
                        const col = isBull ? "#10b981" : "#f43f5e";
                        const top = Math.min(yOf(c.o), yOf(c.c));
                        const h = Math.max(2, Math.abs(yOf(c.c) - yOf(c.o)));
                        return (
                          <g key={idx}>
                            <line x1={x} y1={yOf(c.h)} x2={x} y2={yOf(c.l)} stroke={col} strokeWidth={1.5} />
                            <rect x={x - 6} y={top} width={12} height={h} rx={1.5} fill={col} />
                            {idx === 2 && (
                              <g>
                                <circle cx={x} cy={yOf(2644.1)} r={4.5} fill="#2563eb" stroke="#fff" strokeWidth={1.2} />
                                <text x={x} y={yOf(2644.1) + 14} textAnchor="middle" fontSize="9" fontWeight="bold" fill="#3b82f6">
                                  #1 Entry
                                </text>
                              </g>
                            )}
                            {idx === 4 && (
                              <g>
                                <circle cx={x} cy={yOf(2644.5)} r={4.5} fill="#6366f1" stroke="#fff" strokeWidth={1.2} />
                                <text x={x} y={yOf(2644.5) + 14} textAnchor="middle" fontSize="9" fontWeight="bold" fill="#6366f1">
                                  #2 Pullback
                                </text>
                              </g>
                            )}
                            {idx === 5 && (
                              <text x={x} y={yOf(2649.1) - 8} textAnchor="middle" fontSize="8.5" fontWeight="bold" fill="#f59e0b">
                                C2C BE
                              </text>
                            )}
                            {idx === 7 && (
                              <g>
                                <circle cx={x} cy={yOf(2655.9)} r={4.5} fill="#10b981" stroke="#fff" strokeWidth={1.2} />
                                <text x={x} y={yOf(2655.9) - 8} textAnchor="middle" fontSize="9" fontWeight="bold" fill="#10b981">
                                  EXIT
                                </text>
                              </g>
                            )}
                          </g>
                        );
                      })}
                    </svg>
                  </div>

                  {/* Playback Controls */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleTogglePlay}
                        className="px-3.5 h-8 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <i className={`las ${isPlaying ? "la-pause" : "la-play"}`} />
                        {isPlaying ? "Pause" : replayStep >= 7 ? "Replay" : "Play"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsPlaying(false);
                          setReplayStep((s) => Math.max(0, s - 1));
                        }}
                        className="px-2.5 h-8 rounded-lg bg-base border border-default text-xs font-bold text-secondary hover:text-primary cursor-pointer"
                      >
                        ←
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsPlaying(false);
                          setReplayStep((s) => Math.min(REPLAY_CANDLES.length - 1, s + 1));
                        }}
                        className="px-2.5 h-8 rounded-lg bg-base border border-default text-xs font-bold text-secondary hover:text-primary cursor-pointer"
                      >
                        →
                      </button>
                    </div>
                    <div className="inline-flex bg-base p-0.5 rounded-lg border border-default text-[11px] font-mono font-bold">
                      {([1, 2] as const).map((sp) => (
                        <button
                          key={sp}
                          type="button"
                          onClick={() => setReplaySpeed(sp)}
                          className={`px-2 py-0.5 rounded cursor-pointer ${
                            replaySpeed === sp ? "bg-blue-600 text-white" : "text-secondary"
                          }`}
                        >
                          {sp}x
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: DUAL WORKSPACE COMMAND CENTER */}
              {heroTab === "workspace" && (
                <div className="p-4 sm:p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex bg-base p-0.5 rounded-xl border border-default text-xs font-semibold">
                      <button
                        type="button"
                        onClick={() => setPreviewMode("global")}
                        className={`px-3 py-1 rounded-lg cursor-pointer ${
                          previewMode === "global"
                            ? "bg-blue-600 text-white"
                            : "text-secondary"
                        }`}
                      >
                        Global (USD)
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewMode("domestic")}
                        className={`px-3 py-1 rounded-lg cursor-pointer ${
                          previewMode === "domestic"
                            ? "bg-emerald-600 text-white"
                            : "text-secondary"
                        }`}
                      >
                        Domestic (INR)
                      </button>
                    </div>

                    <div className="inline-flex bg-base p-0.5 rounded-lg border border-default text-[11px] font-mono font-bold">
                      {(["CURRENCY", "PERCENT", "R"] as const).map((u) => (
                        <button
                          key={u}
                          type="button"
                          onClick={() => setUnitMode(u)}
                          className={`px-2 py-0.5 rounded cursor-pointer ${
                            unitMode === u ? "bg-blue-600 text-white" : "text-secondary"
                          }`}
                        >
                          {u === "CURRENCY" ? (previewMode === "global" ? "$" : "₹") : u === "PERCENT" ? "%" : "R"}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5 font-mono tabular-nums">
                    <div className="rounded-xl bg-base border border-subtle p-3">
                      <span className="text-[10px] font-sans font-bold uppercase text-muted block">
                        Net P&amp;L
                      </span>
                      <span className="text-base sm:text-lg font-extrabold text-emerald-600 dark:text-emerald-400">
                        {unitMode === "PERCENT"
                          ? "+8.57%"
                          : unitMode === "R"
                          ? "+8.57R"
                          : previewMode === "global"
                          ? "+$482.50"
                          : "+₹42,850"}
                      </span>
                    </div>
                    <div className="rounded-xl bg-base border border-subtle p-3">
                      <span className="text-[10px] font-sans font-bold uppercase text-muted block">
                        Win Rate
                      </span>
                      <span className="text-base sm:text-lg font-extrabold text-primary">
                        {previewMode === "global" ? "64.2%" : "61.5%"}
                      </span>
                    </div>
                    <div className="rounded-xl bg-base border border-subtle p-3">
                      <span className="text-[10px] font-sans font-bold uppercase text-muted block">
                        Profit Factor
                      </span>
                      <span className="text-base sm:text-lg font-extrabold text-blue-600 dark:text-blue-400">
                        {previewMode === "global" ? "1.94" : "1.82"}
                      </span>
                    </div>
                  </div>

                  {/* Daily Risk Guardrail Buffer */}
                  <div className="rounded-xl bg-base border border-subtle p-3 space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                      <span className="font-sans font-semibold text-secondary">
                        Live Drawdown Guardrail
                      </span>
                      <span className="font-bold text-emerald-600 dark:text-emerald-400">
                        -1.20% / -5.0% (1.0× Full Risk)
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-surface overflow-hidden">
                      <div className="h-full bg-emerald-500 rounded-full w-1/4" />
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: VERIFIED TRACK RECORD (/trader/[id]) */}
              {heroTab === "verified" && (
                <div className="p-4 sm:p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="w-9 h-9 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center font-bold text-blue-600 dark:text-blue-400">
                        V
                      </div>
                      <div>
                        <p className="text-sm font-bold text-primary flex items-center gap-1.5">
                          Verified Trader <i className="las la-check-circle text-blue-500" />
                        </p>
                        <p className="text-[11px] text-muted font-mono">/trader/verified-edge</p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setPrivacyMasked((p) => !p)}
                      className={`px-3 py-1 rounded-full text-xs font-bold border cursor-pointer transition-colors ${
                        privacyMasked
                          ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                          : "bg-base text-secondary border-default"
                      }`}
                    >
                      {privacyMasked ? "Privacy Mask: ON (₹/$ Hidden)" : "Privacy Mask: OFF"}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono tabular-nums">
                    <div className="rounded-xl bg-base border border-subtle p-3">
                      <span className="text-[10px] font-sans font-bold uppercase text-muted block">
                        Net Return
                      </span>
                      <span className="text-base font-extrabold text-emerald-600 dark:text-emerald-400">
                        +18.40%
                      </span>
                    </div>
                    <div className="rounded-xl bg-base border border-subtle p-3">
                      <span className="text-[10px] font-sans font-bold uppercase text-muted block">
                        Account Size
                      </span>
                      <span className="text-base font-extrabold text-primary">
                        {privacyMasked ? "••••••" : "$50,000"}
                      </span>
                    </div>
                    <div className="rounded-xl bg-base border border-subtle p-3">
                      <span className="text-[10px] font-sans font-bold uppercase text-muted block">
                        Win Rate
                      </span>
                      <span className="text-base font-extrabold text-blue-600 dark:text-blue-400">
                        64.2%
                      </span>
                    </div>
                    <div className="rounded-xl bg-base border border-subtle p-3">
                      <span className="text-[10px] font-sans font-bold uppercase text-muted block">
                        Max Drawdown
                      </span>
                      <span className="text-base font-extrabold text-rose-600 dark:text-rose-400">
                        -3.10%
                      </span>
                    </div>
                  </div>

                  <p className="text-xs text-secondary">
                    Share a single verified link proving your Win Rate, Profit Factor, and `%` Equity Curve—without ever exposing sensitive `₹`/`$` account balances.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
