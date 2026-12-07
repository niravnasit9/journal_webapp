export type MistakeSeverity = "high" | "medium" | "low";

export interface MistakeRuleDef {
  id: string;
  title: string;
  category: "behavior" | "sizing" | "timing" | "risk";
  severity: MistakeSeverity;
  remediationRule: string;
}

export const MISTAKE_REGISTRY: Record<string, MistakeRuleDef> = {
  RAPID_REENTRY: {
    id: "RAPID_REENTRY",
    title: "Rapid Re-Entry After Loss",
    category: "behavior",
    severity: "high",
    remediationRule:
      "Wait at least 15 minutes after any losing trade before placing the next order.",
  },
  OVERSIZED_POSITION: {
    id: "OVERSIZED_POSITION",
    title: "Oversized Positions",
    category: "sizing",
    severity: "high",
    remediationRule:
      "Keep every trade strictly at standard median position size—no size-ups after losses.",
  },
  OVERTRADING_RED_DAY: {
    id: "OVERTRADING_RED_DAY",
    title: "Overtrading on Red Days",
    category: "behavior",
    severity: "high",
    remediationRule:
      "Hard cap of 4 trades per day; stop immediately if daily P&L goes red.",
  },
  HOLDING_LOSERS: {
    id: "HOLDING_LOSERS",
    title: "Holding Losers Too Long",
    category: "risk",
    severity: "medium",
    remediationRule:
      "Honor hard stop-loss on entry—never widen or hold a loser past invalidation.",
  },
  POOR_RR: {
    id: "POOR_RR",
    title: "Avg Loss Larger Than Avg Win",
    category: "risk",
    severity: "high",
    remediationRule:
      "Only take setups with minimum 1:1.5 R:R and cut losers at planned SL.",
  },
  BLEEDING_SYMBOL: {
    id: "BLEEDING_SYMBOL",
    title: "Bleeding Symbol",
    category: "timing",
    severity: "medium",
    remediationRule:
      "Pause trading your bleeding symbol until post-session chart review.",
  },
  LOSING_SESSION: {
    id: "LOSING_SESSION",
    title: "Losing Session Window",
    category: "timing",
    severity: "medium",
    remediationRule:
      "Avoid trading during your net-negative IST session window next week.",
  },
  RISK_CAP_BREACH: {
    id: "RISK_CAP_BREACH",
    title: "Dollar Risk Cap Breach",
    category: "risk",
    severity: "high",
    remediationRule:
      "Never risk more than your predefined fixed dollar or % risk cap per trade.",
  },
};
