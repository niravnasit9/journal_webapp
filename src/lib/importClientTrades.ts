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

function normalizeSymBase(sym?: string): string {
  return (sym || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .replace(/M$/, "");
}

function toMs(raw?: string): number {
  if (!raw) return 0;
  const ms = new Date(raw).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

function extractTicketFromNotes(notes?: string): string | null {
  if (!notes) return null;
  const m = notes.match(/#(\d{5,})/);
  return m ? m[1] : null;
}

export interface CheckedImportItem {
  index: number;
  trade: GlobalTradeImportInput;
  isDuplicate: boolean;
  matchReason?: string;
  existingTradeId?: string;
  existingPnl?: number;
}

/**
 * Checks parsed trades against existing account trades (both standalone and inside combined_entries)
 * and flags any likely duplicates for user review.
 */
export async function checkImportDuplicatesClient(
  accountId: string,
  trades: GlobalTradeImportInput[]
): Promise<CheckedImportItem[]> {
  if (!accountId || !trades || trades.length === 0) return [];

  const existingSnap = await getDocs(
    query(collection(db, "trades"), where("account_id", "==", accountId))
  );

  const existingEntries: Array<{
    docId?: string;
    ticket?: string | null;
    symBase: string;
    dir: string;
    openMs: number;
    closePrice: number;
    openPrice: number;
    pnl: number;
    label: string;
  }> = [];

  existingSnap.docs.forEach((d) => {
    const data = d.data() as TradeDoc;
    const symBase = normalizeSymBase(data.symbol);
    const dir = (data.direction || "BUY").toUpperCase();
    existingEntries.push({
      docId: d.id,
      ticket: extractTicketFromNotes(data.notes),
      symBase,
      dir,
      openMs: toMs(data.open_time),
      closePrice: Number(data.close_price || 0),
      openPrice: Number(data.open_price || 0),
      pnl: Number(data.profit_loss || 0),
      label: `${data.symbol} (${data.direction})`,
    });

    if (Array.isArray(data.combined_entries)) {
      data.combined_entries.forEach((entry) => {
        existingEntries.push({
          ticket: extractTicketFromNotes(entry.notes),
          symBase,
          dir,
          openMs: toMs(entry.open_time),
          closePrice: Number(entry.close_price || 0),
          openPrice: Number(entry.open_price || 0),
          pnl: Number(entry.profit_loss || 0),
          label: `${data.symbol} (Combined)`,
        });
      });
    }
  });

  const seenBatch: typeof existingEntries = [];

  return trades.map((t, index) => {
    const symBase = normalizeSymBase(t.symbol);
    const dir = (t.direction || "BUY").toUpperCase();
    const openMs = toMs(t.open_time);
    const closePrice = Number(t.close_price || 0);
    const openPrice = Number(t.open_price || 0);
    const pnl = Number(t.profit_loss || 0);
    const ticket = extractTicketFromNotes(t.notes);

    const matchesExisting = (e: (typeof existingEntries)[number]) => {
      if (ticket && e.ticket) {
        return ticket === e.ticket;
      }
      const symMatch =
        e.symBase === symBase ||
        (symBase.length >= 3 && e.symBase.startsWith(symBase)) ||
        (e.symBase.length >= 3 && symBase.startsWith(e.symBase));
      if (!symMatch || e.dir !== dir) return false;
      // Require exact timestamp (within 5 seconds) + matching open & close price so pyramided entries 1m apart stay distinct
      const timeClose = openMs > 0 && e.openMs > 0 && Math.abs(openMs - e.openMs) <= 5000;
      if (!timeClose) return false;
      const openMatch = Math.abs(e.openPrice - openPrice) < 0.001;
      const closeMatch = Math.abs(e.closePrice - closePrice) < 0.001;
      return openMatch && closeMatch;
    };

    const hitDb = existingEntries.find(matchesExisting);
    const hitBatch = seenBatch.find(matchesExisting);

    if (!hitBatch) {
      seenBatch.push({ ticket, symBase, dir, openMs, closePrice, openPrice, pnl, label: t.symbol });
    }

    if (hitDb) {
      return {
        index,
        trade: t,
        isDuplicate: true,
        matchReason: hitDb.docId
          ? `Already in account (${hitDb.label} • P/L: ${hitDb.pnl.toFixed(2)})`
          : `Already in account (${hitDb.label})`,
        existingTradeId: hitDb.docId,
        existingPnl: hitDb.pnl,
      };
    }
    if (hitBatch) {
      return {
        index,
        trade: t,
        isDuplicate: true,
        matchReason: "Repeated in pasted/uploaded list",
      };
    }
    return { index, trade: t, isDuplicate: false };
  });
}

function normalizeSecKey(raw?: string): string {
  if (!raw) return "";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw).trim();
  return d.toISOString().slice(0, 19); // YYYY-MM-DDTHH:MM:SS
}

function buildTradeKeys(
  symbol: string,
  openTime: string,
  direction: string,
  closePrice: number,
  openPrice?: number,
  size?: number
): string[] {
  const sym = (symbol || "").toUpperCase().trim();
  const dir = (direction || "BUY").toUpperCase().trim();
  const sec = normalizeSecKey(openTime);
  const cp = Number(closePrice || 0).toFixed(5);
  const keys = [`${sym}_${sec}_${dir}_${cp}`];
  if (openPrice !== undefined && size !== undefined) {
    keys.push(`${sym}_${sec}_${dir}_${Number(openPrice).toFixed(5)}_${Number(size).toFixed(4)}`);
  }
  return keys;
}

/**
 * Imports bulk global/pasted trades using the authenticated client Firestore session
 * so Firestore security rules (`request.auth.uid == owner_uid`) are satisfied.
 */
export async function importBulkGlobalTradesClient(
  accountId: string,
  trades: GlobalTradeImportInput[],
  options?: { skipDedup?: boolean }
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
    const existingKeys = new Set<string>();
    existingSnap.docs.forEach((d) => {
      const data = d.data() as TradeDoc;
      buildTradeKeys(
        data.symbol,
        data.open_time,
        data.direction,
        data.close_price,
        data.open_price,
        Number((data as any).quantity ?? data.lot_size ?? 0)
      ).forEach((k) => existingKeys.add(k));

      // Also index every entry already merged inside combined_entries so combined trades are never re-imported
      if (Array.isArray(data.combined_entries)) {
        data.combined_entries.forEach((entry) => {
          buildTradeKeys(
            data.symbol,
            entry.open_time,
            data.direction,
            entry.close_price,
            entry.open_price,
            entry.size
          ).forEach((k) => existingKeys.add(k));
        });
      }
    });

    const seenIncoming = new Set<string>();
    const newTrades = options?.skipDedup
      ? trades
      : trades.filter((t) => {
          const candidateKeys = buildTradeKeys(
            t.symbol,
            t.open_time,
            t.direction,
            t.close_price,
            t.open_price,
            t.lot_size
          );
          if (candidateKeys.some((k) => existingKeys.has(k) || seenIncoming.has(k))) {
            return false;
          }
          candidateKeys.forEach((k) => seenIncoming.add(k));
          return true;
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
        const comm = Math.abs(Number(t.commission) || 0);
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
      error: error.message || "Failed to import trades.",
    };
  }
}

/**
 * Updates existing standalone trades with accurate P/L, prices, lots, and timestamps
 * from a fresh statement, and recalculates account balance from initial_balance + all trades.
 */
export async function updateExistingTradesClient(
  accountId: string,
  updates: Array<{ id: string; trade: GlobalTradeImportInput }>
): Promise<{ success: boolean; count: number; error?: string }> {
  try {
    if (!accountId || !updates || updates.length === 0) {
      return { success: true, count: 0 };
    }

    const CHUNK = 400;
    for (let i = 0; i < updates.length; i += CHUNK) {
      const batch = writeBatch(db);
      const slice = updates.slice(i, i + CHUNK);
      for (const { id, trade } of slice) {
        const ref = doc(db, "trades", id);
        batch.update(ref, {
          open_price: Number(trade.open_price) || 0,
          close_price: Number(trade.close_price) || 0,
          lot_size: Number(trade.lot_size) || 0.01,
          profit_loss: Number(trade.profit_loss) || 0,
          commission: Math.abs(Number(trade.commission) || 0),
          swap: Number(trade.swap) || 0,
          open_time: trade.open_time,
          close_time: trade.close_time,
        });
      }
      await batch.commit();
    }

    // Recalculate account balance cleanly from initial_balance + sum of all trades
    const accRef = doc(db, "accounts", accountId);
    const [accSnap, allTradesSnap] = await Promise.all([
      getDoc(accRef),
      getDocs(query(collection(db, "trades"), where("account_id", "==", accountId))),
    ]);

    if (accSnap.exists()) {
      const accData = accSnap.data() as AccountDoc;
      const isDom = accData.market_type === "DOMESTIC" || accData.currency === "INR";
      let totalNet = 0;
      allTradesSnap.docs.forEach((d) => {
        const t = d.data() as TradeDoc;
        totalNet += isDom
          ? Number((t as any).net_pnl ?? t.profit_loss ?? 0)
          : Number(t.profit_loss || 0) - Number(t.commission || 0) + Number(t.swap || 0);
      });
      const newBal = Number(((accData.initial_balance || 0) + totalNet).toFixed(2));
      const b = writeBatch(db);
      b.update(accRef, {
        current_balance: newBal,
        current_equity: newBal,
        last_synced_at: new Date().toISOString(),
      });
      await b.commit();
    }

    return { success: true, count: updates.length };
  } catch (err: any) {
    return {
      success: false,
      count: 0,
      error: err?.message || "Failed to update existing trades",
    };
  }
}
