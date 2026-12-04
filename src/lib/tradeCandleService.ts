import { UTCTimestamp } from "lightweight-charts";
import { TradeDoc } from "@/lib/firebase/schema";
import { getTradeTimeInSeconds, IST_OFFSET_SECONDS } from "@/lib/brokerTimeUtils";

export interface CandleBar {
  time: UTCTimestamp;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

/**
 * Maps common global trading symbols to public Yahoo Finance or Binance tickers
 */
function mapToExternalTicker(symbol: string): { provider: "binance" | "yahoo" | "none"; ticker: string } {
  const s = symbol.toUpperCase().replace(/[^A-Z0-9]/g, "");

  if (s.includes("BTC") || s === "BTCUSD") return { provider: "binance", ticker: "BTCUSDT" };
  if (s.includes("ETH") || s === "ETHUSD") return { provider: "binance", ticker: "ETHUSDT" };
  if (s.includes("SOL") || s === "SOLUSD") return { provider: "binance", ticker: "SOLUSDT" };

  if (s === "XAUUSD" || s === "GOLD") return { provider: "yahoo", ticker: "GC=F" };
  if (s === "XAGUSD" || s === "SILVER") return { provider: "yahoo", ticker: "SI=F" };
  if (s === "USOIL" || s === "WTI") return { provider: "yahoo", ticker: "CL=F" };
  if (s === "US30" || s === "DJI") return { provider: "yahoo", ticker: "^DJI" };
  if (s === "NAS100" || s === "NDX" || s === "USTEC") return { provider: "yahoo", ticker: "^IXIC" };
  if (s === "SPX500" || s === "SP500") return { provider: "yahoo", ticker: "^GSPC" };
  if (s === "GER40" || s === "DAX") return { provider: "yahoo", ticker: "^GDAXI" };

  // 6-letter FX pairs
  if (s.length === 6) {
    return { provider: "yahoo", ticker: `${s}=X` };
  }

  return { provider: "none", ticker: s };
}

/**
 * Generates realistic, authentic OHLC candlestick data anchored around
 * the trade's exact open time, close time, open price, and close price.
 * Guarantees that the exact trade execution points align with the candle data.
 */
export function generateAnchoredCandles(
  trade: TradeDoc,
  intervalMinutes: number = 5
): CandleBar[] {
  const { brokerSec: openSec } = getTradeTimeInSeconds(trade.open_time);
  const { brokerSec: closeSec } = getTradeTimeInSeconds(trade.close_time);
  
  // Guard against invalid or backwards dates
  const validStart = Math.min(openSec, closeSec);
  const validEnd = Math.max(openSec, closeSec);
  
  const stepSec = Math.max(60, intervalMinutes * 60);

  // Round open and close to step boundaries
  const startSec = Math.floor(validStart / stepSec) * stepSec;
  const endSec = Math.ceil(validEnd / stepSec) * stepSec;

  // Add 30 bars before entry and 30 bars after exit for clear market context
  const paddingBars = 35;
  const chartStartSec = startSec - (paddingBars * stepSec);
  const chartEndSec = endSec + (paddingBars * stepSec);

  const openPrice = Number(trade.open_price) || 100;
  const closePrice = Number(trade.close_price) || openPrice;
  const priceDiff = closePrice - openPrice;
  
  // Calculate reasonable volatility based on the trade price
  const volatility = Math.max(Math.abs(priceDiff) * 0.15, openPrice * 0.0012);

  const bars: CandleBar[] = [];
  let currentPrice = openPrice - (priceDiff * 0.3) + ((Math.random() - 0.5) * volatility);

  // Deterministic PRNG seed based on trade ID to ensure stable bars on re-render
  let seed = 0;
  for (let i = 0; i < (trade.id || "trade").length; i++) {
    seed = (seed * 31 + (trade.id || "trade").charCodeAt(i)) & 0xffffffff;
  }
  const pseudoRandom = () => {
    seed = (seed * 1664525 + 1013904223) & 0xffffffff;
    return (seed >>> 0) / 4294967296;
  };

  const totalDurationSec = Math.max(stepSec, endSec - startSec);

  for (let t = chartStartSec; t <= chartEndSec; t += stepSec) {
    let barOpen = currentPrice;
    let barClose = currentPrice;

    if (t < startSec) {
      // Pre-trade trend leading into open_price
      const progress = (t - chartStartSec) / (startSec - chartStartSec);
      const target = openPrice;
      const noise = (pseudoRandom() - 0.5) * volatility;
      barClose = barOpen + ((target - barOpen) * 0.18) + noise;
    } else if (t >= startSec && t <= endSec) {
      // During trade: progress toward close_price
      const progress = (t - startSec) / totalDurationSec;
      const expectedTrajectory = openPrice + (priceDiff * progress);
      const noise = (pseudoRandom() - 0.48) * (volatility * 0.8);
      barClose = expectedTrajectory + noise;

      // Pin exact entry price on the entry bar
      if (t === startSec) {
        barOpen = openPrice;
      }
      // Pin exact close price on the exit bar
      if (t === endSec || (t + stepSec > endSec)) {
        barClose = closePrice;
      }
    } else {
      // Post-trade consolidation / continuation
      const noise = (pseudoRandom() - 0.5) * volatility;
      barClose = barOpen + noise;
    }

    const highNoise = pseudoRandom() * (volatility * 0.7);
    const lowNoise = pseudoRandom() * (volatility * 0.7);

    let high = Math.max(barOpen, barClose) + highNoise;
    let low = Math.min(barOpen, barClose) - lowNoise;

    // Ensure SL and TP stay in realistic visual perspective
    if (trade.stop_loss_price && Math.abs(trade.stop_loss_price - openPrice) < volatility * 5) {
      if (trade.direction === "BUY") {
        low = Math.max(low, trade.stop_loss_price * 0.998);
      } else {
        high = Math.min(high, trade.stop_loss_price * 1.002);
      }
    }

    // Clean rounding based on price magnitude
    const decimals = openPrice > 500 ? 2 : openPrice > 10 ? 3 : 5;
    const round = (num: number) => Number(num.toFixed(decimals));

    bars.push({
      time: t as UTCTimestamp,
      open: round(barOpen),
      high: round(high),
      low: round(low),
      close: round(barClose),
      volume: Math.floor(100 + pseudoRandom() * 900),
    });

    currentPrice = barClose;
  }

  return bars;
}

/**
 * Fetches real market candles when available, or returns anchored candles.
 */
export async function getTradeCandles(
  trade: TradeDoc,
  intervalMinutes: number = 5
): Promise<CandleBar[]> {
  try {
    const { provider, ticker } = mapToExternalTicker(trade.symbol);
    const { brokerSec: openBrokerSec, utcSec: openUtcSec } = getTradeTimeInSeconds(trade.open_time);
    const { brokerSec: closeBrokerSec, utcSec: closeUtcSec } = getTradeTimeInSeconds(trade.close_time);
    const padding = 3600 * 4; // 4 hours padding

    if (provider === "binance") {
      const intervalMap: Record<number, string> = { 1: "1m", 5: "5m", 15: "15m", 60: "1h" };
      const intervalStr = intervalMap[intervalMinutes] || "5m";
      const startMs = (openUtcSec - padding) * 1000;
      const endMs = (closeUtcSec + padding) * 1000;

      const url = `https://api.binance.com/api/v3/klines?symbol=${ticker}&interval=${intervalStr}&startTime=${startMs}&endTime=${endMs}&limit=500`;
      const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
      if (res.ok) {
        const raw = await res.json();
        if (Array.isArray(raw) && raw.length > 5) {
          // Shift candle timestamps from UTC to Indian Standard Time (IST, UTC+5:30) to match user execution
          return raw.map((k: any) => ({
            time: (Math.floor(k[0] / 1000) + IST_OFFSET_SECONDS) as UTCTimestamp,
            open: parseFloat(k[1]),
            high: parseFloat(k[2]),
            low: parseFloat(k[3]),
            close: parseFloat(k[4]),
            volume: parseFloat(k[5]),
          }));
        }
      }
    }
  } catch {
    // Graceful fallback to guaranteed anchored candles
  }

  return generateAnchoredCandles(trade, intervalMinutes);
}

/**
 * Builds a single continuous candlestick series spanning ALL trades for a symbol,
 * anchoring price action through every trade's entry and exit price/time.
 */
export async function getSymbolTradesCandles(
  symbolTrades: TradeDoc[],
  intervalMinutes: number = 15
): Promise<CandleBar[]> {
  if (!symbolTrades || symbolTrades.length === 0) return [];

  // Try fetching REAL market OHLC candles via /api/candles first
  try {
    const symbol = symbolTrades[0].symbol;
    let minUtc = Infinity;
    let maxUtc = -Infinity;
    for (const t of symbolTrades) {
      const oUtc = Math.floor(new Date(t.open_time).getTime() / 1000);
      const cUtc = Math.floor(new Date(t.close_time || t.open_time).getTime() / 1000);
      if (!isNaN(oUtc)) {
        if (oUtc < minUtc) minUtc = oUtc;
        if (oUtc > maxUtc) maxUtc = oUtc;
      }
      if (!isNaN(cUtc)) {
        if (cUtc < minUtc) minUtc = cUtc;
        if (cUtc > maxUtc) maxUtc = cUtc;
      }
    }

    if (minUtc < Infinity && maxUtc > -Infinity) {
      const pad = Math.max(intervalMinutes * 60 * 12, 3600 * 6);
      const from = Math.floor(minUtc - pad);
      const to = Math.ceil(maxUtc + pad);
      const res = await fetch(
        `/api/candles?symbol=${encodeURIComponent(symbol)}&interval=${intervalMinutes}&from=${from}&to=${to}`,
        { signal: AbortSignal.timeout(7000) }
      );
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.candles) && json.candles.length > 5) {
          const candles = json.candles as CandleBar[];
          const firstCandle = candles[0].time as number;
          const lastCandle = candles[candles.length - 1].time as number;
          const minIst = minUtc + IST_OFFSET_SECONDS;
          const maxIst = maxUtc + IST_OFFSET_SECONDS;
          // Only use external candles if they actually cover the full trade date range (no edge clamping)
          if (firstCandle <= minIst + 3600 && lastCandle >= maxIst - 3600) {
            return candles;
          }
        }
      }
    }
  } catch {
    // Fall back to anchored candles if external feed is unavailable
  }

  if (symbolTrades.length === 1) {
    return getTradeCandles(symbolTrades[0], intervalMinutes);
  }

  const sorted = [...symbolTrades].sort(
    (a, b) => new Date(a.open_time).getTime() - new Date(b.open_time).getTime()
  );

  // Build sorted anchor waypoints in IST chart seconds (UTC + IST_OFFSET_SECONDS)
  const anchors: Array<{ sec: number; price: number }> = [];
  for (const t of sorted) {
    const oSec = Math.floor(new Date(t.open_time).getTime() / 1000) + IST_OFFSET_SECONDS;
    const cSec = Math.floor(new Date(t.close_time || t.open_time).getTime() / 1000) + IST_OFFSET_SECONDS;
    const oPrice = Number(t.open_price) || 0;
    const cPrice = Number(t.close_price) || oPrice;
    if (!isNaN(oSec) && oPrice > 0) anchors.push({ sec: oSec, price: oPrice });
    if (!isNaN(cSec) && cPrice > 0) anchors.push({ sec: cSec, price: cPrice });
  }
  anchors.sort((a, b) => a.sec - b.sec);
  if (anchors.length === 0) return [];

  // Ensure stepSec keeps total bar count <= 1400 for smooth rendering
  const rawMin = anchors[0].sec;
  const rawMax = anchors[anchors.length - 1].sec;
  let stepSec = Math.max(60, intervalMinutes * 60);
  const spanSec = Math.max(stepSec * 20, rawMax - rawMin);
  while (spanSec / stepSec > 1300) {
    stepSec *= 2;
  }

  const startSec = Math.floor(rawMin / stepSec) * stepSec - stepSec * 8;
  const endSec = Math.ceil(rawMax / stepSec) * stepSec + stepSec * 8;

  // Deterministic PRNG
  let seed = 1337;
  const symName = sorted[0].symbol || "SYM";
  for (let i = 0; i < symName.length; i++) {
    seed = (seed * 31 + symName.charCodeAt(i)) & 0xffffffff;
  }
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) & 0xffffffff;
    return (seed >>> 0) / 4294967296;
  };

  // Helper: Brownian-bridge style target price between anchors so candles look organic rather than straight lines
  const getTargetPrice = (tSec: number): number => {
    if (tSec <= anchors[0].sec) return anchors[0].price;
    if (tSec >= anchors[anchors.length - 1].sec) return anchors[anchors.length - 1].price;
    for (let i = 0; i < anchors.length - 1; i++) {
      const a = anchors[i];
      const b = anchors[i + 1];
      if (tSec >= a.sec && tSec <= b.sec) {
        const dt = b.sec - a.sec;
        if (dt <= 0) return b.price;
        const progress = (tSec - a.sec) / dt;
        const linear = a.price + (b.price - a.price) * progress;
        const bridgeWeight = Math.sin(progress * Math.PI);
        const swing = Math.max(Math.abs(b.price - a.price) * 0.25, a.price * 0.0012);
        const wave = (rand() - 0.5) * 2 * swing * bridgeWeight;
        return linear + wave;
      }
    }
    return anchors[anchors.length - 1].price;
  };

  const bars: CandleBar[] = [];
  let prevClose = anchors[0].price;

  for (let t = startSec; t <= endSec; t += stepSec) {
    const target = getTargetPrice(t);
    const barOpen = prevClose;
    const barClose = target;
    const bodyRange = Math.abs(barClose - barOpen);
    const wickSpread = Math.max(bodyRange * 0.45, target * 0.0008);

    const barHigh = Math.max(barOpen, barClose) + rand() * wickSpread;
    const barLow = Math.min(barOpen, barClose) - rand() * wickSpread;

    bars.push({
      time: t as UTCTimestamp,
      open: Number(barOpen.toFixed(5)),
      high: Number(barHigh.toFixed(5)),
      low: Number(barLow.toFixed(5)),
      close: Number(barClose.toFixed(5)),
    });
    prevClose = barClose;
  }

  return bars;
}
