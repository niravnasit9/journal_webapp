import crypto from "crypto";
import { NextResponse } from "next/server";
import { getAdminFirestore, verifyRequestAuth } from "@/lib/firebase/serverAuth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const authUser = await verifyRequestAuth(req);
    if (!authUser) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    const sub = body?.subscription;
    const tier = String(body?.tier || "free").toLowerCase();

    if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) {
      return NextResponse.json(
        { error: "Invalid push subscription payload" },
        { status: 400 }
      );
    }

    const adminDb = getAdminFirestore();
    if (!adminDb) {
      return NextResponse.json(
        { error: "Server database unavailable" },
        { status: 503 }
      );
    }

    const subId = crypto
      .createHash("sha256")
      .update(String(sub.endpoint))
      .digest("hex")
      .slice(0, 32);

    await adminDb.collection("push_subscriptions").doc(subId).set(
      {
        uid: authUser.uid,
        tier,
        endpoint: String(sub.endpoint),
        keys: {
          p256dh: String(sub.keys.p256dh),
          auth: String(sub.keys.auth),
        },
        platform: "mobile",
        updated_at: new Date().toISOString(),
      },
      { merge: true }
    );

    return NextResponse.json({ success: true, id: subId });
  } catch (err: any) {
    console.error("Push subscribe error:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to save push subscription" },
      { status: 500 }
    );
  }
}
