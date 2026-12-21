"use server";

import { doc, collection, setDoc, query, where, getDocs, writeBatch } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import { AccountDoc } from "@/lib/firebase/schema";

export async function createManualAccountAction(uid: string, data: {
  label: string;
  broker: string;
  account_type: string;
  market_type?: "GLOBAL" | "DOMESTIC";
  currency: "USD" | "INR";
  initial_balance: number;
  prop_firm?: string;
  prop_plan_name?: string;
  prop_plan_phase?: string;
  rule_version_id?: string;
  drawdown_type?: string;
  daily_drawdown_type?: string;
  daily_loss_limit_pct?: number;
  max_drawdown_pct?: number;
  mt5_login?: string;
  mt5_server?: string;
  investor_password?: string;
  metaapi_account_id?: string;
  connection_type?: "metaapi" | "exness_api" | "manual";
  exness_account_id?: string;
  exness_api_key?: string;
  exness_private_key_enc?: string;
  exness_discovery_host?: string;
  exness_api_host?: string;
}) {
  try {
    const newAccountRef = doc(collection(db, "accounts"));
    
    const accountData: AccountDoc = {
      id: newAccountRef.id,
      owner_uid: uid,
      label: data.label,
      broker: data.broker,
      account_type: data.account_type,
      market_type: data.market_type || "GLOBAL",
      currency: data.currency,
      initial_balance: Number(data.initial_balance),
      current_balance: Number(data.initial_balance),
      current_equity: Number(data.initial_balance),
      created_at: new Date().toISOString(),
      prop_firm: data.prop_firm || undefined,
      prop_plan_name: data.prop_plan_name || undefined,
      prop_plan_phase: data.prop_plan_phase || undefined,
      rule_version_id: data.rule_version_id || undefined,
      drawdown_type: data.drawdown_type || undefined,
      daily_drawdown_type: data.daily_drawdown_type || undefined,
      daily_loss_limit_pct: data.daily_loss_limit_pct ? Number(data.daily_loss_limit_pct) : undefined,
      max_drawdown_pct: data.max_drawdown_pct ? Number(data.max_drawdown_pct) : undefined,
      mt5_login: data.mt5_login || undefined,
      mt5_server: data.mt5_server || undefined,
      investor_password: data.investor_password || undefined,
      metaapi_account_id: data.metaapi_account_id || undefined,
      connection_type: data.connection_type || undefined,
      exness_account_id: data.exness_account_id || undefined,
      exness_api_key: data.exness_api_key || undefined,
      exness_private_key_enc: data.exness_private_key_enc || undefined,
      exness_discovery_host: data.exness_discovery_host || undefined,
      exness_api_host: data.exness_api_host || undefined,
    };

    const cleanAccountData = Object.fromEntries(
      Object.entries(accountData).filter(([_, v]) => v !== undefined)
    ) as AccountDoc;

    await setDoc(newAccountRef, cleanAccountData);

    return { success: true, accountId: newAccountRef.id };
  } catch (error: any) {
    console.error("Error creating manual account:", error);
    return { success: false, error: error.message };
  }
}

export async function deleteAccountAction(accountId: string) {
  try {
    if (!accountId) {
      return { success: false, error: "Account ID is required" };
    }

    const refsToDelete = [doc(db, "accounts", accountId)];

    const tradesSnap = await getDocs(query(collection(db, "trades"), where("account_id", "==", accountId)));
    tradesSnap.docs.forEach((d) => refsToDelete.push(d.ref));

    const execsSnap = await getDocs(query(collection(db, "raw_executions"), where("account_id", "==", accountId)));
    execsSnap.docs.forEach((d) => refsToDelete.push(d.ref));

    // Firestore writeBatch limit is 500 operations
    for (let i = 0; i < refsToDelete.length; i += 450) {
      const batch = writeBatch(db);
      refsToDelete.slice(i, i + 450).forEach((ref) => batch.delete(ref));
      await batch.commit();
    }

    return { success: true };
  } catch (error: any) {
    console.error("Error deleting account:", error);
    return { success: false, error: error.message || "Failed to delete account" };
  }
}
