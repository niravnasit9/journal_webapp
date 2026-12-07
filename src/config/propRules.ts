export interface DeRiskTier {
  minDrawdownPct: number;
  minLossStreak: number;
  multiplier: 1 | 0.75 | 0.5 | 0.25;
  label: string;
  tone: "emerald" | "amber" | "orange" | "rose";
  guidance: string;
}

export const DERISK_TIERS: DeRiskTier[] = [
  {
    minDrawdownPct: 12,
    minLossStreak: 5,
    multiplier: 0.25,
    label: "0.25× Capital Preservation",
    tone: "rose",
    guidance:
      "Step down to 0.25× risk per trade and review your last 5 losses before adding size.",
  },
  {
    minDrawdownPct: 6,
    minLossStreak: 3,
    multiplier: 0.5,
    label: "0.5× Half-Risk Recovery",
    tone: "orange",
    guidance: "Step down to 0.5× risk until equity recovers back to peak.",
  },
  {
    minDrawdownPct: 3,
    minLossStreak: 2,
    multiplier: 0.75,
    label: "0.75× Caution Mode",
    tone: "amber",
    guidance:
      "Slightly below peak equity—trim risk to 0.75× to prevent a deeper drawdown spiral.",
  },
  {
    minDrawdownPct: 0,
    minLossStreak: 0,
    multiplier: 1.0,
    label: "Full Risk (High-Water Mark)",
    tone: "emerald",
    guidance:
      "You are at or near peak equity. Trade your normal 1.0× base risk on A+ setups.",
  },
];

export const RECOVERY_LADDER = [
  { dd: 5, gain: 5.26, note: "Normal variance" },
  { dd: 10, gain: 11.11, note: "Reduce to 0.5×–0.75×" },
  { dd: 15, gain: 17.65, note: "Half-risk recovery" },
  { dd: 20, gain: 25.0, note: "Strict 0.5× cap" },
  { dd: 30, gain: 42.86, note: "Quarter-risk + audit" },
  { dd: 50, gain: 100.0, note: "Full strategy pause" },
];

export function resolveDeRiskTier(
  drawdownPct: number,
  lossStreak: number
): DeRiskTier {
  for (const tier of DERISK_TIERS) {
    if (
      (tier.minDrawdownPct > 0 && drawdownPct >= tier.minDrawdownPct) ||
      (tier.minLossStreak > 0 && lossStreak >= tier.minLossStreak)
    ) {
      return tier;
    }
  }
  return DERISK_TIERS[DERISK_TIERS.length - 1];
}
