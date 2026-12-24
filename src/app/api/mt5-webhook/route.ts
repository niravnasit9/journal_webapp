import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { collection, doc, getDoc, getDocs, query, where, writeBatch } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import { getAdminFirestore } from "@/lib/firebase/serverAuth";
import { TradeDoc } from "@/lib/firebase/schema";

// This is the secret key your EA must send to authenticate.
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET;

function safeSecretEquals(provided: string, expected: string): boolean {
  const providedDigest = crypto.createHash("sha256").update(provided).digest();
  const expectedDigest = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(providedDigest, expectedDigest);
}

export async function POST(req: NextRequest) {
  try {
    // 1. Authenticate Request (constant-time comparison)
    if (!WEBHOOK_SECRET) {
      return NextResponse.json(
        { success: false, error: "Webhook secret is not configured on the server." },
        { status: 500 }
      );
    }
    const authHeader = req.headers.get("X-API-KEY");
    if (!authHeader || !safeSecretEquals(authHeader, WEBHOOK_SECRET)) {
      return NextResponse.json({ success: false, error: "Unauthorized. Invalid X-API-KEY." }, { status: 401 });
    }

    // 2. Parse & Validate Payload
    const body = await req.json();
    const { account_id, balance, equity, initial_balance, currency, trades } = body || {};

    if (!account_id || typeof account_id !== "string" || !/^[A-Za-z0-9_-]{3,128}$/.test(account_id)) {
      return NextResponse.json({ success: false, error: "Invalid or missing account_id" }, { status: 400 });
    }

    if (trades !== undefined && !Array.isArray(trades)) {
      return NextResponse.json({ success: false, error: "trades must be an array" }, { status: 400 });
    }

    if (Array.isArray(trades) && trades.length > 499) {
      return NextResponse.json(
        { success: false, error: "Batch too large. Maximum 499 trades per webhook request." },
        { status: 413 }
      );
    }

    const adminDb = getAdminFirestore();
    let syncedCount = 0;

    if (adminDb) {
      const existingAccTrades = await adminDb
        .collection("trades")
        .where("account_id", "==", account_id)
        .get();
      const combinedIds = new Set<string>();
      existingAccTrades.docs.forEach((d) => {
        const ce = d.data()?.combined_entries;
        if (Array.isArray(ce)) {
          ce.forEach((entry: any) => {
            if (entry?.id) combinedIds.add(String(entry.id));
          });
        }
      });

      const batch = adminDb.batch();

      if (Array.isArray(trades)) {
        for (const trade of trades) {
          if (!trade || (typeof trade.ticket !== "string" && typeof trade.ticket !== "number")) {
            continue;
          }
          const ticketStr = String(trade.ticket).replace(/[^A-Za-z0-9_-]/g, "");
          if (!ticketStr) continue;

          const tradeId = `mt5_${ticketStr}`;
          if (combinedIds.has(tradeId)) continue; // Already combined into a grouped trade
          const tradeRef = adminDb.collection("trades").doc(tradeId);
          const existingSnap = await tradeRef.get();

          const newTrade: Partial<TradeDoc> = {
            id: tradeId,
            account_id,
            symbol: typeof trade.symbol === "string" ? trade.symbol.slice(0, 32) : "UNKNOWN",
            direction: trade.type === 0 ? "BUY" : "SELL",
            lot_size: Number.isFinite(Number(trade.volume)) ? Number(trade.volume) : 0,
            open_price: Number.isFinite(Number(trade.price_open)) ? Number(trade.price_open) : 0,
            close_price: Number.isFinite(Number(trade.price_close)) ? Number(trade.price_close) : 0,
            open_time: String(trade.time_open || ""),
            close_time: String(trade.time_close || ""),
            pips: 0,
            profit_loss: Number.isFinite(Number(trade.profit)) ? Number(trade.profit) : 0,
            commission: Number.isFinite(Number(trade.commission)) ? Number(trade.commission) : 0,
            swap: Number.isFinite(Number(trade.swap)) ? Number(trade.swap) : 0,
          };

          if (!existingSnap.exists) {
            newTrade.strategy_id = "";
            newTrade.notes = "Synced via EA";
            newTrade.screenshot_url = "";
            newTrade.mistake_tags = [];
          }

          batch.set(tradeRef, newTrade, { merge: true });
          syncedCount++;
        }
      }

      const accountRef = adminDb.collection("accounts").doc(account_id);
      const accountSnap = await accountRef.get();
      const existingInit = accountSnap.exists ? Number(accountSnap.data()?.initial_balance || 0) : 0;

      let computedInitial = initial_balance !== undefined ? Number(initial_balance) : existingInit;
      if (computedInitial <= 0 && balance !== undefined) {
        const tradesNetPnl = Array.isArray(trades)
          ? trades.reduce((sum: number, t: any) => sum + Number(t.profit || 0) + Number(t.commission || 0) + Number(t.swap || 0), 0)
          : 0;
        computedInitial = Math.max(0, Number(balance) - tradesNetPnl);
      }

      const accountUpdate: Record<string, any> = {
        current_balance: Number.isFinite(Number(balance)) ? Number(balance) : 0,
        current_equity: Number.isFinite(Number(equity)) ? Number(equity) : (Number.isFinite(Number(balance)) ? Number(balance) : 0),
        last_synced_at: new Date().toISOString(),
      };
      if (computedInitial > 0 && existingInit <= 0) {
        accountUpdate.initial_balance = Number(computedInitial.toFixed(2));
      }
      if (currency) {
        accountUpdate.currency = currency === "INR" ? "INR" : "USD";
      }

      batch.set(accountRef, accountUpdate, { merge: true });
      await batch.commit();

      return NextResponse.json({
        success: true,
        message: `Successfully synced ${syncedCount} trades`,
        balance,
      });
    }

    // Fallback using client SDK when firebase-admin credentials are not configured
    const existingAccSnap = await getDocs(
      query(collection(db, "trades"), where("account_id", "==", account_id))
    ).catch(() => null);
    const fallbackCombinedIds = new Set<string>();
    existingAccSnap?.docs.forEach((d: any) => {
      const ce = d.data()?.combined_entries;
      if (Array.isArray(ce)) {
        ce.forEach((entry: any) => {
          if (entry?.id) fallbackCombinedIds.add(String(entry.id));
        });
      }
    });

    const batch = writeBatch(db);

    if (Array.isArray(trades)) {
      for (const trade of trades) {
        if (!trade || (typeof trade.ticket !== "string" && typeof trade.ticket !== "number")) {
          continue;
        }
        const ticketStr = String(trade.ticket).replace(/[^A-Za-z0-9_-]/g, "");
        if (!ticketStr) continue;
        if (fallbackCombinedIds.has(`mt5_${ticketStr}`)) continue;

        const tradeRef = doc(db, "trades", `mt5_${ticketStr}`);
        const newTrade: TradeDoc = {
          id: `mt5_${ticketStr}`,
          account_id,
          symbol: typeof trade.symbol === "string" ? trade.symbol.slice(0, 32) : "UNKNOWN",
          direction: trade.type === 0 ? "BUY" : "SELL",
          lot_size: Number.isFinite(Number(trade.volume)) ? Number(trade.volume) : 0,
          open_price: Number.isFinite(Number(trade.price_open)) ? Number(trade.price_open) : 0,
          close_price: Number.isFinite(Number(trade.price_close)) ? Number(trade.price_close) : 0,
          open_time: String(trade.time_open || ""),
          close_time: String(trade.time_close || ""),
          pips: 0,
          profit_loss: Number.isFinite(Number(trade.profit)) ? Number(trade.profit) : 0,
          commission: Number.isFinite(Number(trade.commission)) ? Number(trade.commission) : 0,
          swap: Number.isFinite(Number(trade.swap)) ? Number(trade.swap) : 0,
          strategy_id: "",
          notes: "Synced via EA",
          screenshot_url: "",
          mistake_tags: [],
        };

        batch.set(tradeRef, newTrade, { merge: true });
        syncedCount++;
      }
    }

    const accountRef = doc(db, "accounts", account_id);
    const accountSnap = await getDoc(accountRef);
    const existingInit = accountSnap.exists() ? Number(accountSnap.data()?.initial_balance || 0) : 0;

    let computedInitial = initial_balance !== undefined ? Number(initial_balance) : existingInit;
    if (computedInitial <= 0 && balance !== undefined) {
      const tradesNetPnl = Array.isArray(trades)
        ? trades.reduce((sum: number, t: any) => sum + Number(t.profit || 0) + Number(t.commission || 0) + Number(t.swap || 0), 0)
        : 0;
      computedInitial = Math.max(0, Number(balance) - tradesNetPnl);
    }

    const accountUpdate: Record<string, any> = {
      current_balance: Number.isFinite(Number(balance)) ? Number(balance) : 0,
      current_equity: Number.isFinite(Number(equity)) ? Number(equity) : (Number.isFinite(Number(balance)) ? Number(balance) : 0),
      last_synced_at: new Date().toISOString(),
    };
    if (computedInitial > 0 && existingInit <= 0) {
      accountUpdate.initial_balance = Number(computedInitial.toFixed(2));
    }
    if (currency) {
      accountUpdate.currency = currency === "INR" ? "INR" : "USD";
    }

    batch.set(accountRef, accountUpdate, { merge: true });
    await batch.commit();

    return NextResponse.json({
      success: true,
      message: `Successfully synced ${syncedCount} trades`,
      balance,
    });
  } catch (error) {
    console.error("Webhook Error:", error);
    return NextResponse.json({ success: false, error: "Webhook processing failed." }, { status: 500 });
  }
}
