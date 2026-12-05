import { db } from "@/lib/firebase/config";
import { CombinedTradeEntry, TradeDoc } from "@/lib/firebase/schema";
import { doc, writeBatch } from "firebase/firestore";

export interface CombineTradesResult {
  updatedPrimary: TradeDoc;
  deletedIds: string[];
}

/**
 * Validates and merges 2+ pyramided trades (same account, symbol, direction) into 1 trade.
 * Persists via Firestore writeBatch unless `demoOnly` is true.
 */
export async function combineTradesGroup(
  picked: TradeDoc[],
  isDomestic: boolean,
  demoOnly: boolean
): Promise<CombineTradesResult> {
  if (picked.length < 2) {
    throw new Error("Select at least 2 pyramided trades to combine.");
  }

  const first = picked[0];
  const sameAccount = picked.every((t) => t.account_id === first.account_id);
  const sameSymbol = picked.every((t) => t.symbol === first.symbol);
  const sameDirection = picked.every((t) => t.direction === first.direction);

  if (!sameAccount || !sameSymbol || !sameDirection) {
    throw new Error(
      "Select trades from the same Account, Symbol, and Direction (BUY/SELL) to combine."
    );
  }

  const sorted = [...picked].sort(
    (a, b) => new Date(a.open_time).getTime() - new Date(b.open_time).getTime()
  );
  const primary = sorted[0];
  const others = sorted.slice(1);

  let totalWeight = 0;
  let weightedOpen = 0;
  let weightedClose = 0;
  let sumLotSize = 0;
  let sumQuantity = 0;
  let sumLots = 0;
  let sumUnits = 0;
  let sumProfitLoss = 0;
  let sumCommission = 0;
  let sumSwap = 0;
  let sumPips = 0;
  let sumGrossPnl = 0;
  let sumNetPnl = 0;
  let sumTaxes = 0;

  let earliestOpen = new Date(primary.open_time).getTime();
  let latestClose = new Date(primary.close_time).getTime();
  const combinedEntries: CombinedTradeEntry[] = [];

  sorted.forEach((t) => {
    const w =
      Number((t as any).units ?? t.quantity ?? (t as any).lots ?? t.lot_size ?? 1) || 1;
    totalWeight += w;
    weightedOpen += (t.open_price || 0) * w;
    weightedClose += (t.close_price || 0) * w;

    if (Array.isArray(t.combined_entries) && t.combined_entries.length > 0) {
      combinedEntries.push(...t.combined_entries);
    } else {
      combinedEntries.push({
        id: t.id,
        open_time: t.open_time,
        close_time: t.close_time,
        open_price: t.open_price,
        close_price: t.close_price,
        size: Number((t as any).units ?? t.quantity ?? (t as any).lots ?? t.lot_size ?? 0),
        profit_loss: Number(t.profit_loss || 0),
        ...(isDomestic
          ? { net_pnl: Number((t as any).net_pnl ?? t.profit_loss ?? 0) }
          : {}),
        commission: Number(t.commission || 0),
        ...(t.notes ? { notes: t.notes } : {}),
      });
    }

    sumLotSize += Number(t.lot_size || 0);
    sumQuantity += Number(t.quantity || 0);
    sumLots += Number((t as any).lots || 0);
    sumUnits += Number((t as any).units || 0);

    sumProfitLoss += Number(t.profit_loss || 0);
    sumCommission += Number(t.commission || 0);
    sumSwap += Number(t.swap || 0);
    sumPips += Number(t.pips || 0);
    sumGrossPnl += Number((t as any).gross_pnl ?? t.profit_loss ?? 0);
    sumNetPnl += Number((t as any).net_pnl ?? t.profit_loss ?? 0);
    sumTaxes += Number((t as any).total_taxes || 0);

    const oMs = new Date(t.open_time).getTime();
    const cMs = new Date(t.close_time).getTime();
    if (!isNaN(oMs) && oMs < earliestOpen) earliestOpen = oMs;
    if (!isNaN(cMs) && cMs > latestClose) latestClose = cMs;
  });

  combinedEntries.sort(
    (a, b) => new Date(a.open_time).getTime() - new Date(b.open_time).getTime()
  );

  const mergedNotes = sorted
    .map((t) => (t.notes || "").trim())
    .filter(Boolean)
    .join(" | ");
  const combinedNoteTag = `[Combined ${combinedEntries.length} entries]`;
  const finalNotes = mergedNotes
    ? mergedNotes.includes("[Combined")
      ? mergedNotes
      : `${mergedNotes} ${combinedNoteTag}`
    : combinedNoteTag;

  const mergedPatch: Partial<TradeDoc> = {
    open_time: new Date(earliestOpen).toISOString(),
    close_time: new Date(latestClose).toISOString(),
    open_price: totalWeight > 0 ? weightedOpen / totalWeight : primary.open_price,
    close_price: totalWeight > 0 ? weightedClose / totalWeight : primary.close_price,
    profit_loss: Number(sumProfitLoss.toFixed(2)),
    commission: Number(sumCommission.toFixed(2)),
    swap: Number(sumSwap.toFixed(2)),
    notes: finalNotes,
    combined_entries: combinedEntries,
    strategy_id:
      sorted.find((t) => t.strategy_id)?.strategy_id ?? primary.strategy_id ?? null,
    used_indicator: sorted.some((t) => t.used_indicator),
    ...(sumLotSize > 0 ? { lot_size: Number(sumLotSize.toFixed(4)) } : {}),
    ...(sumQuantity > 0 ? { quantity: sumQuantity } : {}),
    ...(sumLots > 0 ? { lots: sumLots } : {}),
    ...(sumUnits > 0 ? { units: sumUnits } : {}),
    ...(sumPips !== 0 ? { pips: Number(sumPips.toFixed(1)) } : {}),
    ...(isDomestic
      ? {
          gross_pnl: Number(sumGrossPnl.toFixed(2)),
          net_pnl: Number(sumNetPnl.toFixed(2)),
          total_taxes: Number(sumTaxes.toFixed(2)),
        }
      : {}),
  };

  const updatedPrimary: TradeDoc = { ...primary, ...mergedPatch };
  const deletedIds = others.map((o) => o.id);

  if (!demoOnly) {
    const batch = writeBatch(db);
    batch.update(doc(db, "trades", primary.id), mergedPatch as any);
    others.forEach((o) => batch.delete(doc(db, "trades", o.id)));
    await batch.commit();
  }

  return { updatedPrimary, deletedIds };
}
