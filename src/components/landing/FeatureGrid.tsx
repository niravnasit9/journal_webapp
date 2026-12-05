export default function FeatureGrid() {
  const features = [
    {
      title: "Global & Domestic Accounts",
      description:
        "Manage Forex, Gold, Crypto, and Prop Firm accounts alongside Indian Equities, F&O, and IPOs in separate USD and INR workspaces.",
      icon: "la-wallet",
      color: "text-blue-600 dark:text-blue-400",
      bg: "bg-blue-500/10",
      border: "border-blue-500/20",
    },
    {
      title: "Fast Trade Sync & Bulk Import",
      description:
        "Connect MT5 via webhook or sync script, upload CSV/Excel statements, or paste trade tables directly with automatic deduplication.",
      icon: "la-sync",
      color: "text-sky-600 dark:text-sky-400",
      bg: "bg-sky-500/10",
      border: "border-sky-500/20",
    },
    {
      title: "Real Execution Analytics",
      description:
        "Inspect tradewise Equity and Drawdown curves, Symbol P&L, Holding Duration buckets, Long vs Short splits, and IST Session performance.",
      icon: "la-chart-bar",
      color: "text-teal-600 dark:text-teal-400",
      bg: "bg-teal-500/10",
      border: "border-teal-500/20",
    },
    {
      title: "Multilingual AI Mentor",
      description:
        "Ask focused questions about your win rate, leaks, or discipline in English, Hindi, Hinglish, or Gujarati and get concise, data-backed answers.",
      icon: "la-robot",
      color: "text-emerald-600 dark:text-emerald-400",
      bg: "bg-emerald-500/10",
      border: "border-emerald-500/20",
    },
    {
      title: "High-Impact Economic Calendar",
      description:
        "Track market-moving macroeconomic releases filtered by impact and currency so you avoid unexpected volatility spikes.",
      icon: "la-calendar",
      color: "text-amber-600 dark:text-amber-400",
      bg: "bg-amber-500/10",
      border: "border-amber-500/20",
    },
    {
      title: "Playbooks & Risk Discipline",
      description:
        "Document your setups with checklists, monitor daily drawdown limits, and review your trading psychology over time.",
      icon: "la-shield-alt",
      color: "text-rose-600 dark:text-rose-400",
      bg: "bg-rose-500/10",
      border: "border-rose-500/20",
    },
  ];

  return (
    <section id="features" className="py-16 sm:py-24 relative overflow-hidden bg-base transition-colors duration-300">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 relative z-10">
        <div className="text-center max-w-2xl mx-auto mb-12 sm:mb-16">
          <h2 className="text-3xl md:text-4xl font-bold tracking-tight mb-4 text-primary">
            Everything you need to <span className="text-blue-600 dark:text-blue-400">review your edge</span>.
          </h2>
          <p className="text-secondary text-base sm:text-lg">
            Built for active traders who want clear numbers, fast trade logging, and disciplined execution.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
          {features.map((feature, i) => (
            <div
              key={i}
              className="bg-surface border border-default p-6 rounded-2xl transition-shadow hover:shadow-md flex flex-col justify-between"
            >
              <div>
                <div className={`w-11 h-11 rounded-xl flex items-center justify-center mb-5 ${feature.bg} ${feature.border} border`}>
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
