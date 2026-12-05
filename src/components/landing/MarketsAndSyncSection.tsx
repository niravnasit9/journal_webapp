"use client";

import React from "react";

const marketSegments = [
  {
    id: "global",
    title: "Global Markets",
    badge: "USD / Multi-Currency",
    badgeClass: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20",
    icon: "las la-globe",
    iconClass: "text-blue-600 dark:text-blue-400 bg-blue-500/10 border-blue-500/20",
    description:
      "Track international instruments with pip, lot-size, swap, and commission precision across personal and funded prop firm accounts.",
    items: [
      { label: "Forex Pairs", detail: "Majors, crosses, and exotics with session timing" },
      { label: "Commodities & Metals", detail: "XAUUSD, XAGUSD, WTI, and Brent Crude" },
      { label: "Crypto & Perpetuals", detail: "BTC, ETH, and altcoin spot or futures books" },
      { label: "Global Indices & Prop Firms", detail: "NAS100, US30, S&P 500, and drawdown tracking" },
    ],
  },
  {
    id: "domestic",
    title: "Indian Domestic Markets",
    badge: "INR / NSE & BSE",
    badgeClass: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
    icon: "las la-landmark",
    iconClass: "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/20",
    description:
      "Built-in support for Indian retail and F&O traders with automatic brokerage, STT, GST, and multi-PAN IPO tracking.",
    items: [
      { label: "NSE & BSE Equities", detail: "Intraday, swing, and delivery position ledgers" },
      { label: "Index & Stock F&O", detail: "Nifty, Bank Nifty, FinNifty options & futures" },
      { label: "MCX Commodities", detail: "Gold, Silver, Crude Oil, and Natural Gas lots" },
      { label: "IPO & Multi-PAN Tracker", detail: "Allotment status, listing gains, and family PANs" },
    ],
  },
];

const syncMethods = [
  {
    icon: "las la-plug",
    title: "MT5 Direct Sync",
    description: "Connect MetaTrader 5 accounts via investor credentials or bridge export for automated execution history.",
  },
  {
    icon: "las la-file-csv",
    title: "CSV & Excel Upload",
    description: "Drop broker statements from Zerodha, Dhan, Angel One, Exness, IC Markets, or FTMO with smart column mapping.",
  },
  {
    icon: "las la-table",
    title: "Direct Table Paste",
    description: "Copy rows straight from your spreadsheet or broker tradebook and paste them into ProfitPulse in seconds.",
  },
  {
    icon: "las la-edit",
    title: "Structured Manual Entry",
    description: "Log discretionary trades with entry, stop-loss, target, setup tags, emotion state, and chart screenshots.",
  },
];

const supportedPlatforms = [
  "MetaTrader 5",
  "Zerodha",
  "Dhan",
  "Angel One",
  "Fyers",
  "Upstox",
  "Exness",
  "IC Markets",
  "FTMO",
  "FundedNext",
  "CSV / Excel",
];

const trustHighlights = [
  {
    icon: "las la-lock",
    title: "Read-Only Import",
    detail: "Sync via investor credentials, webhook, or CSV—no order execution permissions required.",
  },
  {
    icon: "las la-user-shield",
    title: "Isolated Per-User Ledgers",
    detail: "Your trades, tags, and screenshots remain private to your workspace.",
  },
  {
    icon: "las la-download",
    title: "Full Data Ownership",
    detail: "Export or clean up your trade history anytime with duplicate protection built in.",
  },
];

export default function MarketsAndSyncSection() {
  return (
    <section
      id="markets"
      className="py-20 sm:py-24 px-4 sm:px-6 lg:px-8 border-t border-subtle bg-surface/40"
    >
      <div className="max-w-7xl mx-auto">
        {/* Section Header */}
        <div className="max-w-2xl mx-auto text-center mb-14">
          <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-surface border border-default text-xs font-semibold text-secondary mb-4">
            <i className="las la-layer-group text-blue-600 dark:text-blue-400 text-sm" />
            Unified Multi-Market Workspace
          </span>
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-primary mb-4">
            Built for both Global and Indian Domestic traders
          </h2>
          <p className="text-base text-secondary leading-relaxed">
            Keep separate ledgers, currencies, and risk rules in one trading journal without mixing USD prop accounts with INR domestic portfolios.
          </p>
        </div>

        {/* Two Market Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-12">
          {marketSegments.map((segment) => (
            <div
              key={segment.id}
              className="rounded-2xl bg-surface border border-default p-6 sm:p-8 flex flex-col justify-between transition-colors hover:border-blue-500/40"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                  <div className="flex items-center gap-3.5">
                    <div
                      className={`w-11 h-11 rounded-xl border flex items-center justify-center ${segment.iconClass}`}
                    >
                      <i className={`${segment.icon} text-2xl`} />
                    </div>
                    <h3 className="text-xl font-bold text-primary">{segment.title}</h3>
                  </div>
                  <span
                    className={`px-3 py-1 rounded-full text-xs font-semibold border ${segment.badgeClass}`}
                  >
                    {segment.badge}
                  </span>
                </div>

                <p className="text-sm text-secondary leading-relaxed mb-6">
                  {segment.description}
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {segment.items.map((item) => (
                    <div
                      key={item.label}
                      className="rounded-xl bg-elevated/70 border border-subtle p-3.5"
                    >
                      <div className="flex items-center gap-2 mb-1">
                        <i className="las la-check-circle text-emerald-600 dark:text-emerald-400 text-base shrink-0" />
                        <span className="text-sm font-semibold text-primary">
                          {item.label}
                        </span>
                      </div>
                      <p className="text-xs text-muted leading-relaxed pl-6">
                        {item.detail}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Sync Methods Bar */}
        <div className="rounded-2xl bg-surface border border-default p-6 sm:p-8">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6 pb-5 border-b border-subtle">
            <div>
              <h3 className="text-lg font-bold text-primary">
                Flexible trade import and execution sync
              </h3>
              <p className="text-sm text-secondary mt-0.5">
                Bring your historical and live trades into your workspace using the method that fits your broker.
              </p>
            </div>
            <span className="text-xs font-medium text-muted shrink-0">
              Duplicate trade detection included
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {syncMethods.map((method) => (
              <div key={method.title} className="flex flex-col gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-lg bg-elevated border border-subtle flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
                    <i className={`${method.icon} text-lg`} />
                  </div>
                  <h4 className="text-sm font-semibold text-primary">
                    {method.title}
                  </h4>
                </div>
                <p className="text-xs text-secondary leading-relaxed">
                  {method.description}
                </p>
              </div>
            ))}
          </div>

          {/* Supported Brokers & Privacy Notes */}
          <div className="mt-7 pt-6 border-t border-subtle space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-muted mr-1">
                Compatible with:
              </span>
              {supportedPlatforms.map((platform) => (
                <span
                  key={platform}
                  className="px-2.5 py-1 rounded-md bg-elevated border border-subtle text-xs font-medium text-secondary"
                >
                  {platform}
                </span>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {trustHighlights.map((item) => (
                <div
                  key={item.title}
                  className="flex items-start gap-3 rounded-xl bg-elevated/50 border border-subtle p-3.5"
                >
                  <i className={`${item.icon} text-lg text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0`} />
                  <div>
                    <h5 className="text-xs font-bold text-primary">{item.title}</h5>
                    <p className="text-xs text-muted leading-relaxed mt-0.5">{item.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
