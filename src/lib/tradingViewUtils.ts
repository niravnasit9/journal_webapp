export interface WatchlistGroup {
  name: string;
  icon: string;
  symbols: {
    label: string;
    symbol: string;
    tvSymbol: string;
    description: string;
  }[];
}

export const GLOBAL_WATCHLIST_GROUPS: WatchlistGroup[] = [
  {
    name: "Forex Majors & Crosses",
    icon: "las la-exchange-alt",
    symbols: [
      { label: "EUR/USD", symbol: "EURUSD", tvSymbol: "FX:EURUSD", description: "Euro / US Dollar" },
      { label: "GBP/USD", symbol: "GBPUSD", tvSymbol: "FX:GBPUSD", description: "British Pound / US Dollar" },
      { label: "USD/JPY", symbol: "USDJPY", tvSymbol: "FX:USDJPY", description: "US Dollar / Japanese Yen" },
      { label: "AUD/USD", symbol: "AUDUSD", tvSymbol: "FX:AUDUSD", description: "Australian Dollar / US Dollar" },
      { label: "USD/CAD", symbol: "USDCAD", tvSymbol: "FX:USDCAD", description: "US Dollar / Canadian Dollar" },
      { label: "USD/CHF", symbol: "USDCHF", tvSymbol: "FX:USDCHF", description: "US Dollar / Swiss Franc" },
      { label: "NZD/USD", symbol: "NZDUSD", tvSymbol: "FX:NZDUSD", description: "New Zealand Dollar / US Dollar" },
      { label: "GBP/JPY", symbol: "GBPJPY", tvSymbol: "FX:GBPJPY", description: "British Pound / Japanese Yen" },
      { label: "EUR/JPY", symbol: "EURJPY", tvSymbol: "FX:EURJPY", description: "Euro / Japanese Yen" }
    ]
  },
  {
    name: "Metals & Commodities",
    icon: "las la-coins",
    symbols: [
      { label: "Gold (XAU/USD)", symbol: "XAUUSD", tvSymbol: "OANDA:XAUUSD", description: "Spot Gold / US Dollar" },
      { label: "Silver (XAG/USD)", symbol: "XAGUSD", tvSymbol: "OANDA:XAGUSD", description: "Spot Silver / US Dollar" },
      { label: "Crude Oil (WTI)", symbol: "USOIL", tvSymbol: "TVC:USOIL", description: "WTI Crude Oil" },
      { label: "Brent Oil", symbol: "UKOIL", tvSymbol: "TVC:UKOIL", description: "Brent Crude Oil" }
    ]
  },
  {
    name: "Global Indices",
    icon: "las la-chart-bar",
    symbols: [
      { label: "US30 (Dow Jones)", symbol: "US30", tvSymbol: "CAPITALCOM:US30", description: "Wall Street 30" },
      { label: "NAS100 (Nasdaq)", symbol: "NAS100", tvSymbol: "CAPITALCOM:US100", description: "US Tech 100" },
      { label: "SPX500 (S&P 500)", symbol: "SPX500", tvSymbol: "CAPITALCOM:US500", description: "US S&P 500" },
      { label: "GER40 (DAX)", symbol: "GER40", tvSymbol: "INDEX:DEU40", description: "Germany 40" },
      { label: "UK100 (FTSE)", symbol: "UK100", tvSymbol: "CAPITALCOM:UK100", description: "UK 100 Index" }
    ]
  },
  {
    name: "Cryptocurrency",
    icon: "lab la-bitcoin",
    symbols: [
      { label: "Bitcoin (BTC/USDT)", symbol: "BTCUSD", tvSymbol: "BINANCE:BTCUSDT", description: "Bitcoin / Tether" },
      { label: "Ethereum (ETH/USDT)", symbol: "ETHUSD", tvSymbol: "BINANCE:ETHUSDT", description: "Ethereum / Tether" },
      { label: "Solana (SOL/USDT)", symbol: "SOLUSD", tvSymbol: "BINANCE:SOLUSDT", description: "Solana / Tether" },
      { label: "Ripple (XRP/USDT)", symbol: "XRPUSD", tvSymbol: "BINANCE:XRPUSDT", description: "Ripple / Tether" }
    ]
  }
];

/**
 * Normalizes symbols from broker formats (e.g. XAUUSD.pro, EURUSDm, US30.cash)
 * to TradingView compatible ticker symbols.
 */
export function resolveGlobalTradingViewSymbol(rawSymbol: string): string {
  if (!rawSymbol || !rawSymbol.trim()) {
    return "OANDA:XAUUSD";
  }

  const trimmed = rawSymbol.trim();

  // If exchange is already provided (e.g. "FX:EURUSD" or "BINANCE:BTCUSDT")
  if (trimmed.includes(":")) {
    return trimmed;
  }

  // Strip common broker suffixes
  let cleaned = trimmed.toUpperCase();
  cleaned = cleaned.replace(/(\.PRO|\.RAW|\.M|\.SB|\.ECN|\.CASH|\.STD|\+)$/i, "");
  cleaned = cleaned.replace(/[^A-Z0-9]/g, "");

  // Check known watchlists first
  for (const group of GLOBAL_WATCHLIST_GROUPS) {
    for (const item of group.symbols) {
      if (cleaned === item.symbol || cleaned === item.tvSymbol) {
        return item.tvSymbol;
      }
    }
  }

  // Common aliases
  if (cleaned === "GOLD" || cleaned === "XAUUSD") return "OANDA:XAUUSD";
  if (cleaned === "SILVER" || cleaned === "XAGUSD") return "OANDA:XAGUSD";
  if (cleaned === "US30" || cleaned === "DJ30" || cleaned === "WS30" || cleaned === "DJI") return "CAPITALCOM:US30";
  if (cleaned === "NAS100" || cleaned === "USTEC" || cleaned === "NQ" || cleaned === "NDX" || cleaned === "US100") return "CAPITALCOM:US100";
  if (cleaned === "SPX500" || cleaned === "US500" || cleaned === "SP500" || cleaned === "SPX") return "CAPITALCOM:US500";
  if (cleaned === "USOIL" || cleaned === "WTI" || cleaned === "OIL" || cleaned === "CL") return "TVC:USOIL";
  if (cleaned === "UKOIL" || cleaned === "BRENT") return "TVC:UKOIL";
  if (cleaned === "DAX" || cleaned === "GER30" || cleaned === "GER40" || cleaned === "DE40") return "INDEX:DEU40";

  // Crypto
  if (cleaned === "BTC" || cleaned === "BTCUSD" || cleaned === "BTCUSDT") return "BINANCE:BTCUSDT";
  if (cleaned === "ETH" || cleaned === "ETHUSD" || cleaned === "ETHUSDT") return "BINANCE:ETHUSDT";
  if (cleaned === "SOL" || cleaned === "SOLUSD" || cleaned === "SOLUSDT") return "BINANCE:SOLUSDT";
  if (cleaned === "XRP" || cleaned === "XRPUSD" || cleaned === "XRPUSDT") return "BINANCE:XRPUSDT";

  // Standard 6-letter Forex pair detection
  const fxCurrencies = ["USD", "EUR", "GBP", "JPY", "AUD", "CAD", "CHF", "NZD", "SGD", "HKD", "ZAR", "MXN", "TRY"];
  if (cleaned.length === 6) {
    const base = cleaned.slice(0, 3);
    const quote = cleaned.slice(3, 6);
    if (fxCurrencies.includes(base) || fxCurrencies.includes(quote)) {
      return `FX:${cleaned}`;
    }
  }

  return cleaned;
}
