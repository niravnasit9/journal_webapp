"use server";

import { doc, collection, writeBatch, getDoc, query, where, getDocs } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import { TradeDoc, AccountDoc } from "@/lib/firebase/schema";

export async function addManualTradeAction(accountId: string, data: {
  symbol: string;
  direction: "BUY" | "SELL";
  lot_size: number;
  open_price: number;
  close_price: number;
  profit_loss: number;
  commission: number;
  emotion?: "FOMO" | "Revenge" | "Confident" | "Bored" | "Tilted" | "Neutral";
  setup_grade?: "A+" | "A" | "B" | "C";
  open_time?: string;
  close_time?: string;
  stop_loss_price?: number;
  take_profit_price?: number;
  risk_reward_ratio?: number;
  entry_chart_url?: string;
  exit_chart_url?: string;
  execution_score?: "Perfect" | "Early Entry" | "Late Exit" | "FOMO" | "None";
  pips?: number;
  
  // Domestic fields
  domestic_segment?: string;
  option_type?: "CE" | "PE";
  strike_price?: number;
  quantity?: number;
  gross_pnl?: number;
  net_pnl?: number;
  total_taxes?: number;
  tax_breakdown?: any;
}) {
  try {
    const batch = writeBatch(db);
    
    // 1. Create the new trade document
    const newTradeRef = doc(collection(db, "trades"));
    const tradeData: TradeDoc = {
      id: newTradeRef.id,
      account_id: accountId,
      symbol: data.symbol.toUpperCase(),
      direction: data.direction,
      lot_size: Number(data.lot_size) || undefined,
      open_price: Number(data.open_price),
      close_price: Number(data.close_price),
      open_time: data.open_time || new Date().toISOString(),
      close_time: data.close_time || new Date().toISOString(),
      pips: data.pips ? Number(data.pips) : undefined,
      profit_loss: Number(data.profit_loss),
      commission: Number(data.commission),
      swap: 0,
      
      // Domestic fields
      domestic_segment: data.domestic_segment,
      option_type: data.option_type,
      strike_price: data.strike_price,
      quantity: data.quantity,
      gross_pnl: data.gross_pnl,
      net_pnl: data.net_pnl,
      total_taxes: data.total_taxes,
      tax_breakdown: data.tax_breakdown,
      strategy_id: "",
      notes: "Manual Entry",
      screenshot_url: "",
      mistake_tags: [],
      emotion: data.emotion,
      setup_grade: data.setup_grade,
      stop_loss_price: data.stop_loss_price,
      take_profit_price: data.take_profit_price,
      risk_reward_ratio: data.risk_reward_ratio,
      entry_chart_url: data.entry_chart_url,
      exit_chart_url: data.exit_chart_url,
      execution_score: data.execution_score,
    };
    
    const cleanTradeData = Object.fromEntries(
      Object.entries(tradeData).filter(([_, v]) => v !== undefined)
    ) as TradeDoc;

    batch.set(newTradeRef, cleanTradeData);

    // 2. Fetch the account to update its balance
    const accountRef = doc(db, "accounts", accountId);
    const accountSnap = await getDoc(accountRef);
    if (!accountSnap.exists()) {
      throw new Error("Account not found");
    }
    
    const accountData = accountSnap.data() as AccountDoc;
    const netPnL = data.net_pnl !== undefined ? Number(data.net_pnl) : (Number(data.profit_loss) - Number(data.commission));
    const newBalance = (accountData.current_balance || 0) + netPnL;

    batch.update(accountRef, {
      current_balance: newBalance,
      current_equity: newBalance,
      last_synced_at: new Date().toISOString()
    });

    // 3. Commit
    await batch.commit();

    return { success: true, tradeId: newTradeRef.id };
  } catch (error: any) {
    console.error("Error adding manual trade:", error);
    return { success: false, error: error.message };
  }
}

export async function deleteManualTradeAction(tradeId: string, accountId: string) {
  try {
    const tradeRef = doc(db, "trades", tradeId);
    const tradeSnap = await getDoc(tradeRef);
    if (!tradeSnap.exists()) {
      throw new Error("Trade not found");
    }
    const tradeData = tradeSnap.data() as TradeDoc;

    const accountRef = doc(db, "accounts", accountId);
    const accountSnap = await getDoc(accountRef);
    if (!accountSnap.exists()) {
      throw new Error("Account not found");
    }
    const accountData = accountSnap.data() as AccountDoc;

    const batch = writeBatch(db);
    
    // Delete trade
    batch.delete(tradeRef);

    // Revert account balance
    const netPnL = (tradeData.profit_loss || 0) - (tradeData.commission || 0);
    const newBalance = (accountData.current_balance || 0) - netPnL;
    batch.update(accountRef, {
      current_balance: newBalance,
      current_equity: newBalance,
    });

    await batch.commit();
    return { success: true };
  } catch (error: any) {
    console.error("Error deleting trade:", error);
    return { success: false, error: error.message };
  }
}

export async function editManualTradeAction(tradeId: string, accountId: string, data: {
  symbol: string;
  direction: "BUY" | "SELL";
  lot_size: number;
  open_price: number;
  close_price: number;
  profit_loss: number;
  commission: number;
  emotion?: "FOMO" | "Revenge" | "Confident" | "Bored" | "Tilted" | "Neutral";
  setup_grade?: "A+" | "A" | "B" | "C";
  open_time?: string;
  close_time?: string;
  stop_loss_price?: number;
  take_profit_price?: number;
  risk_reward_ratio?: number;
  entry_chart_url?: string;
  exit_chart_url?: string;
  execution_score?: "Perfect" | "Early Entry" | "Late Exit" | "FOMO" | "None";
  pips?: number;
  
  // Domestic fields
  domestic_segment?: string;
  option_type?: "CE" | "PE";
  strike_price?: number;
  quantity?: number;
  gross_pnl?: number;
  net_pnl?: number;
  total_taxes?: number;
  tax_breakdown?: any;
}) {
  try {
    const batch = writeBatch(db);
    
    // 1. Fetch existing trade to reverse its effect on account balance
    const tradeRef = doc(db, "trades", tradeId);
    const tradeSnap = await getDoc(tradeRef);
    if (!tradeSnap.exists()) {
      throw new Error("Trade not found");
    }
    const oldTradeData = tradeSnap.data() as TradeDoc;
    const oldNetPnL = oldTradeData.net_pnl !== undefined ? oldTradeData.net_pnl : (oldTradeData.profit_loss || 0) - (oldTradeData.commission || 0);

    const updatePayload = {
      symbol: data.symbol.toUpperCase(),
      direction: data.direction,
      lot_size: data.lot_size,
      open_price: data.open_price,
      close_price: data.close_price,
      profit_loss: data.profit_loss,
      commission: data.commission,
      emotion: data.emotion,
      setup_grade: data.setup_grade,
      pips: data.pips,
      domestic_segment: data.domestic_segment,
      option_type: data.option_type,
      strike_price: data.strike_price,
      quantity: data.quantity,
      gross_pnl: data.gross_pnl,
      net_pnl: data.net_pnl,
      total_taxes: data.total_taxes,
      tax_breakdown: data.tax_breakdown,
      stop_loss_price: data.stop_loss_price,
      take_profit_price: data.take_profit_price,
      risk_reward_ratio: data.risk_reward_ratio,
      entry_chart_url: data.entry_chart_url,
      exit_chart_url: data.exit_chart_url,
      execution_score: data.execution_score,
      ...(data.open_time && { open_time: data.open_time }),
      ...(data.close_time && { close_time: data.close_time }),
    };

    const cleanUpdateData = Object.fromEntries(
      Object.entries(updatePayload).filter(([_, v]) => v !== undefined)
    );

    batch.update(tradeRef, cleanUpdateData);

    // 3. Fetch account and adjust balance
    const accountRef = doc(db, "accounts", accountId);
    const accountSnap = await getDoc(accountRef);
    if (!accountSnap.exists()) {
      throw new Error("Account not found");
    }
    
    const accountData = accountSnap.data() as AccountDoc;
    const newNetPnL = data.net_pnl !== undefined ? Number(data.net_pnl) : (Number(data.profit_loss) - Number(data.commission));
    // Reverse old, apply new
    const newBalance = (accountData.current_balance || 0) - oldNetPnL + newNetPnL;

    batch.update(accountRef, {
      current_balance: newBalance,
      current_equity: newBalance,
      last_synced_at: new Date().toISOString()
    });

    // 4. Commit
    await batch.commit();

    return { success: true };
  } catch (error: any) {
    console.error("Error editing manual trade:", error);
    return { success: false, error: error.message };
  }
}

 export async function clearAllTradesAction(accountId: string) {
  try {
    const accountRef = doc(db, 'accounts', accountId);
    const accountSnap = await getDoc(accountRef);
    if (!accountSnap.exists()) throw new Error('Account not found');
    const accountData = accountSnap.data() as AccountDoc;

    const tradesQ = query(collection(db, 'trades'), where('account_id', '==', accountId));
    const tradesSnap = await getDocs(tradesQ);
    const posQ = query(collection(db, 'raw_executions'), where('account_id', '==', accountId));
    const posSnap = await getDocs(posQ);

    const batch = writeBatch(db);
    tradesSnap.forEach((d: any) => batch.delete(d.ref));
    posSnap.forEach((d: any) => batch.delete(d.ref));

    const initial = accountData.initial_balance || 0;
    batch.update(accountRef, {
      current_balance: initial,
      current_equity: initial,
    });

    await batch.commit();
    return { success: true };
  } catch (error: any) {
    console.error('Error clearing trades:', error);
    return { success: false, error: error.message };
  }
}

export async function clearTradesByDateAction(accountId: string, tradeDate: string) {
  // tradeDate must be YYYY-MM-DD
  try {
    const accountRef = doc(db, 'accounts', accountId);
    const accountSnap = await getDoc(accountRef);
    if (!accountSnap.exists()) throw new Error('Account not found');

    const tradesQ = query(
      collection(db, 'trades'),
      where('account_id', '==', accountId),
      where('trade_date', '==', tradeDate)
    );
    const tradesSnap = await getDocs(tradesQ);

    // For raw_executions we filter by time prefix since we store ISO timestamps
    const execQ = query(
      collection(db, 'raw_executions'),
      where('account_id', '==', accountId)
    );
    const execSnap = await getDocs(execQ);
    const execsForDate = execSnap.docs.filter(d => {
      const t = d.data().time || '';
      return t.startsWith(tradeDate);
    });

    if (tradesSnap.empty && execsForDate.length === 0) {
      return { success: true, count: 0 };
    }

    // Batch delete — Firestore allows max 500 per batch
    const allRefs = [
      ...tradesSnap.docs.map(d => d.ref),
      ...execsForDate.map(d => d.ref),
    ];

    const CHUNK = 400;
    for (let i = 0; i < allRefs.length; i += CHUNK) {
      const batch = writeBatch(db);
      allRefs.slice(i, i + CHUNK).forEach(ref => batch.delete(ref));
      await batch.commit();
    }

    return { success: true, count: tradesSnap.size };
  } catch (error: any) {
    console.error('Error clearing trades by date:', error);
    return { success: false, error: error.message };
  }
}

export async function importBulkGlobalTradesAction(
  accountId: string,
  trades: Array<{
    symbol: string;
    direction: "BUY" | "SELL";
    open_price: number;
    close_price: number;
    lot_size: number;
    profit_loss: number;
    open_time: string;
    close_time: string;
    commission?: number;
    notes?: string;
  }>
) {
  try {
    if (!accountId || !trades || trades.length === 0) {
      return { success: false, error: "No valid trades to import." };
    }

    const accountRef = doc(db, "accounts", accountId);
    const accountSnap = await getDoc(accountRef);
    if (!accountSnap.exists()) {
      return { success: false, error: "Account not found." };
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
      return { success: true, count: 0, message: "All trades are already imported." };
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
        addedPnl += pnl - comm;

        const tradeData: TradeDoc = {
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
          swap: 0,
          notes: t.notes || "Imported via Paste",
          screenshot_url: "",
          strategy_id: "",
          mistake_tags: [],
        };
        batch.set(ref, tradeData);
      }
      await batch.commit();
    }

    const accData = accountSnap.data() as AccountDoc;
    const newBalance = Number(accData.current_balance || 0) + addedPnl;
    const balanceBatch = writeBatch(db);
    balanceBatch.update(accountRef, {
      current_balance: Number(newBalance.toFixed(2)),
      current_equity: Number(newBalance.toFixed(2)),
      last_synced_at: new Date().toISOString(),
    });
    await balanceBatch.commit();

    return { success: true, count: newTrades.length };
  } catch (error: any) {
    console.error("Error bulk importing trades:", error);
    return { success: false, error: error.message || "Failed to import trades." };
  }
}

