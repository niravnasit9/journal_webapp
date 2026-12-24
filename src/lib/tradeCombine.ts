import { db } from "@/lib/firebase/config";
import { CombinedTradeEntry, TradeDoc } from "@/lib/firebase/schema";
import { doc, getDoc, writeBatch, deleteField } from "firebase/firestore";
import { getLocalJsDate } from "@/lib/dateUtils";

export interface CombineTradesResult {
  updatedPrimary: TradeDoc;
  deletedIds: string[];
}

export interface UncombineTradesResult {
  restoredTrades: TradeDoc[];
  originalCombinedId: string;
}

export interface PyramidedCluster {
  key: string;
  accountId: string;
  symbol: string;
  direction: "BUY" | "SELL";
  trades: TradeDoc[];
}

/**
 * Automatically detects clusters of 2+ trades on the same account, symbol, and direction
 * that overlap in time or were opened within 30 minutes of each other.
 */
export function findPyramidedTradeGroups(trades: TradeDoc[]): PyramidedCluster[] {
  const buckets = new Map<string, TradeDoc[]>();

  trades.forEach((t) => {
    if (!t.account_id || !t.symbol || !t.direction) return;
    if ((t as any).domestic_segment === "IPO") return;
    const key = `${t.account_id}__${t.symbol}__${t.direction}`;
    const arr = buckets.get(key) || [];
    arr.push(t);
    buckets.set(key, arr);
  });

  const clusters: PyramidedCluster[] = [];

  for (const [key, list] of Array.from(buckets.entries())) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((a, b) => {
      const ta = (getLocalJsDate(a.open_time) ?? getLocalJsDate(a.close_time))?.getTime() || 0;
      const tb = (getLocalJsDate(b.open_time) ?? getLocalJsDate(b.close_time))?.getTime() || 0;
      return ta - tb;
    });

    let currentGroup: TradeDoc[] = [sorted[0]];
    const firstClose = getLocalJsDate(sorted[0].close_time) ?? getLocalJsDate(sorted[0].open_time);
    let maxCloseMs = firstClose ? firstClose.getTime() : 0;

    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      const curr = sorted[i];
      const currOpenDate = getLocalJsDate(curr.open_time) ?? getLocalJsDate(curr.close_time);
      const prevOpenDate = getLocalJsDate(prev.open_time) ?? getLocalJsDate(prev.close_time);
      const currCloseDate = getLocalJsDate(curr.close_time) ?? getLocalJsDate(curr.open_time);
      if (!currOpenDate || !prevOpenDate || !currCloseDate) continue;

      const currOpenMs = currOpenDate.getTime();
      const prevOpenMs = prevOpenDate.getTime();
      const currCloseMs = currCloseDate.getTime();

      const overlaps = currOpenMs <= maxCloseMs;
      const closeInTime =
        currOpenMs - prevOpenMs <= 30 * 60000 &&
        new Date(currOpenMs).toDateString() === new Date(prevOpenMs).toDateString();

      if (overlaps || closeInTime) {
        currentGroup.push(curr);
        if (currCloseMs > maxCloseMs) maxCloseMs = currCloseMs;
      } else {
        if (currentGroup.length >= 2) {
          clusters.push({
            key: `${key}__${currentGroup[0].id}`,
            accountId: currentGroup[0].account_id,
            symbol: currentGroup[0].symbol,
            direction: currentGroup[0].direction,
            trades: currentGroup,
          });
        }
        currentGroup = [curr];
        maxCloseMs = currCloseMs;
      }
    }

    if (currentGroup.length >= 2) {
      clusters.push({
        key: `${key}__${currentGroup[0].id}`,
        accountId: currentGroup[0].account_id,
        symbol: currentGroup[0].symbol,
        direction: currentGroup[0].direction,
        trades: currentGroup,
      });
    }
  }

  return clusters;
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

  let earliestOpen = Infinity;
  let latestClose = 0;
  const combinedEntries: CombinedTradeEntry[] = [];

  sorted.forEach((t) => {
    const w =
      Number((t as any).units ?? t.quantity ?? (t as any).lots ?? t.lot_size ?? 1) || 1;
    totalWeight += w;
    weightedOpen += (t.open_price || 0) * w;
    weightedClose += (t.close_price || 0) * w;

    const resolvedOpen =
      getLocalJsDate(t.open_time)?.toISOString() ||
      getLocalJsDate(t.close_time)?.toISOString() ||
      t.close_time ||
      t.open_time;
    const resolvedClose =
      getLocalJsDate(t.close_time)?.toISOString() ||
      getLocalJsDate(t.open_time)?.toISOString() ||
      t.close_time ||
      t.open_time;

    if (Array.isArray(t.combined_entries) && t.combined_entries.length > 0) {
      combinedEntries.push(...t.combined_entries);
    } else {
      combinedEntries.push({
        id: t.id,
        open_time: resolvedOpen,
        close_time: resolvedClose,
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

    const oDate = getLocalJsDate(resolvedOpen);
    const cDate = getLocalJsDate(resolvedClose);
    if (oDate && oDate.getTime() < earliestOpen) earliestOpen = oDate.getTime();
    if (cDate && cDate.getTime() > latestClose) latestClose = cDate.getTime();
  });

  if (earliestOpen === Infinity) {
    earliestOpen = latestClose || Date.now();
  }
  if (latestClose === 0) {
    latestClose = earliestOpen;
  }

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

/**
 * Splits a combined trade back into its original individual trades.
 */
export async function uncombineTradeGroup(
  combinedTrade: TradeDoc,
  isDomestic: boolean,
  demoOnly: boolean
): Promise<UncombineTradesResult> {
  const entries = combinedTrade.combined_entries;
  if (!entries || entries.length < 2) {
    throw new Error("This trade does not have multiple combined entries to split.");
  }

  const baseRestored = (entry: CombinedTradeEntry, id: string): TradeDoc => {
    const cleanBase: any = { ...combinedTrade };
    delete cleanBase.combined_entries;
    const cleanNote = (entry.notes || "").replace(/\s*\[Combined \d+ entries\]/g, "").trim();

    return {
      ...cleanBase,
      id,
      open_time: entry.open_time,
      close_time: entry.close_time,
      open_price: entry.open_price,
      close_price: entry.close_price,
      profit_loss: Number(entry.profit_loss || 0),
      commission: Number(entry.commission || 0),
      notes: cleanNote,
      ...(isDomestic
        ? {
            lot_size: entry.size,
            quantity: entry.size,
            units: entry.size,
            net_pnl: Number(entry.net_pnl ?? entry.profit_loss ?? 0),
          }
        : {
            lot_size: entry.size,
            lots: entry.size,
          }),
    } as TradeDoc;
  };

  const primaryRestored = baseRestored(entries[0], combinedTrade.id);
  const additionalRestored = entries.slice(1).map((entry) =>
    baseRestored(entry, entry.id || `${combinedTrade.id}_${Math.random().toString(36).slice(2, 8)}`)
  );
  const restoredTrades = [primaryRestored, ...additionalRestored];

  if (!demoOnly) {
    const batch = writeBatch(db);
    const primaryPayload: any = { ...primaryRestored, combined_entries: deleteField() };
    delete primaryPayload.id;
    batch.update(doc(db, "trades", combinedTrade.id), primaryPayload);

    additionalRestored.forEach((t) => {
      const payload: any = { ...t };
      batch.set(doc(db, "trades", t.id), payload);
    });
    await batch.commit();
  }

  return {
    restoredTrades,
    originalCombinedId: combinedTrade.id,
  };
}

/**
 * Removes a single entry from a combined trade and recalculates totals (or reverts to single trade if 1 remains).
 */
export async function removeEntryFromCombinedTrade(
  combinedTrade: TradeDoc,
  entryIndex: number,
  isDomestic: boolean,
  demoOnly: boolean
): Promise<TradeDoc> {
  const entries = Array.isArray(combinedTrade.combined_entries)
    ? [...combinedTrade.combined_entries]
    : [];
  if (entries.length < 2 || entryIndex < 0 || entryIndex >= entries.length) {
    throw new Error("Cannot remove entry from this trade.");
  }

  const [removed] = entries.splice(entryIndex, 1);
  const removedNet = isDomestic
    ? Number(removed.net_pnl ?? removed.profit_loss ?? 0)
    : Number(removed.profit_loss || 0) - Number(removed.commission || 0);

  let totalWeight = 0;
  let weightedOpen = 0;
  let weightedClose = 0;
  let sumSize = 0;
  let sumPnl = 0;
  let sumComm = 0;
  let sumNetPnl = 0;
  let earliestOpen = Infinity;
  let latestClose = 0;

  entries.forEach((e) => {
    const w = Number(e.size || 1) || 1;
    totalWeight += w;
    weightedOpen += (e.open_price || 0) * w;
    weightedClose += (e.close_price || 0) * w;
    sumSize += Number(e.size || 0);
    sumPnl += Number(e.profit_loss || 0);
    sumComm += Number(e.commission || 0);
    sumNetPnl += Number(e.net_pnl ?? e.profit_loss ?? 0);

    const oMs = getLocalJsDate(e.open_time)?.getTime();
    const cMs = getLocalJsDate(e.close_time)?.getTime();
    if (oMs && oMs < earliestOpen) earliestOpen = oMs;
    if (cMs && cMs > latestClose) latestClose = cMs;
  });

  const avgOpen = totalWeight > 0 ? weightedOpen / totalWeight : entries[0].open_price;
  const avgClose = totalWeight > 0 ? weightedClose / totalWeight : entries[0].close_price;
  const openIso =
    earliestOpen !== Infinity ? new Date(earliestOpen).toISOString() : entries[0].open_time;
  const closeIso =
    latestClose > 0 ? new Date(latestClose).toISOString() : entries[entries.length - 1].close_time;

  const updatedTrade: TradeDoc = {
    ...combinedTrade,
    open_time: openIso,
    close_time: closeIso,
    open_price: Number(avgOpen.toFixed(5)),
    close_price: Number(avgClose.toFixed(5)),
    profit_loss: Number(sumPnl.toFixed(2)),
    commission: Number(sumComm.toFixed(2)),
    ...(isDomestic
      ? {
          lot_size: sumSize,
          quantity: sumSize,
          units: sumSize,
          net_pnl: Number(sumNetPnl.toFixed(2)),
        }
      : {
          lot_size: Number(sumSize.toFixed(2)),
          lots: Number(sumSize.toFixed(2)),
        }),
  };

  if (entries.length === 1) {
    delete updatedTrade.combined_entries;
  } else {
    updatedTrade.combined_entries = entries;
  }

  if (!demoOnly) {
    const batch = writeBatch(db);
    const tradePayload: any = {
      ...updatedTrade,
      ...(entries.length === 1 ? { combined_entries: deleteField() } : {}),
    };
    delete tradePayload.id;
    batch.update(doc(db, "trades", combinedTrade.id), tradePayload);

    if (combinedTrade.account_id) {
      const accRef = doc(db, "accounts", combinedTrade.account_id);
      const accSnap = await getDoc(accRef);
      if (accSnap.exists()) {
        const curBal = Number(accSnap.data()?.current_balance || 0);
        const nextBal = Number((curBal - removedNet).toFixed(2));
        batch.update(accRef, {
          current_balance: nextBal,
          current_equity: nextBal,
        });
      }
    }
    await batch.commit();
  }

  return updatedTrade;
}
