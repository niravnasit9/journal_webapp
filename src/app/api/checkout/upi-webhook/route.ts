import { NextResponse } from "next/server";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import { getAdminFirestore } from "@/lib/firebase/serverAuth";

function parseUtrAndAmountFromText(rawText: string): { utr: string | null; amountInr: number | null } {
  // Match 12-digit UPI UTR / RRN (common in HDFC/ICICI/SBI/Axis/Kotak/PhonePe/GPay alerts)
  const utrMatch =
    rawText.match(/(?:UTR|RRN|Ref(?:erence)?(?:\s*No\.?)?|UPI\s*Ref(?:\s*No\.?)?)[:\s#-]*([A-Z0-9]{10,22})/i) ||
    rawText.match(/\b(\d{12})\b/);

  // Match INR amount (Rs. 1,299.00 | INR 1299 | ₹1299)
  const amtMatch = rawText.match(/(?:Rs\.?|INR|₹)\s*([0-9,]+(?:\.[0-9]{1,2})?)/i);

  const utr = utrMatch ? utrMatch[1].trim().toUpperCase() : null;
  const amountInr = amtMatch ? Number(amtMatch[1].replace(/,/g, "")) : null;
  return {
    utr,
    amountInr: amountInr && Number.isFinite(amountInr) ? amountInr : null,
  };
}

export async function POST(request: Request) {
  try {
    const adminDb = getAdminFirestore();
    const body = await request.json().catch(() => ({}));
    const headerSecret = request.headers.get("x-upi-webhook-secret") || body?.secret || "";

    // Load configured secret from settings/upi_payment (Admin SDK or Client SDK fallback)
    let expectedSecret = process.env.UPI_WEBHOOK_SECRET || "";
    try {
      if (adminDb) {
        const upiSnap = await adminDb.collection("settings").doc("upi_payment").get();
        if (upiSnap.exists && typeof upiSnap.data()?.webhookSecret === "string") {
          expectedSecret = upiSnap.data()!.webhookSecret.trim() || expectedSecret;
        }
      } else {
        const upiSnap = await getDoc(doc(db, "settings", "upi_payment"));
        if (upiSnap.exists() && typeof upiSnap.data()?.webhookSecret === "string") {
          expectedSecret = upiSnap.data()!.webhookSecret.trim() || expectedSecret;
        }
      }
    } catch {
      // ignore
    }

    if (!expectedSecret || headerSecret !== expectedSecret) {
      return NextResponse.json({ error: "Invalid webhook secret" }, { status: 401 });
    }

    if (!adminDb) {
      return NextResponse.json(
        {
          error:
            "Webhook secret verified, but FIREBASE_SERVICE_ACCOUNT_KEY is not configured in Vercel environment variables. Add it in Vercel Settings -> Environment Variables for server auto-approval, or approve manually in /admin/billing.",
        },
        { status: 503 }
      );
    }

    const rawText = String(body?.text || body?.message || "");
    const parsed = rawText ? parseUtrAndAmountFromText(rawText) : { utr: null, amountInr: null };

    const cleanUtr = String(body?.utr || parsed.utr || "")
      .trim()
      .toUpperCase();
    const receivedInr =
      typeof body?.amountInr === "number" ? body.amountInr : parsed.amountInr;

    if (!cleanUtr || !/^[A-Z0-9]{10,24}$/.test(cleanUtr)) {
      return NextResponse.json({ error: "No valid UTR found in payload" }, { status: 400 });
    }

    const txSnap = await adminDb
      .collection("transactions")
      .where("utr", "==", cleanUtr)
      .where("status", "==", "pending")
      .limit(1)
      .get();

    if (txSnap.empty) {
      return NextResponse.json({ error: "No matching pending UPI transaction" }, { status: 404 });
    }

    const txDoc = txSnap.docs[0];
    const tx = txDoc.data();

    if (
      typeof receivedInr === "number" &&
      typeof tx.amount_inr === "number" &&
      receivedInr < tx.amount_inr - 1
    ) {
      return NextResponse.json(
        { error: `Received amount ₹${receivedInr} is less than expected ₹${tx.amount_inr}` },
        { status: 400 }
      );
    }

    const targetUid = tx.uid || tx.user_id;
    const cycle = String(tx.billing_cycle || "monthly");
    const now = new Date();
    let expiresAt = new Date(now);
    if (cycle === "lifetime") {
      expiresAt = new Date("2099-12-31T23:59:59.000Z");
    } else if (cycle === "yearly") {
      expiresAt.setFullYear(expiresAt.getFullYear() + 1);
    } else if (cycle === "halfYearly") {
      expiresAt.setMonth(expiresAt.getMonth() + 6);
    } else if (cycle === "quarterly") {
      expiresAt.setMonth(expiresAt.getMonth() + 3);
    } else {
      expiresAt.setMonth(expiresAt.getMonth() + 1);
    }

    if (targetUid) {
      await adminDb.collection("users").doc(targetUid).update({
        subscription_tier: String(tx.tier || "starter").toLowerCase(),
        subscription_status: "active",
        subscription_billing: cycle,
        plan_expires_at: expiresAt.toISOString(),
        last_payment_txid: cleanUtr,
        last_payment_date: now.toISOString(),
      });
    }

    await txDoc.ref.update({
      status: "success",
      verified_at: now.toISOString(),
      verified_via: "upi-webhook",
    });

    return NextResponse.json({
      success: true,
      transactionId: txDoc.id,
      utr: cleanUtr,
      tier: tx.tier,
    });
  } catch (err: any) {
    console.error("UPI webhook error:", err);
    return NextResponse.json({ error: err?.message || "Webhook error" }, { status: 500 });
  }
}
