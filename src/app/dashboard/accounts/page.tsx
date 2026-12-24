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
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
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

  const workspaceAccounts = accounts.filter((acc) => {
    const isDom = acc.market_type === "DOMESTIC";
    return isDomestic ? isDom : !isDom;
  });

  const filteredAccounts = workspaceAccounts.filter((acc) => {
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

  const portfolioStats = filteredAccounts.reduce(
    (acc, account) => {
      const accTrades = allTrades.filter((t) => t.account_id === account.id);
      let equity = account.initial_balance;
      accTrades.forEach((t) => {
        const pnl = isDomestic
          ? (t as any).net_pnl ?? t.profit_loss ?? 0
          : (t.profit_loss || 0) - (t.commission || 0);
        equity += pnl;
      });
      acc.starting += account.initial_balance;
      acc.equity += equity;
      acc.trades += accTrades.length;
      return acc;
    },
    { starting: 0, equity: 0, trades: 0 }
  );
  const portfolioPnl = portfolioStats.equity - portfolioStats.starting;
  const portfolioRoi =
    portfolioStats.starting > 0 ? (portfolioPnl / portfolioStats.starting) * 100 : 0;
  const wsCurrencySymbol = isDomestic ? "₹" : "$";

  const handleOpenAdd = () => {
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
  };

  return (
    <div className="w-full min-w-0 space-y-4 sm:space-y-5 animate-in fade-in font-sans max-w-7xl mx-auto pb-20 sm:pb-10">
      {/* Minimal Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
        <div className="flex items-center justify-between gap-3 min-w-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-extrabold text-primary tracking-tight truncate">
                Accounts
              </h1>
              <span className="text-xs font-mono tabular-nums font-bold px-2.5 py-0.5 rounded-full bg-surface border border-default text-secondary shrink-0">
                {accounts.length} / {maxAccounts === Infinity ? "∞" : maxAccounts}
              </span>
            </div>
            <p className="text-xs text-muted mt-0.5 truncate">
              {isDomestic ? "Indian Domestic (INR)" : "Global (USD)"} trading accounts
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-2">
          <div className="grid grid-cols-2 sm:flex items-center bg-surface border border-default rounded-xl p-1 flex-1 sm:flex-initial">
            <button
              type="button"
              onClick={() => setWorkspace("GLOBAL")}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer text-center ${
                !isDomestic
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-secondary hover:text-primary"
              }`}
            >
              Global
            </button>
            <button
              type="button"
              onClick={() => setWorkspace("DOMESTIC")}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer text-center ${
                isDomestic
                  ? "bg-emerald-600 text-white shadow-sm"
                  : "text-secondary hover:text-primary"
              }`}
            >
              Domestic
            </button>
          </div>

          <Button
            onClick={handleOpenAdd}
            variant="primary"
            size="sm"
            className={`h-9 px-3.5 shrink-0 ${hasReachedLimit ? "opacity-80" : ""}`}
            leftIcon={<i className={`las ${hasReachedLimit ? "la-lock" : "la-plus"} text-base`} />}
          >
            <span>{hasReachedLimit ? "Upgrade" : "Add Account"}</span>
          </Button>
        </div>
      </div>

      {/* Portfolio Summary Strip */}
      {filteredAccounts.length > 0 && (
        <div className="rounded-2xl bg-surface border border-default p-4 sm:p-5 shadow-sm">
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 items-center">
            <div className="col-span-2 lg:col-span-1 pb-3 lg:pb-0 border-b lg:border-b-0 lg:border-r border-subtle lg:pr-5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted block">
                Total Portfolio Equity
              </span>
              <div className="flex items-baseline gap-2.5 mt-0.5">
                <span className="text-2xl sm:text-3xl font-mono tabular-nums font-black text-primary tracking-tight">
                  {wsCurrencySymbol}
                  {portfolioStats.equity.toLocaleString("en-IN", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </span>
                <span
                  className={`text-xs font-mono font-bold px-2 py-0.5 rounded-full ${
                    portfolioPnl >= 0
                      ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                      : "bg-rose-500/10 text-rose-600 dark:text-rose-400"
                  }`}
                >
                  {portfolioRoi >= 0 ? "+" : ""}
                  {portfolioRoi.toFixed(1)}%
                </span>
              </div>
            </div>

            <div className="lg:border-r border-subtle lg:pr-5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted block">
                Combined Net P&amp;L
              </span>
              <span
                className={`text-lg sm:text-xl font-mono tabular-nums font-extrabold mt-0.5 block ${
                  portfolioPnl >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                }`}
              >
                {portfolioPnl >= 0 ? "+" : "-"}
                {wsCurrencySymbol}
                {Math.abs(portfolioPnl).toLocaleString("en-IN", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </span>
            </div>

            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted block">
                Accounts &amp; Executions
              </span>
              <div className="flex items-center gap-2 mt-0.5 text-sm sm:text-base font-mono font-bold text-primary">
                <span>{filteredAccounts.length} Accounts</span>
                <span className="text-muted">·</span>
                <span className="text-secondary">{portfolioStats.trades} Trades</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Search + 1-Tap Type Chips */}
      <div className="space-y-2.5">
        <Input
          placeholder="Search accounts or brokers..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          leftIcon={<i className="las la-search text-base" />}
        />

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {[
            { value: "all", label: "All Types" },
            { value: "real", label: "Live / Real" },
            { value: "funded", label: "Funded" },
            { value: "challenge", label: "Challenge" },
            { value: "demo", label: "Demo" },
          ].map((chip) => (
            <button
              key={chip.value}
              type="button"
              onClick={() => setTypeFilter(chip.value)}
              className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border transition-colors cursor-pointer shrink-0 ${
                typeFilter === chip.value
                  ? "bg-primary text-base border-primary shadow-sm"
                  : "bg-surface border-default text-secondary hover:text-primary"
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {/* Account Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {filteredAccounts.length === 0 ? (
          <div className="col-span-full py-14 px-6 flex flex-col items-center justify-center border border-dashed border-default rounded-2xl bg-surface text-center">
            <div className="w-12 h-12 bg-elevated border border-subtle rounded-2xl flex items-center justify-center mb-3 text-muted">
              <i className="las la-wallet text-2xl" />
            </div>
            <h3 className="text-base font-bold text-primary mb-1">No Accounts Found</h3>
            <p className="text-secondary text-xs sm:text-sm max-w-md mb-4">
              {isDomestic
                ? "Add a domestic broker account to track NSE/BSE equities, F&O, and IPOs."
                : "Add a global account or connect MetaTrader 5 to track your trades."}
            </p>
            <Button
              variant="primary"
              size="sm"
              onClick={handleOpenAdd}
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
            const roiPct =
              account.initial_balance > 0 ? (totalPnl / account.initial_balance) * 100 : 0;
            const winRate = accTrades.length > 0 ? (wins / accTrades.length) * 100 : 0;
            const sym = account.currency === "INR" ? "₹" : "$";
            const isCredsOpen = expandedCredsId === account.id;
            const isPositive = totalPnl >= 0;

            return (
              <div
                key={account.id}
                className="rounded-2xl border border-default bg-surface hover:border-blue-500/40 transition-colors shadow-sm overflow-hidden flex flex-col"
              >
                {/* Top Outcome Accent */}
                <div className={`h-1 w-full ${isPositive ? "bg-emerald-500" : "bg-rose-500"}`} />

                <div className="p-4 sm:p-5 flex-1 flex flex-col space-y-4">
                  {/* Card Header */}
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                          isDomestic
                            ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400"
                            : "bg-blue-500/10 border-blue-500/20 text-blue-600 dark:text-blue-400"
                        }`}
                      >
                        <i className={`las ${isDomestic ? "la-landmark" : "la-shield-alt"} text-xl`} />
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-base sm:text-lg font-extrabold text-primary tracking-tight truncate">
                          {account.label}
                        </h2>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] text-secondary">
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            Active
                          </span>
                          <span>·</span>
                          <span className="truncate">{account.broker || "Personal"}</span>
                          <span>·</span>
                          <span className="uppercase font-mono">{account.currency}</span>
                          <span>·</span>
                          <span className="capitalize">{account.account_type}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setAccountToEdit(account);
                          setIsEditModalOpen(true);
                        }}
                        className="w-8 h-8 rounded-lg bg-base border border-default text-secondary hover:text-primary hover:border-strong flex items-center justify-center transition-colors cursor-pointer"
                        title="Edit Account"
                        aria-label="Edit Account"
                      >
                        <i className="las la-pen text-sm" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setAccountToDelete(account)}
                        className="w-8 h-8 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 flex items-center justify-center transition-colors cursor-pointer"
                        title="Delete Account"
                        aria-label="Delete Account"
                      >
                        <i className="las la-trash-alt text-sm" />
                      </button>
                    </div>
                  </div>

                  {/* Hero Balance Strip */}
                  <div className="flex items-end justify-between gap-3">
                    <div>
                      <p className="text-[10px] text-muted font-bold uppercase tracking-wider">
                        Current Equity
                      </p>
                      <div className="flex items-baseline gap-2 mt-0.5">
                        <p className="text-2xl sm:text-3xl font-black font-mono tabular-nums text-primary tracking-tight">
                          {sym}
                          {computedEquity.toLocaleString("en-IN", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </p>
                        <span
                          className={`text-[11px] font-mono font-bold px-1.5 py-0.5 rounded ${
                            isPositive
                              ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                              : "bg-rose-500/10 text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {roiPct >= 0 ? "+" : ""}
                          {roiPct.toFixed(1)}%
                        </span>
                      </div>
                    </div>

                    <div className="text-right">
                      <p className="text-[10px] text-muted font-bold uppercase tracking-wider">
                        Starting
                      </p>
                      <p className="text-sm font-mono font-semibold text-secondary mt-0.5">
                        {sym}
                        {account.initial_balance.toLocaleString("en-IN", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </p>
                    </div>
                  </div>

                  {/* Compact 3-Column Metrics */}
                  <div className="p-3 rounded-xl bg-base border border-subtle grid grid-cols-3 gap-2">
                    <div>
                      <p className="text-[10px] text-muted font-bold uppercase tracking-wider">
                        Net Return
                      </p>
                      <p
                        className={`text-xs sm:text-sm font-mono font-extrabold mt-0.5 truncate ${
                          isPositive
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                        }`}
                      >
                        {isPositive ? "+" : "-"}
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
                          <p className="text-[10px] text-muted font-bold uppercase tracking-wider">
                            Trades
                          </p>
                          <p
                            className={`text-xs sm:text-sm font-mono font-bold mt-0.5 truncate ${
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
                          <p className="text-[10px] text-muted font-bold uppercase tracking-wider">
                            IPOs
                          </p>
                          <p
                            className={`text-xs sm:text-sm font-mono font-bold mt-0.5 truncate ${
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
                          <p className="text-[10px] text-muted font-bold uppercase tracking-wider">
                            Trades
                          </p>
                          <p className="text-xs sm:text-sm font-mono font-bold text-primary mt-0.5">
                            {accTrades.length}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-muted font-bold uppercase tracking-wider">
                            Win Rate
                          </p>
                          <p className="text-xs sm:text-sm font-mono font-bold text-blue-600 dark:text-blue-400 mt-0.5">
                            {winRate.toFixed(1)}%
                          </p>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Inline Expandable Details */}
                  {isCredsOpen && (
                    <div className="p-3 rounded-xl bg-base border border-default grid grid-cols-2 gap-2.5 text-xs animate-in fade-in">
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
                  <div className="flex items-center gap-2 pt-1 mt-auto">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setExpandedCredsId(isCredsOpen ? null : account.id)
                      }
                      leftIcon={<i className="las la-info-circle text-base" />}
                    >
                      {isCredsOpen ? "Hide" : "Details"}
                    </Button>

                    {account.market_type !== "DOMESTIC" && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setMt5Account(account)}
                        leftIcon={<i className="las la-plug text-base" />}
                      >
                        MT5
                      </Button>
                    )}

                    <Link
                      href={`/dashboard/accounts/${account.id}`}
                      className="ml-auto flex-1 sm:flex-initial"
                    >
                      <Button
                        variant="primary"
                        size="sm"
                        className="w-full font-bold"
                        rightIcon={<i className="las la-arrow-right text-base" />}
                      >
                        Open
                      </Button>
                    </Link>
                  </div>
                </div>
              </div>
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
