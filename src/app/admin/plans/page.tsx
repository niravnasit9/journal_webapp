"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { doc, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import toast from "react-hot-toast";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import {
  BILLING_INTERVALS,
  BillingInterval,
  DEFAULT_PRICING_SETTINGS,
  PricingConfigSettings,
  PricingPlan,
  fetchDynamicPricingConfig,
  getDefaultDynamicPlans,
  normalizePlan,
  stripUndefinedDeep,
} from "@/lib/pricingConfig";

const ALL_INTERVAL_KEYS: BillingInterval[] = [
  "monthly",
  "quarterly",
  "halfYearly",
  "yearly",
  "lifetime",
];

function buildLegacyMap(list: PricingPlan[]): Record<string, PricingPlan> {
  const map: Record<string, PricingPlan> = {};
  list.forEach((p) => {
    map[p.id] = p;
  });
  return map;
}

export default function AdminPlansPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [plans, setPlans] = useState<PricingPlan[]>([]);
  const [settings, setSettings] = useState<PricingConfigSettings>({ ...DEFAULT_PRICING_SETTINGS });

  const [editingPlan, setEditingPlan] = useState<PricingPlan | null>(null);
  const [isNewPlan, setIsNewPlan] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const cfg = await fetchDynamicPricingConfig();
        setPlans(cfg.plans);
        setSettings(cfg.settings);
      } catch (err) {
        console.error("Failed to load plans:", err);
        toast.error("Failed to load plans configuration");
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const persistConfig = async (nextPlans: PricingPlan[], nextSettings: PricingConfigSettings) => {
    try {
      setSaving(true);
      const sorted = [...nextPlans]
        .map((p, idx) => normalizePlan({ ...p, sortOrder: p.sortOrder ?? idx }, idx))
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));

      const payload = stripUndefinedDeep({
        plansList: sorted,
        plans: buildLegacyMap(sorted),
        settings: nextSettings,
        updated_at: new Date().toISOString(),
      });

      await setDoc(
        doc(db, "settings", "pricing_plans"),
        payload,
        { merge: true }
      );
      setPlans(sorted);
      setSettings(nextSettings);
      toast.success("Plans & pricing published live!");
    } catch (err: any) {
      console.error("Save error:", err);
      toast.error(err?.message || "Failed to save plans configuration");
    } finally {
      setSaving(false);
    }
  };

  const toggleGlobalInterval = (interval: BillingInterval) => {
    const exists = settings.enabledIntervals.includes(interval);
    if (exists && settings.enabledIntervals.length === 1) {
      toast.error("At least one billing interval must remain enabled.");
      return;
    }
    const nextIntervals = exists
      ? settings.enabledIntervals.filter((i) => i !== interval)
      : ALL_INTERVAL_KEYS.filter((i) => i === interval || settings.enabledIntervals.includes(i));

    const nextSettings = { ...settings, enabledIntervals: nextIntervals };
    setSettings(nextSettings);
  };

  const handleTogglePlanActive = async (planId: string) => {
    const nextPlans = plans.map((p) =>
      p.id === planId ? { ...p, isActive: p.isActive === false } : p
    );
    await persistConfig(nextPlans, settings);
  };

  const handleDeletePlan = async (plan: PricingPlan) => {
    if (plans.length <= 1) {
      toast.error("You must keep at least one plan.");
      return;
    }
    if (!confirm(`Delete "${plan.name}" (${plan.id})? This will remove it from /pricing.`)) return;
    const nextPlans = plans.filter((p) => p.id !== plan.id);
    await persistConfig(nextPlans, settings);
  };

  const openCreateModal = () => {
    setIsNewPlan(true);
    setEditingPlan({
      id: "",
      name: "",
      description: "",
      isActive: true,
      isFree: false,
      isPopular: false,
      badgeText: "",
      sortOrder: plans.length,
      prices: {
        monthly: 29,
        quarterly: 79,
        yearly: 290,
      },
      pricesInr: {},
      features: [
        { name: "All Core Analytics", included: true },
        { name: "Priority Support", included: true },
      ],
      buttonText: "Get Started",
      buttonAction: "",
    });
  };

  const openEditModal = (plan: PricingPlan) => {
    setIsNewPlan(false);
    setEditingPlan({
      ...plan,
      prices: { ...(plan.prices || {}) },
      pricesInr: { ...(plan.pricesInr || {}) },
      features: plan.features.map((f) => ({ ...f })),
    });
  };

  const handleSaveModalPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlan) return;

    const cleanId = (isNewPlan ? editingPlan.id || editingPlan.name : editingPlan.id)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, "-")
      .replace(/^-+|-+$/g, "");

    if (!cleanId) {
      toast.error("Plan ID / Slug is required");
      return;
    }
    if (!editingPlan.name.trim()) {
      toast.error("Plan Display Name is required");
      return;
    }
    if (isNewPlan && plans.some((p) => p.id === cleanId)) {
      toast.error(`A plan with ID "${cleanId}" already exists`);
      return;
    }

    const normalized = normalizePlan(
      {
        ...editingPlan,
        id: cleanId,
        buttonAction: editingPlan.isFree ? "/dashboard" : `/checkout/${cleanId}`,
      },
      editingPlan.sortOrder ?? plans.length
    );

    let nextPlans: PricingPlan[];
    if (isNewPlan) {
      nextPlans = [...plans, normalized];
    } else {
      nextPlans = plans.map((p) => (p.id === cleanId ? normalized : p));
    }

    // If marked popular, clear isPopular on others
    if (normalized.isPopular) {
      nextPlans = nextPlans.map((p) => ({
        ...p,
        isPopular: p.id === normalized.id,
      }));
    }

    setEditingPlan(null);
    await persistConfig(nextPlans, settings);
  };

  const handleResetDefaults = async () => {
    if (!confirm("Reset all plans and intervals back to factory defaults?")) return;
    await persistConfig(getDefaultDynamicPlans(), { ...DEFAULT_PRICING_SETTINGS });
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center min-h-[50vh]">
        <LoadingSpinner className="w-10 h-10" />
      </div>
    );
  }

  return (
    <div className="space-y-6 font-sans animate-in fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-primary tracking-tight">
            Plans &amp; Pricing Manager
          </h1>
          <p className="text-xs sm:text-sm text-secondary mt-1">
            Add new plans, edit prices, turn plans on/off, or configure billing intervals (Monthly, Quarterly, Half-Yearly, Yearly, Lifetime) in real time.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            href="/pricing"
            target="_blank"
            rel="noopener noreferrer"
            className="btn-ghost text-xs py-2 px-3 rounded-xl inline-flex items-center gap-1.5"
          >
            <i className="las la-external-link-alt text-sm text-blue-500" />
            <span>Preview Pricing</span>
          </Link>
          <button
            type="button"
            onClick={handleResetDefaults}
            disabled={saving}
            className="btn-ghost text-xs py-2 px-3 rounded-xl"
          >
            Reset Defaults
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="btn-primary text-xs py-2 px-4 rounded-xl flex items-center gap-1.5"
          >
            <i className="las la-plus text-base" />
            <span>Add New Plan</span>
          </button>
        </div>
      </div>

      {/* Global Billing Intervals & Currency Settings */}
      <div className="rounded-2xl bg-surface border border-default p-4 sm:p-5 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-bold text-primary">Active Billing Cycles on Pricing Page</h2>
            <p className="text-xs text-secondary mt-0.5">
              Toggle which billing intervals visitors can switch between on the public Pricing page.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {ALL_INTERVAL_KEYS.map((key) => {
              const active = settings.enabledIntervals.includes(key);
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => toggleGlobalInterval(key)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer flex items-center gap-1.5 ${
                    active
                      ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                      : "bg-elevated text-secondary border-default hover:text-primary"
                  }`}
                >
                  <i className={`las ${active ? "la-check-circle" : "la-circle"} text-sm`} />
                  <span>{BILLING_INTERVALS[key].label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-3 border-t border-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs font-semibold text-primary cursor-pointer">
              <input
                type="checkbox"
                checked={settings.autoInrRate !== false}
                onChange={(e) =>
                  setSettings((prev) => ({ ...prev, autoInrRate: e.target.checked }))
                }
                className="rounded border-default text-blue-600"
              />
              <span>Auto Live USD → INR Rate</span>
            </label>

            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-secondary uppercase tracking-wider whitespace-nowrap">
                {settings.autoInrRate !== false ? "Current Live:" : "Manual Rate:"}
              </span>
              <input
                type="number"
                min={1}
                step="0.1"
                disabled={settings.autoInrRate !== false}
                value={settings.inrRate}
                onChange={(e) =>
                  setSettings((prev) => ({ ...prev, inrRate: Math.max(1, Number(e.target.value) || 85) }))
                }
                className="w-24 bg-elevated border border-default rounded-lg px-3 py-1.5 text-xs font-mono font-bold text-primary disabled:opacity-60 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => persistConfig(plans, settings)}
            disabled={saving}
            className="btn-primary text-xs py-2 px-4 rounded-xl flex items-center justify-center gap-1.5"
          >
            <i className="las la-save text-base" />
            <span>{saving ? "Saving..." : "Save Interval Settings"}</span>
          </button>
        </div>
      </div>

      {/* Plans Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {plans.map((plan) => {
          const isActive = plan.isActive !== false;
          return (
            <div
              key={plan.id}
              className={`rounded-2xl bg-surface border p-5 flex flex-col justify-between transition-all shadow-sm ${
                !isActive
                  ? "border-default opacity-70"
                  : plan.isPopular
                  ? "border-blue-500/60 shadow-md"
                  : "border-default"
              }`}
            >
              <div>
                {/* Card Top */}
                <div className="flex items-start justify-between gap-3 pb-3 mb-3 border-b border-subtle">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-lg font-bold text-primary truncate">{plan.name}</h3>
                      {plan.isPopular && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-500/30">
                          {plan.badgeText || "Most Popular"}
                        </span>
                      )}
                      {!isActive && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">
                          Off / Hidden
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 mt-0.5 text-[11px] font-mono text-muted">
                      <span>ID: {plan.id}</span>
                      <span>•</span>
                      <span>Order #{plan.sortOrder ?? 0}</span>
                    </div>
                  </div>

                  {/* On/Off Toggle */}
                  <button
                    type="button"
                    onClick={() => handleTogglePlanActive(plan.id)}
                    title={isActive ? "Turn Off (Hide from Pricing)" : "Turn On (Show on Pricing)"}
                    className={`w-11 h-6 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                      isActive ? "bg-emerald-500" : "bg-elevated border border-default"
                    }`}
                  >
                    <div
                      className={`w-4 h-4 bg-white rounded-full absolute top-1 transition-all shadow-xs ${
                        isActive ? "left-6" : "left-1"
                      }`}
                    />
                  </button>
                </div>

                <p className="text-xs text-secondary mb-4 line-clamp-2 min-h-[2rem]">
                  {plan.description || "No description"}
                </p>

                {/* Prices Summary */}
                {plan.isFree ? (
                  <div className="rounded-xl bg-elevated/70 border border-subtle p-3 mb-4 text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400">
                    Free Forever ($0)
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-4">
                    {ALL_INTERVAL_KEYS.map((intervalKey) => {
                      const val = plan.prices?.[intervalKey];
                      const inrVal = plan.pricesInr?.[intervalKey];
                      const isConfigured = typeof val === "number";
                      return (
                        <div
                          key={intervalKey}
                          className={`rounded-xl p-2 border text-xs ${
                            isConfigured
                              ? "bg-elevated/80 border-subtle"
                              : "bg-base/50 border-subtle opacity-50"
                          }`}
                        >
                          <span className="text-[10px] text-muted uppercase font-bold block">
                            {BILLING_INTERVALS[intervalKey].label}
                          </span>
                          <span className="font-mono font-bold text-primary block">
                            {isConfigured ? `$${val}` : "Off"}
                          </span>
                          {isConfigured && typeof inrVal === "number" && inrVal > 0 && (
                            <span className="font-mono text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                              ₹{inrVal.toLocaleString("en-IN")}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Features preview */}
                <div className="space-y-1.5 mb-5">
                  <span className="text-[10px] font-bold text-muted uppercase tracking-wider block">
                    Features ({plan.features.length})
                  </span>
                  {plan.features.slice(0, 4).map((f, i) => (
                    <div key={i} className="flex items-center gap-2 text-xs text-secondary">
                      <i
                        className={`las ${
                          f.included ? "la-check text-emerald-500" : "la-times text-muted"
                        }`}
                      />
                      <span className="truncate">{f.name}</span>
                    </div>
                  ))}
                  {plan.features.length > 4 && (
                    <span className="text-[11px] text-muted block pl-5">
                      +{plan.features.length - 4} more features
                    </span>
                  )}
                </div>
              </div>

              {/* Actions */}
              <div className="pt-3 border-t border-subtle flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openEditModal(plan)}
                  className="flex-1 py-2 px-3 rounded-xl bg-elevated hover:bg-base border border-default text-xs font-bold text-primary transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <i className="las la-pen text-sm" />
                  <span>Edit Plan</span>
                </button>
                <Link
                  href={plan.isFree ? "/pricing" : `/checkout/${plan.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={plan.isFree ? "Preview on Pricing Page" : "Preview Checkout Page"}
                  className="py-2 px-3 rounded-xl bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/20 text-xs font-bold text-blue-600 dark:text-blue-400 transition-colors inline-flex items-center justify-center gap-1"
                >
                  <i className="las la-eye text-sm" />
                  <span className="hidden sm:inline">Preview</span>
                </Link>
                <button
                  type="button"
                  onClick={() => handleDeletePlan(plan)}
                  title="Delete Plan"
                  className="py-2 px-3 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/20 text-xs font-bold text-rose-600 dark:text-rose-400 transition-colors cursor-pointer"
                >
                  <i className="las la-trash text-sm" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Create / Edit Plan Modal */}
      {editingPlan && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={handleSaveModalPlan}
            className="bg-surface border border-default rounded-2xl w-full max-w-2xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-subtle flex items-center justify-between">
              <h2 className="text-lg font-bold text-primary">
                {isNewPlan ? "Create New Plan" : `Edit Plan: ${editingPlan.name}`}
              </h2>
              <button
                type="button"
                onClick={() => setEditingPlan(null)}
                className="w-8 h-8 rounded-lg text-muted hover:text-primary hover:bg-elevated flex items-center justify-center cursor-pointer"
              >
                <i className="las la-times text-lg" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-[10px] font-bold text-muted uppercase tracking-widest block mb-1.5">
                    Plan ID / Slug {isNewPlan ? "*" : "(locked)"}
                  </label>
                  <input
                    type="text"
                    required
                    disabled={!isNewPlan}
                    placeholder="e.g. vip, mentor, funded"
                    value={editingPlan.id}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, id: e.target.value.toLowerCase() })
                    }
                    className="input-premium text-sm py-2 disabled:opacity-60"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold text-muted uppercase tracking-widest block mb-1.5">
                    Display Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. VIP Lifetime"
                    value={editingPlan.name}
                    onChange={(e) => setEditingPlan({ ...editingPlan, name: e.target.value })}
                    className="input-premium text-sm py-2 font-sans"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] font-bold text-muted uppercase tracking-widest block mb-1.5">
                  Short Description
                </label>
                <input
                  type="text"
                  placeholder="Describe who this plan is for..."
                  value={editingPlan.description}
                  onChange={(e) => setEditingPlan({ ...editingPlan, description: e.target.value })}
                  className="input-premium text-sm py-2 font-sans"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="text-[10px] font-bold text-muted uppercase tracking-widest block mb-1.5">
                    Button Text
                  </label>
                  <input
                    type="text"
                    value={editingPlan.buttonText}
                    onChange={(e) => setEditingPlan({ ...editingPlan, buttonText: e.target.value })}
                    className="input-premium text-sm py-2 font-sans"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold text-muted uppercase tracking-widest block mb-1.5">
                    Badge Text (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Best Value"
                    value={editingPlan.badgeText || ""}
                    onChange={(e) => setEditingPlan({ ...editingPlan, badgeText: e.target.value })}
                    className="input-premium text-sm py-2 font-sans"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold text-muted uppercase tracking-widest block mb-1.5">
                    Sort Order
                  </label>
                  <input
                    type="number"
                    value={editingPlan.sortOrder ?? 0}
                    onChange={(e) =>
                      setEditingPlan({ ...editingPlan, sortOrder: Number(e.target.value) || 0 })
                    }
                    className="input-premium text-sm py-2"
                  />
                </div>
              </div>

              {/* Toggles */}
              <div className="flex flex-wrap items-center gap-4 pt-1">
                <label className="flex items-center gap-2 text-xs font-semibold text-primary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingPlan.isActive !== false}
                    onChange={(e) => setEditingPlan({ ...editingPlan, isActive: e.target.checked })}
                    className="rounded border-default text-blue-600"
                  />
                  <span>Active (Visible on Pricing)</span>
                </label>

                <label className="flex items-center gap-2 text-xs font-semibold text-primary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editingPlan.isFree)}
                    onChange={(e) => setEditingPlan({ ...editingPlan, isFree: e.target.checked })}
                    className="rounded border-default text-blue-600"
                  />
                  <span>Free Plan ($0)</span>
                </label>

                <label className="flex items-center gap-2 text-xs font-semibold text-primary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editingPlan.isPopular)}
                    onChange={(e) => setEditingPlan({ ...editingPlan, isPopular: e.target.checked })}
                    className="rounded border-default text-blue-600"
                  />
                  <span>Highlight as Popular</span>
                </label>
              </div>

              {/* Multi-Interval Pricing */}
              {!editingPlan.isFree && (
                <div className="rounded-xl bg-elevated/60 border border-subtle p-4 space-y-3">
                  <div>
                    <h4 className="text-xs font-bold text-primary uppercase tracking-wider">
                      Pricing by Billing Cycle (USD)
                    </h4>
                    <p className="text-[11px] text-muted mt-0.5">
                      Enable any billing cycle for this plan and set its total USD price for that period.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {ALL_INTERVAL_KEYS.map((intervalKey) => {
                      const currentVal = editingPlan.prices?.[intervalKey];
                      const currentInrVal = editingPlan.pricesInr?.[intervalKey];
                      const enabled = typeof currentVal === "number";
                      return (
                        <div
                          key={intervalKey}
                          className="rounded-xl bg-surface border border-default p-3 space-y-2"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-primary">
                              {BILLING_INTERVALS[intervalKey].label}
                            </span>
                            <input
                              type="checkbox"
                              checked={enabled}
                              onChange={(e) => {
                                const nextPrices = { ...(editingPlan.prices || {}) };
                                const nextInr = { ...(editingPlan.pricesInr || {}) };
                                if (e.target.checked) {
                                  nextPrices[intervalKey] = 0;
                                } else {
                                  delete nextPrices[intervalKey];
                                  delete nextInr[intervalKey];
                                }
                                setEditingPlan({ ...editingPlan, prices: nextPrices, pricesInr: nextInr });
                              }}
                              className="rounded border-default text-blue-600 cursor-pointer"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] text-muted uppercase font-bold block mb-1">USD ($)</label>
                            <input
                              type="number"
                              min={0}
                              step="1"
                              disabled={!enabled}
                              value={enabled ? currentVal : ""}
                              placeholder={enabled ? "0" : "Disabled"}
                              onChange={(e) => {
                                const nextPrices = { ...(editingPlan.prices || {}) };
                                nextPrices[intervalKey] = Math.max(0, Number(e.target.value) || 0);
                                setEditingPlan({ ...editingPlan, prices: nextPrices });
                              }}
                              className="w-full bg-elevated border border-default rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold text-primary disabled:opacity-40 focus:outline-none focus:border-blue-500"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] text-muted uppercase font-bold block mb-1">INR (₹ Optional)</label>
                            <input
                              type="number"
                              min={0}
                              step="1"
                              disabled={!enabled}
                              value={enabled && typeof currentInrVal === "number" ? currentInrVal : ""}
                              placeholder="Auto"
                              onChange={(e) => {
                                const nextInr = { ...(editingPlan.pricesInr || {}) };
                                const raw = e.target.value;
                                if (!raw || Number(raw) <= 0) {
                                  delete nextInr[intervalKey];
                                } else {
                                  nextInr[intervalKey] = Math.round(Number(raw));
                                }
                                setEditingPlan({ ...editingPlan, pricesInr: nextInr });
                              }}
                              className="w-full bg-elevated border border-default rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold text-primary disabled:opacity-40 focus:outline-none focus:border-blue-500"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Feature Bullets */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-[10px] font-bold text-muted uppercase tracking-widest">
                    Features ({editingPlan.features.length})
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setEditingPlan({
                        ...editingPlan,
                        features: [...editingPlan.features, { name: "", included: true }],
                      })
                    }
                    className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <i className="las la-plus" /> Add Feature
                  </button>
                </div>

                <div className="space-y-2">
                  {editingPlan.features.map((feat, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const next = editingPlan.features.map((f, i) =>
                            i === idx ? { ...f, included: !f.included } : f
                          );
                          setEditingPlan({ ...editingPlan, features: next });
                        }}
                        className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 cursor-pointer ${
                          feat.included
                            ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
                            : "bg-elevated border-default text-muted"
                        }`}
                      >
                        <i className={`las ${feat.included ? "la-check" : "la-times"} text-sm`} />
                      </button>

                      <input
                        type="text"
                        placeholder="Feature description..."
                        value={feat.name}
                        onChange={(e) => {
                          const next = editingPlan.features.map((f, i) =>
                            i === idx ? { ...f, name: e.target.value } : f
                          );
                          setEditingPlan({ ...editingPlan, features: next });
                        }}
                        className="flex-1 bg-elevated border border-default focus:border-blue-500 rounded-lg px-3 py-1.5 text-xs text-primary outline-none min-w-0"
                      />

                      <button
                        type="button"
                        onClick={() =>
                          setEditingPlan({
                            ...editingPlan,
                            features: editingPlan.features.filter((_, i) => i !== idx),
                          })
                        }
                        className="w-8 h-8 rounded-lg text-muted hover:text-rose-500 hover:bg-rose-500/10 flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <i className="las la-trash text-sm" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-subtle bg-elevated/50 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setEditingPlan(null)}
                className="btn-ghost text-xs py-2 px-4 rounded-xl"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="btn-primary text-xs py-2 px-5 rounded-xl"
              >
                {saving ? "Saving..." : isNewPlan ? "Create & Publish" : "Save & Publish"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
