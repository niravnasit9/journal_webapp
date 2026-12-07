"use client";

import { useState, useEffect } from "react";
import { useAuth } from "@/lib/firebase/authContext";
import { auth, db } from "@/lib/firebase/config";
import { updatePassword } from "firebase/auth";
import { collection, query, where, getDocs, doc, updateDoc, getDoc, writeBatch } from "firebase/firestore";
import toast from "react-hot-toast";
import Link from "next/link";
import ConfirmModal from "@/components/ui/ConfirmModal";
import { useTierTheme } from "@/hooks/useTierTheme";
import { useTierAccess } from "@/hooks/useTierAccess";
import { getPricingPlanList } from "@/lib/pricingConfig";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import PublicProfileCard from "@/components/dashboard/PublicProfileCard";

export default function SettingsPage() {
  const { user } = useAuth();
  const theme = useTierTheme();
  const { activeTierKey } = useTierAccess();
  
  const pricingPlans = getPricingPlanList();
  const currentPlan = pricingPlans.find(p => p.id === activeTierKey) || pricingPlans[0];
  
  // Profile State
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [country, setCountry] = useState("");
  const [isUpdatingProfile, setIsUpdatingProfile] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);

  const [isWiping, setIsWiping] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"profile" | "public" | "security" | "billing" | "danger">("profile");
  const [showPassword, setShowPassword] = useState(false);
  const [profileLoading, setProfileLoading] = useState(true);

  useEffect(() => {
    const fetchProfile = async () => {
      if (user) {
        try {
          setProfileLoading(true);
          const docSnap = await getDoc(doc(db, "users", user.uid));
          if (docSnap.exists()) {
            const data = docSnap.data();
            setName(data.name || "");
            setPhone(data.phone || "");
            setCountry(data.country || "");
          }
        } catch (e) {
          console.error("Failed to fetch profile", e);
        } finally {
          setProfileLoading(false);
        }
      } else {
        setProfileLoading(false);
      }
    };
    fetchProfile();
  }, [user]);

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !name.trim()) return;

    try {
      setIsUpdatingProfile(true);
      await updateDoc(doc(db, "users", user.uid), { 
        name: name.trim(),
        phone: phone.trim(),
        country: country.trim()
      });
      toast.success("Profile updated successfully!");
    } catch (error: any) {
      toast.error(error.message || "Failed to update profile");
    } finally {
      setIsUpdatingProfile(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (newPassword.length < 8) {
      toast.error("Password must be at least 8 characters");
      return;
    }

    try {
      setIsUpdatingPassword(true);
      await updatePassword(user, newPassword);
      toast.success("Password updated successfully");
      setNewPassword("");
    } catch (error: any) {
      toast.error(error.message || "Failed to update password. You may need to log in again.");
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  const handleDeleteAllTrades = async () => {
    if (!user) return;
    
    try {
      setIsWiping(true);
      
      const accQuery = query(collection(db, "accounts"), where("owner_uid", "==", user.uid));
      const accSnap = await getDocs(accQuery);
      const accountIds = accSnap.docs.map(doc => doc.id);
      
      if (accountIds.length === 0) {
        toast.error("No accounts found to wipe.");
        return;
      }

      let deletedCount = 0;
      const batch = writeBatch(db);
      
      for (const accId of accountIds) {
        const tQuery = query(collection(db, "trades"), where("account_id", "==", accId));
        const tSnap = await getDocs(tQuery);
        for (const tDoc of tSnap.docs) {
          batch.delete(doc(db, "trades", tDoc.id));
          deletedCount++;
        }
      }

      if (deletedCount > 0) {
        await batch.commit();
      }

      toast.success(`Successfully wiped ${deletedCount} trades.`);
    } catch (error: any) {
      toast.error("Failed to wipe data: " + error.message);
    } finally {
      setIsWiping(false);
      setIsConfirmOpen(false);
    }
  };

  const hasUpper = /[A-Z]/.test(newPassword);
  const hasLower = /[a-z]/.test(newPassword);
  const hasNumber = /\d/.test(newPassword);
  const hasSpecial = /[!@#$%^&*()_+\[\]{}|;:',.<>?/~`]/.test(newPassword);
  const hasMinLen = newPassword.length >= 8;
  const isPasswordValid = hasUpper && hasLower && hasNumber && hasSpecial && hasMinLen;

  const tabs = [
    { id: "profile" as const, label: "Profile", icon: "la-user" },
    { id: "public" as const, label: "Public Profile", icon: "la-certificate" },
    { id: "security" as const, label: "Security", icon: "la-shield-alt" },
    { id: "billing" as const, label: "Billing & Plan", icon: "la-credit-card" },
    { id: "danger" as const, label: "Danger Zone", icon: "la-exclamation-triangle" },
  ];

  return (
    <div className="space-y-6 animate-in fade-in w-full max-w-5xl mx-auto font-sans pb-12">
      {/* Header Summary Banner */}
      <div className="rounded-2xl bg-surface border border-default p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center shrink-0 text-blue-600 dark:text-blue-400 font-extrabold text-lg">
            {(name || user?.displayName || user?.email || "T")[0].toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-extrabold text-primary tracking-tight">
                Account Settings
              </h1>
              <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                {currentPlan.name} Plan
              </span>
            </div>
            <p className="text-xs sm:text-sm text-secondary truncate mt-0.5">
              {user?.email || "Manage your profile, public track record, security, and billing."}
            </p>
          </div>
        </div>

        <Link
          href="/dashboard/transactions"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-base border border-default hover:border-strong text-xs font-semibold text-primary transition-colors shrink-0"
        >
          <i className="las la-receipt text-sm text-muted" />
          Payment Receipts
        </Link>
      </div>

      {/* Responsive Settings Layout: Left Nav Rail + Main Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Navigation Tabs */}
        <aside className="lg:col-span-3">
          <div className="rounded-2xl bg-surface border border-default p-2 flex lg:flex-col gap-1 overflow-x-auto no-scrollbar shadow-sm">
            {tabs.map((tab) => {
              const isActive = activeTab === tab.id;
              const isDanger = tab.id === "danger";
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer text-left ${
                    isActive
                      ? isDanger
                        ? "bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/25"
                        : "bg-blue-600 text-white shadow-sm"
                      : isDanger
                      ? "text-rose-600/80 dark:text-rose-400/80 hover:bg-rose-500/5 border border-transparent"
                      : "text-secondary hover:text-primary hover:bg-elevated border border-transparent"
                  }`}
                >
                  <i className={`las ${tab.icon} text-base`} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Active Tab Content */}
        <div className="lg:col-span-9 w-full min-w-0 space-y-6">
          {activeTab === "profile" && (
            <Card className="w-full overflow-hidden">
              <div className="p-5 sm:p-6 border-b border-subtle flex items-center justify-between">
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-primary">Profile Details</h2>
                  <p className="text-xs text-secondary mt-0.5">
                    Your personal identity and regional timezone preferences.
                  </p>
                </div>
              </div>

              {profileLoading ? (
                <div className="p-6 space-y-4 animate-pulse">
                  <div className="h-11 rounded-xl bg-elevated" />
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="h-11 rounded-xl bg-elevated" />
                    <div className="h-11 rounded-xl bg-elevated" />
                  </div>
                  <div className="h-11 w-1/2 rounded-xl bg-elevated" />
                </div>
              ) : (
                <div className="p-5 sm:p-6 space-y-5">
                  <div>
                    <label className="block text-[11px] font-bold text-muted uppercase tracking-wider mb-1.5">
                      Registered Email
                    </label>
                    <div className="w-full bg-base border border-default rounded-xl px-4 py-2.5 text-sm text-secondary font-medium flex items-center justify-between gap-3">
                      <span className="flex items-center gap-2.5 truncate">
                        <i className="las la-envelope text-base text-muted" />
                        {user?.email || "—"}
                      </span>
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                        Verified
                      </span>
                    </div>
                  </div>

                  <form onSubmit={handleUpdateProfile} className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-[11px] font-bold text-muted uppercase tracking-wider mb-1.5">
                          Full Name
                        </label>
                        <Input
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="Your name"
                          required
                          leftIcon={<i className="las la-user text-base" />}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-muted uppercase tracking-wider mb-1.5">
                          Phone Number
                        </label>
                        <Input
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="+91 98765 43210"
                          leftIcon={<i className="las la-phone text-base" />}
                        />
                      </div>
                    </div>

                    <div className="md:w-1/2 md:pr-2">
                      <label className="block text-[11px] font-bold text-muted uppercase tracking-wider mb-1.5">
                        Country / Timezone
                      </label>
                      <Input
                        value={country}
                        onChange={(e) => setCountry(e.target.value)}
                        placeholder="e.g. India (IST, UTC+5:30)"
                        leftIcon={<i className="las la-globe-americas text-base" />}
                      />
                    </div>

                    <div className="flex justify-end pt-2 border-t border-subtle">
                      <Button
                        type="submit"
                        variant="primary"
                        size="sm"
                        disabled={isUpdatingProfile || !name.trim()}
                        leftIcon={<i className="las la-save text-base" />}
                      >
                        {isUpdatingProfile ? "Saving..." : "Save Profile Details"}
                      </Button>
                    </div>
                  </form>
                </div>
              )}
            </Card>
          )}

          {activeTab === "public" && user && (
            <PublicProfileCard
              uid={user.uid}
              displayName={name || user.displayName || "Verified Trader"}
              photoUrl={user.photoURL || undefined}
            />
          )}

          {activeTab === "security" && (
            <Card className="w-full overflow-hidden">
              <div className="p-5 sm:p-6 border-b border-subtle">
                <h2 className="text-base sm:text-lg font-bold text-primary">Password &amp; Security</h2>
                <p className="text-xs text-secondary mt-0.5">
                  Keep your trading journal protected with a strong password.
                </p>
              </div>
              <form onSubmit={handleUpdatePassword} className="p-5 sm:p-6 space-y-5">
                <div>
                  <label className="block text-[11px] font-bold text-muted uppercase tracking-wider mb-1.5">
                    New Password
                  </label>
                  <div className="relative">
                    <Input
                      type={showPassword ? "text" : "password"}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Enter a strong password"
                      minLength={8}
                      required
                      leftIcon={<i className="las la-lock text-base" />}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-muted hover:text-primary cursor-pointer"
                    >
                      {showPassword ? "Hide" : "Show"}
                    </button>
                  </div>
                </div>

                {/* Live Password Strength Checklist */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                  {[
                    { ok: hasMinLen, label: "8+ characters" },
                    { ok: hasUpper, label: "Uppercase (A-Z)" },
                    { ok: hasLower, label: "Lowercase (a-z)" },
                    { ok: hasNumber, label: "Number (0-9)" },
                    { ok: hasSpecial, label: "Special symbol" },
                  ].map((req) => (
                    <div
                      key={req.label}
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border ${
                        req.ok
                          ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400"
                          : "bg-base border-subtle text-muted"
                      }`}
                    >
                      <i className={`las ${req.ok ? "la-check-circle" : "la-circle"} text-sm`} />
                      <span className="font-medium">{req.label}</span>
                    </div>
                  ))}
                </div>

                <div className="flex justify-end pt-2 border-t border-subtle">
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    disabled={isUpdatingPassword || !isPasswordValid}
                  >
                    {isUpdatingPassword ? "Updating..." : "Update Password"}
                  </Button>
                </div>
              </form>
            </Card>
          )}

          {activeTab === "billing" && (
            <Card className="w-full overflow-hidden">
              <div className="p-5 sm:p-6 border-b border-subtle flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-primary">Billing &amp; Subscription</h2>
                  <p className="text-xs text-secondary mt-0.5">
                    Manage your active tier and view past payment receipts.
                  </p>
                </div>
                <span className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 px-3 py-1 rounded-full text-xs font-bold inline-flex items-center gap-1">
                  <i className="las la-check-circle" /> Active
                </span>
              </div>

              <div className="p-5 sm:p-6 space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded-xl bg-base border border-default p-4">
                    <span className="text-[10px] font-bold uppercase text-muted block">Current Plan</span>
                    <span className="text-lg font-extrabold text-primary capitalize mt-1 block">
                      {currentPlan.name}
                    </span>
                  </div>
                  <div className="rounded-xl bg-base border border-default p-4">
                    <span className="text-[10px] font-bold uppercase text-muted block">Monthly Rate</span>
                    <span className="text-lg font-mono tabular-nums font-extrabold text-primary mt-1 block">
                      {!currentPlan.priceMonthly ? "Free" : `$${currentPlan.priceMonthly}/mo`}
                    </span>
                  </div>
                  <div className="rounded-xl bg-base border border-default p-4">
                    <span className="text-[10px] font-bold uppercase text-muted block">Annual Rate</span>
                    <span className="text-lg font-mono tabular-nums font-extrabold text-primary mt-1 block">
                      {!currentPlan.priceYearly ? "Free" : `$${currentPlan.priceYearly}/yr`}
                    </span>
                  </div>
                </div>

                {currentPlan.features && currentPlan.features.length > 0 && (
                  <div className="rounded-xl bg-base border border-subtle p-4 space-y-2.5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-muted block">
                      Included in {currentPlan.name}
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {currentPlan.features
                        .filter((f) => f.included)
                        .map((f, i) => (
                          <div key={i} className="flex items-center gap-2 text-xs font-medium text-primary">
                            <i className="las la-check-circle text-emerald-500 text-sm" />
                            <span>{f.name}</span>
                          </div>
                        ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-subtle">
                  <Link href="/dashboard/transactions">
                    <Button type="button" variant="outline" size="sm">
                      View Receipts
                    </Button>
                  </Link>
                  <Link href="/pricing">
                    <Button type="button" variant="primary" size="sm">
                      Upgrade / Change Plan
                    </Button>
                  </Link>
                </div>
              </div>
            </Card>
          )}

          {activeTab === "danger" && (
            <Card className="w-full border-rose-500/30 shadow-sm overflow-hidden bg-rose-500/[0.03]">
              <div className="p-5 sm:p-6 border-b border-rose-500/20">
                <h2 className="text-base sm:text-lg font-bold text-rose-600 dark:text-rose-400 flex items-center gap-2 tracking-tight">
                  <i className="las la-exclamation-triangle text-xl" />
                  Danger Zone
                </h2>
                <p className="text-xs text-secondary mt-0.5">
                  Irreversible workspace data actions. Proceed with caution.
                </p>
              </div>

              <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-sm font-bold text-primary">Wipe All Trades &amp; Journal Entries</p>
                  <p className="text-xs text-secondary leading-relaxed max-w-xl">
                    Permanently deletes all trades across all your accounts. Your connected account records, strategies, and subscription remain untouched.
                  </p>
                </div>

                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => setIsConfirmOpen(true)}
                  disabled={isWiping}
                  className="shrink-0"
                  leftIcon={
                    isWiping ? (
                      <i className="las la-spinner la-spin text-base" />
                    ) : (
                      <i className="las la-trash-alt text-base" />
                    )
                  }
                >
                  {isWiping ? "Wiping..." : "Wipe All Trades"}
                </Button>
              </div>
            </Card>
          )}
        </div>
      </div>

      <ConfirmModal
        isOpen={isConfirmOpen}
        title="Wipe All Trades"
        message="WARNING: This will permanently delete ALL trades across ALL of your accounts. This action cannot be undone. Are you sure?"
        confirmText="Wipe All Trades"
        onConfirm={handleDeleteAllTrades}
        onCancel={() => setIsConfirmOpen(false)}
        isDanger={true}
      />
    </div>
  );
}
