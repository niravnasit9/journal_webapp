"use client";

import { useState, useEffect } from "react";
import { useAuth } from "@/lib/firebase/authContext";
import { useDemo } from "@/lib/demoContext";
import { db } from "@/lib/firebase/config";
import { collection, query, where, getDocs } from "firebase/firestore";
import toast from "react-hot-toast";
import { AccountDoc, TradeDoc } from "@/lib/firebase/schema";
import { tradeService } from "@/services/tradeService";
import Link from "next/link";
import AddAccountModal from "@/components/AddAccountModal";
import EditAccountModal from "@/components/EditAccountModal";
import ConnectMt5Modal from "@/components/ConnectMt5Modal";
import ConfirmModal from "@/components/ui/ConfirmModal";
import { Card, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { DEMO_ACCOUNTS } from "@/lib/adminDemoData";
import { useUiStore } from "@/store/useUiStore";

export default function UserAccountsPage() {
  const { user, tier, role } = useAuth();
  const { isDemoMode } = useDemo();
  const { activeWorkspace, setWorkspace } = useUiStore();
  const isDomestic = activeWorkspace === "DOMESTIC";

  const [accounts, setAccounts] = useState<AccountDoc[]>([]);
  const [isAddManualOpen, setIsAddManualOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [accountToEdit, setAccountToEdit] = useState<AccountDoc | null>(null);
  const [mt5Account, setMt5Account] = useState<AccountDoc | null>(null);
  const [accountToDelete, setAccountToDelete] = useState<AccountDoc | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [typeFilter, setTypeFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [allTrades, setAllTrades] = useState<TradeDoc[]>([]);
  const [expandedCredsId, setExpandedCredsId] = useState<string | null>(null);

  useEffect(() => {
    if (user || isDemoMode) {
      fetchAccounts();
    }
  }, [user, role, isDemoMode]);

  const fetchAccounts = async () => {
    try {
      if (role === "admin") {
        setAccounts(DEMO_ACCOUNTS);
        return;
      }
      if (!user) return;

      const q = query(collection(db, "accounts"), where("owner_uid", "==", user.uid));
      const querySnapshot = await getDocs(q);
      const accs = querySnapshot.docs.map(
        (doc) => ({ id: doc.id, ...doc.data() } as AccountDoc)
      );
      setAccounts(accs);

      const accountIds = accs.map((a) => a.id);
      const fetchedTrades = await tradeService.fetchTradesForAccounts(accountIds);
      setAllTrades(fetchedTrades);
    } catch (error) {
      console.error("Error fetching accounts:", error);
    }
  };

  const maxAccounts =
    tier === "elite" ? Infinity : tier === "pro" ? 10 : tier === "starter" ? 3 : 1;
  const hasReachedLimit = accounts.length >= maxAccounts;

  const filteredAccounts = accounts.filter((acc) => {
    const isDom = acc.market_type === "DOMESTIC";
    if (isDomestic && !isDom) return false;
    if (!isDomestic && isDom) return false;

    if (
      searchQuery &&
      !acc.label.toLowerCase().includes(searchQuery.toLowerCase()) &&
      !(acc.broker || "").toLowerCase().includes(searchQuery.toLowerCase())
    ) {
      return false;
    }

    if (typeFilter !== "all" && acc.account_type !== typeFilter) return false;
    return true;
  });

  return (
    <div className="w-full min-w-0 space-y-6 animate-in fade-in font-sans max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-primary tracking-tight">Accounts</h1>
          <p className="text-sm text-secondary mt-0.5">
            Manage your {isDomestic ? "Indian Domestic (INR)" : "Global (USD)"} trading accounts
            {" · "}
            <span className="font-medium text-primary">
              {accounts.length}
              {maxAccounts === Infinity ? " / ∞" : ` / ${maxAccounts}`}
            </span>{" "}
            used
          </p>
        </div>

        <div className="flex items-center bg-surface border border-default rounded-xl p-0.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setWorkspace("GLOBAL")}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
              !isDomestic
                ? "bg-blue-600 text-white"
                : "text-secondary hover:text-primary"
            }`}
          >
            Global (USD)
          </button>
          <button
            type="button"
            onClick={() => setWorkspace("DOMESTIC")}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
              isDomestic
                ? "bg-emerald-600 text-white"
                : "text-secondary hover:text-primary"
            }`}
          >
            Domestic (INR)
          </button>
        </div>
      </div>

      {/* Search & Filter Top Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-surface border border-default rounded-xl p-4">
        <div className="w-full md:w-96">
          <Input
            placeholder="Search accounts or brokers..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            leftIcon={<i className="las la-search text-lg" />}
          />
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 w-full md:w-auto">
          <div className="w-full sm:w-40 flex-shrink-0">
            <Select
              options={[
                { value: "all", label: "All Types" },
                { value: "real", label: "Live / Real" },
                { value: "funded", label: "Funded" },
                { value: "challenge", label: "Challenge" },
                { value: "demo", label: "Demo" },
              ]}
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
            />
          </div>

          <Button
            onClick={() => {
              if (hasReachedLimit) {
                toast.error(
                  `You've reached your limit of ${maxAccounts} account${
                    maxAccounts > 1 ? "s" : ""
                  } on the ${tier || "Free"} plan. Upgrade to add more.`,
                  { duration: 4000 }
                );
              } else {
                setIsAddManualOpen(true);
              }
            }}
            variant="primary"
            className={`w-full sm:w-auto justify-center ${hasReachedLimit ? "opacity-80" : ""}`}
            leftIcon={
              <i className={`las ${hasReachedLimit ? "la-lock" : "la-plus"} text-lg`} />
            }
          >
            {hasReachedLimit ? "Upgrade to Add" : "Add Account"}
          </Button>
        </div>
      </div>

      {/* Account Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {filteredAccounts.length === 0 ? (
          <div className="col-span-full py-16 flex flex-col items-center justify-center border border-dashed border-default rounded-xl bg-surface">
            <div className="w-14 h-14 bg-elevated border border-subtle rounded-2xl flex items-center justify-center mb-4 text-muted">
              <i className="las la-wallet text-3xl" />
            </div>
            <h3 className="text-lg font-bold text-primary mb-1.5">No Accounts Found</h3>
            <p className="text-secondary text-sm text-center max-w-md mb-5">
              {isDomestic
                ? "Add a domestic broker account to track NSE/BSE equities, F&O, and IPOs."
                : "Add a global account or connect MetaTrader 5 to track your trades."}
            </p>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsAddManualOpen(true)}
              leftIcon={<i className="las la-plus text-base" />}
            >
              Add Account
            </Button>
          </div>
        ) : (
          filteredAccounts.map((account) => {
            const accTrades = allTrades.filter((t) => t.account_id === account.id);
            let ipoPnl = 0;
            let tradePnl = 0;
            let wins = 0;
            let computedEquity = account.initial_balance;

            accTrades.forEach((t) => {
              const pnl = isDomestic
                ? (t as any).net_pnl ?? t.profit_loss ?? 0
                : (t.profit_loss || 0) - (t.commission || 0);
              computedEquity += pnl;
              if (pnl > 0) wins++;
              if ((t as any).domestic_segment === "IPO") {
                ipoPnl += pnl;
              } else {
                tradePnl += pnl;
              }
            });

            const totalPnl = computedEquity - account.initial_balance;
            const winRate = accTrades.length > 0 ? (wins / accTrades.length) * 100 : 0;
            const sym = account.currency === "INR" ? "₹" : "$";
            const isCredsOpen = expandedCredsId === account.id;

            return (
              <Card
                key={account.id}
                className="flex flex-col border border-default bg-surface hover:border-blue-500/40 transition-colors shadow-sm overflow-hidden"
              >
                <CardContent className="flex-1 flex flex-col p-5 sm:p-6">
                  {/* Card Header */}
                  <div className="flex justify-between items-start gap-3 mb-6">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div className="w-11 h-11 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center shrink-0 text-blue-600 dark:text-blue-400">
                        <i className={`las ${isDomestic ? "la-landmark" : "la-shield-alt"} text-xl`} />
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-lg sm:text-xl font-bold text-primary tracking-tight truncate">
                          {account.label}
                        </h2>
                        <div className="flex flex-wrap items-center gap-2 mt-1">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            Active
                          </span>
                          <span className="text-xs text-secondary">
                            {account.broker || "Personal"} · {account.currency}
                          </span>
                          <span className="text-xs text-muted capitalize">
                            · {account.account_type}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setAccountToEdit(account);
                          setIsEditModalOpen(true);
                        }}
                        className="w-8 h-8 flex items-center justify-center text-muted hover:text-primary hover:bg-elevated rounded-lg transition-colors cursor-pointer"
                        title="Edit Account"
                      >
                        <i className="las la-pen text-base" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setAccountToDelete(account)}
                        className="w-8 h-8 flex items-center justify-center text-muted hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors cursor-pointer"
                        title="Delete Account"
                      >
                        <i className="las la-trash-alt text-base" />
                      </button>
                    </div>
                  </div>

                  {/* Balances */}
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-5">
                    <div>
                      <p className="text-[11px] text-muted font-semibold uppercase tracking-wider mb-0.5">
                        Starting Balance
                      </p>
                      <p className="text-base font-mono font-semibold text-secondary">
                        {sym}
                        {account.initial_balance.toLocaleString("en-IN", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </p>
                    </div>
                    <div className="sm:text-right">
                      <p className="text-[11px] text-muted font-semibold uppercase tracking-wider mb-0.5">
                        Current Equity
                      </p>
                      <p className="text-2xl sm:text-3xl font-extrabold font-mono text-primary">
                        {sym}
                        {computedEquity.toLocaleString("en-IN", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </p>
                    </div>
                  </div>

                  {/* P&L Breakdown */}
                  <div className="mb-5 p-3.5 rounded-xl bg-elevated/60 border border-subtle grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <p className="text-[10px] text-muted font-semibold uppercase tracking-wider mb-0.5">
                        Net Return
                      </p>
                      <p
                        className={`text-sm font-mono font-bold ${
                          totalPnl >= 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                        }`}
                      >
                        {totalPnl >= 0 ? "+" : "-"}
                        {sym}
                        {Math.abs(totalPnl).toLocaleString("en-IN", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </p>
                    </div>

                    {isDomestic ? (
                      <>
                        <div>
                          <p className="text-[10px] text-muted font-semibold uppercase tracking-wider mb-0.5">
                            Trades
                          </p>
                          <p
                            className={`text-sm font-mono font-semibold ${
                              tradePnl >= 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400"
                            }`}
                          >
                            {tradePnl >= 0 ? "+" : "-"}
                            {sym}
                            {Math.abs(tradePnl).toLocaleString("en-IN", {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-muted font-semibold uppercase tracking-wider mb-0.5">
                            IPOs
                          </p>
                          <p
                            className={`text-sm font-mono font-semibold ${
                              ipoPnl >= 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400"
                            }`}
                          >
                            {ipoPnl >= 0 ? "+" : "-"}
                            {sym}
                            {Math.abs(ipoPnl).toLocaleString("en-IN", {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </p>
                        </div>
                      </>
                    ) : (
                      <>
                        <div>
                          <p className="text-[10px] text-muted font-semibold uppercase tracking-wider mb-0.5">
                            Trades
                          </p>
                          <p className="text-sm font-mono font-semibold text-primary">
                            {accTrades.length}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-muted font-semibold uppercase tracking-wider mb-0.5">
                            Win Rate
                          </p>
                          <p className="text-sm font-mono font-semibold text-blue-600 dark:text-blue-400">
                            {winRate.toFixed(1)}%
                          </p>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Inline Expandable Details */}
                  {isCredsOpen && (
                    <div className="mb-5 p-3.5 rounded-xl bg-base border border-default grid grid-cols-2 gap-2.5 text-xs">
                      <div>
                        <span className="text-muted block text-[10px] uppercase font-semibold">
                          Broker
                        </span>
                        <span className="font-semibold text-primary">
                          {account.broker || "Personal"}
                        </span>
                      </div>
                      <div>
                        <span className="text-muted block text-[10px] uppercase font-semibold">
                          Created
                        </span>
                        <span className="font-semibold text-primary">
                          {new Date(account.created_at).toLocaleDateString()}
                        </span>
                      </div>
                      {account.mt5_login && (
                        <div>
                          <span className="text-muted block text-[10px] uppercase font-semibold">
                            MT5 Login
                          </span>
                          <span className="font-mono font-semibold text-primary">
                            {account.mt5_login}
                          </span>
                        </div>
                      )}
                      {account.mt5_server && (
                        <div>
                          <span className="text-muted block text-[10px] uppercase font-semibold">
                            MT5 Server
                          </span>
                          <span className="font-semibold text-primary">
                            {account.mt5_server}
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Footer Actions */}
                  <div className="flex flex-wrap items-center gap-2.5 pt-2 mt-auto">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setExpandedCredsId(isCredsOpen ? null : account.id)
                      }
                      leftIcon={<i className="las la-info-circle text-base" />}
                    >
                      {isCredsOpen ? "Hide Details" : "Details"}
                    </Button>

                    {account.market_type !== "DOMESTIC" && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setMt5Account(account)}
                        leftIcon={<i className="las la-plug text-base" />}
                      >
                        MT5 Sync
                      </Button>
                    )}

                    <Link
                      href={`/dashboard/accounts/${account.id}`}
                      className="sm:ml-auto w-full sm:w-auto"
                    >
                      <Button
                        variant="primary"
                        size="sm"
                        className="w-full sm:w-auto font-semibold"
                        rightIcon={<i className="las la-arrow-right text-base" />}
                      >
                        Open Account
                      </Button>
                    </Link>
                  </div>
                </CardContent>
              </Card>
            );
          })
        )}
      </div>

      {/* Modals */}
      {mt5Account && (
        <ConnectMt5Modal
          isOpen={!!mt5Account}
          onClose={() => setMt5Account(null)}
          account={mt5Account}
          onConnected={fetchAccounts}
        />
      )}

      <AddAccountModal
        isOpen={isAddManualOpen}
        onClose={() => setIsAddManualOpen(false)}
        onAdded={fetchAccounts}
      />

      <EditAccountModal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        account={accountToEdit}
        onUpdated={fetchAccounts}
      />

      <ConfirmModal
        isOpen={!!accountToDelete}
        title="Delete Account"
        message={`Are you sure you want to permanently delete "${accountToDelete?.label}" and all of its trades? This action cannot be undone.`}
        confirmText="Delete Account"
        isDanger={true}
        isLoading={deleting}
        onCancel={() => !deleting && setAccountToDelete(null)}
        onConfirm={async () => {
          if (!accountToDelete) return;
          if (isDemoMode) {
            toast.success("Demo account deleted");
            setAccounts((prev) => prev.filter((a) => a.id !== accountToDelete.id));
            setAccountToDelete(null);
            return;
          }
          setDeleting(true);
          try {
            const { deleteAccountClient } = await import("@/lib/firebase/clientAccountActions");
            const res = await deleteAccountClient(accountToDelete.id);
            if (res.success) {
              toast.success("Account deleted");
              setAccountToDelete(null);
              await fetchAccounts();
            } else {
              toast.error(res.error || "Failed to delete account");
            }
          } catch {
            toast.error("Failed to delete account");
          } finally {
            setDeleting(false);
          }
        }}
      />
    </div>
  );
}
