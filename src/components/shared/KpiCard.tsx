"use client";

import React from "react";

interface KpiCardProps {
  label: string;
  value: React.ReactNode;
  subtext?: React.ReactNode;
  tone?: "default" | "emerald" | "rose" | "amber" | "blue" | "indigo";
  className?: string;
}

const TONE_BORDER: Record<NonNullable<KpiCardProps["tone"]>, string> = {
  default: "",
  emerald: "border-t-2 border-t-emerald-500",
  rose: "border-t-2 border-t-rose-500",
  amber: "border-t-2 border-t-amber-500",
  blue: "border-t-2 border-t-blue-500",
  indigo: "border-t-2 border-t-indigo-500",
};

const TONE_VALUE: Record<NonNullable<KpiCardProps["tone"]>, string> = {
  default: "text-primary",
  emerald: "text-emerald-600 dark:text-emerald-400",
  rose: "text-rose-600 dark:text-rose-400",
  amber: "text-amber-600 dark:text-amber-400",
  blue: "text-blue-600 dark:text-blue-400",
  indigo: "text-indigo-600 dark:text-indigo-400",
};

export function KpiCard({
  label,
  value,
  subtext,
  tone = "default",
  className = "",
}: KpiCardProps) {
  return (
    <div
      className={`rounded-xl bg-surface border border-default p-3.5 sm:p-5 min-w-0 shadow-sm ${TONE_BORDER[tone]} ${className}`}
    >
      <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-muted block truncate">
        {label}
      </span>
      <p
        className={`text-lg sm:text-2xl font-mono font-extrabold tabular-nums mt-1.5 truncate ${TONE_VALUE[tone]}`}
      >
        {value}
      </p>
      {subtext && (
        <div className="text-[11px] sm:text-xs font-mono tabular-nums text-secondary mt-1 truncate">
          {subtext}
        </div>
      )}
    </div>
  );
}
