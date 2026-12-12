"use client";

import { useState, useEffect } from "react";
import { collection, query, doc, updateDoc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import { UserDoc } from "@/lib/firebase/schema";
import { fetchDynamicPricingConfig, getDefaultDynamicPlans, PricingPlan } from "@/lib/pricingConfig";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import toast from "react-hot-toast";

export default function AdminSubscriptionsPage() {
  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState<UserDoc[]>([]);
  const [plans, setPlans] = useState<PricingPlan[]>(() => getDefaultDynamicPlans());
  const [filter, setFilter] = useState<"All" | "Active" | "Expiring Soon" | "Expired">("All");
  const [searchQuery, setSearchQuery] = useState("");

  // Modal States
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [currentUser, setCurrentUser] = useState<UserDoc | null>(null);
  
  // Access Modal States
  const [selectedTier, setSelectedTier] = useState<string>("FREE");
  const [selectedDuration, setSelectedDuration] = useState<"1_MONTH" | "3_MONTHS" | "1_YEAR" | "LIFETIME" | "CUSTOM">("1_MONTH");
  const [customExpiry, setCustomExpiry] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    fetchDynamicPricingConfig().then((cfg) => setPlans(cfg.plans)).catch(() => {});

    const unsubUsers = onSnapshot(
      query(collection(db, "users")),
      (uSnap) => {
        const dbUsers: UserDoc[] = [];
        uSnap.docs.forEach((d) => {
          dbUsers.push({ ...d.data(), id: d.id } as UserDoc);
        });
        setUsers(dbUsers);
        setLoading(false);
      },
      (error) => {
        console.error("Failed to load users:", error);
        toast.error("Failed to load subscriptions");
        setLoading(false);
      }
    );

    const unsubPlans = onSnapshot(
      doc(db, "settings", "pricing_plans"),
      () => {
        fetchDynamicPricingConfig().then((cfg) => setPlans(cfg.plans)).catch(() => {});
      },
      () => {}
    );

    return () => {
      unsubUsers();
      unsubPlans();
    };
  }, []);

  const getStatus = (user: UserDoc) => {
    const t = (user.subscription_tier || "free").toLowerCase();
    if (t === "free") return "FREE";
    if (!user.plan_expires_at) return "LIFETIME";
    
    const expiry = new Date(user.plan_expires_at);
    const now = new Date();
    if (expiry.getTime() > now.getTime() + 10 * 365 * 24 * 60 * 60 * 1000) {
      return "LIFETIME";
    }
    const diffDays = Math.ceil((expiry.getTime() - now.getTime()) / (1000 * 3600 * 24));
    
    if (diffDays < 0) return "EXPIRED";
    if (diffDays <= 7) return "EXPIRING_SOON";
    return "ACTIVE";
  };

  const openManageModal = (user: UserDoc) => {
    setCurrentUser(user);
    setSelectedTier(user.subscription_tier?.toUpperCase() as any || "FREE");
    if (user.plan_expires_at) {
      setCustomExpiry(new Date(user.plan_expires_at).toISOString().split('T')[0]);
    } else {
      setCustomExpiry(new Date().toISOString().split('T')[0]);
    }
    setIsModalOpen(true);
  };

  const calculateExpiry = (duration: string) => {
    if (duration === "LIFETIME") return null;
    const now = new Date();
    if (duration === "1_MONTH") now.setMonth(now.getMonth() + 1);
    if (duration === "3_MONTHS") now.setMonth(now.getMonth() + 3);
    if (duration === "1_YEAR") now.setFullYear(now.getFullYear() + 1);
    return now.toISOString();
  };

  const handleUpdateAccess = async () => {
    if (!currentUser) return;
    
    let newExpiry: string | null = null;
    if (selectedTier !== "FREE") {
      if (selectedDuration === "CUSTOM") {
        if (!customExpiry) {
          toast.error("Please select a custom expiration date.");
          return;
        }
        newExpiry = new Date(customExpiry).toISOString();
      } else {
        newExpiry = calculateExpiry(selectedDuration);
      }
    }

    setIsSubmitting(true);
    try {
      await updateDoc(doc(db, "users", currentUser.id!), {
        subscription_tier: selectedTier.toLowerCase(),
        plan_expires_at: newExpiry
      });
      
      toast.success("User access updated successfully");
      setIsModalOpen(false);
    } catch (error: any) {
      console.error("Update failed:", error);
      toast.error("Failed to update access: " + error.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Metrics Calculation
  const activeSubs = users.filter(u => getStatus(u) === "ACTIVE" || getStatus(u) === "LIFETIME").length;
  const expiringSoon = users.filter(u => getStatus(u) === "EXPIRING_SOON").length;
  const expiredSubs = users.filter(u => getStatus(u) === "EXPIRED").length;

  // Filtering
  const filteredUsers = users.filter(u => {
    const status = getStatus(u);
    const matchesSearch = (u.email?.toLowerCase().includes(searchQuery.toLowerCase()) || false) || (u.name?.toLowerCase().includes(searchQuery.toLowerCase()) || false);
    
    if (!matchesSearch) return false;
    
    if (filter === "All") return true;
    if (filter === "Active") return status === "ACTIVE" || status === "LIFETIME";
    if (filter === "Expiring Soon") return status === "EXPIRING_SOON";
    if (filter === "Expired") return status === "EXPIRED";
    return true;
  });

  return (
    <div className="space-y-6 animate-in fade-in font-sans">
      
      {/* Header */}
      <div className="mb-8">
        <h1 className="heading-page text-primary">Global Subscriptions</h1>
        <p className="text-sm text-secondary mt-1">
          Monitor user plan lifecycles, manage access tiers, and track expirations.
        </p>
      </div>

      {/* Top Metric Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-6">
        <div className="premium-card p-6 shadow-xl relative overflow-hidden group border-emerald-500/20 shadow-sm">
          <div className="absolute top-0 left-0 w-full h-1 bg-emerald-500"></div>
          <div className="text-xs font-bold text-emerald-400 uppercase tracking-widest mb-1">Active Subscriptions</div>
          <div className="text-3xl font-bold text-primary">{activeSubs}</div>
        </div>
        
        <div className="premium-card p-6 shadow-xl relative overflow-hidden group border-amber-500/20 shadow-sm">
          <div className="absolute top-0 left-0 w-full h-1 bg-amber-500"></div>
          <div className="text-xs font-bold text-amber-400 uppercase tracking-widest mb-1">Expiring Soon (≤ 7 Days)</div>
          <div className="text-3xl font-bold text-primary">{expiringSoon}</div>
        </div>
        
        <div className="premium-card p-6 shadow-xl relative overflow-hidden group border-rose-500/20 shadow-sm">
          <div className="absolute top-0 left-0 w-full h-1 bg-rose-500"></div>
          <div className="text-xs font-bold text-rose-400 uppercase tracking-widest mb-1">Expired Accounts</div>
          <div className="text-3xl font-bold text-primary">{expiredSubs}</div>
        </div>
      </div>

      {/* The Table */}
      <div className="premium-card p-0 overflow-hidden">
        <div className="bg-elevated border-b border-default flex flex-col md:flex-row md:items-center justify-between gap-4 p-5">
          <h2 className="text-sm font-bold text-primary uppercase tracking-widest">Subscription Directory</h2>
          <div className="flex flex-col sm:flex-row gap-3">
            <input 
              type="text"
              placeholder="Search users..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="input-premium bg-base border-default text-sm"
            />
            <select 
              value={filter}
              onChange={(e) => setFilter(e.target.value as any)}
              className="input-premium bg-base border-default text-sm font-bold text-secondary"
            >
              <option value="All">All Users</option>
              <option value="Active">Active Plans</option>
              <option value="Expiring Soon">Expiring Soon</option>
              <option value="Expired">Expired</option>
            </select>
          </div>
        </div>
        
        <div className="overflow-x-auto pb-2">
          <table className="w-full text-left text-sm whitespace-nowrap">
            <thead>
              <tr className="bg-[#1a1a1a] text-muted text-[10px] font-bold uppercase tracking-widest border-b border-default">
                <th className="px-6 py-4">User</th>
                <th className="px-6 py-4">Current Plan</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4">Expiry Date</th>
                <th className="px-6 py-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-800">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-6 py-12 text-center">
                    <LoadingSpinner className="w-8 h-8 mx-auto border-blue-500" />
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-12 text-center text-muted font-bold">
                    No subscriptions match your criteria.
                  </td>
                </tr>
              ) : (
                filteredUsers.map(user => {
                  const status = getStatus(user);
                  return (
                    <tr key={user.id} className="hover:bg-elevated/50 transition-colors border-b border-default">
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-elevated flex items-center justify-center overflow-hidden border border-strong">
                            {user.photo_url ? (
                              <img src={user.photo_url} alt="" className="w-full h-full object-cover" />
                            ) : (
                              <i className="las la-user text-muted"></i>
                            )}
                          </div>
                          <div>
                            <div className="text-primary font-bold">{user.name || "Unknown"}</div>
                            <div className="text-xs text-muted">{user.email}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        {(() => {
                          const tierKey = (user.subscription_tier || "free").toLowerCase();
                          const matchedPlan = plans.find((p) => p.id.toLowerCase() === tierKey);
                          const label = matchedPlan?.name || tierKey.toUpperCase();
                          if (tierKey === "free") {
                            return <span className="bg-elevated text-secondary border border-default px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-widest">{label}</span>;
                          }
                          if (tierKey === "starter") {
                            return <span className="bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-widest">{label}</span>;
                          }
                          if (tierKey === "pro") {
                            return <span className="bg-teal-500/10 text-teal-600 dark:text-teal-400 border border-teal-500/20 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-widest">{label}</span>;
                          }
                          if (tierKey === "elite") {
                            return <span className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-widest shadow-sm">{label}</span>;
                          }
                          return <span className="bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-widest">{label}</span>;
                        })()}
                      </td>
                      <td className="px-6 py-4">
                        {status === "FREE" && <span className="text-muted font-bold text-xs">—</span>}
                        {status === "LIFETIME" && <span className="text-emerald-400 font-bold text-xs uppercase tracking-widest flex items-center gap-1"><i className="las la-infinity"></i> Lifetime</span>}
                        {status === "ACTIVE" && <span className="text-blue-400 font-bold text-xs uppercase tracking-widest flex items-center gap-1"><i className="las la-check-circle"></i> Active</span>}
                        {status === "EXPIRING_SOON" && <span className="text-amber-400 font-bold text-xs uppercase tracking-widest flex items-center gap-1"><i className="las la-clock"></i> Expiring Soon</span>}
                        {status === "EXPIRED" && <span className="text-rose-400 font-bold text-xs uppercase tracking-widest flex items-center gap-1"><i className="las la-times-circle"></i> Expired</span>}
                      </td>
                      <td className="px-6 py-4">
                        {(status === "FREE" || status === "LIFETIME") ? (
                          <span className="text-secondary font-mono text-xs">—</span>
                        ) : (
                          <span className={`font-mono text-xs font-bold ${status === 'EXPIRED' ? 'text-rose-400' : 'text-neutral-300'}`}>
                            {user.plan_expires_at ? new Date(user.plan_expires_at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : "—"}
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-4 text-right">
                        <button 
                          onClick={() => openManageModal(user)}
                          className="btn-ghost w-8 h-8 rounded-lg flex items-center justify-center ml-auto"
                          title="Manage Access"
                        >
                          <i className="las la-cog text-xl"></i>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Manage Access Modal */}
      {isModalOpen && currentUser && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="premium-card w-full max-w-lg p-6 shadow-2xl animate-in zoom-in-95 duration-200 relative border border-default">
            <button 
              onClick={() => setIsModalOpen(false)} 
              className="absolute top-4 right-4 text-muted hover:text-primary transition-colors"
            >
              <i className="las la-times text-2xl"></i>
            </button>
            
            <h2 className="text-xl font-bold text-primary tracking-tight mb-2 flex items-center gap-2">
              <i className="las la-key text-blue-500"></i> Manage Access
            </h2>
            <p className="text-xs text-secondary mb-6">Modify the plan tier and expiration logic for <strong>{currentUser.email}</strong>.</p>
            
            <div className="space-y-6 mb-8">
              {/* Step 1: Tier Selection */}
              <div>
                <label className="text-[10px] font-bold text-muted uppercase tracking-widest block mb-3">Step 1: Select Tier</label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {plans.map((p) => {
                    const tierUpper = p.id.toUpperCase();
                    const isSel = selectedTier === tierUpper;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setSelectedTier(tierUpper)}
                        className={`py-2 px-2 text-center rounded-xl text-xs font-bold uppercase tracking-wider transition-all border cursor-pointer truncate ${
                          isSel
                            ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                            : "bg-elevated text-secondary border-default hover:border-strong hover:text-primary"
                        }`}
                      >
                        {p.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step 2: Duration (Only if not free) */}
              {selectedTier !== "FREE" && (
                <div className="animate-in slide-in-from-top-2">
                  <label className="text-[10px] font-bold text-muted uppercase tracking-widest block mb-3">Step 2: Add Duration</label>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mb-4">
                    {(["1_MONTH", "3_MONTHS", "1_YEAR", "LIFETIME", "CUSTOM"] as const).map(dur => (
                      <button
                        key={dur}
                        onClick={() => setSelectedDuration(dur)}
                        className={`py-2 px-1 text-center rounded-xl text-xs font-bold uppercase tracking-widest transition-all border ${
                          selectedDuration === dur 
                            ? "bg-elevated text-primary border-default" 
                            : "bg-elevated text-muted border-default hover:border-strong"
                        }`}
                      >
                        {dur.replace("_", " ")}
                      </button>
                    ))}
                  </div>

                  {selectedDuration === "CUSTOM" && (
                    <div className="animate-in slide-in-from-top-2">
                      <label className="text-[10px] font-bold text-muted uppercase tracking-widest block mb-2">Custom Expiration Date</label>
                      <input 
                        type="date" 
                        value={customExpiry}
                        onChange={e => setCustomExpiry(e.target.value)}
                        className="input-premium w-full bg-elevated border-default text-sm"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-3 pt-4 border-t border-default">
              <button onClick={() => setIsModalOpen(false)} className="btn-ghost" disabled={isSubmitting}>Cancel</button>
              <button onClick={handleUpdateAccess} className="btn-primary flex items-center gap-2" disabled={isSubmitting}>
                {isSubmitting ? <LoadingSpinner className="w-4 h-4" /> : <i className="las la-check"></i>} Apply Changes
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
