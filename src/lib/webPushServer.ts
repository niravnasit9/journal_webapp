import {
  generateVAPIDKeys,
  setVapidDetails,
  sendNotification,
} from "web-push";
import { getAdminFirestore } from "@/lib/firebase/serverAuth";

interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

let cachedVapidKeys: VapidKeys | null = null;

export async function getVapidKeys(): Promise<VapidKeys | null> {
  if (cachedVapidKeys) return cachedVapidKeys;

  const envPublic =
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || process.env.VAPID_PUBLIC_KEY;
  const envPrivate = process.env.VAPID_PRIVATE_KEY;

  if (envPublic && envPrivate) {
    cachedVapidKeys = { publicKey: envPublic.trim(), privateKey: envPrivate.trim() };
    return cachedVapidKeys;
  }

  const adminDb = getAdminFirestore();
  if (!adminDb) return null;

  try {
    const ref = adminDb.collection("settings").doc("web_push");
    const snap = await ref.get();
    if (snap.exists) {
      const data = snap.data();
      if (data?.publicKey && data?.privateKey) {
        cachedVapidKeys = {
          publicKey: String(data.publicKey),
          privateKey: String(data.privateKey),
        };
        return cachedVapidKeys;
      }
    }

    // Auto-generate and persist VAPID keypair in Firestore so Web Push works out of the box
    const generated = generateVAPIDKeys();
    await ref.set({
      publicKey: generated.publicKey,
      privateKey: generated.privateKey,
      createdAt: new Date().toISOString(),
    });
    cachedVapidKeys = generated;
    return cachedVapidKeys;
  } catch (err) {
    console.error("Failed to load/generate VAPID keys:", err);
    return null;
  }
}

export async function sendWebPushBroadcast(params: {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  target?: "ALL" | "FREE" | "PRO_ELITE" | "SPECIFIC";
  targetUid?: string;
}): Promise<{ sent: number; failed: number; total: number; error?: string }> {
  const keys = await getVapidKeys();
  const adminDb = getAdminFirestore();

  if (!keys || !adminDb) {
    return {
      sent: 0,
      failed: 0,
      total: 0,
      error: "Web Push or Firebase Admin not configured",
    };
  }

  const subject =
    process.env.VAPID_SUBJECT || "mailto:support@profitpulse.app";
  setVapidDetails(subject, keys.publicKey, keys.privateKey);

  const snap = await adminDb.collection("push_subscriptions").get();
  if (snap.empty) {
    return { sent: 0, failed: 0, total: 0 };
  }

  const target = params.target || "ALL";
  const matching = snap.docs.filter((docSnap) => {
    const d = docSnap.data();
    if (!d?.endpoint || !d?.keys?.p256dh || !d?.keys?.auth) return false;
    if (target === "ALL") return true;
    const normTier = String(d.tier || "free").toLowerCase();
    if (target === "FREE") return normTier === "free";
    if (target === "PRO_ELITE") return normTier === "pro" || normTier === "elite";
    if (target === "SPECIFIC") return Boolean(params.targetUid && d.uid === params.targetUid);
    return true;
  });

  const payload = JSON.stringify({
    title: params.title,
    body: params.body,
    url: params.url || "/dashboard/notifications",
    tag: params.tag || `pp-${Date.now()}`,
  });

  let sent = 0;
  let failed = 0;
  const expiredDocIds: string[] = [];

  await Promise.all(
    matching.map(async (docSnap) => {
      const d = docSnap.data();
      try {
        await sendNotification(
          {
            endpoint: d.endpoint,
            keys: {
              p256dh: d.keys.p256dh,
              auth: d.keys.auth,
            },
          },
          payload,
          { TTL: 60 * 60 * 24 }
        );
        sent++;
      } catch (err: any) {
        failed++;
        const statusCode = err?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          expiredDocIds.push(docSnap.id);
        }
      }
    })
  );

  // Clean up expired subscriptions
  if (expiredDocIds.length > 0) {
    await Promise.all(
      expiredDocIds.map((id) =>
        adminDb.collection("push_subscriptions").doc(id).delete().catch(() => null)
      )
    );
  }

  return { sent, failed, total: matching.length };
}
