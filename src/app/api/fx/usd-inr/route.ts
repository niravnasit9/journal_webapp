import { NextResponse } from "next/server";

export const revalidate = 3600; // Cache live FX rate for 1 hour

const FALLBACK_USD_INR = 85;

export async function GET() {
  const providers = [
    async () => {
      const res = await fetch("https://open.er-api.com/v6/latest/USD", {
        next: { revalidate: 3600 },
      });
      if (!res.ok) return null;
      const data = await res.json();
      const rate = data?.rates?.INR;
      return typeof rate === "number" && rate > 40 && rate < 200 ? rate : null;
    },
    async () => {
      const res = await fetch("https://api.frankfurter.app/latest?from=USD&to=INR", {
        next: { revalidate: 3600 },
      });
      if (!res.ok) return null;
      const data = await res.json();
      const rate = data?.rates?.INR;
      return typeof rate === "number" && rate > 40 && rate < 200 ? rate : null;
    },
  ];

  for (const provider of providers) {
    try {
      const rate = await provider();
      if (rate !== null) {
        return NextResponse.json({
          base: "USD",
          target: "INR",
          rate: Number(rate.toFixed(2)),
          source: "live",
          updatedAt: new Date().toISOString(),
        });
      }
    } catch {
      // Try next provider
    }
  }

  return NextResponse.json({
    base: "USD",
    target: "INR",
    rate: FALLBACK_USD_INR,
    source: "fallback",
    updatedAt: new Date().toISOString(),
  });
}
