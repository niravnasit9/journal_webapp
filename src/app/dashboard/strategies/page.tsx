"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/firebase/authContext";
import { useTierAccess } from "@/hooks/useTierAccess";
import { db } from "@/lib/firebase/config";
import { collection, query, where, getDocs, doc, setDoc, deleteDoc } from "firebase/firestore";
import { StrategyDoc, TradeDoc, AccountDoc } from "@/lib/firebase/schema";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import { Button } from "@/components/ui/Button";
import toast from "react-hot-toast";
import { DEMO_STRATEGIES, DEMO_TRADES } from "@/lib/adminDemoData";
import { useDemo } from "@/lib/demoContext";
import { useUiStore } from "@/store/useUiStore";
import StrategyEdgeLeaderboard from "@/components/dashboard/StrategyEdgeLeaderboard";

export default function StrategiesPage() {
  const { user, role } = useAuth();
  const { isDemoMode } = useDemo();
  const { maxStrategies, hasReachedLimit } = useTierAccess();

  const [strategies, setStrategies] = useState<StrategyDoc[]>([]);
  const [trades, setTrades] = useState<TradeDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<"leaderboard" | "playbook">("leaderboard");
  const [searchQuery, setSearchQuery] = useState("");
  const [visibilityFilter, setVisibilityFilter] = useState<"ALL" | "PUBLIC" | "PRIVATE">("ALL");

  const { activeWorkspace } = useUiStore();
  const isDomestic = activeWorkspace === "DOMESTIC";
  const currencySymbol = isDomestic ? "₹" : "$";

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [currentStrategyId, setCurrentStrategyId] = useState("");

  // Share Modal state
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [strategyToShare, setStrategyToShare] = useState<StrategyDoc | null>(null);

  // Form state
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [rules, setRules] = useState<string[]>([""]);
  const [imageUrl, setImageUrl] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);

  useEffect(() => {
    if (user) {
      fetchStrategies();
    }
  }, [user, role, isDemoMode, isDomestic]);

  const fetchStrategies = async () => {
    if (!user) return;
    try {
      setLoading(true);

      if (role === "admin") {
        setStrategies(DEMO_STRATEGIES);
        setTrades(DEMO_TRADES);
        setLoading(false);
        return;
      }

      const [stratSnap, accSnap] = await Promise.all([
        getDocs(query(collection(db, "strategies"), where("owner_uid", "==", user.uid))),
        getDocs(query(collection(db, "accounts"), where("owner_uid", "==", user.uid))),
      ]);

      const docs = stratSnap.docs.map((d) => ({ ...d.data(), id: d.id } as StrategyDoc));
      docs.sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
      setStrategies(docs);

      const accDocs = accSnap.docs.map((d) => ({ id: d.id, ...d.data() } as AccountDoc));
      const workspaceAccounts = accDocs.filter((a) =>
        isDomestic ? a.market_type === "DOMESTIC" : a.market_type !== "DOMESTIC"
      );

      let allTrades: TradeDoc[] = [];
      for (const acc of workspaceAccounts) {
        const tSnap = await getDocs(
          query(collection(db, "trades"), where("account_id", "==", acc.id))
        );
        const tDocs = tSnap.docs.map((d) => ({ id: d.id, ...d.data() } as TradeDoc));
        allTrades = [...allTrades, ...tDocs];
      }
      setTrades(allTrades);
    } catch (error) {
      console.error("Failed to fetch strategies", error);
      toast.error("Failed to load strategies.");
    } finally {
      setLoading(false);
    }
  };

  const filteredStrategies = useMemo(() => {
    return strategies.filter((s) => {
      if (visibilityFilter === "PUBLIC" && !s.is_public) return false;
      if (visibilityFilter === "PRIVATE" && s.is_public) return false;
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const matchName = s.name.toLowerCase().includes(q);
        const matchDesc = (s.description || "").toLowerCase().includes(q);
        if (!matchName && !matchDesc) return false;
      }
      return true;
    });
  }, [strategies, visibilityFilter, searchQuery]);

  const limitReached = hasReachedLimit(strategies.length, "maxStrategies");

  const openCreateModal = () => {
    setIsEditing(false);
    setName("");
    setDescription("");
    setRules([""]);
    setImageUrl("");
    setIsModalOpen(true);
  };

  const openEditModal = (strategy: StrategyDoc) => {
    setIsEditing(true);
    setCurrentStrategyId(strategy.id);
    setName(strategy.name);
    setDescription(strategy.description);
    setRules(strategy.rules.length > 0 ? [...strategy.rules] : [""]);
    setImageUrl(strategy.image_url || "");
    setIsModalOpen(true);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 30 * 1024 * 1024) {
      toast.error("Image must be less than 30MB");
      return;
    }

    try {
      setUploadingImage(true);
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onloadend = async () => {
        try {
          const base64data = reader.result;
          const idToken = user ? await user.getIdToken() : "";
          const response = await fetch("/api/upload", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
            },
            body: JSON.stringify({ image: base64data }),
          });
          const data = await response.json();

          if (response.ok && data.url) {
            setImageUrl(data.url);
            toast.success("Image uploaded!");
          } else {
            throw new Error(data.error || "Upload failed");
          }
        } catch (error) {
          console.error(error);
          toast.error("Failed to upload image");
        } finally {
          setUploadingImage(false);
        }
      };
    } catch (error) {
      console.error(error);
      toast.error("Failed to upload image");
      setUploadingImage(false);
    }
  };

  const handleAddRule = () => {
    setRules([...rules, ""]);
  };

  const handleRuleChange = (index: number, value: string) => {
    const newRules = [...rules];
    newRules[index] = value;
    setRules(newRules);
  };

  const handleRemoveRule = (index: number) => {
    const newRules = rules.filter((_, i) => i !== index);
    if (newRules.length === 0) newRules.push("");
    setRules(newRules);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!name.trim()) return toast.error("Strategy name is required.");

    try {
      setIsSaving(true);
      const cleanedRules = rules.filter((r) => r.trim() !== "");

      const docRef = isEditing
        ? doc(db, "strategies", currentStrategyId)
        : doc(collection(db, "strategies"));

      const strategyData = {
        id: docRef.id,
        owner_uid: user.uid,
        owner_email: user.email || "",
        owner_name: user.displayName || user.email || "",
        owner_photo_url: user.photoURL || "",
        name: name.trim(),
        description: description.trim(),
        rules: cleanedRules,
        image_url: imageUrl,
        updated_at: new Date().toISOString(),
        ...(isEditing ? {} : { created_at: new Date().toISOString() }),
      };

      await setDoc(docRef, strategyData, { merge: true });
      toast.success(`Strategy ${isEditing ? "updated" : "created"} successfully!`);
      setIsModalOpen(false);
      fetchStrategies();
    } catch (error) {
      console.error("Error saving strategy", error);
      toast.error("Failed to save strategy.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (id: string, stratName: string) => {
    if (!confirm(`Are you sure you want to delete "${stratName}"?`)) return;
    try {
      await deleteDoc(doc(db, "strategies", id));
      toast.success("Strategy deleted.");
      fetchStrategies();
    } catch (error) {
      console.error("Error deleting strategy", error);
      toast.error("Failed to delete strategy.");
    }
  };

  const openShareModal = (strategy: StrategyDoc) => {
    setStrategyToShare(strategy);
    setIsShareModalOpen(true);
  };

  const togglePublicStatus = async () => {
    if (!strategyToShare) return;
    try {
      const newStatus = !strategyToShare.is_public;
      await setDoc(
        doc(db, "strategies", strategyToShare.id),
        { is_public: newStatus },
        { merge: true }
      );

      setStrategyToShare({ ...strategyToShare, is_public: newStatus });
      setStrategies(
        strategies.map((s) =>
          s.id === strategyToShare.id ? { ...s, is_public: newStatus } : s
        )
      );

      toast.success(newStatus ? "Strategy is now public!" : "Strategy is now private.");
    } catch (error) {
      console.error("Error toggling public status", error);
      toast.error("Failed to update sharing settings.");
    }
  };

  const copyPublicLink = () => {
    if (!strategyToShare) return;
    const url = `${window.location.origin}/strategy/${strategyToShare.id}`;
    navigator.clipboard.writeText(url);
    toast.success("Link copied to clipboard!");
  };

  return (
    <div className="w-full space-y-4 sm:space-y-6 max-w-7xl mx-auto font-sans pb-16 animate-in fade-in overflow-x-hidden">
      {/* Cockpit Hero Card */}
      <div className="rounded-2xl bg-surface border border-default overflow-hidden shadow-sm">
        <div className="h-1 w-full bg-blue-600" />
        <div className="p-4 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3 sm:gap-4 min-w-0">
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center shrink-0 text-blue-600 dark:text-blue-400">
              <i className="las la-chess-knight text-xl sm:text-2xl" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg sm:text-2xl font-extrabold tracking-tight text-primary">
                  Strategies &amp; Playbooks
                </h1>
                <span className="text-[11px] font-mono font-semibold px-2.5 py-0.5 rounded-full bg-elevated border border-subtle text-secondary shrink-0">
                  {strategies.length}
                  {maxStrategies === Infinity ? " / ∞" : ` / ${maxStrategies}`} used
                </span>
              </div>
              <p className="text-xs sm:text-sm text-secondary mt-1 max-w-2xl">
                Document your setups, define strict entry checklists, and share playbooks publicly or keep them private.
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 w-full lg:w-auto shrink-0">
            <div className="grid grid-cols-2 sm:inline-flex bg-base p-1 rounded-xl border border-default w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setViewMode("leaderboard")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer text-center ${
                  viewMode === "leaderboard"
                    ? "bg-blue-600 text-white shadow-sm"
                    : "text-secondary hover:text-primary"
                }`}
              >
                Edge Leaderboard
              </button>
              <button
                type="button"
                onClick={() => setViewMode("playbook")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer text-center ${
                  viewMode === "playbook"
                    ? "bg-blue-600 text-white shadow-sm"
                    : "text-secondary hover:text-primary"
                }`}
              >
                Playbook
              </button>
            </div>

            {limitReached ? (
              <Link href="/pricing" className="w-full sm:w-auto">
                <Button variant="primary" size="sm" className="font-semibold w-full sm:w-auto justify-center">
                  <i className="las la-lock mr-1.5" />
                  Upgrade for More ({maxStrategies}/{maxStrategies})
                </Button>
              </Link>
            ) : (
              <Button
                onClick={openCreateModal}
                variant="primary"
                size="sm"
                className="font-semibold w-full sm:w-auto justify-center"
                leftIcon={<i className="las la-plus text-base" />}
              >
                Create Strategy
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Filter & Search Bar (Playbook Mode) */}
      {viewMode === "playbook" && strategies.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-surface border border-default rounded-2xl p-4">
          <div className="relative flex-1 sm:max-w-xs">
            <i className="las la-search absolute left-3 top-1/2 -translate-y-1/2 text-muted text-sm" />
            <input
              type="text"
              placeholder="Search playbooks..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-base border border-default rounded-xl pl-8 pr-3 py-2 text-xs text-primary placeholder:text-muted focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="flex rounded-xl border border-default overflow-hidden text-xs font-semibold bg-base self-start sm:self-auto">
            {(["ALL", "PUBLIC", "PRIVATE"] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setVisibilityFilter(v)}
                className={`px-3.5 py-1.5 transition-colors cursor-pointer ${
                  visibilityFilter === v
                    ? "bg-blue-600 text-white"
                    : "text-secondary hover:text-primary"
                }`}
              >
                {v === "ALL" ? "All" : v === "PUBLIC" ? "Public" : "Private"}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Main Content */}
      {loading ? (
        <div className="flex flex-col justify-center items-center py-24">
          <LoadingSpinner className="w-10 h-10 border-[3px]" />
          <p className="mt-3 text-secondary text-xs font-semibold uppercase tracking-wider">
            Loading playbooks...
          </p>
        </div>
      ) : strategies.length === 0 ? (
        <div className="rounded-2xl bg-surface border border-dashed border-default p-12 sm:p-16 text-center">
          <div className="w-16 h-16 bg-blue-500/10 border border-blue-500/20 rounded-2xl flex items-center justify-center mx-auto mb-5 text-blue-600 dark:text-blue-400">
            <i className="las la-chess-knight text-3xl" />
          </div>
          <h2 className="text-xl font-bold text-primary mb-2">No Strategies Yet</h2>
          <p className="text-secondary text-sm max-w-md mx-auto mb-6">
            Define your first trading playbook with strict entry rules and checklist criteria.
          </p>
          <Button onClick={openCreateModal} variant="primary">
            Draft Your First Strategy
          </Button>
        </div>
      ) : viewMode === "leaderboard" ? (
        <StrategyEdgeLeaderboard
          strategies={strategies}
          trades={trades}
          isDomestic={isDomestic}
          currencySymbol={currencySymbol}
          onEditStrategy={openEditModal}
          onTradeTagged={(tradeId, strategyId, usedIndicator) =>
            setTrades((prev) =>
              prev.map((t) =>
                t.id === tradeId
                  ? { ...t, strategy_id: strategyId, used_indicator: Boolean(usedIndicator) }
                  : t
              )
            )
          }
        />
      ) : filteredStrategies.length === 0 ? (
        <div className="rounded-2xl bg-surface border border-dashed border-default p-12 text-center">
          <p className="text-sm font-bold text-primary mb-1">No matching playbooks</p>
          <p className="text-xs text-secondary">Try clearing your search or filter.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredStrategies.map((strategy) => (
            <div
              key={strategy.id}
              className="rounded-2xl bg-surface border border-default overflow-hidden shadow-sm hover:border-blue-500/40 transition-colors flex flex-col h-full"
            >
              {/* Cover or Clean Header Strip */}
              {strategy.image_url ? (
                <div className="w-full h-40 relative overflow-hidden shrink-0 border-b border-subtle">
                  <img
                    src={strategy.image_url}
                    alt={strategy.name}
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute top-3 left-3">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider border backdrop-blur-sm ${
                        strategy.is_public
                          ? "bg-emerald-500/90 text-white border-emerald-400/50"
                          : "bg-surface/90 text-primary border-default"
                      }`}
                    >
                      <i className={`las ${strategy.is_public ? "la-globe" : "la-lock"}`} />
                      {strategy.is_public ? "Public" : "Private"}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="px-5 pt-4 pb-2 flex items-center justify-between">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                      strategy.is_public
                        ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                        : "bg-elevated text-secondary border-subtle"
                    }`}
                  >
                    <i className={`las ${strategy.is_public ? "la-globe" : "la-lock"}`} />
                    {strategy.is_public ? "Public" : "Private"}
                  </span>
                </div>
              )}

              {/* Body */}
              <div className="p-5 flex-1 flex flex-col">
                <div className="flex items-start justify-between gap-2 mb-2">
                  <h3 className="text-lg font-bold text-primary tracking-tight line-clamp-2">
                    {strategy.name}
                  </h3>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openShareModal(strategy)}
                      className="w-8 h-8 rounded-lg text-secondary hover:text-blue-600 dark:hover:text-blue-400 hover:bg-elevated flex items-center justify-center transition-colors cursor-pointer"
                      title="Share Strategy"
                    >
                      <i className="las la-share-alt text-base" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(strategy)}
                      className="w-8 h-8 rounded-lg text-secondary hover:text-primary hover:bg-elevated flex items-center justify-center transition-colors cursor-pointer"
                      title="Edit Strategy"
                    >
                      <i className="las la-pen text-base" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(strategy.id, strategy.name)}
                      className="w-8 h-8 rounded-lg text-secondary hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center transition-colors cursor-pointer"
                      title="Delete Strategy"
                    >
                      <i className="las la-trash-alt text-base" />
                    </button>
                  </div>
                </div>

                <p className="text-xs sm:text-sm text-secondary line-clamp-2 leading-relaxed mb-5">
                  {strategy.description || "No philosophy documented."}
                </p>

                {/* Core Rules */}
                <div className="mt-auto space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-muted">
                      Core Rules
                    </span>
                    <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded bg-elevated border border-subtle text-primary">
                      {strategy.rules.length} {strategy.rules.length === 1 ? "Rule" : "Rules"}
                    </span>
                  </div>

                  {strategy.rules.length > 0 ? (
                    <div className="space-y-1.5">
                      {strategy.rules.slice(0, 3).map((rule, idx) => (
                        <div
                          key={idx}
                          className="flex items-start gap-2.5 text-xs text-primary bg-base px-3 py-2 rounded-xl border border-subtle"
                        >
                          <span className="text-blue-600 dark:text-blue-400 font-mono font-bold shrink-0">
                            {idx + 1}.
                          </span>
                          <span className="line-clamp-1">{rule}</span>
                        </div>
                      ))}
                      {strategy.rules.length > 3 && (
                        <p className="text-[11px] font-semibold text-muted text-center pt-1">
                          +{strategy.rules.length - 3} more rules
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="p-3 rounded-xl border border-dashed border-default text-xs text-muted text-center">
                      No rules defined yet.
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Share Modal */}
      {isShareModalOpen && strategyToShare && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in">
          <div className="bg-surface rounded-2xl w-full max-w-md shadow-2xl border border-default overflow-hidden">
            <div className="px-6 py-4 border-b border-subtle flex justify-between items-center bg-elevated/50">
              <h2 className="text-base font-bold text-primary flex items-center gap-2">
                <i className="las la-share-alt text-lg text-blue-600 dark:text-blue-400" />
                Share Strategy
              </h2>
              <button
                type="button"
                onClick={() => setIsShareModalOpen(false)}
                className="w-8 h-8 rounded-lg text-secondary hover:text-primary hover:bg-elevated flex items-center justify-center transition-colors cursor-pointer"
              >
                <i className="las la-times text-lg" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              <p className="text-xs sm:text-sm text-secondary leading-relaxed">
                Generate a public link for{" "}
                <strong className="text-primary">{strategyToShare.name}</strong> so others can view your playbook philosophy and rules.
              </p>

              <div className="bg-base border border-default rounded-xl p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                      strategyToShare.is_public
                        ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                        : "bg-elevated text-secondary"
                    }`}
                  >
                    <i
                      className={`las text-xl ${
                        strategyToShare.is_public ? "la-globe" : "la-lock"
                      }`}
                    />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-primary">Public Access</h4>
                    <p className="text-xs text-muted">Let others view this playbook.</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={togglePublicStatus}
                  className={`w-12 h-7 rounded-full transition-colors relative flex items-center shrink-0 cursor-pointer ${
                    strategyToShare.is_public ? "bg-emerald-500" : "bg-elevated border border-default"
                  }`}
                >
                  <span
                    className={`w-5 h-5 bg-white rounded-full absolute transition-all shadow-sm ${
                      strategyToShare.is_public ? "left-6" : "left-1"
                    }`}
                  />
                </button>
              </div>

              {strategyToShare.is_public ? (
                <div className="bg-base rounded-xl p-4 border border-default space-y-3">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-muted">
                    Shareable Link
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="flex-1 bg-surface border border-default rounded-lg px-3 py-2 text-xs text-primary font-mono truncate">
                      {window.location.origin}/strategy/{strategyToShare.id}
                    </div>
                    <Button
                      type="button"
                      onClick={copyPublicLink}
                      variant="primary"
                      size="sm"
                      title="Copy Link"
                    >
                      <i className="las la-copy text-base" />
                    </Button>
                  </div>
                  <div className="text-center">
                    <a
                      href={`/strategy/${strategyToShare.id}`}
                      target="_blank"
                      className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Preview public page →
                    </a>
                  </div>
                </div>
              ) : (
                <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-4 text-xs text-amber-700 dark:text-amber-400 text-center">
                  This strategy is private. Enable Public Access above to generate a link.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Create/Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in">
          <div className="bg-surface rounded-2xl w-full max-w-2xl shadow-2xl border border-default flex flex-col max-h-[90vh] overflow-hidden">
            <div className="px-6 py-4 border-b border-subtle flex justify-between items-center bg-elevated/50 shrink-0">
              <h2 className="text-lg font-bold text-primary tracking-tight">
                {isEditing ? "Edit Playbook" : "Create New Playbook"}
              </h2>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="w-8 h-8 rounded-lg text-secondary hover:text-primary hover:bg-elevated flex items-center justify-center transition-colors cursor-pointer"
              >
                <i className="las la-times text-lg" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto flex-1">
              <form id="strategy-form" onSubmit={handleSave} className="space-y-6">
                <div className="space-y-4 bg-base p-5 rounded-xl border border-default">
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-secondary mb-2">
                      Cover Image (Optional)
                    </label>
                    <div className="flex items-center gap-4">
                      {imageUrl ? (
                        <div className="relative w-28 h-16 rounded-xl overflow-hidden border border-default group shrink-0">
                          <img
                            src={imageUrl}
                            alt="Cover"
                            className="w-full h-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={() => setImageUrl("")}
                            className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white"
                          >
                            <i className="las la-trash-alt text-lg" />
                          </button>
                        </div>
                      ) : (
                        <div className="w-28 h-16 rounded-xl bg-surface border border-dashed border-default flex items-center justify-center shrink-0 text-muted">
                          <i className="las la-image text-2xl" />
                        </div>
                      )}

                      <div>
                        <label className="cursor-pointer inline-flex items-center gap-2 px-3.5 py-2 bg-surface border border-default text-primary rounded-lg hover:bg-elevated transition-colors font-semibold text-xs">
                          {uploadingImage ? (
                            <LoadingSpinner className="w-3.5 h-3.5 border-[2px]" />
                          ) : (
                            <i className="las la-upload text-base" />
                          )}
                          {uploadingImage ? "Uploading..." : "Upload Image"}
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={handleImageUpload}
                            disabled={uploadingImage}
                          />
                        </label>
                        <p className="text-[11px] text-muted mt-1.5">
                          Recommended: 800x400px (max 30MB)
                        </p>
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-secondary mb-1.5">
                      Playbook Name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. London Breakout"
                      className="w-full bg-surface border border-default rounded-xl px-4 py-2.5 text-sm text-primary placeholder:text-muted focus:outline-none focus:border-blue-500 font-semibold"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-secondary mb-1.5">
                      Core Philosophy
                    </label>
                    <textarea
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Describe the edge and market conditions for this setup..."
                      rows={3}
                      className="w-full bg-surface border border-default rounded-xl px-4 py-2.5 text-sm text-primary placeholder:text-muted focus:outline-none focus:border-blue-500 resize-none"
                    />
                  </div>
                </div>

                <div className="p-5 rounded-xl border border-default bg-base space-y-4">
                  <div className="flex items-center justify-between border-b border-subtle pb-3">
                    <div>
                      <h3 className="text-sm font-bold text-primary">Entry Rules Checklist</h3>
                      <p className="text-xs text-secondary">
                        Conditions required before taking a trade.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleAddRule}
                      leftIcon={<i className="las la-plus" />}
                    >
                      Add Rule
                    </Button>
                  </div>

                  <div className="space-y-2.5">
                    {rules.map((rule, idx) => (
                      <div key={idx} className="flex items-center gap-2.5">
                        <div className="w-9 h-9 shrink-0 bg-surface rounded-lg border border-default flex items-center justify-center text-secondary font-mono font-bold text-xs">
                          {idx + 1}
                        </div>
                        <input
                          type="text"
                          value={rule}
                          onChange={(e) => handleRuleChange(idx, e.target.value)}
                          placeholder="What must happen for this trade to be valid?"
                          className="flex-1 bg-surface border border-default rounded-lg px-3.5 py-2 text-sm text-primary placeholder:text-muted focus:outline-none focus:border-blue-500"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveRule(idx)}
                          className="w-9 h-9 shrink-0 rounded-lg bg-surface border border-default text-secondary hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 transition-colors flex items-center justify-center cursor-pointer"
                          title="Remove rule"
                        >
                          <i className="las la-trash-alt text-base" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </form>
            </div>

            <div className="px-6 py-4 bg-elevated/40 border-t border-subtle flex justify-end gap-3 shrink-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsModalOpen(false)}
                disabled={isSaving}
              >
                Cancel
              </Button>
              <Button
                form="strategy-form"
                type="submit"
                variant="primary"
                disabled={isSaving}
              >
                {isSaving ? (
                  <LoadingSpinner className="w-4 h-4 text-white" />
                ) : isEditing ? (
                  "Save Changes"
                ) : (
                  "Publish Strategy"
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
