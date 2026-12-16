"use client";

import { useEffect, useState, useMemo } from "react";
import { collection, query, getDocs, where } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import { UserDoc, AccountDoc } from "@/lib/firebase/schema";
import CustomSelect from "@/components/ui/CustomSelect";

export default function AdminOverview() {
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({
    totalUsers: 0,
    eliteUsers: 0,
    proUsers: 0,
    starterUsers: 0,
    freeUsers: 0,
    totalStrategies: 0,
    totalTrades: 0,
    totalAccounts: 0,
  });
  const [recentUsers, setRecentUsers] = useState<UserDoc[]>([]);
  const [allUsers, setAllUsers] = useState<UserDoc[]>([]);
  const [allAccounts, setAllAccounts] = useState<AccountDoc[]>([]);
  const [tierFilter, setTierFilter] = useState("ALL");
  const [marketFilter, setMarketFilter] = useState<"GLOBAL" | "DOMESTIC">("GLOBAL");

  useEffect(() => {
    fetchStats();
  }, []);

  const fetchStats = async () => {
    try {
      setLoading(true);
      // Fetch users
      const usersSnap = await getDocs(collection(db, "users"));
      const users = usersSnap.docs.map(d => d.data() as UserDoc);
      
      // Fetch strategies, trades, and accounts
      const stratSnap = await getDocs(collection(db, "strategies"));
      const tradeSnap = await getDocs(collection(db, "trades"));
      const accSnap = await getDocs(collection(db, "accounts"));

      const accounts = accSnap.docs.map(d => d.data() as AccountDoc);
      setAllAccounts(accounts);

      setStats({
        totalUsers: users.length,
        eliteUsers: users.filter(u => u.subscription_tier === "elite").length,
        proUsers: users.filter(u => u.subscription_tier === "pro").length,
        starterUsers: users.filter(u => u.subscription_tier === "starter").length,
        freeUsers: users.filter(u => !u.subscription_tier || u.subscription_tier === "free").length,
        totalStrategies: stratSnap.size,
        totalTrades: tradeSnap.size,
        totalAccounts: accounts.length,
      });

      // Get all users sorted by date
      const sortedUsers = [...users].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      setAllUsers(sortedUsers);
    } catch (e) {
      console.error("Failed to fetch admin stats", e);
    } finally {
      setLoading(false);
    }
  };

  const filteredUsers = useMemo(() => {
    if (tierFilter === "ALL") return allUsers;
    return allUsers.filter(u => (u.subscription_tier || "free") === tierFilter);
  }, [allUsers, tierFilter]);

  const estimatedMRR = useMemo(() => {
    return (stats.eliteUsers * 99) + (stats.proUsers * 49) + (stats.starterUsers * 19);
  }, [stats]);

  const { marketAccounts, totalMarketAssets } = useMemo(() => {
    const isDomestic = marketFilter === "DOMESTIC";
    const filteredAccs = allAccounts.filter(a => 
      (isDomestic && a.market_type === "DOMESTIC") || 
      (!isDomestic && a.market_type !== "DOMESTIC")
    );
    const totalAssets = filteredAccs.reduce((sum, a) => sum + (a.current_balance || 0), 0);
    return { marketAccounts: filteredAccs.length, totalMarketAssets: totalAssets };
  }, [allAccounts, marketFilter]);

  if (loading) {
    return (
      <div className="flex justify-center items-center h-[60vh]">
        <LoadingSpinner className="w-12 h-12 border-[3px]" />
      </div>
    );
  }

  return (
    <div className="w-full min-w-0 space-y-6 max-w-7xl mx-auto animate-fade-in-up font-sans">
      {/* Cockpit Hero Card */}
      <div className="rounded-2xl bg-surface border border-default overflow-hidden shadow-sm">
        <div className="h-1 w-full bg-blue-600" />
        <div className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-11 h-11 rounded-2xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center shrink-0 text-blue-600 dark:text-blue-400">
              <i className="las la-chart-pie text-2xl" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-primary tracking-tight">
                Platform Overview
              </h1>
              <p className="text-secondary text-xs sm:text-sm mt-0.5">
                Real-time platform analytics, subscription breakdown, and user registrations.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 bg-base p-2 rounded-xl border border-default">
            <span className="text-xs font-bold text-muted pl-2">Market:</span>
            <div className="w-28">
              <CustomSelect
                options={[
                  { value: "GLOBAL", label: "Global" },
                  { value: "DOMESTIC", label: "Domestic" },
                ]}
                value={marketFilter}
                onChange={(val) => setMarketFilter(val as "GLOBAL" | "DOMESTIC")}
              />
            </div>
            <div className="w-px h-5 bg-border-default" />
            <span className="text-xs font-bold text-muted">Users:</span>
            <div className="w-36">
              <CustomSelect
                options={[
                  { value: "ALL", label: "All Tiers" },
                  { value: "elite", label: "Elite Only" },
                  { value: "pro", label: "Pro Only" },
                  { value: "starter", label: "Starter Only" },
                  { value: "free", label: "Free Only" },
                ]}
                value={tierFilter}
                onChange={setTierFilter}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Top 4 Subscription & User KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-surface border border-default border-t-2 border-t-blue-500 p-5">
          <div className="flex items-center justify-between text-muted text-[11px] font-bold uppercase tracking-wider mb-2">
            <span>Total Users</span>
            <i className="las la-users text-base text-blue-600 dark:text-blue-400" />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold font-mono text-primary">
            {stats.totalUsers}
          </p>
        </div>

        <div className="rounded-2xl bg-surface border border-default border-t-2 border-t-amber-500 p-5">
          <div className="flex items-center justify-between text-muted text-[11px] font-bold uppercase tracking-wider mb-2">
            <span>Elite Tier</span>
            <i className="las la-crown text-base text-amber-600 dark:text-amber-400" />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold font-mono text-amber-600 dark:text-amber-400">
            {stats.eliteUsers}
          </p>
        </div>

        <div className="rounded-2xl bg-surface border border-default border-t-2 border-t-sky-500 p-5">
          <div className="flex items-center justify-between text-muted text-[11px] font-bold uppercase tracking-wider mb-2">
            <span>Pro Tier</span>
            <i className="las la-star text-base text-sky-600 dark:text-sky-400" />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold font-mono text-sky-600 dark:text-sky-400">
            {stats.proUsers}
          </p>
        </div>

        <div className="rounded-2xl bg-surface border border-default border-t-2 border-t-emerald-500 p-5">
          <div className="flex items-center justify-between text-muted text-[11px] font-bold uppercase tracking-wider mb-2">
            <span>Playbooks</span>
            <i className="las la-book text-base text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold font-mono text-emerald-600 dark:text-emerald-400">
            {stats.totalStrategies}
          </p>
        </div>
      </div>

      {/* Bottom 4 Platform Activity KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-surface border border-default border-t-2 border-t-blue-500 p-5">
          <div className="flex items-center justify-between text-muted text-[11px] font-bold uppercase tracking-wider mb-2">
            <span>{marketFilter} Accounts</span>
            <i className="las la-server text-base text-blue-600 dark:text-blue-400" />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold font-mono text-primary">
            {marketAccounts}
          </p>
          <p className="text-xs text-muted mt-1">Out of {stats.totalAccounts} total</p>
        </div>

        <div className="rounded-2xl bg-surface border border-default border-t-2 border-t-emerald-500 p-5 min-w-0">
          <div className="flex items-center justify-between text-muted text-[11px] font-bold uppercase tracking-wider mb-2">
            <span>{marketFilter} Assets</span>
            <i className="las la-wallet text-base text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold font-mono text-emerald-600 dark:text-emerald-400 truncate">
            {marketFilter === "DOMESTIC" ? "₹" : "$"}
            {totalMarketAssets.toLocaleString(
              marketFilter === "DOMESTIC" ? "en-IN" : "en-US",
              { maximumFractionDigits: 0 }
            )}
          </p>
        </div>

        <div className="rounded-2xl bg-surface border border-default border-t-2 border-t-amber-500 p-5">
          <div className="flex items-center justify-between text-muted text-[11px] font-bold uppercase tracking-wider mb-2">
            <span>Total Trades</span>
            <i className="las la-exchange-alt text-base text-amber-600 dark:text-amber-400" />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold font-mono text-primary">
            {stats.totalTrades}
          </p>
        </div>

        <div className="rounded-2xl bg-surface border border-default border-t-2 border-t-emerald-500 p-5">
          <div className="flex items-center justify-between text-muted text-[11px] font-bold uppercase tracking-wider mb-2">
            <span>Estimated MRR</span>
            <i className="las la-dollar-sign text-base text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold font-mono text-emerald-600 dark:text-emerald-400">
            ${estimatedMRR.toLocaleString()}
            <span className="text-sm text-muted font-normal">/mo</span>
          </p>
        </div>
      </div>

      {/* Recent Registrations Table */}
      <div className="w-full rounded-2xl bg-surface border border-default shadow-sm overflow-hidden">
        <div className="px-6 py-4 bg-elevated/40 border-b border-subtle flex items-center justify-between">
          <h2 className="text-base font-bold text-primary flex items-center gap-2">
            <i className="las la-user-clock text-xl text-blue-600 dark:text-blue-400" />
            Recent Registrations
          </h2>
          <span className="px-2.5 py-1 bg-base border border-subtle text-secondary text-[11px] font-bold uppercase tracking-wider rounded-lg">
            Top 10
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-base text-[11px] font-bold text-muted uppercase tracking-wider border-b border-subtle">
              <tr>
                <th className="px-6 py-3">User</th>
                <th className="px-6 py-3">Tier</th>
                <th className="px-6 py-3 text-right">Joined</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-subtle">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-6 py-8 text-center text-secondary">
                    No users found in this tier.
                  </td>
                </tr>
              ) : (
                filteredUsers.slice(0, 10).map((u) => (
                  <tr key={u.uid} className="hover:bg-elevated/40 transition-colors">
                    <td className="px-6 py-3.5">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-lg bg-elevated flex items-center justify-center shrink-0 border border-default overflow-hidden">
                          {u.photo_url ? (
                            <img src={u.photo_url} alt="Profile" className="w-full h-full object-cover" />
                          ) : (
                            <i className="las la-user text-secondary" />
                          )}
                        </div>
                        <div>
                          <p className="font-semibold text-primary">{u.name || "Unknown"}</p>
                          <p className="text-xs text-muted">{u.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-3.5">
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${
                          u.subscription_tier === "elite"
                            ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20"
                            : u.subscription_tier === "pro"
                            ? "bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20"
                            : u.subscription_tier === "starter"
                            ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20"
                            : "bg-elevated text-muted border-subtle"
                        }`}
                      >
                        {u.subscription_tier || "free"}
                      </span>
                    </td>
                    <td className="px-6 py-3.5 text-right font-mono text-secondary text-xs">
                      {new Date(u.created_at).toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
