"use client";

interface DrawdownGaugeProps {
  currentDrawdownPct: number;
  maxLimitPct?: number;
  label?: string;
}

export function DrawdownGauge({
  currentDrawdownPct,
  maxLimitPct = 10,
  label = "Drawdown Buffer",
}: DrawdownGaugeProps) {
  const clamped = Math.max(0, currentDrawdownPct);
  const ratio = maxLimitPct > 0 ? Math.min(100, (clamped / maxLimitPct) * 100) : 0;

  const barColor =
    ratio >= 80
      ? "bg-rose-500"
      : ratio >= 50
      ? "bg-amber-500"
      : "bg-emerald-500";

  return (
    <div className="space-y-1.5 min-w-0">
      <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
        <span className="font-sans font-semibold text-secondary truncate">{label}</span>
        <span className="font-bold text-primary shrink-0">
          -{clamped.toFixed(2)}% / -{maxLimitPct.toFixed(1)}%
        </span>
      </div>
      <div className="w-full h-2 rounded-full bg-base border border-subtle overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-300 ${barColor}`}
          style={{ width: `${ratio}%` }}
        />
      </div>
    </div>
  );
}
