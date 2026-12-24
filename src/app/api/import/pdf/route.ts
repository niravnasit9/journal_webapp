import { NextResponse } from "next/server";
import { extractText, getDocumentProxy } from "unpdf";

export const dynamic = "force-dynamic";

interface ParsedPdfTrade {
  symbol: string;
  direction: "BUY" | "SELL";
  open_price: number;
  close_price: number;
  lot_size: number;
  profit_loss: number;
  commission: number;
  swap: number;
  open_time: string;
  close_time: string;
  notes: string;
}

function normalizeDateTimeToIso(dtStr: string): string | null {
  let cleaned = dtStr.trim().replace(/\./g, "-").replace(" ", "T");
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(cleaned)) {
    cleaned += ":00";
  }
  const d = new Date(cleaned);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function parseStatementText(rawText: string): {
  trades: ParsedPdfTrade[];
  accountNumber?: string;
  currency?: string;
  summaryBalance?: number;
} {
  const text = rawText
    .replace(/\u00A0/g, " ")
    .replace(/\u2212/g, "-")
    .replace(/([+-])\s+(\d)/g, "$1$2")
    .replace(/\r/g, "\n");
  const accMatch = text.match(/Account:\s*(\d+)/i);
  const currMatch = text.match(/Currency:\s*([A-Z]{3})/i);
  const balMatch = text.match(/Balance:\s*([+-]?[\d,]+(?:\.\d+)?)/i);

  const trades: ParsedPdfTrade[] = [];
  const seen = new Set<string>();

  // Normalize line breaks: collapse whitespace inside candidate matches
  const flat = text.replace(/\s+/g, " ");

  // Pattern 1: Exness / Vanvest / MT4-style Closed Transactions:
  // <PositionID> <buy|sell> <YYYY-MM-DD HH:MM(:SS)> <Symbol> <OpenPrice> <Vol> <YYYY-MM-DD HH:MM(:SS)> <ClosePrice> <Vol2> <SL> <TP> <Commission> <Taxes> <Swap> <Profit>
  // Note: cap tail at {1,7} and stop before the summary row ("0 0 0 <Total> Deposit/Withdrawal")
  const pattern1 =
    /(\d{5,})\s+(buy|sell)\s+(\d{4}[.-]\d{2}[.-]\d{2}\s+\d{2}:\d{2}(?::\d{2})?)\s+([A-Za-z0-9._/#-]+)\s+([\d,.]+)\s+([\d,.]+)\s+(\d{4}[.-]\d{2}[.-]\d{2}\s+\d{2}:\d{2}(?::\d{2})?)\s+([\d,.]+)((?:\s+(?!\d{5,}\s+(?:buy|sell|balance|credit)\b)(?!0\s+0\s+0\s+[+-]?[\d,.]+\s+Deposit\/Withdrawal)[+-]?[\d,.]+){1,7})/gi;

  for (const m of flat.matchAll(pattern1)) {
    const posId = m[1];
    const direction = m[2].toUpperCase() === "BUY" ? "BUY" : "SELL";
    const openIso = normalizeDateTimeToIso(m[3]);
    const symbol = m[4].trim().toUpperCase();
    const openPrice = parseFloat(m[5].replace(/,/g, ""));
    const lotSize = parseFloat(m[6].replace(/,/g, ""));
    const closeIso = normalizeDateTimeToIso(m[7]);
    const closePrice = parseFloat(m[8].replace(/,/g, ""));
    const tailNums = m[9]
      .trim()
      .split(/\s+/)
      .map((n) => parseFloat(n.replace(/,/g, "")))
      .filter((n) => !Number.isNaN(n));

    if (!openIso || !closeIso || [openPrice, closePrice, lotSize].some(Number.isNaN)) {
      continue;
    }

    const profitLoss = tailNums.length > 0 ? tailNums[tailNums.length - 1] : 0;
    const swap = tailNums.length >= 2 ? tailNums[tailNums.length - 2] : 0;
    const commission =
      tailNums.length >= 4
        ? tailNums[tailNums.length - 4]
        : tailNums.length === 3
          ? tailNums[0]
          : 0;

    const key = `${posId}_${symbol}_${openIso}`;
    if (seen.has(key)) continue;
    seen.add(key);

    trades.push({
      symbol,
      direction,
      open_price: openPrice,
      close_price: closePrice,
      lot_size: lotSize,
      profit_loss: profitLoss,
      commission: Math.abs(commission) || 0,
      swap: swap || 0,
      open_time: openIso,
      close_time: closeIso,
      notes: `Imported from PDF Statement (#${posId})`,
    });
  }

  // Pattern 2: Standard MetaTrader 5 Positions PDF:
  // <YYYY.MM.DD HH:MM(:SS)> <PositionID> <Symbol> <buy|sell> <Vol> <OpenPrice> [SL] [TP] <YYYY.MM.DD HH:MM(:SS)> <ClosePrice> <Comm> <Swap> <Profit>
  if (trades.length === 0) {
    const pattern2 =
      /(\d{4}[.-]\d{2}[.-]\d{2}\s+\d{2}:\d{2}(?::\d{2})?)\s+(\d{5,})\s+([A-Za-z0-9._/#-]+)\s+(buy|sell)\s+([\d,.]+)\s+([\d,.]+)(?:\s+[\d,.]+){0,2}\s+(\d{4}[.-]\d{2}[.-]\d{2}\s+\d{2}:\d{2}(?::\d{2})?)\s+([\d,.]+)((?:\s+(?!\d{4}[.-]\d{2}[.-]\d{2}\s+\d{2}:\d{2})[+-]?[\d,.]+){1,5})/gi;

    for (const m of flat.matchAll(pattern2)) {
      const openIso = normalizeDateTimeToIso(m[1]);
      const posId = m[2];
      const symbol = m[3].trim().toUpperCase();
      const direction = m[4].toUpperCase() === "BUY" ? "BUY" : "SELL";
      const lotSize = parseFloat(m[5].replace(/,/g, ""));
      const openPrice = parseFloat(m[6].replace(/,/g, ""));
      const closeIso = normalizeDateTimeToIso(m[7]);
      const closePrice = parseFloat(m[8].replace(/,/g, ""));
      const tailNums = m[9]
        .trim()
        .split(/\s+/)
        .map((n) => parseFloat(n.replace(/,/g, "")))
        .filter((n) => !Number.isNaN(n));

      if (!openIso || !closeIso || [openPrice, closePrice, lotSize].some(Number.isNaN)) {
        continue;
      }

      const profitLoss = tailNums.length > 0 ? tailNums[tailNums.length - 1] : 0;
      const swap = tailNums.length >= 2 ? tailNums[tailNums.length - 2] : 0;
      const commission = tailNums.length >= 3 ? tailNums[tailNums.length - 3] : 0;

      const key = `${posId}_${symbol}_${openIso}`;
      if (seen.has(key)) continue;
      seen.add(key);

      trades.push({
        symbol,
        direction,
        open_price: openPrice,
        close_price: closePrice,
        lot_size: lotSize,
        profit_loss: profitLoss,
        commission: Math.abs(commission) ? commission : 0,
        swap: swap || 0,
        open_time: openIso,
        close_time: closeIso,
        notes: `Imported from PDF Statement (#${posId})`,
      });
    }
  }

  return {
    trades,
    accountNumber: accMatch?.[1],
    currency: currMatch?.[1],
    summaryBalance: balMatch ? parseFloat(balMatch[1].replace(/,/g, "")) : undefined,
  };
}

export async function POST(req: Request) {
  try {
    const formData = await req.formData();
    const file = formData.get("file");

    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: "No PDF file uploaded" }, { status: 400 });
    }

    const arrayBuffer = await file.arrayBuffer();
    const pdf = await getDocumentProxy(new Uint8Array(arrayBuffer));
    const { text } = await extractText(pdf, { mergePages: true });

    const parsed = parseStatementText(String(text || ""));
    if (parsed.trades.length === 0) {
      return NextResponse.json(
        {
          error:
            "No closed trades found in this PDF statement. Make sure it contains Closed Transactions / Positions.",
        },
        { status: 422 }
      );
    }

    return NextResponse.json({
      success: true,
      ...parsed,
    });
  } catch (err: any) {
    console.error("PDF statement parse error:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to parse PDF statement" },
      { status: 500 }
    );
  }
}
