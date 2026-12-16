"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/firebase/authContext";
import { useTierAccess } from "@/hooks/useTierAccess";
import { fetchDynamicPricingConfig, getDefaultDynamicPlans, PricingPlan } from "@/lib/pricingConfig";
import { db } from "@/lib/firebase/config";
import { collection, query, where, getDocs, onSnapshot } from "firebase/firestore";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import toast from "react-hot-toast";
import { useDemo } from "@/lib/demoContext";
import { DEMO_TRANSACTIONS } from "@/lib/adminDemoData";

interface Transaction {
  id: string;
  txid: string;
  tier: string;
  amount: number;
  amountInr?: number;
  currency?: "USD" | "INR";
  paymentMethod?: string;
  upiId?: string;
  billingCycle?: string;
  status: "success" | "completed" | "pending" | "failed";
  network?: string;
  tokenSymbol?: string;
  created_at: string;
}

export default function TransactionsPage() {
  const { user, role, tier: authTier, userDoc } = useAuth();
  const { isDemoMode } = useDemo();
  const { activeTierKey } = useTierAccess();
  const [plans, setPlans] = useState<PricingPlan[]>(() => getDefaultDynamicPlans());
  const rawTier = (userDoc?.subscription_tier || authTier || activeTierKey || "free").toLowerCase();
  const currentPlan = plans.find((p) => p.id.toLowerCase() === rawTier);

  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchTx, setSearchTx] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [tierFilter, setTierFilter] = useState<string>("all");
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);

  useEffect(() => {
    fetchDynamicPricingConfig().then((cfg) => setPlans(cfg.plans)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!user) return;
    if (role === "admin") {
      setTransactions(DEMO_TRANSACTIONS as Transaction[]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const uidMap = new Map<string, Transaction>();
    const userIdMap = new Map<string, Transaction>();
    const processedMap = new Map<string, Transaction>();

    const normalizeTx = (id: string, data: any, defaultStatus: Transaction["status"]): Transaction => {
      const txid = String(data.utr || data.txid || id);
      const rawStatus = String(data.status || defaultStatus).toLowerCase();
      const normalizedStatus: Transaction["status"] =
        rawStatus === "success" || rawStatus === "completed" || rawStatus === "verified"
          ? "success"
          : rawStatus === "failed" || rawStatus === "rejected"
          ? "failed"
          : "pending";
      const isUpi =
        String(data.payment_method || data.method || "").toUpperCase() === "UPI" ||
        String(data.currency || "").toUpperCase() === "INR";

      return {
        id,
        txid,
        tier: String(data.tier || "starter").toLowerCase(),
        amount: Number(data.amount_usd ?? data.amountUsd ?? data.expectedUsd ?? data.amount ?? 0),
        amountInr: typeof data.amount_inr === "number" ? data.amount_inr : undefined,
        currency: isUpi ? "INR" : "USD",
        paymentMethod: data.payment_method || data.method || (isUpi ? "UPI" : "Crypto"),
        upiId: data.upi_id,
        billingCycle: data.billing_cycle,
        status: normalizedStatus,
        network: data.network,
        tokenSymbol: data.tokenSymbol,
        created_at: data.processedAt || data.created_at || data.timestamp || new Date().toISOString(),
      };
    };

    const syncMerged = () => {
      const merged = new Map<string, Transaction>();
      uidMap.forEach((v, k) => merged.set(k, v));
      userIdMap.forEach((v, k) => merged.set(k, v));
      processedMap.forEach((v, k) => merged.set(k, v));
      const list = Array.from(merged.values()).sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
      setTransactions(list);
      setLoading(false);
    };

    const unsubUid = onSnapshot(
      query(collection(db, "transactions"), where("uid", "==", user.uid)),
      (snap) => {
        uidMap.clear();
        snap.docs.forEach((d) => {
          const item = normalizeTx(d.id, d.data(), "pending");
          uidMap.set(item.txid || d.id, item);
        });
        syncMerged();
      },
      () => setLoading(false)
    );

    const unsubUserId = onSnapshot(
      query(collection(db, "transactions"), where("user_id", "==", user.uid)),
      (snap) => {
        userIdMap.clear();
        snap.docs.forEach((d) => {
          const item = normalizeTx(d.id, d.data(), "pending");
          userIdMap.set(item.txid || d.id, item);
        });
        syncMerged();
      },
      () => setLoading(false)
    );

    getDocs(query(collection(db, "processed_txids"), where("uid", "==", user.uid)))
      .then((snap) => {
        snap.docs.forEach((d) => {
          const item = normalizeTx(d.id, d.data(), "success");
          processedMap.set(item.txid || d.id, item);
        });
        syncMerged();
      })
      .catch(() => {});

    return () => {
      unsubUid();
      unsubUserId();
    };
  }, [user, role, isDemoMode]);

  const getStatusBadge = (status: string) => {
    switch (status.toLowerCase()) {
      case "success":
      case "completed":
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
            <i className="las la-check-circle" /> Paid
          </span>
        );
      case "failed":
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">
            <i className="las la-times-circle" /> Failed
          </span>
        );
      case "pending":
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
            <i className="las la-clock" /> Pending
          </span>
        );
    }
  };

  const filteredTransactions = useMemo(() => {
    const q = searchTx.trim().toLowerCase();
    return transactions.filter((tx) => {
      const matchStatus =
        statusFilter === "all" ||
        (statusFilter === "success"
          ? tx.status === "success" || tx.status === "completed"
          : tx.status.toLowerCase() === statusFilter);
      const matchTier = tierFilter === "all" || tx.tier.toLowerCase() === tierFilter;
      const matchQuery =
        !q ||
        tx.txid.toLowerCase().includes(q) ||
        tx.tier.toLowerCase().includes(q) ||
        (tx.network || "").toLowerCase().includes(q);
      return matchStatus && matchTier && matchQuery;
    });
  }, [transactions, statusFilter, tierFilter, searchTx]);

  const summary = useMemo(() => {
    let totalPaidUsd = 0;
    let totalPaidInr = 0;
    let paidCount = 0;
    let pendingCount = 0;
    transactions.forEach((tx) => {
      if (tx.status === "success" || tx.status === "completed") {
        if (tx.currency === "INR" && typeof tx.amountInr === "number") {
          totalPaidInr += tx.amountInr;
        } else {
          totalPaidUsd += tx.amount || 0;
        }
        paidCount++;
      } else if (tx.status === "pending") {
        pendingCount++;
      }
    });
    return { totalPaidUsd, totalPaidInr, paidCount, pendingCount };
  }, [transactions]);

  const formatTxAmount = (tx: Transaction) => {
    if (tx.currency === "INR" && typeof tx.amountInr === "number") {
      return `₹${tx.amountInr.toLocaleString("en-IN")}`;
    }
    return `$${tx.amount.toFixed(2)}`;
  };

  if (loading) {
    return (
      <div className="w-full min-w-0 space-y-5 max-w-6xl mx-auto animate-pulse">
        <div className="h-20 rounded-2xl bg-surface border border-default" />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-24 rounded-2xl bg-surface border border-default" />
          ))}
        </div>
        <div className="h-72 rounded-2xl bg-surface border border-default" />
      </div>
    );
  }

  return (
    <div className="w-full min-w-0 space-y-5 animate-in fade-in max-w-6xl mx-auto font-sans pb-14">
      {/* Header Banner */}
      <div className="rounded-2xl bg-surface border border-default p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center shrink-0 text-blue-600 dark:text-blue-400">
            <i className="las la-receipt text-2xl" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-primary tracking-tight">
              Payments &amp; Billing History
            </h1>
            <p className="text-xs sm:text-sm text-secondary mt-0.5">
              Inspect subscription payments, blockchain transaction hashes, and printable receipts.
            </p>
          </div>
        </div>

        <Link href="/pricing">
          <Button type="button" variant="primary" size="sm">
            Upgrade / View Plans
          </Button>
        </Link>
      </div>

      {/* 3-Card Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="rounded-2xl bg-surface border border-default p-4 sm:p-5 flex items-center justify-between gap-3">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted block">
              Current Plan
            </span>
            <span className="text-xl font-extrabold text-primary capitalize mt-1 block">
              {currentPlan?.name || rawTier.toUpperCase()}
            </span>
          </div>
          <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
            Active
          </span>
        </div>

        <div className="rounded-2xl bg-surface border border-default p-4 sm:p-5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-muted block">
            Total Paid
          </span>
          <span className="text-xl font-mono tabular-nums font-extrabold text-emerald-600 dark:text-emerald-400 mt-1 block">
            {summary.totalPaidInr > 0 && summary.totalPaidUsd > 0
              ? `₹${summary.totalPaidInr.toLocaleString("en-IN")} + $${summary.totalPaidUsd.toFixed(2)}`
              : summary.totalPaidInr > 0
              ? `₹${summary.totalPaidInr.toLocaleString("en-IN")}`
              : `$${summary.totalPaidUsd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
          </span>
        </div>

        <div className="rounded-2xl bg-surface border border-default p-4 sm:p-5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-muted block">
            Payment Receipts
          </span>
          <span className="text-xl font-mono tabular-nums font-extrabold text-primary mt-1 block">
            {summary.paidCount} Paid{" "}
            {summary.pendingCount > 0 && (
              <span className="text-sm text-amber-600 dark:text-amber-400 font-semibold">
                · {summary.pendingCount} Pending
              </span>
            )}
          </span>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="rounded-2xl bg-surface border border-default p-3 sm:p-3.5 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 shadow-sm">
        <div className="w-full sm:flex-1 sm:min-w-[200px]">
          <Input
            placeholder="Search by Transaction ID (TxID), plan, or network..."
            value={searchTx}
            onChange={(e) => setSearchTx(e.target.value)}
            leftIcon={<i className="las la-search text-base" />}
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by status"
          className="w-full sm:w-40 bg-base border border-default rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:border-blue-500 text-primary cursor-pointer"
        >
          <option value="all">All Statuses</option>
          <option value="success">Paid</option>
          <option value="pending">Pending</option>
          <option value="failed">Failed</option>
        </select>

        <select
          value={tierFilter}
          onChange={(e) => setTierFilter(e.target.value)}
          aria-label="Filter by plan"
          className="w-full sm:w-40 bg-base border border-default rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:border-blue-500 text-primary cursor-pointer"
        >
          <option value="all">All Plans</option>
          <option value="starter">Starter</option>
          <option value="pro">Pro</option>
          <option value="elite">Elite</option>
        </select>
      </div>

      {/* Ledger Table / Mobile Cards */}
      <Card className="shadow-sm overflow-hidden border-default">
        {filteredTransactions.length === 0 ? (
          <div className="p-12 text-center flex flex-col items-center space-y-3">
            <div className="w-14 h-14 bg-elevated border border-default rounded-2xl flex items-center justify-center text-muted">
              <i className="las la-file-invoice-dollar text-3xl" />
            </div>
            <div>
              <h3 className="text-base font-bold text-primary">No Payments Found</h3>
              <p className="text-secondary text-xs sm:text-sm max-w-md mt-1">
                {transactions.length > 0
                  ? "No receipts match your current filter criteria."
                  : "You haven't made any subscription payments yet. Upgrade anytime to unlock Pro or Elite tools."}
              </p>
            </div>
            {transactions.length > 0 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setSearchTx("");
                  setStatusFilter("all");
                  setTierFilter("all");
                }}
              >
                Reset Filters
              </Button>
            ) : (
              <Link href="/pricing">
                <Button type="button" variant="primary" size="sm">
                  Explore Plans
                </Button>
              </Link>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-elevated border-b border-subtle text-[11px] font-bold text-secondary uppercase tracking-wider">
                  <tr>
                    <th className="py-3.5 px-5">Date</th>
                    <th className="py-3.5 px-5">Transaction ID</th>
                    <th className="py-3.5 px-5">Plan</th>
                    <th className="py-3.5 px-5 text-right">Amount</th>
                    <th className="py-3.5 px-5 text-right">Status</th>
                    <th className="py-3.5 px-5 text-right">Receipt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-subtle">
                  {filteredTransactions.map((tx) => (
                    <tr
                      key={tx.id}
                      onClick={() => setSelectedTx(tx)}
                      className="hover:bg-elevated/60 transition-colors cursor-pointer"
                    >
                      <td className="py-3.5 px-5 text-xs font-mono tabular-nums text-secondary whitespace-nowrap">
                        {new Date(tx.created_at).toLocaleDateString("en-US", {
                          year: "numeric",
                          month: "short",
                          day: "2-digit",
                        })}
                      </td>
                      <td className="py-3.5 px-5 text-xs font-mono tabular-nums text-primary truncate max-w-[220px]">
                        {tx.txid}
                      </td>
                      <td className="py-3.5 px-5 text-xs font-bold text-primary capitalize">
                        <span>{tx.tier}</span>
                        {(tx.network || tx.paymentMethod) && (
                          <span className="ml-2 text-[10px] font-mono px-1.5 py-0.5 rounded bg-base border border-default text-muted">
                            {tx.network || tx.paymentMethod}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-5 text-sm font-mono tabular-nums font-bold text-primary text-right">
                        {formatTxAmount(tx)}
                      </td>
                      <td className="py-3.5 px-5 text-right">{getStatusBadge(tx.status)}</td>
                      <td className="py-3.5 px-5 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedTx(tx);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-base border border-default hover:border-strong text-xs font-semibold text-secondary hover:text-primary cursor-pointer"
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Stacked Cards */}
            <div className="block md:hidden space-y-3 p-3">
              {filteredTransactions.map((tx) => (
                <div
                  key={tx.id}
                  onClick={() => setSelectedTx(tx)}
                  className="p-4 border border-default rounded-xl bg-base/40 space-y-2.5 cursor-pointer"
                >
                  <div className="flex justify-between items-center">
                    <span className="text-xs font-mono tabular-nums text-secondary">
                      {new Date(tx.created_at).toLocaleDateString("en-US", {
                        year: "numeric",
                        month: "short",
                        day: "2-digit",
                      })}
                    </span>
                    {getStatusBadge(tx.status)}
                  </div>

                  <div className="flex justify-between items-center">
                    <h4 className="font-bold text-primary capitalize text-sm">{tx.tier} Plan</h4>
                    <span className="font-mono tabular-nums font-extrabold text-primary text-base">
                      {formatTxAmount(tx)}
                    </span>
                  </div>

                  <div className="pt-2 border-t border-subtle flex items-center justify-between gap-2">
                    <span className="font-mono tabular-nums text-[11px] text-muted truncate">
                      {tx.txid}
                    </span>
                    <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 shrink-0">
                      Receipt →
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </Card>

      {/* Transaction Receipt Modal */}
      {selectedTx && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 animate-in fade-in flex items-center justify-center p-4"
          onClick={() => setSelectedTx(null)}
        >
          <div
            className="w-full max-w-lg bg-surface shadow-2xl flex flex-col border border-default rounded-2xl overflow-hidden max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 border-b border-subtle flex justify-between items-center">
              <div>
                <h2 className="text-lg font-bold text-primary tracking-tight">Payment Receipt</h2>
                <p className="text-xs text-muted font-mono tabular-nums mt-0.5">
                  Ref: {selectedTx.id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTx(null)}
                className="w-8 h-8 flex items-center justify-center rounded-lg bg-base border border-default text-secondary hover:text-primary transition-colors cursor-pointer"
                aria-label="Close receipt"
              >
                <i className="las la-times" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <div className="bg-base rounded-xl p-4 border border-default space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-[10px] font-bold text-muted uppercase tracking-wider mb-1">Plan</p>
                    <span className="inline-block px-2.5 py-1 bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 text-xs font-bold rounded-md capitalize">
                      {selectedTx.tier} Tier
                    </span>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold text-muted uppercase tracking-wider mb-1">Status</p>
                    {getStatusBadge(selectedTx.status)}
                  </div>
                </div>

                <div className="h-px bg-subtle" />

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-[10px] font-bold text-muted uppercase tracking-wider mb-1">Amount Paid</p>
                    <p className="text-xl font-mono tabular-nums font-extrabold text-primary">
                      {formatTxAmount(selectedTx)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold text-muted uppercase tracking-wider mb-1">Date</p>
                    <p className="font-mono tabular-nums text-xs font-semibold text-primary mt-1">
                      {new Date(selectedTx.created_at).toLocaleString()}
                    </p>
                  </div>
                </div>
              </div>

              <div className="bg-base rounded-xl p-4 border border-default space-y-3">
                <div>
                  <p className="text-[10px] font-bold text-muted uppercase tracking-wider mb-1">
                    Transaction Hash (TxID)
                  </p>
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-mono tabular-nums text-xs font-medium text-primary truncate">
                      {selectedTx.txid}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(selectedTx.txid);
                        toast.success("Transaction ID copied!");
                      }}
                      className="w-8 h-8 flex items-center justify-center rounded-lg bg-surface border border-default text-secondary hover:text-primary transition-colors shrink-0 cursor-pointer"
                      title="Copy Transaction ID"
                    >
                      <i className="las la-copy text-base" />
                    </button>
                  </div>
                </div>
                {selectedTx.network && (
                  <div className="pt-2 border-t border-subtle flex justify-between text-xs">
                    <span className="text-muted">Network</span>
                    <span className="font-mono font-bold text-primary">
                      {selectedTx.network} {selectedTx.tokenSymbol ? `(${selectedTx.tokenSymbol})` : ""}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="p-4 border-t border-subtle flex items-center justify-end gap-2 bg-base/40">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => window.print()}
                leftIcon={<i className="las la-print text-base" />}
              >
                Print Receipt
              </Button>
              <Button type="button" variant="primary" size="sm" onClick={() => setSelectedTx(null)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
