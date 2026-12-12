import { NextResponse } from "next/server";

const FIRESTORE_PROJECT_ID = "journalreview";

function parseUtrAndAmountFromText(rawText: string): { utr: string | null; amountInr: number | null } {
  const utrMatch =
    rawText.match(/(?:UTR|RRN|Ref(?:erence)?(?:\s*No\.?)?|UPI\s*Ref(?:\s*No\.?)?)[:\s#-]*([A-Z0-9]{10,22})/i) ||
    rawText.match(/\b(\d{12})\b/);

  const amtMatch = rawText.match(/(?:Rs\.?|INR|₹)\s*([0-9,]+(?:\.[0-9]{1,2})?)/i);

  const utr = utrMatch ? utrMatch[1].trim().toUpperCase() : null;
  const amountInr = amtMatch ? Number(amtMatch[1].replace(/,/g, "")) : null;
  return {
    utr,
    amountInr: amountInr && Number.isFinite(amountInr) ? amountInr : null,
  };
}

async function fetchWebhookSecretFromFirestoreRest(): Promise<string> {
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${FIRESTORE_PROJECT_ID}/databases/(default)/documents/settings/upi_payment`;
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return "";
    const json = await res.json();
    const val = json?.fields?.webhookSecret?.stringValue;
    return typeof val === "string" ? val.trim() : "";
  } catch {
    return "";
  }
}

export async function GET() {
  return NextResponse.json({ ok: true, endpoint: "upi-webhook" });
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const headerSecret = request.headers.get("x-upi-webhook-secret") || body?.secret || "";

    const envSecret = process.env.UPI_WEBHOOK_SECRET || "";
    const firestoreSecret = await fetchWebhookSecretFromFirestoreRest();
    const expectedSecret = firestoreSecret || envSecret;

    if (!expectedSecret || headerSecret !== expectedSecret) {
      return NextResponse.json({ error: "Invalid webhook secret" }, { status: 401 });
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

    let adminDb: any = null;
    let initReason: string | null = null;
    try {
      const mod = await import("@/lib/firebase/serverAuth");
      adminDb = mod.getAdminFirestore();
      initReason = mod.lastAdminInitError;
    } catch (e: any) {
      initReason = e?.message || "dynamic_import_failed";
      console.error("serverAuth dynamic import error:", e);
    }

    if (!adminDb) {
      const hasEnvKey = Boolean(
        process.env.FIREBASE_SERVICE_ACCOUNT_KEY ||
          (process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY)
      );
      return NextResponse.json(
        {
          error: hasEnvKey
            ? `Webhook secret verified, FIREBASE_SERVICE_ACCOUNT_KEY is present in Vercel but failed to parse/init (${initReason || "unknown"}).`
            : "Webhook secret verified, but FIREBASE_SERVICE_ACCOUNT_KEY is not configured (or not redeployed) in Vercel Environment Variables.",
          keyPresent: hasEnvKey,
          initReason,
        },
        { status: 503 }
      );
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
