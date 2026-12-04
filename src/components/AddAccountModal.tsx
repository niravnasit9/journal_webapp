"use client";

import { useState } from "react";
import toast from "react-hot-toast";
import { useAuth } from "@/lib/firebase/authContext";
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

  const [mt5Server, setMt5Server] = useState("");
  const [mt5Login, setMt5Login] = useState("");
  const [investorPassword, setInvestorPassword] = useState("");
  const [createdAccount, setCreatedAccount] = useState<AccountDoc | null>(null);

  if (!isOpen && !createdAccount) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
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

      if (!provRes.success || !provRes.metaapiAccountId) {
        toast.error(provRes.error || "Failed to connect MT5 account via cloud sync.");
        return;
      }

      const encryptedPassword = provRes.encryptedPassword || (await encryptPassword(investorPassword.trim()));
      const { createManualAccountAction } = await import("@/app/actions/accountActions");
      const label = `${mt5Server.trim()} (${mt5Login.trim()})`;

      const res = await createManualAccountAction(user.uid, {
        label,
        broker: mt5Server.trim(),
        account_type: "Real",
        market_type: "GLOBAL",
        currency: "USD",
        initial_balance: 0,
        mt5_login: mt5Login.trim(),
        mt5_server: mt5Server.trim(),
        investor_password: encryptedPassword,
        metaapi_account_id: provRes.metaapiAccountId,
      });

      if (!res.success || !res.accountId) {
        toast.error(res.error || "Failed to create account");
        return;
      }

      const { syncAccountData } = await import("@/app/actions/syncActions");
      const syncRes = await syncAccountData(res.accountId);

      if (syncRes.success) {
        toast.success(`Connected & synced ${syncRes.syncedTrades || 0} trades!`);
      } else {
        toast.success("MT5 account connected!");
      }

      setMt5Server("");
      setMt5Login("");
      setInvestorPassword("");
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
              <i className="las la-plug text-2xl text-blue-500"></i> Connect MT5 Account
            </h3>
            <button
              type="button"
              onClick={onClose}
              className="text-secondary hover:text-primary transition-colors p-1 rounded-lg hover:bg-base"
            >
              <i className="las la-times text-xl"></i>
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-4">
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
                    <i className="las la-link text-lg"></i> Connect MT5
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
