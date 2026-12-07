export default function FeatureGrid() {
  const features = [
    {
      title: "Pyramided Multi-Tranche & C2C Breakeven",
      description:
        "Combine 2–3 scaled entries into 1 weighted trade, inspect Tranche #1/#2/#3 breakdowns, and log exact Breakeven (C2C) shifts.",
      icon: "la-layer-group",
      color: "text-blue-600 dark:text-blue-400",
      bg: "bg-blue-500/10",
      border: "border-blue-500/20",
    },
    {
      title: "Liquidity Sweep & Fibonacci Analytics",
      description:
        "Tag PDH/PDL sweeps, OTE & 0.618 Golden Pocket zones, and compare Playbook setups against Indicator-Only or Impulse entries.",
      icon: "la-chart-bar",
      color: "text-indigo-600 dark:text-indigo-400",
      bg: "bg-indigo-500/10",
      border: "border-indigo-500/20",
    },
    {
      title: "Prop Firm & Auto-De-Risking Guardrails",
      description:
        "Track live drawdown from peak equity, exact % gain needed to recover, and automatic 0.75× / 0.5× / 0.25× risk scaling.",
      icon: "la-shield-alt",
      color: "text-rose-600 dark:text-rose-400",
      bg: "bg-rose-500/10",
      border: "border-rose-500/20",
    },
    {
      title: "Weekly Discipline Score & Mistake Engine",
      description:
        "Automatically detects rapid revenge re-entries, oversized lots, overtrading days, and dollar risk cap breaches every week.",
      icon: "la-clipboard-check",
      color: "text-amber-600 dark:text-amber-400",
      bg: "bg-amber-500/10",
      border: "border-amber-500/20",
    },
    {
      title: "Indian Domestic Hub (NSE/MCX + IPOs)",
      description:
        "Isolated INR workspace with brokerage/STT/GST math, IST session heatmaps, live GMP trends, and multi-PAN IPO allotment checks.",
      icon: "la-rupee-sign",
      color: "text-emerald-600 dark:text-emerald-400",
      bg: "bg-emerald-500/10",
      border: "border-emerald-500/20",
    },
    {
      title: "AI Trading Mentor & Copilot",
      description:
        "Context-aware AI grounded in your real trades, weekly reviews, and mistake tags—available in English, Hindi, Hinglish, and more.",
      icon: "la-robot",
      color: "text-cyan-600 dark:text-cyan-400",
      bg: "bg-cyan-500/10",
      border: "border-cyan-500/20",
    },
  ];

  return (
    <section
      id="features"
      className="py-16 sm:py-24 relative overflow-hidden bg-base transition-colors duration-300"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 relative z-10">
        <div className="text-center max-w-2xl mx-auto mb-12 sm:mb-16">
          <h2 className="text-3xl md:text-4xl font-bold tracking-tight mb-4 text-primary">
            Built for Real Execution,{" "}
            <span className="text-blue-600 dark:text-blue-400">
              Not Just P&amp;L Logging
            </span>
          </h2>
          <p className="text-secondary text-base sm:text-lg">
            Institutional-grade trade replay, tranche management, and behavioral guardrails engineered for daily consistency.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
          {features.map((feature, i) => (
            <div
              key={i}
              className="bg-surface border border-default p-6 rounded-2xl transition-shadow hover:shadow-md flex flex-col justify-between"
            >
              <div>
                <div
                  className={`w-11 h-11 rounded-xl flex items-center justify-center mb-5 ${feature.bg} ${feature.border} border`}
                >
                  <i className={`las ${feature.icon} text-2xl ${feature.color}`}></i>
                </div>
                <h3 className="text-lg font-bold mb-2 text-primary">
                  {feature.title}
                </h3>
                <p className="text-secondary leading-relaxed text-sm">
                  {feature.description}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
