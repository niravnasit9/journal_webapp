"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";

export default function HeroSection() {
  const [previewMode, setPreviewMode] = useState<"global" | "domestic">("global");
  const [hoveredPoint, setHoveredPoint] = useState<number | null>(null);

  const globalPoints = [
    { x: 0, y: 68, trade: "Start", val: "$10,000.00" },
    { x: 28, y: 60, trade: "Trade #1", val: "$10,064.20" },
    { x: 56, y: 64, trade: "Trade #2", val: "$10,031.80" },
    { x: 84, y: 48, trade: "Trade #3", val: "$10,148.50" },
    { x: 112, y: 40, trade: "Trade #4", val: "$10,210.00" },
    { x: 140, y: 44, trade: "Trade #5", val: "$10,178.40" },
    { x: 168, y: 30, trade: "Trade #6", val: "$10,295.10" },
    { x: 196, y: 34, trade: "Trade #7", val: "$10,262.00" },
    { x: 224, y: 22, trade: "Trade #8", val: "$10,368.80" },
    { x: 252, y: 25, trade: "Trade #9", val: "$10,342.10" },
    { x: 280, y: 14, trade: "Trade #10", val: "$10,435.00" },
    { x: 320, y: 8, trade: "Trade #11", val: "$10,482.50" },
  ];

  const domesticPoints = [
    { x: 0, y: 70, trade: "Start", val: "₹5,00,000.00" },
    { x: 28, y: 62, trade: "Trade #1", val: "₹5,06,400.00" },
    { x: 56, y: 56, trade: "Trade #2", val: "₹5,11,200.00" },
    { x: 84, y: 60, trade: "Trade #3", val: "₹5,08,100.00" },
    { x: 112, y: 46, trade: "Trade #4", val: "₹5,18,500.00" },
    { x: 140, y: 38, trade: "Trade #5", val: "₹5,24,900.00" },
    { x: 168, y: 42, trade: "Trade #6", val: "₹5,21,300.00" },
    { x: 196, y: 28, trade: "Trade #7", val: "₹5,31,600.00" },
    { x: 224, y: 24, trade: "Trade #8", val: "₹5,34,800.00" },
    { x: 252, y: 18, trade: "Trade #9", val: "₹5,39,200.00" },
    { x: 280, y: 20, trade: "Trade #10", val: "₹5,37,400.00" },
    { x: 320, y: 10, trade: "Trade #11", val: "₹5,42,850.00" },
  ];

  const points = previewMode === "global" ? globalPoints : domesticPoints;
  const activePoint = hoveredPoint !== null ? points[hoveredPoint] : points[points.length - 1];

  const globalData = {
    badge: "Global Workspace (USD)",
    balance: "$10,482.50",
    pnl: "+$482.50",
    winRate: "64.2%",
    profitFactor: "1.94",
    avgHold: "42m",
    pairs: [
      { sym: "XAUUSD", trades: 38, wr: "65.8%", pnl: "+$312.40", pos: true },
      { sym: "BTCUSD", trades: 24, wr: "62.5%", pnl: "+$184.20", pos: true },
      { sym: "XAGUSD", trades: 6, wr: "50.0%", pnl: "-$14.10", pos: false },
    ],
  };

  const domesticData = {
    badge: "Domestic Workspace (INR)",
    balance: "₹5,42,850.00",
    pnl: "+₹42,850.00",
    winRate: "61.5%",
    profitFactor: "1.82",
    avgHold: "28m",
    pairs: [
      { sym: "NIFTY 24500 CE", trades: 26, wr: "65.4%", pnl: "+₹28,400.00", pos: true },
      { sym: "BANKNIFTY FUT", trades: 14, wr: "57.1%", pnl: "+₹16,250.00", pos: true },
      { sym: "RELIANCE EQ", trades: 8, wr: "50.0%", pnl: "-₹1,800.00", pos: false },
    ],
  };

  const active = previewMode === "global" ? globalData : domesticData;

  return (
    <section className="pt-12 pb-16 sm:pt-16 sm:pb-24 bg-base transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          {/* Left Copy */}
          <div className="lg:col-span-6 space-y-6 text-center lg:text-left">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-surface border border-default text-xs font-semibold text-secondary">
              <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
              <span>Built for Global &amp; Indian Markets</span>
            </div>

            <h1 className="text-3xl sm:text-5xl lg:text-[3.25rem] font-extrabold tracking-tight text-primary leading-[1.12]">
              A Clearer Way to{" "}
              <span className="text-blue-600 dark:text-blue-400">Journal &amp; Analyze</span>{" "}
              Every Trade
            </h1>

            <p className="text-base sm:text-lg text-secondary leading-relaxed max-w-xl mx-auto lg:mx-0">
              Track your MT5, Forex, Gold, and Crypto accounts alongside Indian Equities, F&amp;O, and IPOs. Spot your strongest symbols, best IST sessions, and holding-time habits in seconds.
            </p>

            <div className="flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-3 pt-1">
              <Link href="/register" className="w-full sm:w-auto">
                <Button size="lg" className="w-full sm:w-auto rounded-xl px-7 py-3.5 text-sm font-bold bg-blue-600 hover:bg-blue-700 text-white">
                  Create Free Account
                </Button>
              </Link>
              <Link href="/pricing" className="w-full sm:w-auto">
                <Button
                  variant="outline"
                  size="lg"
                  className="w-full sm:w-auto rounded-xl px-7 py-3.5 text-sm font-bold bg-surface text-primary border-default hover:bg-elevated"
                >
                  View Plans
                </Button>
              </Link>
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-center lg:justify-start gap-x-6 gap-y-2 text-xs text-secondary">
              <span className="flex items-center gap-1.5">
                <i className="las la-check-circle text-emerald-500 text-base"></i>
                Free starter tier
              </span>
              <span className="flex items-center gap-1.5">
                <i className="las la-check-circle text-emerald-500 text-base"></i>
                CSV, Paste &amp; MT5 import
              </span>
              <span className="flex items-center gap-1.5">
                <i className="las la-check-circle text-emerald-500 text-base"></i>
                Light &amp; Dark themes
              </span>
            </div>
          </div>

          {/* Right Interactive Workspace Preview */}
          <div className="lg:col-span-6">
            <div className="bg-surface border border-default rounded-2xl shadow-sm overflow-hidden">
              {/* Preview Top Bar */}
              <div className="px-4 py-3 border-b border-default bg-elevated/60 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono font-bold text-primary">{active.badge}</span>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-surface border border-default text-muted">
                    Sample Preview
                  </span>
                </div>
                <div className="flex items-center bg-base border border-default rounded-lg p-0.5">
                  <button
                    type="button"
                    onClick={() => setPreviewMode("global")}
                    className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                      previewMode === "global"
                        ? "bg-blue-600 text-white"
                        : "text-secondary hover:text-primary"
                    }`}
                  >
                    Global (USD)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewMode("domestic")}
                    className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                      previewMode === "domestic"
                        ? "bg-blue-600 text-white"
                        : "text-secondary hover:text-primary"
                    }`}
                  >
                    Domestic (INR)
                  </button>
                </div>
              </div>

              {/* Preview Body */}
              <div className="p-4 sm:p-5 space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="bg-base border border-default rounded-xl p-3">
                    <span className="block text-[10px] font-bold text-muted uppercase">Equity</span>
                    <span className="text-sm sm:text-base font-bold font-mono text-primary mt-0.5 block">
                      {active.balance}
                    </span>
                  </div>
                  <div className="bg-base border border-default rounded-xl p-3">
                    <span className="block text-[10px] font-bold text-muted uppercase">Net P&amp;L</span>
                    <span className="text-sm sm:text-base font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-0.5 block">
                      {active.pnl}
                    </span>
                  </div>
                  <div className="bg-base border border-default rounded-xl p-3">
                    <span className="block text-[10px] font-bold text-muted uppercase">Win Rate</span>
                    <span className="text-sm sm:text-base font-bold font-mono text-primary mt-0.5 block">
                      {active.winRate}
                    </span>
                  </div>
                  <div className="bg-base border border-default rounded-xl p-3">
                    <span className="block text-[10px] font-bold text-muted uppercase">Profit Factor</span>
                    <span className="text-sm sm:text-base font-bold font-mono text-blue-600 dark:text-blue-400 mt-0.5 block">
                      {active.profitFactor}
                    </span>
                  </div>
                </div>

                {/* Mini Equity Curve Visual */}
                <div className="bg-base border border-default rounded-xl p-3.5">
                  <div className="flex items-center justify-between text-xs mb-2">
                    <span className="font-semibold text-primary">Tradewise Equity Progression</span>
                    <span className="font-mono text-secondary">
                      {activePoint.trade}: <strong className="text-primary">{activePoint.val}</strong>
                    </span>
                  </div>
                  <svg
                    viewBox="0 0 320 84"
                    className="w-full h-24 overflow-visible"
                    role="img"
                    aria-label="Tradewise equity progression chart"
                    onMouseLeave={() => setHoveredPoint(null)}
                  >
                    <defs>
                      <linearGradient id="heroEquityFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="currentColor" stopOpacity="0.2" />
                        <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    <line x1="0" y1="22" x2="320" y2="22" stroke="currentColor" strokeOpacity="0.08" strokeDasharray="3 3" />
                    <line x1="0" y1="52" x2="320" y2="52" stroke="currentColor" strokeOpacity="0.08" strokeDasharray="3 3" />
                    <path
                      d={`M ${points.map((p) => `${p.x} ${p.y}`).join(" L ")} L 320 84 L 0 84 Z`}
                      fill="url(#heroEquityFill)"
                      className="text-blue-600 dark:text-blue-400"
                    />
                    <path
                      d={`M ${points.map((p) => `${p.x} ${p.y}`).join(" L ")}`}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="text-blue-600 dark:text-blue-400"
                    />
                    {points.map((pt, idx) => {
                      const isActive = hoveredPoint === idx || (hoveredPoint === null && idx === points.length - 1);
                      return (
                        <g key={pt.trade}>
                          <circle
                            cx={pt.x}
                            cy={pt.y}
                            r="10"
                            fill="transparent"
                            className="cursor-pointer"
                            onMouseEnter={() => setHoveredPoint(idx)}
                          />
                          <circle
                            cx={pt.x}
                            cy={pt.y}
                            r={isActive ? "4.5" : "2.5"}
                            className={
                              isActive
                                ? "fill-emerald-500 transition-all"
                                : "fill-blue-600 dark:fill-blue-400 opacity-60 transition-all"
                            }
                          />
                        </g>
                      );
                    })}
                  </svg>
                </div>

                {/* Symbol Breakdown Preview */}
                <div className="bg-base border border-default rounded-xl overflow-hidden">
                  <div className="px-3.5 py-2 border-b border-subtle text-[11px] font-bold text-muted uppercase flex justify-between">
                    <span>Symbol</span>
                    <span>Win Rate / Net P&amp;L</span>
                  </div>
                  <div className="divide-y divide-subtle">
                    {active.pairs.map((p) => (
                      <div key={p.sym} className="px-3.5 py-2.5 flex items-center justify-between text-xs font-mono">
                        <div>
                          <span className="font-bold text-primary">{p.sym}</span>
                          <span className="text-muted ml-2">({p.trades})</span>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="text-secondary">{p.wr}</span>
                          <span
                            className={`font-bold ${
                              p.pos
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400"
                            }`}
                          >
                            {p.pnl}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
