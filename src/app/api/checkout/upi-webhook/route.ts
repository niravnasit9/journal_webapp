import { NextResponse } from "next/server";

const FIRESTORE_PROJECT_ID = "journalreview";

function parseUtrAndAmountFromText(rawText: string): { utr: string | null; amountInr: number | null } {
  const utrMatch =
    rawText.match(/(?:UTR|RRN|Ref(?:erence)?(?:\s*No\.?)?|UPI\s*Ref(?:\s*No\.?)?)[:\s#-]*([A-Z0-9]{10,22})/i) ||
    rawText.match(/\b(\d{12})\b/);

  // Match INR amount (Rs. 1,299.00 | INR 1299 | ₹1299 | Rs1)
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

async function logWebhookAttempt(adminDb: any, entry: Record<string, any>) {
  if (!adminDb) return;
  try {
    await adminDb.collection("upi_webhook_logs").add({
      ...entry,
      created_at: new Date().toISOString(),
    });
  } catch {
    // non-fatal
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

    const hasValidUtr = Boolean(cleanUtr && /^[A-Z0-9]{10,24}$/.test(cleanUtr));

    let txDoc: any = null;
    let matchMode: "utr" | "amount_recent" = "utr";

    if (hasValidUtr) {
      const txSnap = await adminDb
        .collection("transactions")
        .where("utr", "==", cleanUtr)
        .where("status", "==", "pending")
        .limit(1)
        .get();

      if (!txSnap.empty) {
        txDoc = txSnap.docs[0];
        matchMode = "utr";
      }
    }

    // Fallback for UPI app notifications (e.g. GPay/PhonePe) that contain ₹ amount without a 12-digit UTR
    if (!txDoc && !hasValidUtr && typeof receivedInr === "number" && receivedInr > 0) {
      const roundedInr = Math.round(receivedInr);
      const pendingSnap = await adminDb
        .collection("transactions")
        .where("payment_method", "==", "UPI")
        .where("status", "==", "pending")
        .get();

      const tenMinsAgo = Date.now() - 10 * 60 * 1000;
      const recentMatches = pendingSnap.docs.filter((d: any) => {
        const data = d.data();
        const createdMs = new Date(data.created_at || data.timestamp || 0).getTime();
        return createdMs >= tenMinsAgo && Number(data.amount_inr) === roundedInr;
      });

      if (recentMatches.length === 1) {
        txDoc = recentMatches[0];
        matchMode = "amount_recent";
      } else if (recentMatches.length > 1) {
        await logWebhookAttempt(adminDb, {
          status: "ambiguous",
          rawText: rawText.slice(0, 200),
          parsedUtr: cleanUtr || null,
          receivedInr,
          note: `Multiple (${recentMatches.length}) pending ₹${roundedInr} UPI transactions in last 10 mins`,
        });
        return NextResponse.json(
          { error: "Multiple pending UPI transactions for this amount; please verify by UTR." },
          { status: 409 }
        );
      }
    }

    if (!txDoc) {
      await logWebhookAttempt(adminDb, {
        status: "no_match",
        rawText: rawText.slice(0, 200),
        parsedUtr: cleanUtr || null,
        receivedInr: receivedInr ?? null,
        note: hasValidUtr ? "No pending transaction with this UTR" : "No valid UTR or recent matching INR pending transaction",
      });
      return NextResponse.json(
        { error: "No matching pending UPI transaction" },
        { status: 404 }
      );
    }

    const tx = txDoc.data();

    if (
      typeof receivedInr === "number" &&
      typeof tx.amount_inr === "number" &&
      receivedInr < tx.amount_inr - 1
    ) {
      await logWebhookAttempt(adminDb, {
        status: "amount_mismatch",
        rawText: rawText.slice(0, 200),
        parsedUtr: cleanUtr || tx.utr,
        receivedInr,
        expectedInr: tx.amount_inr,
      });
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

    const finalUtr = cleanUtr || tx.utr || txDoc.id;

    if (targetUid) {
      await adminDb.collection("users").doc(targetUid).update({
        subscription_tier: String(tx.tier || "starter").toLowerCase(),
        subscription_status: "active",
        subscription_billing: cycle,
        plan_expires_at: expiresAt.toISOString(),
        last_payment_txid: finalUtr,
        last_payment_date: now.toISOString(),
      });
    }

    await txDoc.ref.update({
      status: "success",
      verified_at: now.toISOString(),
      verified_via: `upi-webhook:${matchMode}`,
    });

    await logWebhookAttempt(adminDb, {
      status: "approved",
      matchMode,
      rawText: rawText.slice(0, 200),
      parsedUtr: finalUtr,
      receivedInr: receivedInr ?? tx.amount_inr,
      transactionId: txDoc.id,
      tier: tx.tier,
    });

    return NextResponse.json({
      success: true,
      matchMode,
      transactionId: txDoc.id,
      utr: finalUtr,
      tier: tx.tier,
    });
  } catch (err: any) {
    console.error("UPI webhook error:", err);
    return NextResponse.json({ error: err?.message || "Webhook error" }, { status: 500 });
  }
}
