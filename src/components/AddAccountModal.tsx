"use client";

import { useState } from "react";
import toast from "react-hot-toast";
import { useAuth } from "@/lib/firebase/authContext";
import { db } from "@/lib/firebase/config";
import { collection, doc, setDoc } from "firebase/firestore";
import ConnectMt5Modal from "@/components/ConnectMt5Modal";
import { AccountDoc } from "@/lib/firebase/schema";

interface AddAccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAdded: () => void;
}

export default function AddAccountModal({ isOpen, onClose, onAdded }: AddAccountModalProps) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);

  const [mode, setMode] = useState<"mt5" | "exness_api">("mt5");

  // MT5 (MetaApi) state
  const [mt5Server, setMt5Server] = useState("");
  const [mt5Login, setMt5Login] = useState("");
  const [investorPassword, setInvestorPassword] = useState("");
  const [startingBalance, setStartingBalance] = useState("");
  const [currency, setCurrency] = useState<"USD" | "INR">("USD");

  // Exness API (Direct) state
  const [exnessAccountId, setExnessAccountId] = useState("");
  const [exnessApiKey, setExnessApiKey] = useState("");
  const [exnessPrivateKey, setExnessPrivateKey] = useState("");
  const [exnessApiHost, setExnessApiHost] = useState("https://api.exness.com");
  const [exnessAccessPoint, setExnessAccessPoint] = useState("");
  const [generatedPublicKey, setGeneratedPublicKey] = useState("");
  const [generatingKeypair, setGeneratingKeypair] = useState(false);

  const handleGenerateKeypair = async () => {
    setGeneratingKeypair(true);
    try {
      const { generateExnessKeypairAction } = await import("@/app/actions/exnessActions");
      const pair = await generateExnessKeypairAction();
      setGeneratedPublicKey(pair.publicKeyBase64);
      setExnessPrivateKey(pair.privateKeyPem);
      toast.success("Ed25519 keypair generated! Paste the Public Key into Exness.");
    } catch (err: any) {
      toast.error(err?.message || "Failed to generate keypair");
    } finally {
      setGeneratingKeypair(false);
    }
  };

  const [createdAccount, setCreatedAccount] = useState<AccountDoc | null>(null);

  if (!isOpen && !createdAccount) return null;

  const saveAccountToFirestore = async (
    data: Omit<AccountDoc, "id" | "owner_uid" | "created_at" | "current_balance" | "current_equity">
  ): Promise<{ success: boolean; account?: AccountDoc; error?: string }> => {
    if (!user) return { success: false, error: "Not authenticated" };
    try {
      const newRef = doc(collection(db, "accounts"));
      const rawAccount: AccountDoc = {
        ...data,
        id: newRef.id,
        owner_uid: user.uid,
        current_balance: Number(data.initial_balance || 0),
        current_equity: Number(data.initial_balance || 0),
        created_at: new Date().toISOString(),
      };
      const cleanAccount = Object.fromEntries(
        Object.entries(rawAccount).filter(([_, v]) => v !== undefined)
      ) as AccountDoc;
      await setDoc(newRef, cleanAccount);
      return { success: true, account: cleanAccount };
    } catch (err: any) {
      return { success: false, error: err?.message || "Failed to save account" };
    }
  };

  const handleSaveFreeMt5 = async () => {
    if (!user) return;
    if (!mt5Server.trim()) {
      toast.error("Broker / Server is required");
      return;
    }
    if (!mt5Login.trim()) {
      toast.error("Account ID / Login is required");
      return;
    }
    setLoading(true);
    try {
      const parsedStart = Math.max(0, Number(startingBalance) || 0);
      const label = `${mt5Server.trim()} (${mt5Login.trim()})`;
      const res = await saveAccountToFirestore({
        label,
        broker: mt5Server.trim(),
        account_type: "Real",
        market_type: currency === "INR" ? "DOMESTIC" : "GLOBAL",
        currency,
        initial_balance: parsedStart,
        mt5_login: mt5Login.trim(),
        mt5_server: mt5Server.trim(),
        connection_type: "manual",
      });

      if (!res.success || !res.account) {
        toast.error(res.error || "Failed to save account");
        return;
      }

      toast.success("Account saved! Choose Free Python Sync or Free EA Webhook.");
      setCreatedAccount(res.account);
      onAdded();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save account");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    if (mode === "exness_api") {
      if (!exnessAccountId.trim()) {
        toast.error("Exness Account ID is required");
        return;
      }
      if (!exnessApiKey.trim()) {
        toast.error("Exness API Key (exnsk-...) is required");
        return;
      }
      if (!exnessPrivateKey.trim()) {
        toast.error("Exness Private Key is required");
        return;
      }

      setLoading(true);
      try {
        const { testAndProvisionExnessAccount } = await import("@/app/actions/exnessActions");
        const provRes = await testAndProvisionExnessAccount({
          exnessAccountId: exnessAccountId.trim(),
          apiKey: exnessApiKey.trim(),
          privateKey: exnessPrivateKey.trim(),
          apiHost: exnessApiHost,
          accessPointOverride: exnessAccessPoint.trim() || undefined,
        });

        if (!provRes.success || !provRes.encryptedPrivateKey) {
          toast.error(provRes.error || "Failed to connect Exness API account.");
          return;
        }

        const parsedStart = Math.max(0, Number(startingBalance) || 0);
        const res = await saveAccountToFirestore({
          label: provRes.accountName || `Exness (${exnessAccountId.trim()})`,
          broker: "Exness (Direct API)",
          account_type: "Real",
          market_type: "GLOBAL",
          currency: provRes.currency || currency || "USD",
          initial_balance: parsedStart > 0 ? parsedStart : (provRes.balance || 0),
          connection_type: "exness_api",
          exness_account_id: exnessAccountId.trim(),
          exness_api_key: exnessApiKey.trim(),
          exness_private_key_enc: provRes.encryptedPrivateKey,
          exness_discovery_host: exnessApiHost.trim(),
          exness_api_host:
            provRes.resolvedAccessPoint || exnessAccessPoint.trim() || exnessApiHost.trim(),
        });

        if (!res.success || !res.account) {
          toast.error(res.error || "Failed to create account");
          return;
        }

        const { syncAccountData } = await import("@/app/actions/syncActions");
        const syncRes = await syncAccountData(res.account.id);
        if (syncRes.success) {
          toast.success(`Exness API connected & synced ${syncRes.syncedTrades || 0} trades!`);
        } else {
          toast.success("Exness API account connected!");
        }

        setExnessAccountId("");
        setExnessApiKey("");
        setExnessPrivateKey("");
        onAdded();
        onClose();
      } catch (err: any) {
        toast.error(err.message || "Failed to connect Exness API");
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!mt5Server.trim()) {
      toast.error("Broker / Server is required");
      return;
    }
    if (!mt5Login.trim()) {
      toast.error("Account ID / Login is required");
      return;
    }
    if (!investorPassword.trim()) {
      toast.error("Investor Password is required");
      return;
    }

    setLoading(true);
    try {
      const { encryptPassword, provisionMetaApiAccount } = await import("@/app/actions/mt5Actions");
      const provRes = await provisionMetaApiAccount({
        login: mt5Login.trim(),
        password: investorPassword.trim(),
        server: mt5Server.trim(),
        name: `${mt5Server.trim()} (${mt5Login.trim()})`,
      });

      const parsedStart = Math.max(0, Number(startingBalance) || 0);
      if (!provRes.success || !provRes.metaapiAccountId) {
        if ((provRes.error || "").toLowerCase().includes("top up")) {
          // Create the account without MetaAPI Cloud and open ConnectMt5Modal (Free Python / Free EA Webhook)
          const label = `${mt5Server.trim()} (${mt5Login.trim()})`;
          const res = await saveAccountToFirestore({
            label,
            broker: mt5Server.trim(),
            account_type: "Real",
            market_type: currency === "INR" ? "DOMESTIC" : "GLOBAL",
            currency,
            initial_balance: parsedStart,
            mt5_login: mt5Login.trim(),
            mt5_server: mt5Server.trim(),
            connection_type: "manual",
          });

          if (res.success && res.account) {
            toast.success("Account saved! Choose Free Python Sync or Free EA Webhook.");
            setCreatedAccount(res.account);
            onAdded();
            return;
          } else {
            toast.error(res.error || "Failed to save account");
            return;
          }
        }
        toast.error(provRes.error || "Failed to connect MT5 account via cloud sync.");
        return;
      }

      const encryptedPassword = provRes.encryptedPassword || (await encryptPassword(investorPassword.trim()));
      const label = `${mt5Server.trim()} (${mt5Login.trim()})`;

      const res = await saveAccountToFirestore({
        label,
        broker: mt5Server.trim(),
        account_type: "Real",
        market_type: currency === "INR" ? "DOMESTIC" : "GLOBAL",
        currency,
        initial_balance: parsedStart,
        mt5_login: mt5Login.trim(),
        mt5_server: mt5Server.trim(),
        investor_password: encryptedPassword,
        metaapi_account_id: provRes.metaapiAccountId,
      });

      if (!res.success || !res.account) {
        toast.error(res.error || "Failed to create account");
        return;
      }

      const { syncAccountData } = await import("@/app/actions/syncActions");
      const syncRes = await syncAccountData(res.account.id);

      if (syncRes.success) {
        toast.success(`Connected & synced ${syncRes.syncedTrades || 0} trades!`);
      } else {
        toast.success("MT5 account connected!");
      }

      setMt5Server("");
      setMt5Login("");
      setInvestorPassword("");
      setStartingBalance("");
      onAdded();
      onClose();
    } catch (err: any) {
      toast.error(err.message || "Failed to connect account");
    } finally {
      setLoading(false);
    }
  };

  if (createdAccount) {
    return (
      <ConnectMt5Modal
        isOpen={true}
        onClose={() => {
          setCreatedAccount(null);
          onClose();
        }}
        account={createdAccount}
        onConnected={onAdded}
      />
    );
  }

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-sm">
      <div className="min-h-full flex items-center justify-center p-4 py-8">
        <div className="bg-surface rounded-2xl shadow-xl border border-default w-full max-w-md relative animate-in fade-in zoom-in duration-200 overflow-hidden">
          <div className="flex justify-between items-center p-4 sm:p-5 border-b border-default bg-elevated/60">
            <h3 className="text-lg font-bold text-primary flex items-center gap-2 tracking-tight">
              <i className="las la-plug text-2xl text-blue-500"></i>{" "}
              {mode === "exness_api" ? "Connect Exness API" : "Connect MT5 Account"}
            </h3>
            <button
              type="button"
              onClick={onClose}
              className="text-secondary hover:text-primary transition-colors p-1 rounded-lg hover:bg-base"
            >
              <i className="las la-times text-xl"></i>
            </button>
          </div>

          <div className="px-4 sm:px-6 pt-4">
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-base border border-default text-xs font-bold">
              <button
                type="button"
                onClick={() => setMode("mt5")}
                className={`py-2 px-3 rounded-lg transition-all cursor-pointer ${
                  mode === "mt5"
                    ? "bg-blue-600 text-white shadow-xs"
                    : "text-secondary hover:text-primary"
                }`}
              >
                MT5 (MetaApi)
              </button>
              <button
                type="button"
                onClick={() => setMode("exness_api")}
                className={`py-2 px-3 rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                  mode === "exness_api"
                    ? "bg-amber-500 text-slate-950 shadow-xs"
                    : "text-secondary hover:text-primary"
                }`}
              >
                <span>Exness API</span>
                <span className="text-[9px] px-1.5 py-0.5 rounded bg-black/15 dark:bg-white/15 font-extrabold uppercase">
                  Direct
                </span>
              </button>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-4">
            {mode === "exness_api" ? (
              <>
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[11px] text-secondary leading-relaxed">
                  Connect directly via <strong className="text-primary">Exness Personal Area → API Management</strong> (Trading API, Read-only). No MetaApi or MT5 password needed.
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-secondary uppercase tracking-wider mb-1.5">
                      Exness Account ID
                    </label>
                    <input
                      required
                      type="text"
                      placeholder="e.g. 8066808"
                      value={exnessAccountId}
                      onChange={(e) => setExnessAccountId(e.target.value)}
                      className="w-full bg-base border border-default rounded-xl px-3.5 py-2.5 text-sm text-primary outline-none focus:border-blue-500 transition-colors font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-secondary uppercase tracking-wider mb-1.5">
                      Gateway Host (DNS Hostnames)
                    </label>
                    <input
                      required
                      type="text"
                      placeholder="https://api.exness.com"
                      value={exnessApiHost}
                      onChange={(e) => setExnessApiHost(e.target.value)}
                      className="w-full bg-base border border-default rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-primary outline-none focus:border-blue-500 transition-colors font-mono"
                    />
                    <div className="flex items-center gap-1.5 mt-1">
                      <button
                        type="button"
                        onClick={() => setExnessApiHost("https://api.exness.com")}
                        className="text-[10px] px-1.5 py-0.5 rounded bg-elevated border border-default text-secondary hover:text-primary"
                      >
                        api.exness.com
                      </button>
                      <button
                        type="button"
                        onClick={() => setExnessApiHost("https://api.exness-api.com")}
                        className="text-[10px] px-1.5 py-0.5 rounded bg-elevated border border-default text-secondary hover:text-primary"
                      >
                        api.exness-api.com
                      </button>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-secondary uppercase tracking-wider mb-1.5">
                    API Key (`EXN-API-KEY`)
                  </label>
                  <input
                    required
                    type="text"
                    placeholder="exnsk-..."
                    value={exnessApiKey}
                    onChange={(e) => setExnessApiKey(e.target.value)}
                    className="w-full bg-base border border-default rounded-xl px-3.5 py-2.5 text-sm text-primary outline-none focus:border-blue-500 transition-colors font-mono"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="block text-xs font-bold text-secondary uppercase tracking-wider">
                      Private Key (128-hex or PEM)
                    </label>
                    <button
                      type="button"
                      onClick={handleGenerateKeypair}
                      disabled={generatingKeypair}
                      className="text-[11px] font-bold text-amber-600 dark:text-amber-400 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <i className="las la-key"></i>
                      <span>{generatingKeypair ? "Generating..." : "Generate Keypair"}</span>
                    </button>
                  </div>

                  {generatedPublicKey && (
                    <div className="mb-2 p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold uppercase text-emerald-600 dark:text-emerald-400">
                          Paste into Exness (&ldquo;I&apos;ll use my own public key&rdquo;)
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(generatedPublicKey);
                            toast.success("Public key copied!");
                          }}
                          className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-600 text-white hover:bg-emerald-700"
                        >
                          Copy
                        </button>
                      </div>
                      <p className="text-[10px] font-mono text-primary break-all select-all bg-base/80 p-1.5 rounded border border-default">
                        {generatedPublicKey}
                      </p>
                    </div>
                  )}

                  <textarea
                    required
                    rows={3}
                    placeholder="Paste your Exness 128-char hex private key or private.pem..."
                    value={exnessPrivateKey}
                    onChange={(e) => setExnessPrivateKey(e.target.value)}
                    className="w-full bg-base border border-default rounded-xl px-3.5 py-2.5 text-xs text-primary outline-none focus:border-blue-500 transition-colors font-mono resize-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-secondary uppercase tracking-wider mb-1.5">
                    Access Point URL <span className="text-muted font-normal normal-case">(Optional)</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. https://ap-4decef67.exness.com (leave blank for auto-discovery)"
                    value={exnessAccessPoint}
                    onChange={(e) => setExnessAccessPoint(e.target.value)}
                    className="w-full bg-base border border-default rounded-xl px-3.5 py-2 text-xs text-primary outline-none focus:border-blue-500 transition-colors font-mono"
                  />
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-bold text-secondary uppercase tracking-wider mb-1.5">
                    Broker / Server
                  </label>
                  <input
                    required
                    type="text"
                    placeholder="e.g. Elefin-Live, Exness-MT5Real"
                    value={mt5Server}
                    onChange={(e) => setMt5Server(e.target.value)}
                    className="w-full bg-base border border-default rounded-xl px-4 py-2.5 text-sm text-primary outline-none focus:border-blue-500 transition-colors font-semibold"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-secondary uppercase tracking-wider mb-1.5">
                      Account ID / Login
                    </label>
                    <input
                      required
                      type="text"
                      placeholder="e.g. 50123456"
                      value={mt5Login}
                      onChange={(e) => setMt5Login(e.target.value)}
                      className="w-full bg-base border border-default rounded-xl px-3.5 py-2.5 text-sm text-primary outline-none focus:border-blue-500 transition-colors font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-secondary uppercase tracking-wider mb-1.5">
                      Investor Password
                    </label>
                    <input
                      required
                      type="password"
                      placeholder="Read-only password"
                      value={investorPassword}
                      onChange={(e) => setInvestorPassword(e.target.value)}
                      className="w-full bg-base border border-default rounded-xl px-3.5 py-2.5 text-sm text-primary outline-none focus:border-blue-500 transition-colors"
                    />
                  </div>
                </div>
              </>
            )}

            {/* Starting Balance & Currency (works for both New MT5 & Exness accounts) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-secondary uppercase tracking-wider mb-1.5">
                  Starting Balance <span className="text-muted font-normal normal-case">(Optional)</span>
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  placeholder="e.g. 10000"
                  value={startingBalance}
                  onChange={(e) => setStartingBalance(e.target.value)}
                  className="w-full bg-base border border-default rounded-xl px-3.5 py-2.5 text-sm text-primary outline-none focus:border-blue-500 transition-colors font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-secondary uppercase tracking-wider mb-1.5">
                  Currency
                </label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as "USD" | "INR")}
                  className="w-full bg-base border border-default rounded-xl px-3 py-2.5 text-sm text-primary outline-none focus:border-blue-500 transition-colors font-semibold"
                >
                  <option value="USD">USD ($)</option>
                  <option value="INR">INR (₹)</option>
                </select>
              </div>
            </div>

            <div className="pt-2 flex flex-col-reverse sm:flex-row gap-3">
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:w-1/2 py-2.5 px-4 rounded-xl border border-default bg-elevated text-secondary hover:text-primary font-bold text-sm transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading}
                className="btn-primary w-full sm:w-1/2 py-2.5 px-4 rounded-xl font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <i className="las la-spinner la-spin text-lg"></i> Connecting...
                  </>
                ) : (
                  <>
                    <i className="las la-link text-lg"></i>{" "}
                    {mode === "exness_api" ? "Connect Exness" : "Connect MT5"}
                  </>
                )}
              </button>
            </div>

            {mode === "mt5" && (
              <button
                type="button"
                disabled={loading}
                onClick={handleSaveFreeMt5}
                className="w-full py-2.5 px-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-bold text-xs flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                <i className="las la-bolt text-base"></i>
                <span>Save &amp; Sync Free (EA Webhook / Python — No MetaApi)</span>
              </button>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}
