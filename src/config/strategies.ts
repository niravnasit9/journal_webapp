import {
  FibZone,
  LiquiditySweepType,
  TimeframeConfirmation,
} from "@/lib/firebase/schema";

export interface StrategySentinelDef {
  id: "__NO_STRATEGY__" | "__INDICATOR_ONLY__" | "__INDICATOR_PLUS_SETUP__";
  name: string;
  description: string;
  badgeLabel: string;
}

export const STRATEGY_SENTINELS: StrategySentinelDef[] = [
  {
    id: "__NO_STRATEGY__",
    name: "No Strategy (No Confirmation)",
    description: "Trades entered without a confirmed playbook setup",
    badgeLabel: "Discipline",
  },
  {
    id: "__INDICATOR_ONLY__",
    name: "Only Indicator",
    description: "Trades taken solely from an indicator signal",
    badgeLabel: "Indicator",
  },
  {
    id: "__INDICATOR_PLUS_SETUP__",
    name: "Indicator + Any Setup",
    description: "Trades combining an indicator with any setup",
    badgeLabel: "Hybrid",
  },
];

export const LIQUIDITY_SWEEP_OPTIONS: {
  value: LiquiditySweepType;
  label: string;
  shortLabel: string;
}[] = [
  { value: "NONE", label: "None / Standard", shortLabel: "None" },
  { value: "DAILY_HIGH_SWEEP", label: "Daily High Sweep", shortLabel: "PDH Sweep" },
  { value: "DAILY_LOW_SWEEP", label: "Daily Low Sweep", shortLabel: "PDL Sweep" },
  { value: "SESSION_SWEEP", label: "Session High/Low Sweep", shortLabel: "Session Sweep" },
  { value: "RANGE_FALSE_BREAKOUT", label: "Range / False Breakout Trap", shortLabel: "Fakeout" },
  { value: "REJECTION_TRAP", label: "Rejection Trap", shortLabel: "Rejection" },
];

export const FIB_ZONE_OPTIONS: { value: FibZone; label: string }[] = [
  { value: "NONE", label: "None" },
  { value: "0.382-0.5", label: "0.382 – 0.50 Pullback" },
  { value: "0.618_GOLDEN", label: "0.618 Golden Pocket" },
  { value: "0.705-0.786_OTE", label: "0.705 – 0.786 OTE" },
  { value: "CUSTOM", label: "Custom Fib Level" },
];

export const TF_CONFIRMATION_OPTIONS: {
  value: TimeframeConfirmation;
  label: string;
}[] = [
  { value: "NONE", label: "None" },
  { value: "5M_CLOSE_1M_PULLBACK", label: "5m Close + 1m Pullback" },
  { value: "15M_CLOSE_5M_ENTRY", label: "15m Close + 5m Entry" },
  { value: "1H_STRUCTURE", label: "1H Structure Shift" },
];
