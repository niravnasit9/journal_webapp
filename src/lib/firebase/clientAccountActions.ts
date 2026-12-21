"use client";

import { collection, doc, getDocs, query, where, writeBatch } from "firebase/firestore";
import { db } from "@/lib/firebase/config";

export async function deleteAccountClient(accountId: string): Promise<{ success: boolean; error?: string }> {
  try {
    if (!accountId) {
      return { success: false, error: "Account ID is required" };
    }

    const refsToDelete = [];

    const tradesSnap = await getDocs(query(collection(db, "trades"), where("account_id", "==", accountId)));
    tradesSnap.docs.forEach((d) => refsToDelete.push(d.ref));

    const execsSnap = await getDocs(query(collection(db, "raw_executions"), where("account_id", "==", accountId)));
    execsSnap.docs.forEach((d) => refsToDelete.push(d.ref));

    // Delete account doc last so trade/execution security rules can still verify account ownership
    refsToDelete.push(doc(db, "accounts", accountId));

    for (let i = 0; i < refsToDelete.length; i += 450) {
      const batch = writeBatch(db);
      refsToDelete.slice(i, i + 450).forEach((ref) => batch.delete(ref));
      await batch.commit();
    }

    return { success: true };
  } catch (error: any) {
    console.error("Error deleting account:", error);
    return { success: false, error: error?.message || "Failed to delete account" };
  }
}
