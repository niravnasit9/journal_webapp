"use client";

interface WorkspaceBadgeProps {
  isDomestic: boolean;
  compact?: boolean;
}

export function WorkspaceBadge({ isDomestic, compact = false }: WorkspaceBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[10px] sm:text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-full border shrink-0 ${
        isDomestic
          ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
          : "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20"
      }`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full ${
          isDomestic ? "bg-emerald-500" : "bg-blue-500"
        }`}
      />
      {compact
        ? isDomestic
          ? "DOM · INR"
          : "GLB · USD"
        : isDomestic
        ? "Domestic (INR)"
        : "Global (USD)"}
    </span>
  );
}
