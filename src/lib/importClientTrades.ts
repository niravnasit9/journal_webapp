import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  writeBatch,
} from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import { AccountDoc, TradeDoc } from "@/lib/firebase/schema";

export interface GlobalTradeImportInput {
  symbol: string;
  direction: "BUY" | "SELL";
  open_price: number;
  close_price: number;
  lot_size: number;
  profit_loss: number;
  open_time: string;
  close_time: string;
  commission?: number;
  swap?: number;
  notes?: string;
}

/**
 * Imports bulk global/pasted trades using the authenticated client Firestore session
 * so Firestore security rules (`request.auth.uid == owner_uid`) are satisfied.
 */
export async function importBulkGlobalTradesClient(
  accountId: string,
  trades: GlobalTradeImportInput[]
): Promise<{ success: boolean; count: number; message?: string; error?: string }> {
  try {
    if (!accountId || !trades || trades.length === 0) {
      return { success: false, count: 0, error: "No valid trades to import." };
    }

    const accountRef = doc(db, "accounts", accountId);
    const accountSnap = await getDoc(accountRef);
    if (!accountSnap.exists()) {
      return { success: false, count: 0, error: "Account not found." };
    }

    const existingSnap = await getDocs(
      query(collection(db, "trades"), where("account_id", "==", accountId))
    );
    const existingKeys = new Set(
      existingSnap.docs.map((d) => {
        const data = d.data();
        return `${data.symbol}_${data.open_time}_${data.direction}_${data.close_price}`;
      })
    );

    const newTrades = trades.filter((t) => {
      const key = `${t.symbol.toUpperCase()}_${t.open_time}_${t.direction}_${t.close_price}`;
      return !existingKeys.has(key);
    });

    if (newTrades.length === 0) {
      return {
        success: true,
        count: 0,
        message: "All trades are already imported.",
      };
    }

    let addedPnl = 0;
    const CHUNK = 400;
    for (let i = 0; i < newTrades.length; i += CHUNK) {
      const batch = writeBatch(db);
      const slice = newTrades.slice(i, i + CHUNK);

      for (const t of slice) {
        const ref = doc(collection(db, "trades"));
        const pnl = Number(t.profit_loss) || 0;
        const comm = Number(t.commission) || 0;
        const swapVal = Number(t.swap) || 0;
        addedPnl += pnl - comm + swapVal;

        const docData: TradeDoc = {
          id: ref.id,
          account_id: accountId,
          symbol: t.symbol.toUpperCase(),
          direction: t.direction,
          lot_size: Number(t.lot_size) || 0.01,
          open_price: Number(t.open_price) || 0,
          close_price: Number(t.close_price) || 0,
          open_time: t.open_time,
          close_time: t.close_time,
          pips: 0,
          profit_loss: pnl,
          commission: comm,
          swap: swapVal,
          strategy_id: "",
          notes: t.notes || "Imported via Paste / CSV",
          screenshot_url: "",
          mistake_tags: [],
        };

        batch.set(ref, docData);
      }

      if (i + CHUNK >= newTrades.length) {
        const accData = accountSnap.data() as AccountDoc;
        const newBal = (accData.current_balance || 0) + addedPnl;
        batch.update(accountRef, {
          current_balance: newBal,
          current_equity: newBal,
          last_synced_at: new Date().toISOString(),
        });
      }

      await batch.commit();
    }

    return { success: true, count: newTrades.length };
  } catch (error: any) {
    console.error("Error bulk importing trades:", error);
    return {
      success: false,
      count: 0,
      error: error?.message || "Failed to import trades.",
    };
  }
}
