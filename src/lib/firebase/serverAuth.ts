import { NextRequest } from "next/server";
import { initializeApp, getApps, cert, App } from "firebase-admin/app";
import { getFirestore, Firestore } from "firebase-admin/firestore";
import { doc, getDoc } from "firebase/firestore";
import { db as clientDb } from "@/lib/firebase/config";

export interface VerifiedUser {
  uid: string;
  email?: string;
  isAdmin: boolean;
}

let adminAppInstance: App | null = null;
export let lastAdminInitError: string | null = null;

function normalizePemKey(rawKey: string): string {
  let k = rawKey.replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n").replace(/\r\n/g, "\n").trim();
  if (!k.includes("\n") && k.includes("-----BEGIN PRIVATE KEY-----")) {
    k = k
      .replace("-----BEGIN PRIVATE KEY-----", "-----BEGIN PRIVATE KEY-----\n")
      .replace("-----END PRIVATE KEY-----", "\n-----END PRIVATE KEY-----")
      .replace(/ +/g, "\n");
  }
  return k;
}

function getAdminApp(): App | null {
  if (adminAppInstance) return adminAppInstance;
  const existing = getApps().find((a) => a.name === "server-admin");
  if (existing) {
    adminAppInstance = existing;
    return adminAppInstance;
  }

  try {
    const serviceAccountRaw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
    if (serviceAccountRaw) {
      let cleaned = serviceAccountRaw.trim();
      if ((cleaned.startsWith("'") && cleaned.endsWith("'")) || (cleaned.startsWith('"') && cleaned.endsWith('"') && !cleaned.startsWith('{"'))) {
        cleaned = cleaned.slice(1, -1).trim();
      }
      const jsonStr = cleaned.startsWith("{")
        ? cleaned
        : Buffer.from(cleaned, "base64").toString("utf8");

      let parsed: any = null;
      try {
        parsed = JSON.parse(jsonStr);
      } catch (parseErr: any) {
        // Fallback when pasted into Vercel with literal newlines inside private_key
        const emailMatch = jsonStr.match(/"client_email"\s*:\s*"([^"]+)"/);
        const keyMatch = jsonStr.match(/"private_key"\s*:\s*"([\s\S]*?-----END PRIVATE KEY-----[\\rn\s]*)"/);
        const projMatch = jsonStr.match(/"project_id"\s*:\s*"([^"]+)"/);
        if (emailMatch && keyMatch) {
          parsed = {
            project_id: projMatch ? projMatch[1] : "journalreview",
            client_email: emailMatch[1],
            private_key: keyMatch[1],
          };
        } else {
          lastAdminInitError = `json_parse_failed (startsWithBrace=${cleaned.startsWith("{")}, len=${cleaned.length}): ${parseErr?.message || "invalid"}`;
        }
      }

      if (parsed && typeof parsed.private_key === "string") {
        parsed.private_key = normalizePemKey(parsed.private_key);
      }
      if (parsed) {
        adminAppInstance = initializeApp(
          { credential: cert(parsed) },
          "server-admin"
        );
        lastAdminInitError = null;
        return adminAppInstance;
      }
    }

    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
    const privateKey = process.env.FIREBASE_PRIVATE_KEY ? normalizePemKey(process.env.FIREBASE_PRIVATE_KEY) : undefined;
    const projectId = process.env.FIREBASE_PROJECT_ID || "journalreview";

    if (clientEmail && privateKey) {
      adminAppInstance = initializeApp(
        { credential: cert({ projectId, clientEmail, privateKey }) },
        "server-admin"
      );
      lastAdminInitError = null;
      return adminAppInstance;
    }
  } catch (err: any) {
    lastAdminInitError = err?.message || "firebase_admin_init_failed";
    console.error("Failed to initialize firebase-admin:", err);
  }

  return null;
}

export function getAdminFirestore(): Firestore | null {
  const app = getAdminApp();
  return app ? getFirestore(app) : null;
}

async function checkIsAdmin(uid: string, tokenAdminClaim?: boolean): Promise<boolean> {
  if (tokenAdminClaim === true) return true;
  try {
    const adminDb = getAdminFirestore();
    if (adminDb) {
      const snap = await adminDb.collection("users").doc(uid).get();
      return snap.exists && snap.data()?.role === "admin";
    }
    const snap = await getDoc(doc(clientDb, "users", uid));
    return snap.exists() && snap.data()?.role === "admin";
  } catch {
    return false;
  }
}

/**
 * Verifies the Firebase ID token from `Authorization: Bearer <token>`.
 * Uses `firebase-admin` when service account credentials are present,
 * and falls back to Google Identity Toolkit `accounts:lookup` verification.
 */
export async function verifyRequestAuth(
  req: NextRequest | Request
): Promise<VerifiedUser | null> {
  const authHeader = req.headers.get("authorization") || req.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return null;
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 8192) {
    return null;
  }

  const adminApp = getAdminApp();
  if (adminApp) {
    try {
      const { getAuth } = await import("firebase-admin/auth");
      const decoded = await getAuth(adminApp).verifyIdToken(idToken, true);
      const isAdmin = await checkIsAdmin(decoded.uid, decoded.admin === true);
      return {
        uid: decoded.uid,
        email: decoded.email,
        isAdmin,
      };
    } catch (err: any) {
      // If firebase-admin/auth fails due to ERR_REQUIRE_ESM, fall through to Identity Toolkit lookup
      if (!String(err?.message || "").includes("ERR_REQUIRE_ESM") && !String(err?.code || "").includes("ERR_REQUIRE_ESM")) {
        return null;
      }
    }
  }

  // Fallback: verify token via Firebase Identity Toolkit server lookup
  const apiKey =
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY ||
    process.env.FIREBASE_WEB_API_KEY ||
    "AIzaSyBIh_S4m7l4CC_FwjpM2ufwaA8Z2bpeuaY";

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(5000),
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    const userRecord = data?.users?.[0];
    if (!userRecord?.localId || userRecord.disabled) return null;

    let customAdmin = false;
    if (userRecord.customAttributes) {
      try {
        const attrs = JSON.parse(userRecord.customAttributes);
        customAdmin = attrs?.admin === true;
      } catch {
        // ignore malformed customAttributes
      }
    }

    const isAdmin = await checkIsAdmin(userRecord.localId, customAdmin);
    return {
      uid: userRecord.localId,
      email: userRecord.email,
      isAdmin,
    };
  } catch {
    return null;
  }
}
