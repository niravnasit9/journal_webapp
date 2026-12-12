import { NextResponse } from "next/server";
import { getAdminFirestore, verifyRequestAuth } from "@/lib/firebase/serverAuth";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";
import { DEFAULT_UPI_CONFIG, normalizeUpiOptions } from "@/lib/upiConfig";

const VALID_CYCLES = ["monthly", "quarterly", "halfYearly", "yearly", "lifetime"] as const;

export async function POST(request: Request) {
  try {
    const authUser = await verifyRequestAuth(request);
    if (!authUser) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const ip = getClientIp(request);
    const rl = checkRateLimit(`submit-upi:${authUser.uid}:${ip}`, 8, 5 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many submission attempts. Please wait a few minutes." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const body = await request.json();
    const {
      tier,
      billingCycle,
      utr,
      amountInr,
      amountUsd,
      payerNote,
      couponCode,
      upiId,
    } = body || {};

    if (!tier || !billingCycle || !utr) {
      return NextResponse.json(
        { error: "Plan, billing cycle, and UPI UTR / Reference number are required." },
        { status: 400 }
      );
    }

    if (!VALID_CYCLES.includes(billingCycle)) {
      return NextResponse.json({ error: "Invalid billing cycle." }, { status: 400 });
    }

    const cleanUtr = String(utr).trim().toUpperCase();
    if (!/^[A-Z0-9]{10,24}$/.test(cleanUtr)) {
      return NextResponse.json(
        { error: "Please enter a valid 12-digit UPI UTR / Reference ID (10–24 alphanumeric chars)." },
        { status: 400 }
      );
    }

    const numericInr = Number(amountInr);
    const numericUsd = Number(amountUsd);
    if (!Number.isFinite(numericInr) || numericInr <= 0) {
      return NextResponse.json({ error: "Invalid INR amount." }, { status: 400 });
    }

    const adminDb = getAdminFirestore();
    if (!adminDb) {
      return NextResponse.json({ error: "Server database unavailable." }, { status: 503 });
    }

    // Check duplicate UTR across transactions
    const existingSnap = await adminDb
      .collection("transactions")
      .where("utr", "==", cleanUtr)
      .limit(1)
      .get();

    if (!existingSnap.empty) {
      return NextResponse.json(
        { error: "This UPI UTR / Reference number has already been submitted." },
        { status: 409 }
      );
    }

    // Load active UPI options and verify selected UPI ID
    let activeUpiId = DEFAULT_UPI_CONFIG.upiId;
    try {
      const upiSnap = await adminDb.collection("settings").doc("upi_payment").get();
      if (upiSnap.exists) {
        const upiData = upiSnap.data();
        if (upiData?.enabled === false) {
          return NextResponse.json({ error: "UPI payments are currently disabled." }, { status: 400 });
        }
        const options = normalizeUpiOptions(upiData).filter((o) => o.isActive);
        const requested = typeof upiId === "string" ? upiId.trim() : "";
        const matched = options.find((o) => o.upiId.toLowerCase() === requested.toLowerCase());
        if (matched) {
          activeUpiId = matched.upiId;
        } else if (options.length > 0) {
          activeUpiId = options[0].upiId;
        }
      }
    } catch {
      // fallback to default
    }

    const userSnap = await adminDb.collection("users").doc(authUser.uid).get();
    const userData = userSnap.data();

    const nowIso = new Date().toISOString();
    const docRef = await adminDb.collection("transactions").add({
      uid: authUser.uid,
      user_id: authUser.uid,
      user_email: authUser.email || userData?.email || "",
      user_name: userData?.name || userData?.displayName || "",
      tier: String(tier).toLowerCase(),
      plan_id: String(tier).toLowerCase(),
      billing_cycle: billingCycle,
      payment_method: "UPI",
      method: "UPI",
      upi_id: activeUpiId,
      utr: cleanUtr,
      txid: cleanUtr,
      payer_note: typeof payerNote === "string" ? payerNote.trim().slice(0, 120) : "",
      coupon_code: typeof couponCode === "string" ? couponCode.trim().toUpperCase() : null,
      amount_inr: Math.round(numericInr),
      amount_usd: Number.isFinite(numericUsd) ? Number(numericUsd.toFixed(2)) : 0,
      amount: Number.isFinite(numericUsd) ? Number(numericUsd.toFixed(2)) : 0,
      currency: "INR",
      status: "pending",
      created_at: nowIso,
      timestamp: nowIso,
    });

    return NextResponse.json({
      success: true,
      transactionId: docRef.id,
      utr: cleanUtr,
      status: "pending",
    });
  } catch (error: any) {
    console.error("Submit UPI error:", error);
    return NextResponse.json(
      { error: error?.message || "Failed to submit UPI payment." },
      { status: 500 }
    );
  }
}
