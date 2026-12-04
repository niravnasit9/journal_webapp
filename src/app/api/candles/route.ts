import { NextRequest, NextResponse } from "next/server";

const IST_OFFSET_SECONDS = 5.5 * 3600;

function mapSymbol(symbol: string): { provider: "binance" | "yahoo"; ticker: string } {
  const s = symbol.toUpperCase().replace(/[^A-Z0-9]/g, "");

  if (s.includes("BTC")) return { provider: "binance", ticker: "BTCUSDT" };
  if (s.includes("ETH")) return { provider: "binance", ticker: "ETHUSDT" };
  if (s.includes("SOL")) return { provider: "binance", ticker: "SOLUSDT" };

  if (s.startsWith("XAU") || s.includes("GOLD")) return { provider: "yahoo", ticker: "GC=F" };
  if (s.startsWith("XAG") || s.includes("SILVER")) return { provider: "yahoo", ticker: "SI=F" };
  if (s.includes("NDX") || s.includes("NAS100") || s.includes("USTEC")) return { provider: "yahoo", ticker: "^NDX" };
  if (s.includes("US30") || s.includes("DJI")) return { provider: "yahoo", ticker: "^DJI" };
  if (s.includes("SPX") || s.includes("SP500")) return { provider: "yahoo", ticker: "^GSPC" };
  if (s.includes("OIL") || s.includes("WTI")) return { provider: "yahoo", ticker: "CL=F" };

  if (s.length === 6) return { provider: "yahoo", ticker: `${s}=X` };
  return { provider: "yahoo", ticker: s };
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const symbol = searchParams.get("symbol") || "BTCUSD";
    const intervalMins = Number(searchParams.get("interval") || "60");
    const fromSec = Number(searchParams.get("from") || "0");
    const toSec = Number(searchParams.get("to") || "0");

    const { provider, ticker } = mapSymbol(symbol);

    if (provider === "binance") {
      const intervalMap: Record<number, string> = {
        1: "1m",
        5: "5m",
        15: "15m",
        60: "1h",
        240: "4h",
      };
      const intervalStr = intervalMap[intervalMins] || "1h";
      const params = new URLSearchParams({
        symbol: ticker,
        interval: intervalStr,
        limit: "1000",
      });
      if (fromSec > 0) params.set("startTime", String(fromSec * 1000));
      if (toSec > 0) params.set("endTime", String(toSec * 1000));

      const res = await fetch(`https://api.binance.com/api/v3/klines?${params.toString()}`, {
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const raw = await res.json();
        if (Array.isArray(raw) && raw.length > 0) {
          const candles = raw.map((k: any) => ({
            time: Math.floor(k[0] / 1000) + IST_OFFSET_SECONDS,
            open: parseFloat(k[1]),
            high: parseFloat(k[2]),
            low: parseFloat(k[3]),
            close: parseFloat(k[4]),
          }));
          return NextResponse.json({ success: true, source: "binance", candles });
        }
      }
    }

    // Yahoo Finance v8 Chart API (Forex, Gold, Silver, Indices)
    const yahooIntervalMap: Record<number, string> = {
      1: "1m",
      5: "5m",
      15: "15m",
      60: "60m",
      240: "60m",
    };
    const yInterval = yahooIntervalMap[intervalMins] || "60m";
    const period1 = fromSec > 0 ? Math.floor(fromSec) : Math.floor(Date.now() / 1000) - 30 * 86400;
    const period2 = toSec > 0 ? Math.ceil(toSec) : Math.floor(Date.now() / 1000);

    const yUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
      ticker
    )}?period1=${period1}&period2=${period2}&interval=${yInterval}`;

    const yRes = await fetch(yUrl, {
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(6000),
    });

    if (yRes.ok) {
      const yJson = await yRes.json();
      const result = yJson?.chart?.result?.[0];
      const timestamps: number[] = result?.timestamp || [];
      const quote = result?.indicators?.quote?.[0] || {};
      const opens: number[] = quote.open || [];
      const highs: number[] = quote.high || [];
      const lows: number[] = quote.low || [];
      const closes: number[] = quote.close || [];

      const candles: Array<{ time: number; open: number; high: number; low: number; close: number }> = [];
      for (let i = 0; i < timestamps.length; i++) {
        const o = opens[i];
        const h = highs[i];
        const l = lows[i];
        const c = closes[i];
        if (o == null || h == null || l == null || c == null) continue;
        candles.push({
          time: timestamps[i] + IST_OFFSET_SECONDS,
          open: Number(o.toFixed(5)),
          high: Number(h.toFixed(5)),
          low: Number(l.toFixed(5)),
          close: Number(c.toFixed(5)),
        });
      }

      if (candles.length > 0) {
        return NextResponse.json({ success: true, source: "yahoo", candles });
      }
    }

    return NextResponse.json({ success: false, candles: [] });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message, candles: [] });
  }
}
