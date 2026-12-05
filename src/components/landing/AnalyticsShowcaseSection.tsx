"use client";

import React, { useState } from "react";

type ShowcaseTab = "calendar" | "sessions" | "review" | "mentor" | "prop";

const tabs: { id: ShowcaseTab; label: string; icon: string }[] = [
  { id: "calendar", label: "P&L Calendar", icon: "las la-calendar-check" },
  { id: "sessions", label: "Session & Duration", icon: "las la-clock" },
  { id: "review", label: "Trade Review", icon: "las la-clipboard-check" },
  { id: "mentor", label: "AI Mentor", icon: "las la-robot" },
  { id: "prop", label: "Prop & IPOs", icon: "las la-award" },
];

const calendarDays = [
  { day: 1, pnl: "+$142", trades: 3, status: "win" },
  { day: 2, pnl: "-$68", trades: 2, status: "loss" },
  { day: 3, pnl: "+$215", trades: 4, status: "win" },
  { day: 4, pnl: "$0", trades: 0, status: "flat" },
  { day: 5, pnl: "+$94", trades: 2, status: "win" },
  { day: 8, pnl: "+$310", trades: 3, status: "win" },
  { day: 9, pnl: "+$88", trades: 2, status: "win" },
  { day: 10, pnl: "-$115", trades: 4, status: "loss" },
  { day: 11, pnl: "+$176", trades: 3, status: "win" },
  { day: 12, pnl: "+$64", trades: 1, status: "win" },
  { day: 15, pnl: "-$42", trades: 2, status: "loss" },
  { day: 16, pnl: "+$248", trades: 3, status: "win" },
  { day: 17, pnl: "+$130", trades: 2, status: "win" },
  { day: 18, pnl: "$0", trades: 0, status: "flat" },
  { day: 19, pnl: "+$195", trades: 3, status: "win" },
];

const mentorPrompts = [
  {
    id: "leaks",
    prompt: "Where am I losing money this month?",
    reply:
      "Your overall win rate is 64.2%, but trades held longer than 2 hours have a 31% win rate and account for 74% of your monthly drawdown (-$290). Tightening time-stops on New York close setups would raise your Profit Factor from 1.94 to 2.38.",
  },
  {
    id: "session",
    prompt: "Mera best IST session kaunsa hai?",
    reply:
      "Aapka sabse strong performance 13:30 – 16:30 IST (London–NY overlap) mein raha hai: 22 trades, 72.7% win rate, aur +$418 net profit. Subah 09:15 – 10:15 IST ke chop mein overtrading avoid karna best rahega.",
  },
  {
    id: "risk",
    prompt: "Am I following my 1% daily risk rule?",
    reply:
      "You respected your 1% daily drawdown cap on 18 out of 20 trading days (90% discipline score). Both rule breaches happened after two consecutive losses on XAUUSD.",
  },
];

export default function AnalyticsShowcaseSection() {
  const [activeTab, setActiveTab] = useState<ShowcaseTab>("calendar");
  const [selectedDay, setSelectedDay] = useState(calendarDays[5]);
  const [selectedPrompt, setSelectedPrompt] = useState(mentorPrompts[0]);
  const [reviewSample, setReviewSample] = useState<"global" | "domestic">("global");

  return (
    <section
      id="analytics"
      className="py-20 sm:py-24 px-4 sm:px-6 lg:px-8 border-t border-subtle bg-base transition-colors"
    >
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="max-w-2xl mx-auto text-center mb-10 sm:mb-12">
          <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-surface border border-default text-xs font-semibold text-secondary mb-4">
            <i className="las la-sliders-h text-blue-600 dark:text-blue-400 text-sm" />
            Interactive Workspace Preview · Sample Data
          </span>
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-primary mb-4">
            Explore what happens inside your trading journal
          </h2>
          <p className="text-base text-secondary leading-relaxed">
            Switch between modules below to inspect how ProfitPulse turns raw trade logs into actionable edge, discipline tracking, and AI-assisted review.
          </p>
        </div>

        {/* Tab Selector */}
        <div className="flex flex-wrap items-center justify-center gap-2 mb-8">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold border transition-colors cursor-pointer ${
                  isActive
                    ? "bg-blue-600 text-white border-blue-600"
                    : "bg-surface text-secondary border-default hover:text-primary hover:bg-elevated"
                }`}
              >
                <i className={`${tab.icon} text-base`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Interactive Panel */}
        <div className="rounded-2xl bg-surface border border-default p-5 sm:p-8 shadow-sm">
          {activeTab === "calendar" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-8">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h3 className="text-base sm:text-lg font-bold text-primary">
                      Monthly P&amp;L Calendar Heatmap
                    </h3>
                    <p className="text-xs text-secondary mt-0.5">
                      Click any trading day to inspect session execution and trade count.
                    </p>
                  </div>
                  <span className="text-xs font-mono font-semibold px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                    Month Net: +$1,439
                  </span>
                </div>

                <div className="grid grid-cols-5 gap-2.5">
                  {calendarDays.map((item) => {
                    const isSelected = selectedDay.day === item.day;
                    const tone =
                      item.status === "win"
                        ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300"
                        : item.status === "loss"
                        ? "bg-rose-500/10 border-rose-500/25 text-rose-700 dark:text-rose-300"
                        : "bg-elevated border-subtle text-muted";
                    return (
                      <button
                        key={item.day}
                        type="button"
                        onClick={() => setSelectedDay(item)}
                        className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${tone} ${
                          isSelected ? "ring-2 ring-blue-500" : "hover:opacity-90"
                        }`}
                      >
                        <div className="flex items-center justify-between text-[11px] font-mono opacity-80 mb-1">
                          <span>Day {item.day}</span>
                          <span>{item.trades}t</span>
                        </div>
                        <div className="text-xs sm:text-sm font-mono font-bold">
                          {item.pnl}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="lg:col-span-4 rounded-xl bg-base border border-default p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-subtle pb-3">
                  <span className="text-sm font-bold text-primary">
                    Day {selectedDay.day} Summary
                  </span>
                  <span className="text-xs font-mono text-muted">
                    {selectedDay.trades} Executions
                  </span>
                </div>
                <div>
                  <span className="text-xs text-muted block">Net Realized P&amp;L</span>
                  <span
                    className={`text-2xl font-mono font-bold mt-1 block ${
                      selectedDay.status === "win"
                        ? "text-emerald-600 dark:text-emerald-400"
                        : selectedDay.status === "loss"
                        ? "text-rose-600 dark:text-rose-400"
                        : "text-primary"
                    }`}
                  >
                    {selectedDay.pnl}
                  </span>
                </div>
                <div className="space-y-2 pt-2 border-t border-subtle text-xs">
                  <div className="flex justify-between">
                    <span className="text-secondary">Rule Adherence</span>
                    <span className="font-semibold text-primary">
                      {selectedDay.status === "loss" ? "Stop-loss respected" : "A+ Setup"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-secondary">Max Daily Drawdown</span>
                    <span className="font-mono text-primary">0.6% / 2.0%</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === "sessions" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="rounded-xl bg-base border border-default p-5">
                <h3 className="text-base font-bold text-primary mb-1">
                  IST Session Performance
                </h3>
                <p className="text-xs text-secondary mb-5">
                  Identify which market hours produce your cleanest risk-reward.
                </p>
                <div className="space-y-4">
                  {[
                    { name: "Asian / Morning (06:00 - 12:30 IST)", wr: "52%", pnl: "+$94", pct: 42, pos: true },
                    { name: "London Open (12:30 - 17:30 IST)", wr: "69%", pnl: "+$612", pct: 84, pos: true },
                    { name: "NY Overlap (17:30 - 21:30 IST)", wr: "66%", pnl: "+$485", pct: 74, pos: true },
                    { name: "Late NY (21:30 - 02:00 IST)", wr: "38%", pnl: "-$148", pct: 28, pos: false },
                  ].map((s) => (
                    <div key={s.name} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-primary">{s.name}</span>
                        <span className="font-mono">
                          <span className="text-secondary mr-3">{s.wr} WR</span>
                          <span
                            className={`font-bold ${
                              s.pos
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400"
                            }`}
                          >
                            {s.pnl}
                          </span>
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-elevated overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            s.pos ? "bg-blue-600" : "bg-rose-500"
                          }`}
                          style={{ width: `${s.pct}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl bg-base border border-default p-5">
                <h3 className="text-base font-bold text-primary mb-1">
                  Holding Duration Buckets
                </h3>
                <p className="text-xs text-secondary mb-5">
                  See whether quick scalps or longer intraday holds deliver higher expectancy.
                </p>
                <div className="space-y-3">
                  {[
                    { bucket: "Under 15 mins", trades: 19, wr: "57.9%", avg: "+$18.40", net: "+$349.60", pos: true },
                    { bucket: "15 mins - 1 hour", trades: 31, wr: "71.0%", avg: "+$26.10", net: "+$809.10", pos: true },
                    { bucket: "1 hour - 4 hours", trades: 12, wr: "50.0%", avg: "+$8.25", net: "+$99.00", pos: true },
                    { bucket: "Over 4 hours", trades: 6, wr: "33.3%", avg: "-$34.50", net: "-$207.00", pos: false },
                  ].map((row) => (
                    <div
                      key={row.bucket}
                      className="p-3 rounded-lg bg-surface border border-subtle flex items-center justify-between text-xs"
                    >
                      <div>
                        <span className="font-semibold text-primary block">{row.bucket}</span>
                        <span className="text-muted">
                          {row.trades} trades · {row.wr} win rate
                        </span>
                      </div>
                      <div className="text-right font-mono">
                        <span
                          className={`font-bold block ${
                            row.pos
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {row.net}
                        </span>
                        <span className="text-muted text-[11px]">Avg {row.avg}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === "review" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle pb-4">
                <div>
                  <h3 className="text-base sm:text-lg font-bold text-primary">
                    Single Trade Audit: Charges &amp; Discipline Checklist
                  </h3>
                  <p className="text-xs text-secondary mt-0.5">
                    Every execution tracks gross P&amp;L, broker fees/taxes, R-multiple, and rule adherence.
                  </p>
                </div>
                <div className="flex items-center bg-base border border-default rounded-lg p-0.5">
                  <button
                    type="button"
                    onClick={() => setReviewSample("global")}
                    className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      reviewSample === "global"
                        ? "bg-blue-600 text-white"
                        : "text-secondary hover:text-primary"
                    }`}
                  >
                    Global (XAUUSD)
                  </button>
                  <button
                    type="button"
                    onClick={() => setReviewSample("domestic")}
                    className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      reviewSample === "domestic"
                        ? "bg-blue-600 text-white"
                        : "text-secondary hover:text-primary"
                    }`}
                  >
                    Domestic (NIFTY)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 rounded-xl bg-base border border-default p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="text-base font-bold font-mono text-primary">
                        {reviewSample === "global" ? "XAUUSD · LONG" : "NIFTY 24500 CE · BUY"}
                      </span>
                      <span className="text-xs font-semibold px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                        {reviewSample === "global" ? "+2.4R" : "+2.1R"}
                      </span>
                    </div>
                    <span className="text-xs font-mono text-muted">
                      {reviewSample === "global" ? "London-NY Overlap · 38m hold" : "10:15 IST Breakout · 24m hold"}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div className="p-3 rounded-lg bg-surface border border-subtle">
                      <span className="text-[11px] text-muted block">Gross P&amp;L</span>
                      <span className="text-sm sm:text-base font-mono font-bold text-primary">
                        {reviewSample === "global" ? "+$240.00" : "+₹9,375.00"}
                      </span>
                    </div>
                    <div className="p-3 rounded-lg bg-surface border border-subtle">
                      <span className="text-[11px] text-muted block">
                        {reviewSample === "global" ? "Commission & Swap" : "Brokerage, STT & GST"}
                      </span>
                      <span className="text-sm sm:text-base font-mono font-bold text-rose-600 dark:text-rose-400">
                        {reviewSample === "global" ? "-$8.40" : "-₹142.80"}
                      </span>
                    </div>
                    <div className="p-3 rounded-lg bg-surface border border-subtle">
                      <span className="text-[11px] text-muted block">Net Realized</span>
                      <span className="text-sm sm:text-base font-mono font-bold text-emerald-600 dark:text-emerald-400">
                        {reviewSample === "global" ? "+$231.60" : "+₹9,232.20"}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    {(reviewSample === "global"
                      ? ["Setup: Liquidity Sweep", "Session: London Open", "Emotion: Calm"]
                      : ["Setup: VWAP Pullback", "Segment: Index F&O", "Emotion: Patient"]
                    ).map((tag) => (
                      <span
                        key={tag}
                        className="text-xs px-2.5 py-1 rounded-md bg-elevated border border-subtle text-secondary"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="lg:col-span-5 rounded-xl bg-base border border-default p-5 space-y-3">
                  <div className="flex items-center justify-between border-b border-subtle pb-2.5">
                    <span className="text-sm font-bold text-primary">Execution Checklist</span>
                    <span className="text-xs font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                      4 / 4 Passed
                    </span>
                  </div>
                  {[
                    "Pre-defined stop-loss placed at entry",
                    "Position size within 1% account risk cap",
                    "Traded inside approved IST session window",
                    "Chart screenshot & post-trade note saved",
                  ].map((rule) => (
                    <div key={rule} className="flex items-center gap-2.5 text-xs text-secondary">
                      <i className="las la-check-circle text-emerald-600 dark:text-emerald-400 text-base shrink-0" />
                      <span>{rule}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === "mentor" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-5 space-y-2.5">
                <h3 className="text-base font-bold text-primary mb-1">
                  Ask your AI Mentor in English, Hindi, or Hinglish
                </h3>
                <p className="text-xs text-secondary mb-3">
                  Select a sample question to preview how the AI Mentor audits your journal data:
                </p>
                {mentorPrompts.map((item) => {
                  const active = selectedPrompt.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedPrompt(item)}
                      className={`w-full text-left p-3.5 rounded-xl border text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                        active
                          ? "bg-blue-600/10 border-blue-500/40 text-primary"
                          : "bg-base border-default text-secondary hover:text-primary"
                      }`}
                    >
                      <i className="las la-comment-dots text-blue-600 dark:text-blue-400 mr-2" />
                      {item.prompt}
                    </button>
                  );
                })}
              </div>

              <div className="lg:col-span-7 rounded-xl bg-base border border-default p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-subtle pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                      <i className="las la-robot text-lg" />
                    </div>
                    <div>
                      <span className="text-sm font-bold text-primary block">
                        ProfitPulse AI Mentor
                      </span>
                      <span className="text-[11px] text-muted">
                        Grounded in your logged executions
                      </span>
                    </div>
                  </div>
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-elevated border border-subtle text-secondary">
                    EN / HI / HINGLISH
                  </span>
                </div>

                <div className="rounded-lg bg-elevated/60 border border-subtle p-3 text-xs text-secondary">
                  <span className="font-semibold text-primary">You: </span>
                  {selectedPrompt.prompt}
                </div>

                <div className="rounded-lg bg-surface border border-default p-4 text-sm text-primary leading-relaxed">
                  {selectedPrompt.reply}
                </div>
              </div>
            </div>
          )}

          {activeTab === "prop" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="rounded-xl bg-base border border-default p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-primary">
                      Prop Firm Challenge Tracker
                    </h3>
                    <p className="text-xs text-secondary">
                      Monitor profit targets alongside daily and max drawdown limits.
                    </p>
                  </div>
                  <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                    $100K Phase 1
                  </span>
                </div>

                <div className="space-y-3 pt-1">
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-secondary">Profit Target ($8,000)</span>
                      <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                        $6,240 (78%)
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-elevated overflow-hidden">
                      <div className="h-full bg-emerald-500 rounded-full w-[78%]" />
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-secondary">Daily Loss Limit ($5,000)</span>
                      <span className="font-mono font-semibold text-primary">
                        $680 used (13.6%)
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-elevated overflow-hidden">
                      <div className="h-full bg-blue-600 rounded-full w-[14%]" />
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-secondary">Max Overall Drawdown ($10,000)</span>
                      <span className="font-mono font-semibold text-primary">
                        $1,420 used (14.2%)
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-elevated overflow-hidden">
                      <div className="h-full bg-amber-500 rounded-full w-[15%]" />
                    </div>
                  </div>
                </div>
              </div>

              <div className="rounded-xl bg-base border border-default p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-primary">
                      Indian IPO &amp; Multi-PAN Tracker
                    </h3>
                    <p className="text-xs text-secondary">
                      Track family PAN applications, allotment status, and listing gains.
                    </p>
                  </div>
                  <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                    INR Ledger
                  </span>
                </div>

                <div className="space-y-2.5">
                  {[
                    { name: "Mainboard IPO Application", pan: "3 PANs Applied", status: "Allotted (1/3)", gain: "+₹14,820" },
                    { name: "SME Growth Issue", pan: "2 PANs Applied", status: "Listed", gain: "+₹42,500" },
                    { name: "Upcoming Tech IPO", pan: "4 PANs Queued", status: "Open", gain: "GMP +18%" },
                  ].map((ipo) => (
                    <div
                      key={ipo.name}
                      className="p-3 rounded-lg bg-surface border border-subtle flex items-center justify-between text-xs"
                    >
                      <div>
                        <span className="font-semibold text-primary block">{ipo.name}</span>
                        <span className="text-muted">
                          {ipo.pan} · {ipo.status}
                        </span>
                      </div>
                      <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                        {ipo.gain}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
