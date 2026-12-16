"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { collection, getDocs, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import { useAuth } from "@/lib/firebase/authContext";
import { useDemo } from "@/lib/demoContext";
import { useAccountData } from "@/hooks/useAccountData";
import { useTradeData } from "@/hooks/useTradeData";
import { AccountDoc, PropFirmDoc, TradeDoc } from "@/lib/firebase/schema";
import { DrawdownGauge } from "@/components/shared/DrawdownGauge";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

export default function PropFirmsPage() {
  const { user, tier, role } = useAuth();
  const { isDemoMode } = useDemo();

  const [firms, setFirms] = useState<PropFirmDoc[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState("");
  const [drawdownFilter, setDrawdownFilter] = useState<"all" | "static" | "trailing" | "eod">("all");

  const [selectedFirm, setSelectedFirm] = useState<PropFirmDoc | null>(null);
  const [selectedProgramId, setSelectedProgramId] = useState<string | null>(null);
  const [selectedSize, setSelectedSize] = useState<number | null>(null);
  const [selectedPhaseId, setSelectedPhaseId] = useState<string | null>(null);

  const isPremium = tier === "pro" || tier === "elite";

  // Live user prop accounts + trades for Challenge Tracker
  const { accounts } = useAccountData(user?.uid, isDemoMode, role);
  const propAccounts = useMemo(
    () =>
      accounts.filter(
        (a: AccountDoc) =>
          Boolean(a.prop_firm) ||
          a.account_type === "prop" ||
          a.account_type === "funded"
      ),
    [accounts]
  );
  const propAccountIds = useMemo(() => propAccounts.map((a) => a.id), [propAccounts]);
  const { trades: propTrades } = useTradeData(propAccountIds);

  useEffect(() => {
    fetchFirms();
  }, []);

  const fetchFirms = async () => {
    try {
      const q = query(collection(db, "prop_firms"), where("is_active", "==", true));
      const snap = await getDocs(q);
      const data = snap.docs.map((d) => ({ id: d.id, ...d.data() } as PropFirmDoc));
      data.sort((a, b) => (a.display_order || 99) - (b.display_order || 99));
      setFirms(data);
    } catch (error) {
      console.error("Failed to load prop firms:", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSelectedProgramId(null);
    setSelectedSize(null);
    setSelectedPhaseId(null);
  }, [selectedFirm]);

  useEffect(() => {
    if (!selectedFirm) return;
    const plans = selectedFirm.plans || [];
    if (!selectedProgramId && plans.length > 0) {
      const uniquePrograms = Array.from(new Set(plans.map((p) => p.program_id)));
      if (uniquePrograms.length > 0) setSelectedProgramId(uniquePrograms[0] || null);
    }
  }, [selectedFirm, selectedProgramId]);

  useEffect(() => {
    if (!selectedFirm || !selectedProgramId) return;
    const plans = selectedFirm.plans || [];
    const programPlans = plans.filter((p) => p.program_id === selectedProgramId);
    const uniqueSizes = Array.from(new Set(programPlans.map((p) => p.account_size))).sort((a, b) => a - b);
    if (uniqueSizes.length > 0 && (!selectedSize || !uniqueSizes.includes(selectedSize))) {
      setSelectedSize(uniqueSizes[0]);
    }
  }, [selectedFirm, selectedProgramId, selectedSize]);

  useEffect(() => {
    if (!selectedFirm || !selectedProgramId || !selectedSize) return;
    const plans = selectedFirm.plans || [];
    const sizePlans = plans.filter(
      (p) => p.program_id === selectedProgramId && p.account_size === selectedSize
    );
    const uniquePhases = Array.from(new Set(sizePlans.map((p) => p.phase_id)));
    if (uniquePhases.length > 0 && (!selectedPhaseId || !uniquePhases.includes(selectedPhaseId))) {
      setSelectedPhaseId(uniquePhases[0] || null);
    }
  }, [selectedFirm, selectedProgramId, selectedSize, selectedPhaseId]);

  const filteredFirms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return firms.filter((firm) => {
      const matchName = !q || firm.name.toLowerCase().includes(q);
      const matchDd =
        drawdownFilter === "all" ||
        (firm.plans || []).some((p) => (p.drawdown_type || "").toLowerCase().includes(drawdownFilter));
      return matchName && matchDd;
    });
  }, [firms, searchQuery, drawdownFilter]);

  if (loading) {
    return (
      <div className="w-full min-w-0 space-y-5 max-w-7xl mx-auto animate-pulse">
        <div className="h-20 rounded-2xl bg-surface border border-default" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-40 rounded-2xl bg-surface border border-default" />
          ))}
        </div>
      </div>
    );
  }

  const allPlans = selectedFirm?.plans || [];
  const uniquePrograms = Array.from(
    new Map(allPlans.map((p) => [p.program_id, { id: p.program_id, name: p.program_name }])).values()
  );
  const programPlans = allPlans.filter((p) => p.program_id === selectedProgramId);
  const uniqueSizes = Array.from(new Set(programPlans.map((p) => p.account_size))).sort((a, b) => a - b);
  const sizePlans = programPlans.filter((p) => p.account_size === selectedSize);
  const uniquePhases = Array.from(
    new Map(sizePlans.map((p) => [p.phase_id, { id: p.phase_id, name: p.phase_name }])).values()
  );
  const selectedPlan = sizePlans.find((p) => p.phase_id === selectedPhaseId);

  const allRules = selectedFirm?.rules || [];
  const applicableRules = allRules.filter((rule) => {
    if (
      (!rule.applicable_program_ids || rule.applicable_program_ids.length === 0) &&
      (!rule.applicable_plan_ids || rule.applicable_plan_ids.length === 0) &&
      (!rule.applicable_phase_ids || rule.applicable_phase_ids.length === 0)
    ) {
      return true;
    }
    let matchesProgram = true;
    let matchesPhase = true;
    let matchesPlan = true;
    if (rule.applicable_program_ids && rule.applicable_program_ids.length > 0) {
      matchesProgram = selectedProgramId ? rule.applicable_program_ids.includes(selectedProgramId) : false;
    }
    if (rule.applicable_phase_ids && rule.applicable_phase_ids.length > 0) {
      matchesPhase = selectedPhaseId ? rule.applicable_phase_ids.includes(selectedPhaseId) : false;
    }
    if (rule.applicable_plan_ids && rule.applicable_plan_ids.length > 0) {
      matchesPlan = selectedPlan ? rule.applicable_plan_ids.includes(selectedPlan.id) : false;
    }
    return matchesProgram && matchesPhase && matchesPlan;
  });

  return (
    <div className="w-full min-w-0 space-y-6 animate-in fade-in max-w-7xl mx-auto font-sans pb-14">
      {!selectedFirm ? (
        <>
          {/* Header Banner */}
          <div className="rounded-2xl bg-surface border border-default p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center shrink-0 text-blue-600 dark:text-blue-400">
                <i className="las la-trophy text-2xl" />
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl font-extrabold text-primary tracking-tight">
                  Prop Firm Rules &amp; Challenge Hub
                </h1>
                <p className="text-secondary text-xs sm:text-sm mt-0.5">
                  Monitor live evaluation drawdown buffers and inspect verified prop firm rulebooks.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Link href="/dashboard/risk">
                <Button type="button" variant="outline" size="sm">
                  Risk Calculator
                </Button>
              </Link>
              <Link href="/dashboard/accounts">
                <Button type="button" variant="primary" size="sm">
                  Link Prop Account
                </Button>
              </Link>
            </div>
          </div>

          {/* Active Prop Challenges Tracker */}
          {propAccounts.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider text-muted">
                  My Active Prop Challenges ({propAccounts.length})
                </h2>
                <Link href="/dashboard/risk" className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline">
                  De-Risking Guide →
                </Link>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {propAccounts.map((acc) => {
                  const init = Number(acc.initial_balance || 10000);
                  const cur = Number(acc.current_balance || init);
                  const pnl = cur - init;
                  const returnPct = init > 0 ? (pnl / init) * 100 : 0;
                  const ddPct = init > 0 && cur < init ? ((init - cur) / init) * 100 : 0;

                  const accTrades = propTrades.filter((t: TradeDoc) => t.account_id === acc.id);
                  const uniqueDays = new Set(
                    accTrades.map((t) => (t.close_time || "").split("T")[0]).filter(Boolean)
                  ).size;

                  const matchedFirm = firms.find(
                    (f) => f.id === acc.prop_firm || f.name.toLowerCase() === (acc.prop_firm || "").toLowerCase()
                  );

                  return (
                    <Card key={acc.id} className="p-5 border-default space-y-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <h3 className="text-sm font-extrabold text-primary truncate">{acc.label}</h3>
                            <Badge variant="info" size="sm">
                              {matchedFirm?.name || acc.prop_firm || "Prop"}
                            </Badge>
                          </div>
                          <p className="text-xs font-mono tabular-nums text-muted mt-0.5">
                            ${init.toLocaleString()} Size · {uniqueDays} trading {uniqueDays === 1 ? "day" : "days"}
                          </p>
                        </div>
                        <span
                          className={`text-sm font-mono tabular-nums font-extrabold shrink-0 ${
                            returnPct >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {returnPct >= 0 ? "+" : ""}
                          {returnPct.toFixed(2)}%
                        </span>
                      </div>

                      <DrawdownGauge
                        currentDrawdownPct={ddPct}
                        maxLimitPct={10}
                        label="Max Drawdown Used"
                      />

                      <div className="pt-2 border-t border-subtle flex items-center justify-between text-xs">
                        <span className="font-mono tabular-nums text-secondary">
                          Balance: <strong className="text-primary">${cur.toLocaleString()}</strong>
                        </span>
                        <Link
                          href={`/dashboard/accounts/${acc.id}`}
                          className="font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          Inspect →
                        </Link>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </div>
          )}

          {/* Directory Search & Filter Bar */}
          <div className="rounded-2xl bg-surface border border-default p-3 sm:p-3.5 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-between gap-2.5 shadow-sm">
            <div className="w-full sm:flex-1 sm:min-w-[200px]">
              <Input
                placeholder="Search prop firms (e.g. FTMO, FundingPips, E8)..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                leftIcon={<i className="las la-search text-base" />}
              />
            </div>
            <div className="w-full sm:w-auto grid grid-cols-2 sm:inline-flex items-center bg-base border border-default rounded-xl p-0.5 text-xs font-semibold gap-0.5 sm:gap-0">
              {(["all", "static", "trailing", "eod"] as const).map((dd) => (
                <button
                  key={dd}
                  type="button"
                  onClick={() => setDrawdownFilter(dd)}
                  className={`px-3 py-1.5 rounded-lg uppercase transition-colors cursor-pointer ${
                    drawdownFilter === dd ? "bg-blue-600 text-white" : "text-secondary hover:text-primary"
                  }`}
                >
                  {dd === "all" ? "All Types" : dd}
                </button>
              ))}
            </div>
          </div>

          {/* Prop Firm Directory Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {filteredFirms.map((firm) => {
              const sizes = (firm.plans || []).map((p) => p.account_size).filter(Boolean);
              const minSize = sizes.length > 0 ? Math.min(...sizes) : 0;
              const maxSize = sizes.length > 0 ? Math.max(...sizes) : 0;
              return (
                <Card
                  key={firm.id}
                  onClick={() => setSelectedFirm(firm)}
                  className="cursor-pointer hover:border-blue-500/40 transition-all flex flex-col justify-between p-5 group"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
                      <i className="las la-building text-2xl" />
                    </div>
                    <Badge variant="info" size="sm">
                      {firm.plans?.length || 0} Plans
                    </Badge>
                  </div>

                  <div className="mt-4">
                    <h2 className="text-base font-extrabold text-primary group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                      {firm.name}
                    </h2>
                    <p className="text-xs font-mono tabular-nums text-muted mt-1">
                      {sizes.length > 0
                        ? `$${(minSize / 1000).toFixed(0)}K – $${(maxSize / 1000).toFixed(0)}K`
                        : "Multiple Sizes"}{" "}
                      · {firm.rules?.length || 0} rules
                    </p>
                  </div>

                  <div className="mt-4 pt-3 border-t border-subtle flex items-center justify-between text-xs font-semibold text-secondary group-hover:text-primary">
                    <span>View Rulebook</span>
                    <i className="las la-arrow-right" />
                  </div>
                </Card>
              );
            })}

            {filteredFirms.length === 0 && (
              <div className="col-span-full p-12 text-center border border-dashed border-default rounded-2xl bg-surface space-y-2">
                <h3 className="text-base font-bold text-primary">No Matching Prop Firms</h3>
                <p className="text-xs text-secondary">Try clearing your search or drawdown filter.</p>
                {(searchQuery || drawdownFilter !== "all") && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSearchQuery("");
                      setDrawdownFilter("all");
                    }}
                  >
                    Reset Filters
                  </Button>
                )}
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSelectedFirm(null)}
              leftIcon={<i className="las la-arrow-left" />}
            >
              Back to Directory
            </Button>

            <Link href="/dashboard/accounts">
              <Button type="button" variant="primary" size="sm">
                Track This Challenge →
              </Button>
            </Link>
          </div>

          <Card className="p-5 sm:p-7 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-subtle">
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 rounded-2xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center shrink-0 text-blue-600 dark:text-blue-400">
                  <i className="las la-building text-2xl" />
                </div>
                <div>
                  <h1 className="text-xl sm:text-2xl font-extrabold text-primary">{selectedFirm.name}</h1>
                  {selectedFirm.website_url && (
                    <a
                      href={selectedFirm.website_url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 mt-0.5"
                    >
                      Visit Official Website <i className="las la-external-link-alt" />
                    </a>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-5">
              {uniquePrograms.length > 0 && (
                <div>
                  <h3 className="text-[11px] font-bold text-muted uppercase tracking-wider mb-2.5">
                    Program / Account Type
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {uniquePrograms.map((prog) => (
                      <button
                        key={prog.id}
                        type="button"
                        onClick={() => setSelectedProgramId(prog.id || null)}
                        className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all border cursor-pointer ${
                          selectedProgramId === prog.id
                            ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                            : "bg-base text-secondary border-default hover:border-strong hover:text-primary"
                        }`}
                      >
                        {prog.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {uniqueSizes.length > 0 && (
                <div>
                  <h3 className="text-[11px] font-bold text-muted uppercase tracking-wider mb-2.5">
                    Account Size
                  </h3>
                  <div className="flex overflow-x-auto gap-2 pb-1 no-scrollbar">
                    {uniqueSizes.map((size) => (
                      <button
                        key={size}
                        type="button"
                        onClick={() => setSelectedSize(size)}
                        className={`px-3.5 py-2 rounded-xl text-xs font-mono tabular-nums font-bold transition-all border shrink-0 cursor-pointer ${
                          selectedSize === size
                            ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                            : "bg-base text-secondary border-default hover:border-strong hover:text-primary"
                        }`}
                      >
                        ${size.toLocaleString()}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {uniquePhases.length > 1 && (
                <div>
                  <h3 className="text-[11px] font-bold text-muted uppercase tracking-wider mb-2.5">
                    Phase
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {uniquePhases.map((phase) => (
                      <button
                        key={phase.id}
                        type="button"
                        onClick={() => setSelectedPhaseId(phase.id || null)}
                        className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all border cursor-pointer ${
                          selectedPhaseId === phase.id
                            ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                            : "bg-base text-secondary border-default hover:border-strong hover:text-primary"
                        }`}
                      >
                        {phase.name || "Evaluation"}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="h-px w-full bg-subtle" />

            {selectedPlan ? (
              <div className="space-y-5 animate-in fade-in">
                <h2 className="text-base font-bold text-primary flex items-center gap-2">
                  <i className="las la-clipboard-list text-xl text-blue-600 dark:text-blue-400" />
                  Account Rules &amp; Limits
                </h2>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  <Card className="p-5 border-default bg-base/40">
                    <h3 className="text-[11px] font-bold text-muted uppercase tracking-wider mb-4 border-b border-subtle pb-2">
                      Drawdown &amp; Limits
                    </h3>
                    <div className="space-y-3 font-mono tabular-nums text-sm">
                      <div className="flex justify-between items-center">
                        <span className="font-sans text-secondary">Daily Loss</span>
                        <span className="font-bold text-rose-600 dark:text-rose-400">
                          {selectedPlan.daily_loss_limit_pct}%{" "}
                          {selectedSize ? `($${((selectedSize * selectedPlan.daily_loss_limit_pct) / 100).toLocaleString()})` : ""}
                        </span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="font-sans text-secondary">Max Drawdown</span>
                        <span className="font-bold text-rose-600 dark:text-rose-400">
                          {selectedPlan.max_drawdown_pct}%{" "}
                          {selectedSize ? `($${((selectedSize * selectedPlan.max_drawdown_pct) / 100).toLocaleString()})` : ""}
                        </span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="font-sans text-secondary">Drawdown Type</span>
                        <span className="font-sans text-xs font-bold text-primary capitalize px-2 py-0.5 rounded bg-surface border border-default">
                          {selectedPlan.drawdown_type?.replace("_", " ")}
                        </span>
                      </div>
                    </div>
                  </Card>

                  {applicableRules.map((rule) => {
                    const isLocked = rule.is_hidden && !isPremium;
                    return (
                      <Card key={rule.id} className="p-5 relative overflow-hidden border-default bg-base/40">
                        <h3 className="text-[11px] font-bold text-muted uppercase tracking-wider mb-3 border-b border-subtle pb-2 flex items-center justify-between gap-2">
                          <span>{rule.title}</span>
                          {rule.is_hidden && <i className="las la-lock text-blue-600 dark:text-blue-400" />}
                        </h3>

                        <div className={isLocked ? "blur-sm select-none opacity-50" : ""}>
                          <p className="text-xs sm:text-sm text-primary leading-relaxed">
                            {isLocked
                              ? "Premium rule description hidden. Upgrade to Pro to view exact firm constraints."
                              : rule.description}
                          </p>
                        </div>

                        {isLocked && (
                          <div className="absolute inset-0 flex flex-col items-center justify-center p-4 bg-surface/80 backdrop-blur-sm">
                            <Badge variant="info" size="sm" className="mb-2 uppercase">
                              Pro / Elite
                            </Badge>
                            <Link
                              href="/pricing"
                              className="text-xs font-bold text-blue-600 dark:text-blue-400 underline hover:opacity-80"
                            >
                              Upgrade to unlock
                            </Link>
                          </div>
                        )}
                      </Card>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="text-center p-8 bg-base rounded-2xl border border-dashed border-default">
                <p className="text-sm text-secondary">Select an account size and phase to view rules.</p>
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
