"use client";

import { useState, useEffect, useMemo } from "react";
import { useAuth } from "@/lib/firebase/authContext";
import { db } from "@/lib/firebase/config";
import { collection, query, where, getDocs, doc, deleteDoc, addDoc, serverTimestamp } from "firebase/firestore";
import { GoalDoc, AccountDoc } from "@/lib/firebase/schema";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import ConfirmModal from "@/components/ui/ConfirmModal";
import toast from "react-hot-toast";
import { DEMO_GOALS } from "@/lib/adminDemoData";
import { useDemo } from "@/lib/demoContext";
import { useUiStore } from "@/store/useUiStore";
import { useAccountData } from "@/hooks/useAccountData";
import { useTradeData } from "@/hooks/useTradeData";
import GoalModal from "@/components/dashboard/GoalModal";
import GoalDetailsModal from "@/components/dashboard/GoalDetailsModal";

const GOAL_TEMPLATES = [
  { title: "Net Profit Milestone", type: "profit_target" as const, globalTarget: 1000, domesticTarget: 25000 },
  { title: "Consistent 55%+ Win Rate", type: "win_rate" as const, globalTarget: 55, domesticTarget: 55 },
  { title: "30 Executed Setups", type: "trades_count" as const, globalTarget: 30, domesticTarget: 30 },
];

export default function GoalsPage() {
  const { user, role } = useAuth();
  const { isDemoMode } = useDemo();
  const { activeWorkspace } = useUiStore();
  const isDomestic = activeWorkspace === "DOMESTIC";

  const [goals, setGoals] = useState<GoalDoc[]>([]);
  const [goalsLoading, setGoalsLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingGoal, setEditingGoal] = useState<GoalDoc | null>(null);
  const [detailsGoal, setDetailsGoal] = useState<GoalDoc | null>(null);
  const [deleteGoalId, setDeleteGoalId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "completed">("all");
  const [creatingTemplate, setCreatingTemplate] = useState<string | null>(null);

  const formatMoney = (val: number) =>
    new Intl.NumberFormat(isDomestic ? "en-IN" : "en-US", {
      style: "currency",
      currency: isDomestic ? "INR" : "USD",
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(val);

  const { accounts, loading: accLoading } = useAccountData(user?.uid, isDemoMode, role);

  const activeAccounts = useMemo(() => {
    return accounts.filter(
      (a: AccountDoc) =>
        (isDomestic && a.market_type === "DOMESTIC") ||
        (!isDomestic && a.market_type !== "DOMESTIC")
    );
  }, [accounts, isDomestic]);

  const accountIds = useMemo(() => activeAccounts.map((a: AccountDoc) => a.id), [activeAccounts]);
  const { trades, loading: tradeLoading } = useTradeData(accountIds);

  const loading = accLoading || tradeLoading || goalsLoading;

  useEffect(() => {
    if (user) fetchGoals();
  }, [user, role, isDemoMode]);

  const fetchGoals = async () => {
    if (!user) return;
    try {
      setGoalsLoading(true);
      if (role === "admin") {
        setGoals(DEMO_GOALS);
        setGoalsLoading(false);
        return;
      }

      const gq = query(collection(db, "goals"), where("owner_uid", "==", user.uid));
      const gsnap = await getDocs(gq);
      const fetchedGoals = gsnap.docs.map((d) => ({ id: d.id, ...d.data() } as GoalDoc));
      fetchedGoals.sort((a, b) => (b.created_at?.toMillis?.() || 0) - (a.created_at?.toMillis?.() || 0));
      setGoals(fetchedGoals);
    } catch (error) {
      console.error("Error fetching goals:", error);
    } finally {
      setGoalsLoading(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteGoalId) return;
    try {
      await deleteDoc(doc(db, "goals", deleteGoalId));
      toast.success("Goal deleted");
      setDeleteGoalId(null);
      fetchGoals();
    } catch (err: any) {
      toast.error(err.message || "Failed to delete goal");
    }
  };

  const handleQuickTemplate = async (tpl: (typeof GOAL_TEMPLATES)[number]) => {
    if (!user || role === "admin") return;
    try {
      setCreatingTemplate(tpl.title);
      await addDoc(collection(db, "goals"), {
        owner_uid: user.uid,
        title: tpl.title,
        type: tpl.type,
        target_value: isDomestic ? tpl.domesticTarget : tpl.globalTarget,
        current_value: 0,
        status: "in_progress",
        created_at: serverTimestamp(),
      });
      toast.success(`Created "${tpl.title}" goal!`);
      fetchGoals();
    } catch (err: any) {
      toast.error(err?.message || "Failed to create goal");
    } finally {
      setCreatingTemplate(null);
    }
  };

  const getTradeNet = (t: any) =>
    isDomestic
      ? t.net_pnl ?? (t.domestic_segment === "IPO" ? t.profit_loss : 0) ?? 0
      : (t.profit_loss || 0) - (t.commission || 0);

  const computeGoalProgress = (goal: GoalDoc) => {
    if (role === "admin") return goal.current_value;

    if (goal.type === "profit_target") {
      return trades.reduce((sum, t) => sum + getTradeNet(t), 0);
    }
    if (goal.type === "win_rate") {
      const wins = trades.filter((t) => getTradeNet(t) > 0).length;
      return trades.length > 0 ? (wins / trades.length) * 100 : 0;
    }
    if (goal.type === "trades_count") {
      return trades.length;
    }
    return goal.current_value || 0;
  };

  const processMetrics = useMemo(() => {
    const total = trades.length;
    const tagged = trades.filter((t) => Boolean(t.strategy_id)).length;
    const c2cCount = trades.filter((t) => Boolean(t.breakeven_c2c?.moved)).length;
    const wins = trades.filter((t) => getTradeNet(t) > 0).length;
    return {
      taggingPct: total > 0 ? (tagged / total) * 100 : 0,
      c2cPct: total > 0 ? (c2cCount / total) * 100 : 0,
      winRatePct: total > 0 ? (wins / total) * 100 : 0,
      total,
    };
  }, [trades, isDomestic]);

  const enrichedGoals = useMemo(() => {
    return goals.map((g) => {
      const currentValue = computeGoalProgress(g);
      const rawPct = g.target_value > 0 ? (currentValue / g.target_value) * 100 : 0;
      const cappedProgress = Math.max(0, Math.min(100, rawPct));
      const isCompleted = currentValue >= g.target_value;
      return { goal: g, currentValue, cappedProgress, isCompleted };
    });
  }, [goals, trades, isDomestic, role]);

  const filteredGoals = useMemo(() => {
    if (statusFilter === "completed") return enrichedGoals.filter((x) => x.isCompleted);
    if (statusFilter === "active") return enrichedGoals.filter((x) => !x.isCompleted);
    return enrichedGoals;
  }, [enrichedGoals, statusFilter]);

  const summary = useMemo(() => {
    const completed = enrichedGoals.filter((x) => x.isCompleted).length;
    const avgPct =
      enrichedGoals.length > 0
        ? enrichedGoals.reduce((s, x) => s + x.cappedProgress, 0) / enrichedGoals.length
        : 0;
    return { total: enrichedGoals.length, completed, active: enrichedGoals.length - completed, avgPct };
  }, [enrichedGoals]);

  if (loading) {
    return (
      <div className="space-y-5 max-w-6xl mx-auto animate-pulse">
        <div className="h-20 rounded-2xl bg-surface border border-default" />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-24 rounded-2xl bg-surface border border-default" />
          ))}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-44 rounded-2xl bg-surface border border-default" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 max-w-6xl mx-auto font-sans animate-in fade-in pb-14">
      {/* Header Banner */}
      <div className="rounded-2xl bg-surface border border-default p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center shrink-0 text-blue-600 dark:text-blue-400">
            <i className="las la-bullseye text-2xl" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-primary tracking-tight">
              {isDomestic ? "Domestic" : "Global"} Trading Goals
            </h1>
            <p className="text-secondary text-xs sm:text-sm mt-0.5">
              Track profit milestones, win-rate targets, and execution discipline.
            </p>
          </div>
        </div>

        <Button
          variant="primary"
          size="sm"
          leftIcon={<i className="las la-plus text-base" />}
          onClick={() => {
            setEditingGoal(null);
            setShowModal(true);
          }}
        >
          Create Goal
        </Button>
      </div>

      {/* Summary & Live Process Discipline Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl bg-surface border border-default p-4">
          <span className="text-[10px] font-bold uppercase tracking-wider text-muted block">Active Goals</span>
          <span className="text-xl font-mono tabular-nums font-extrabold text-primary mt-1 block">
            {summary.active} <span className="text-xs font-normal text-muted">/ {summary.total}</span>
          </span>
        </div>
        <div className="rounded-2xl bg-surface border border-default p-4">
          <span className="text-[10px] font-bold uppercase tracking-wider text-muted block">Completed</span>
          <span className="text-xl font-mono tabular-nums font-extrabold text-emerald-600 dark:text-emerald-400 mt-1 block">
            {summary.completed}
          </span>
        </div>
        <div className="rounded-2xl bg-surface border border-default p-4">
          <span className="text-[10px] font-bold uppercase tracking-wider text-muted block">Strategy Tagging</span>
          <span className="text-xl font-mono tabular-nums font-extrabold text-blue-600 dark:text-blue-400 mt-1 block">
            {processMetrics.taggingPct.toFixed(0)}%
          </span>
        </div>
        <div className="rounded-2xl bg-surface border border-default p-4">
          <span className="text-[10px] font-bold uppercase tracking-wider text-muted block">Avg Goal Progress</span>
          <span className="text-xl font-mono tabular-nums font-extrabold text-primary mt-1 block">
            {summary.avgPct.toFixed(1)}%
          </span>
        </div>
      </div>

      {/* Filter Pills */}
      {goals.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center bg-surface border border-default rounded-xl p-1 text-xs font-semibold">
            {(["all", "active", "completed"] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-lg capitalize transition-colors cursor-pointer ${
                  statusFilter === st ? "bg-blue-600 text-white" : "text-secondary hover:text-primary"
                }`}
              >
                {st === "active" ? "In Progress" : st}
              </button>
            ))}
          </div>
          <span className="text-xs font-mono tabular-nums text-muted">
            Based on {processMetrics.total} {isDomestic ? "Domestic" : "Global"} trades
          </span>
        </div>
      )}

      {/* Goals Grid or Empty State with 1-Click Templates */}
      {filteredGoals.length === 0 ? (
        <Card className="p-8 sm:p-12 flex flex-col items-center justify-center text-center space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-elevated flex items-center justify-center border border-default text-muted">
            <i className="las la-flag text-3xl" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-bold text-primary">
              {goals.length > 0 ? `No ${statusFilter} goals` : "Set Your First Trading Goal"}
            </h3>
            <p className="text-secondary text-xs sm:text-sm mt-1 max-w-md">
              {goals.length > 0
                ? "Switch filter tabs or create a new target."
                : "Start with a quick milestone template below or define a custom target."}
            </p>
          </div>

          {goals.length === 0 && role !== "admin" && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 w-full max-w-2xl pt-2">
              {GOAL_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.title}
                  type="button"
                  disabled={creatingTemplate === tpl.title}
                  onClick={() => handleQuickTemplate(tpl)}
                  className="rounded-xl bg-base border border-default hover:border-blue-500/40 p-3.5 text-left transition-colors cursor-pointer"
                >
                  <p className="text-xs font-bold text-primary">{tpl.title}</p>
                  <p className="text-[11px] font-mono tabular-nums text-blue-600 dark:text-blue-400 mt-1">
                    Target:{" "}
                    {tpl.type === "profit_target"
                      ? formatMoney(isDomestic ? tpl.domesticTarget : tpl.globalTarget)
                      : tpl.type === "win_rate"
                      ? `${tpl.globalTarget}%`
                      : `${tpl.globalTarget} trades`}
                  </p>
                </button>
              ))}
            </div>
          )}

          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              setEditingGoal(null);
              setShowModal(true);
            }}
          >
            Create Custom Goal
          </Button>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          {filteredGoals.map(({ goal, currentValue, cappedProgress, isCompleted }) => (
            <Card
              key={goal.id}
              onClick={() => setDetailsGoal(goal)}
              className="overflow-hidden border-default shadow-sm group hover:border-blue-500/40 transition-colors cursor-pointer"
            >
              <CardHeader className="border-b border-subtle bg-elevated/50 py-3.5 px-5 flex flex-row justify-between items-start gap-2">
                <div className="min-w-0">
                  <CardTitle className="text-base font-bold text-primary truncate mb-1">
                    {goal.title}
                  </CardTitle>
                  <Badge
                    variant={isCompleted ? "success" : goal.status === "failed" ? "danger" : "info"}
                    size="sm"
                  >
                    {isCompleted ? "Completed" : "In Progress"}
                  </Badge>
                </div>
                <div className="flex gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingGoal(goal);
                      setShowModal(true);
                    }}
                    className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-blue-500/10 text-secondary hover:text-blue-600 dark:hover:text-blue-400 sm:opacity-0 sm:group-hover:opacity-100 transition-all cursor-pointer"
                    title="Edit goal"
                  >
                    <i className="las la-pen text-sm" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeleteGoalId(goal.id);
                    }}
                    className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-rose-500/10 text-secondary hover:text-rose-600 dark:hover:text-rose-400 sm:opacity-0 sm:group-hover:opacity-100 transition-all cursor-pointer"
                    title="Delete goal"
                  >
                    <i className="las la-trash-alt text-sm" />
                  </button>
                </div>
              </CardHeader>
              <CardContent className="p-5 space-y-3">
                <div className="flex justify-between items-end gap-2">
                  <div className="min-w-0">
                    <span className="text-[10px] text-muted font-bold uppercase tracking-wider block">
                      Progress
                    </span>
                    <div className="text-lg font-mono tabular-nums font-extrabold text-primary mt-0.5 truncate">
                      {goal.type === "profit_target"
                        ? formatMoney(currentValue)
                        : goal.type === "win_rate"
                        ? `${currentValue.toFixed(1)}%`
                        : Math.round(currentValue).toLocaleString()}
                      <span className="text-xs text-secondary font-medium ml-1">
                        / {goal.type === "profit_target" ? formatMoney(goal.target_value) : goal.target_value.toLocaleString()}
                        {goal.type === "win_rate" ? "%" : ""}
                      </span>
                    </div>
                  </div>
                  <span
                    className={`text-sm font-mono tabular-nums font-extrabold shrink-0 ${
                      isCompleted ? "text-emerald-600 dark:text-emerald-400" : "text-blue-600 dark:text-blue-400"
                    }`}
                  >
                    {cappedProgress.toFixed(1)}%
                  </span>
                </div>

                <div className="w-full h-2.5 bg-elevated rounded-full overflow-hidden border border-subtle">
                  <div
                    className={`h-full rounded-full transition-all ${
                      isCompleted ? "bg-emerald-500" : "bg-blue-600"
                    }`}
                    style={{ width: `${cappedProgress}%` }}
                  />
                </div>

                {goal.deadline && (
                  <div className="pt-2 border-t border-subtle flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-muted">
                    <i className="las la-clock text-sm" />
                    <span>
                      Due:{" "}
                      {goal.deadline?.toMillis
                        ? new Date(goal.deadline.toMillis()).toLocaleDateString()
                        : new Date(goal.deadline).toLocaleDateString()}
                    </span>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {showModal && (
        <GoalModal
          editingGoal={editingGoal}
          onClose={() => {
            setShowModal(false);
            setEditingGoal(null);
          }}
          onSuccess={() => {
            setShowModal(false);
            setEditingGoal(null);
            fetchGoals();
          }}
        />
      )}

      {detailsGoal && (
        <GoalDetailsModal
          goal={detailsGoal}
          currentValue={computeGoalProgress(detailsGoal)}
          formatMoney={formatMoney}
          onClose={() => setDetailsGoal(null)}
          tradesCount={trades.length}
          winRate={processMetrics.winRatePct}
        />
      )}

      <ConfirmModal
        isOpen={Boolean(deleteGoalId)}
        title="Delete Goal"
        message="Are you sure you want to delete this trading goal?"
        confirmText="Delete"
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteGoalId(null)}
        isDanger={true}
      />
    </div>
  );
}
