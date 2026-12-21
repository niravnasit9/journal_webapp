"use server";

import { createDecipheriv, createHash, createPrivateKey, generateKeyPairSync, sign } from "crypto";
import { doc, getDoc, writeBatch } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import { AccountDoc, TradeDoc } from "@/lib/firebase/schema";
import { encryptPassword } from "@/app/actions/mt5Actions";
import { ExnessClient, DealsHistoryResponse, UInt64String } from "exness-sdk";

type DealHistoryItem = DealsHistoryResponse["items"][number];

const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || "0123456789abcdef0123456789abcdef";

function decryptSecret(encryptedText: string): string {
  const parts = encryptedText.split(":");
  if (parts.length !== 2) throw new Error("Invalid encrypted key format");
  const iv = Buffer.from(parts[0], "hex");
  const encrypted = Buffer.from(parts[1], "hex");
  const decipher = createDecipheriv("aes-256-cbc", Buffer.from(ENCRYPTION_KEY), iv);
  let decrypted = decipher.update(encrypted);
  decrypted = Buffer.concat([decrypted, decipher.final()]);
  return decrypted.toString("utf8");
}

function parseEd25519PrivateKey(raw: string): Uint8Array {
  const trimmed = raw.trim().replace(/^["']|["']$/g, "").trim();
  if (!trimmed) {
    throw new Error("Exness Private Key is required.");
  }

  if (trimmed.startsWith("exnsk-")) {
    throw new Error(
      "You pasted the API Key (exnsk-...) into the Private Key box. Paste your Private Key (128-hex or -----BEGIN PRIVATE KEY-----) instead."
    );
  }

  // 1. PEM format (e.g. -----BEGIN PRIVATE KEY-----)
  if (trimmed.includes("BEGIN")) {
    const b64 = trimmed
      .replace(/-----BEGIN [^-]+-----/g, "")
      .replace(/-----END [^-]+-----/g, "")
      .replace(/\s+/g, "");
    const der = Buffer.from(b64, "base64");
    if (der.length >= 32) {
      return new Uint8Array(der.subarray(der.length - 32));
    }
  }

  // 2. 64-char hex seed (or 128-char hex keypair -> first 32 bytes seed)
  const cleanHex = trimmed.replace(/\s+/g, "").replace(/^0x/i, "");
  if (/^[0-9a-fA-F]{64}$/.test(cleanHex)) {
    return new Uint8Array(Buffer.from(cleanHex, "hex"));
  }
  if (/^[0-9a-fA-F]{128}$/.test(cleanHex)) {
    return new Uint8Array(Buffer.from(cleanHex.slice(0, 64), "hex"));
  }

  // 3. Base64 / Base64URL seed
  const normalizedB64 = trimmed.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalizedB64.padEnd(Math.ceil(normalizedB64.length / 4) * 4, "=");
  const buf = Buffer.from(padded, "base64");
  if (buf.length === 32) {
    return new Uint8Array(buf);
  }
  if (buf.length >= 64) {
    return new Uint8Array(buf.subarray(0, 32));
  }
  if (buf.length === 44) {
    throw new Error(
      "You pasted the Public Key into the Private Key box. Click 'Generate Keypair' to auto-fill the Private Key, or paste the private key shown once by Exness."
    );
  }

  throw new Error(
    "Invalid Exness Private Key format. Paste the 128-char hex private key from Exness, a 32-byte hex/base64 seed, or click 'Generate Keypair'."
  );
}

export async function generateExnessKeypairAction() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "der" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  return {
    publicKeyBase64: Buffer.from(publicKey).toString("base64"),
    privateKeyPem: privateKey,
  };
}

function createExnessClient(params: {
  apiKey: string;
  privateKeyRaw: string;
  apiHost?: string;
  clockOffsetMs?: number;
}) {
  const rawHost = (params.apiHost || "https://api.exness.com").trim().replace(/\/+$/, "");
  const baseUrl = rawHost.startsWith("http") ? rawHost : `https://${rawHost}`;
  const privateKey = parseEd25519PrivateKey(params.privateKeyRaw);

  return new ExnessClient({
    baseUrl,
    auth: {
      type: "signed",
      apiKey: params.apiKey.trim(),
      privateKey,
    },
    ...(typeof params.clockOffsetMs === "number" ? { clockOffsetMs: params.clockOffsetMs } : {}),
  });
}

function toBase64Url(bytes: Uint8Array | Buffer): string {
  return Buffer.from(bytes)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function buildExnessSignedHeaders(params: {
  apiKey: string;
  privateKeySeed: Uint8Array;
  method: string;
  pathWithQuery: string;
  body?: string;
  idempotencyKey?: string;
  clockOffsetMs?: number;
}) {
  const timestamp = Date.now() + (params.clockOffsetMs ?? 0) - 1000;
  const bodyStr = params.body ?? "";
  const bodyHash = toBase64Url(createHash("sha256").update(bodyStr, "utf8").digest());
  const idempotencyKey = params.idempotencyKey ?? "";

  const payload = {
    api_key: params.apiKey,
    idempotency_key: idempotencyKey,
    timestamp,
    sign_version: 1,
    method: params.method.toUpperCase(),
    path: params.pathWithQuery,
    body_hash: bodyHash,
  };

  const payloadBytes = Buffer.from(JSON.stringify(payload), "utf8");
  const pkcs8Prefix = Buffer.from("302e020100300506032b657004220420", "hex");
  const keyObj = createPrivateKey({
    key: Buffer.concat([pkcs8Prefix, Buffer.from(params.privateKeySeed)]),
    format: "der",
    type: "pkcs8",
  });
  const signature = sign(null, payloadBytes, keyObj);

  return {
    "EXN-API-KEY": params.apiKey,
    "EXN-TIMESTAMP": String(timestamp),
    "EXN-SIGN-VERSION": "1",
    "EXN-IDEMPOTENCY-KEY": idempotencyKey,
    "EXN-DATA": toBase64Url(payloadBytes),
    "EXN-SIGN": toBase64Url(signature),
  };
}

async function resolveAccessPointFromGateway(params: {
  exId: UInt64String;
  apiKey: string;
  privateKeyRaw: string;
  gatewayHost: string;
}): Promise<{ accessPointUrl: string; clockOffsetMs: number }> {
  const rawHost = params.gatewayHost.trim().replace(/\/+$/, "");
  const baseUrl = rawHost.startsWith("http") ? rawHost : `https://${rawHost}`;
  const privateKey = parseEd25519PrivateKey(params.privateKeyRaw);
  const pathWithQuery = `/v1/trading/access-point?account_id=${encodeURIComponent(params.exId)}`;

  let clockOffsetMs = 0;

  for (let attempt = 0; attempt < 2; attempt++) {
    const headers = buildExnessSignedHeaders({
      apiKey: params.apiKey.trim(),
      privateKeySeed: privateKey,
      method: "GET",
      pathWithQuery,
      clockOffsetMs,
    });

    const res = await fetch(`${baseUrl}${pathWithQuery}`, {
      method: "GET",
      headers: {
        ...headers,
        Accept: "application/json",
        "User-Agent": "ProfitPulse/1.0",
      },
      signal: AbortSignal.timeout(15000),
    });

    const serverDate = res.headers.get("date");
    if (serverDate) {
      const serverMs = Date.parse(serverDate);
      if (Number.isFinite(serverMs)) {
        clockOffsetMs = serverMs - Date.now();
      }
    }

    const text = await res.text();
    let json: any = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = {};
    }

    if (res.ok && json?.access_point) {
      return { accessPointUrl: json.access_point, clockOffsetMs };
    }

    const code = json?.code ?? res.status;
    const errName = json?.error_message || res.statusText || "Request failed";
    const desc = json?.description ? ` — ${json.description}` : "";

    // Retry once with synced clockOffsetMs if Exness rejected timestamp
    if (
      attempt === 0 &&
      (code === 1000 || code === 1001 || /timestamp/i.test(`${errName} ${desc}`))
    ) {
      continue;
    }

    throw new Error(`[${code}] ${errName}${desc}`);
  }

  throw new Error("Failed to resolve Exness Access Point.");
}

async function getTradingClientForAccount(params: {
  exId: UInt64String;
  apiKey: string;
  privateKeyRaw: string;
  apiHost?: string;
  accessPointOverride?: string;
}): Promise<{ client: ExnessClient; accessPointUrl: string }> {
  const rawOverride = (params.accessPointOverride || "").trim().replace(/\/+$/, "");
  const isGatewayPlaceholder =
    !rawOverride ||
    rawOverride.includes("api.exness.com") ||
    rawOverride.includes("api.exness-api.com");

  if (!isGatewayPlaceholder) {
    const normalized = rawOverride.startsWith("http") ? rawOverride : `https://${rawOverride}`;
    return {
      client: createExnessClient({
        apiKey: params.apiKey,
        privateKeyRaw: params.privateKeyRaw,
        apiHost: normalized,
      }),
      accessPointUrl: normalized,
    };
  }

  const gatewayHost = params.apiHost || "https://api.exness.com";
  const { accessPointUrl, clockOffsetMs } = await resolveAccessPointFromGateway({
    exId: params.exId,
    apiKey: params.apiKey,
    privateKeyRaw: params.privateKeyRaw,
    gatewayHost,
  });

  return {
    client: createExnessClient({
      apiKey: params.apiKey,
      privateKeyRaw: params.privateKeyRaw,
      apiHost: accessPointUrl,
      clockOffsetMs,
    }),
    accessPointUrl,
  };
}

export async function testAndProvisionExnessAccount(data: {
  exnessAccountId: string;
  apiKey: string;
  privateKey: string;
  apiHost?: string;
  accessPointOverride?: string;
}) {
  try {
    const accountId = data.exnessAccountId.trim();
    const apiKey = data.apiKey.trim();
    const apiHost = (data.apiHost || "https://api.exness.com").trim();

    if (!accountId) throw new Error("Exness Account ID is required");
    if (!apiKey) throw new Error("Exness API Key (exnsk-...) is required");
    if (!data.privateKey.trim()) throw new Error("Exness Private Key is required");

    const exId = accountId as UInt64String;
    const { client: tradingClient, accessPointUrl } = await getTradingClientForAccount({
      exId,
      apiKey,
      privateKeyRaw: data.privateKey,
      apiHost,
      accessPointOverride: data.accessPointOverride,
    });

    const details = await tradingClient.configuration.getAccountDetails(exId);
    let snapshot: any = null;
    try {
      snapshot = await tradingClient.trading.getTradingStateSnapshot(exId);
    } catch (snapErr: any) {
      console.warn("Exness snapshot warning (non-fatal on provision):", snapErr?.message);
    }

    const encryptedPrivateKey = await encryptPassword(data.privateKey.trim());
    const balance = Number(snapshot?.account_state?.balance ?? 0);
    const equity = Number(snapshot?.account_state?.equity ?? balance);
    const currency = details?.settings?.currency === "INR" ? "INR" : "USD";

    return {
      success: true,
      accountName: details?.account_name || `Exness (${accountId})`,
      currency: currency as "USD" | "INR",
      balance,
      equity,
      encryptedPrivateKey,
      resolvedAccessPoint: accessPointUrl,
    };
  } catch (err: any) {
    console.error("Exness provision error:", err);
    return {
      success: false,
      error: err?.message || "Failed to authenticate with Exness API",
    };
  }
}

export async function syncExnessAccountData(accountId: string): Promise<{
  success: boolean;
  syncedTrades?: number;
  balance?: number;
  equity?: number;
  openPositions?: number;
  error?: string;
}> {
  try {
    const accountRef = doc(db, "accounts", accountId);
    const accountSnap = await getDoc(accountRef);
    if (!accountSnap.exists()) {
      throw new Error("Account not found in database.");
    }

    const accountData = accountSnap.data() as AccountDoc;
    if (
      !accountData.exness_account_id ||
      !accountData.exness_api_key ||
      !accountData.exness_private_key_enc
    ) {
      throw new Error("Missing Exness API credentials on this account.");
    }

    const privateKeyRaw = decryptSecret(accountData.exness_private_key_enc);
    const exId = accountData.exness_account_id as UInt64String;
    const savedHost = accountData.exness_api_host || "";
    const discoveryHost = accountData.exness_discovery_host || savedHost || "https://api.exness.com";
    const isDirectAccessPoint =
      Boolean(savedHost) &&
      !savedHost.includes("api.exness.com") &&
      !savedHost.includes("api.exness-api.com");

    const { client } = await getTradingClientForAccount({
      exId,
      apiKey: accountData.exness_api_key,
      privateKeyRaw,
      apiHost: discoveryHost,
      accessPointOverride: isDirectAccessPoint ? savedHost : undefined,
    });

    // 1. Live account snapshot (balance, equity, open positions)
    const snapshot = await client.trading.getTradingStateSnapshot(exId);
    const balance = Number(snapshot?.account_state?.balance ?? accountData.current_balance ?? 0);
    const equity = Number(snapshot?.account_state?.equity ?? balance);

    // 2. Paginate deals history (last 90 days)
    const fromIso = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
    const toIso = new Date().toISOString();
    const allItems: DealHistoryItem[] = [];
    let cursor: string | undefined = undefined;

    for (let page = 0; page < 10; page++) {
      const res = await client.history.getDealsHistory(exId, {
        from: fromIso,
        to: toIso,
        limit: 200,
        ...(cursor ? { cursor } : {}),
      });
      if (res?.items?.length) {
        allItems.push(...res.items);
      }
      if (!res?.has_more || !res?.next_cursor) break;
      cursor = res.next_cursor;
    }

    // Group entry & exit deals by position_id
    const entriesByPos = new Map<string, DealHistoryItem>();
    const exitDeals: DealHistoryItem[] = [];

    for (const item of allItems) {
      const deal = item.deal;
      const posId = deal.position_id || deal.order_id || deal.deal_id;
      const hasProfit = deal.profit && deal.profit.amount !== undefined && Number(deal.profit.amount) !== 0;
      const isCloseType =
        deal.type?.toLowerCase().includes("close") ||
        deal.type?.toLowerCase().includes("out") ||
        hasProfit;

      if (isCloseType && deal.instrument) {
        exitDeals.push(item);
      } else if (deal.instrument && !entriesByPos.has(posId)) {
        entriesByPos.set(posId, item);
      }
    }

    const batch = writeBatch(db);
    let syncedCount = 0;

    for (const item of exitDeals) {
      const deal = item.deal;
      const dedupKey = `exn_${deal.deal_id}`;

      const posId = deal.position_id || deal.order_id || deal.deal_id;
      const entryItem = entriesByPos.get(posId);
      const entryDeal = entryItem?.deal;

      const direction: "BUY" | "SELL" =
        (entryDeal?.direction || deal.direction || "buy").toLowerCase() === "sell"
          ? "SELL"
          : "BUY";
      const openPrice = Number(entryDeal?.price ?? deal.price ?? 0);
      const closePrice = Number(deal.price ?? openPrice);
      const lotSize = Number(deal.volume ?? entryDeal?.volume ?? 0.01);
      const pnl = Number(deal.profit?.amount ?? 0);
      const commission =
        Number(deal.commission ?? 0) + Number(entryDeal?.commission ?? 0);

      let pips = 0;
      if (openPrice > 0 && closePrice > 0) {
        const diff = direction === "BUY" ? closePrice - openPrice : openPrice - closePrice;
        pips = deal.instrument?.includes("JPY") ? diff * 100 : diff * 10000;
      }

      const tradeRef = doc(db, "trades", dedupKey);
      const tradeDoc: TradeDoc = {
        id: dedupKey,
        account_id: accountId,
        symbol: (deal.instrument || "UNKNOWN").toUpperCase(),
        direction,
        lot_size: lotSize,
        open_price: openPrice,
        close_price: closePrice,
        open_time: entryDeal?.create_time || entryItem?.event_time || deal.create_time || item.event_time,
        close_time: deal.create_time || item.event_time,
        pips: Number(pips.toFixed(1)),
        profit_loss: Number(pnl.toFixed(2)),
        commission: Number(commission.toFixed(2)),
        swap: 0,
        notes: `Synced via Exness API (${exId})`,
        screenshot_url: "",
        mistake_tags: [],
      };

      batch.set(tradeRef, tradeDoc, { merge: true });
      syncedCount++;
    }

    batch.update(accountRef, {
      current_balance: Number(balance.toFixed(2)),
      current_equity: Number(equity.toFixed(2)),
      last_synced_at: new Date(),
    });

    await batch.commit();

    return {
      success: true,
      syncedTrades: syncedCount,
      balance: Number(balance.toFixed(2)),
      equity: Number(equity.toFixed(2)),
      openPositions: snapshot?.positions?.length || 0,
    };
  } catch (err: any) {
    console.error("Exness sync error:", err);
    return {
      success: false,
      error: err?.message || "Failed to sync Exness API account",
    };
  }
}
