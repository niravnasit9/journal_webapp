"use client";

import React from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";

const steps = [
  {
    step: "01",
    icon: "las la-user-plus",
    title: "Create your workspace",
    description:
      "Sign up in under a minute and choose your primary market mode—Global (USD), Indian Domestic (INR), or both side by side.",
  },
  {
    step: "02",
    icon: "las la-file-import",
    title: "Import, paste, or sync trades",
    description:
      "Connect MT5, upload broker CSV/Excel statements, paste rows directly from spreadsheets, or log discretionary setups manually.",
  },
  {
    step: "03",
    icon: "las la-chart-line",
    title: "Review analytics and improve",
    description:
      "Spot your highest-expectancy setups, track daily drawdown limits, review chart screenshots, and consult the AI Mentor.",
  },
];

export default function HowItWorksSection() {
  return (
    <section
      id="workflow"
      className="py-20 sm:py-24 px-4 sm:px-6 lg:px-8 border-t border-subtle bg-surface/40"
    >
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="max-w-2xl mx-auto text-center mb-14">
          <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-surface border border-default text-xs font-semibold text-secondary mb-4">
            <i className="las la-route text-blue-600 dark:text-blue-400 text-sm" />
            Simple Three-Step Workflow
          </span>
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-primary mb-4">
            From raw executions to repeatable edge
          </h2>
          <p className="text-base text-secondary leading-relaxed">
            Turn scattered broker statements into structured performance insights without spending hours formatting spreadsheets.
          </p>
        </div>

        {/* 3 Steps */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-16">
          {steps.map((item) => (
            <div
              key={item.step}
              className="rounded-2xl bg-surface border border-default p-6 sm:p-7 flex flex-col justify-between transition-colors hover:border-blue-500/40"
            >
              <div>
                <div className="flex items-center justify-between mb-6">
                  <div className="w-11 h-11 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-600 dark:text-blue-400">
                    <i className={`${item.icon} text-2xl`} />
                  </div>
                  <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-md bg-elevated border border-subtle text-muted">
                    Step {item.step}
                  </span>
                </div>
                <h3 className="text-lg font-bold text-primary mb-2.5">
                  {item.title}
                </h3>
                <p className="text-sm text-secondary leading-relaxed">
                  {item.description}
                </p>
              </div>
            </div>
          ))}
        </div>

        {/* Clean CTA Banner */}
        <div className="rounded-2xl bg-surface border border-default p-8 sm:p-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="max-w-2xl">
            <h3 className="text-2xl sm:text-3xl font-bold tracking-tight text-primary mb-2">
              Ready to audit your trading performance?
            </h3>
            <p className="text-sm sm:text-base text-secondary leading-relaxed">
              Start with a free ProfitPulse workspace today. Track Global and Domestic accounts, analyze your setups, and build consistent risk habits.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
            <Link href="/register">
              <Button size="lg" className="w-full sm:w-auto px-6 font-semibold">
                Create Free Workspace
              </Button>
            </Link>
            <Link href="/pricing">
              <Button
                variant="outline"
                size="lg"
                className="w-full sm:w-auto px-6 font-semibold"
              >
                View Pricing
              </Button>
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
