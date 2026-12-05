export default function TickerTape() {
  const markets = [
    { symbol: "XAUUSD", label: "Gold Spot" },
    { symbol: "BTCUSD", label: "Bitcoin" },
    { symbol: "EURUSD", label: "FX Major" },
    { symbol: "NDX100", label: "US Tech 100" },
    { symbol: "NIFTY 50", label: "NSE Index" },
    { symbol: "BANKNIFTY", label: "NSE Bank" },
    { symbol: "XAGUSD", label: "Silver Spot" },
    { symbol: "GBPUSD", label: "FX Major" },
  ];

  const scrollItems = [...markets, ...markets];

  return (
    <div className="w-full bg-surface border-b border-default overflow-hidden flex items-center h-9 relative z-40">
      <div className="flex animate-marquee w-max">
        {scrollItems.map((item, i) => (
          <div key={i} className="flex items-center gap-2 px-5 border-r border-subtle whitespace-nowrap">
            <span className="text-primary text-xs font-bold font-mono tracking-wide">{item.symbol}</span>
            <span className="text-muted text-[11px] font-medium">{item.label}</span>
          </div>
        ))}
      </div>
      <div className="absolute left-0 top-0 bottom-0 w-16 bg-gradient-to-r from-surface to-transparent z-10 pointer-events-none"></div>
      <div className="absolute right-0 top-0 bottom-0 w-16 bg-gradient-to-l from-surface to-transparent z-10 pointer-events-none"></div>
    </div>
  );
}
