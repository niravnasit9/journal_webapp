"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/firebase/authContext";
import { db } from "@/lib/firebase/config";
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  setDoc,
  where,
} from "firebase/firestore";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import toast from "react-hot-toast";

interface PanProfile {
  id: string;
  name: string;
  pan: string;
  relation?: string;
}

interface UnifiedIpo {
  key: string;
  id: string;
  name: string;
  registrar: "LINK_INTIME" | "KFINTECH" | "BIGSHARE";
  sortDateMs: number;
  dateLabel?: string;
  statusLabel?: string;
  numericId: number;
}

interface AllotmentResult {
  name?: string;
  pan: string;
  holderName?: string;
  status:
    | "ALLOTTED"
    | "NOT_ALLOTTED"
    | "APPLIED_PENDING"
    | "NOT_APPLIED"
    | "NOT_FOUND"
    | "REJECTED"
    | "INVALID_PAN"
    | "ERROR";
  sharesApplied?: number;
  sharesAllotted?: number;
  refundAmount?: number;
  offerPrice?: number;
  applicationNumber?: string;
  message?: string;
}

function normalizeName(v?: string) {
  return (v || "")
    .toLowerCase()
    .replace(/\b(limited|ltd|ipo|fpo|sme|the|and|india)\b/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function UnifiedAllotmentScreen() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const initialIpoName = searchParams.get("ipo") || "";
  const initialPan = (searchParams.get("pan") || "").trim().toUpperCase();

  const [profiles, setProfiles] = useState<PanProfile[]>([]);
  const [loadingProfiles, setLoadingProfiles] = useState(true);
  const [userApps, setUserApps] = useState<any[]>([]);

  const [ipos, setIpos] = useState<UnifiedIpo[]>([]);
  const [loadingIpos, setLoadingIpos] = useState(true);
  const [ipoSearch, setIpoSearch] = useState("");
  const [selectedKey, setSelectedKey] = useState("");
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

  // Inline quick add PAN
  const [addingPan, setAddingPan] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPan, setNewPan] = useState("");
  const [savingPan, setSavingPan] = useState(false);

  // Allotment state keyed by PAN
  const [checking, setChecking] = useState(false);
  const [resultsByPan, setResultsByPan] = useState<Record<string, AllotmentResult>>({});
  const [checkedIpoName, setCheckedIpoName] = useState("");
  const [syncingPan, setSyncingPan] = useState<string | null>(null);
  const [syncedMap, setSyncedMap] = useState<Record<string, boolean>>({});

  // Load saved PANs + portfolio applications
  const loadUserData = useCallback(async () => {
    if (!user) {
      setProfiles([]);
      setLoadingProfiles(false);
      return;
    }
    setLoadingProfiles(true);
    try {
      const [panSnap, appSnap] = await Promise.all([
        getDocs(query(collection(db, "user_saved_pans"), where("owner_uid", "==", user.uid))),
        getDocs(query(collection(db, "ipo_applications"), where("owner_uid", "==", user.uid))),
      ]);
      const list: PanProfile[] = panSnap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          name: data.name || "Family Member",
          pan: (data.pan || "").toUpperCase(),
          relation: data.relation || "Self",
        };
      });
      if (initialPan && initialPan.length === 10 && !list.some((p) => p.pan === initialPan)) {
        list.push({ id: `temp_${initialPan}`, name: "Selected PAN", pan: initialPan, relation: "Self" });
      }
      setProfiles(list);
      setUserApps(appSnap.docs.map((d) => d.data()));
    } catch {
      toast.error("Failed to load saved PANs");
    } finally {
      setLoadingProfiles(false);
    }
  }, [user, initialPan]);

  useEffect(() => {
    loadUserData();
  }, [loadUserData]);

  // Fetch all registrars + recent IPO dates & merge into ONE list ordered by latest allotted first
  useEffect(() => {
    let active = true;
    setLoadingIpos(true);

    const parseIpoDateMs = (raw?: string): number => {
      if (!raw) return 0;
      const cleaned = String(raw).trim();
      if (!cleaned || /^tba$/i.test(cleaned)) return 0;
      const direct = Date.parse(cleaned);
      if (!Number.isNaN(direct)) return direct;
      // Handle "18-Dec-2026" or "18 Dec"
      const m = cleaned.match(/(\d{1,2})[-\s]+([A-Za-z]{3,})(?:[-\s]+(\d{4}))?/);
      if (m) {
        const year = m[3] ? Number(m[3]) : new Date().getFullYear();
        const attempt = Date.parse(`${m[1]} ${m[2]} ${year}`);
        if (!Number.isNaN(attempt)) return attempt;
      }
      return 0;
    };

    const formatShortDate = (ms: number): string => {
      if (!ms) return "";
      const d = new Date(ms);
      if (Number.isNaN(d.getTime())) return "";
      return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
    };

    Promise.allSettled([
      fetch("/api/ipo/allotment").then((r) => r.json()),
      fetch("/api/ipos").then((r) => r.json()),
    ])
      .then(([allotRes, liveRes]) => {
        if (!active) return;

        // Build lookup from /api/ipos for allotment/close/listing dates
        const metaList: Array<{
          norm: string;
          dateMs: number;
          dateLabel: string;
          status: string;
          isAllottedOut: boolean;
        }> = [];

        if (liveRes.status === "fulfilled" && Array.isArray(liveRes.value)) {
          liveRes.value.forEach((item: any) => {
            const norm = normalizeName(item?.name);
            if (!norm) return;
            const status = String(item?.status || "");
            const allotMs = parseIpoDateMs(item?.allotmentDate);
            const closeMs = parseIpoDateMs(item?.closeDate || item?.date);
            const listMs = parseIpoDateMs(item?.listingDate);
            const dateMs = allotMs || closeMs || listMs || 0;
            metaList.push({
              norm,
              dateMs,
              dateLabel: formatShortDate(dateMs),
              status,
              isAllottedOut: /allotment out|allotted|listed/i.test(status),
            });
          });
        }

        const findMeta = (cleanName: string) => {
          const norm = normalizeName(cleanName);
          if (!norm) return null;
          return (
            metaList.find((m) => m.norm === norm) ||
            metaList.find((m) => norm.length >= 4 && m.norm.length >= 4 && (m.norm.includes(norm) || norm.includes(m.norm))) ||
            null
          );
        };

        const merged: UnifiedIpo[] = [];
        const seen = new Set<string>();

        const pushUnique = (item: any, registrar: "LINK_INTIME" | "KFINTECH" | "BIGSHARE") => {
          const cleanName = String(item?.name || "").trim();
          if (!cleanName) return;
          const norm = normalizeName(cleanName);
          if (norm && seen.has(norm)) return;
          if (norm) seen.add(norm);
          const meta = findMeta(cleanName);
          const rawIdDigits = String(item?.id || "").replace(/[^\d]/g, "");
          merged.push({
            key: `${registrar}:${item.id}`,
            id: item.id,
            name: cleanName,
            registrar,
            sortDateMs: meta?.dateMs || 0,
            dateLabel: meta?.dateLabel || undefined,
            statusLabel: meta?.isAllottedOut ? "Allotment Out" : meta?.status || undefined,
            numericId: rawIdDigits ? parseInt(rawIdDigits, 10) : 0,
          });
        };

        if (allotRes.status === "fulfilled" && allotRes.value?.success && allotRes.value?.data) {
          const data = allotRes.value.data;
          (data.linkIntime || []).forEach((c: any) => pushUnique(c, "LINK_INTIME"));
          (data.kfintech || []).forEach((c: any) => pushUnique(c, "KFINTECH"));
          (data.bigshare || []).forEach((c: any) => pushUnique(c, "BIGSHARE"));
        }

        // Sort strictly: Latest allotted/recent date first, then newest registrar ID descending
        merged.sort((a, b) => {
          const hasDateA = a.sortDateMs > 0;
          const hasDateB = b.sortDateMs > 0;
          if (hasDateA && hasDateB && a.sortDateMs !== b.sortDateMs) {
            return b.sortDateMs - a.sortDateMs;
          }
          if (hasDateA !== hasDateB) return hasDateA ? -1 : 1;
          if (a.numericId !== b.numericId) return b.numericId - a.numericId;
          return a.name.localeCompare(b.name);
        });

        setIpos(merged);

        if (initialIpoName && merged.length > 0) {
          const targetNorm = normalizeName(initialIpoName);
          const match = merged.find((c) => {
            const cn = normalizeName(c.name);
            return cn && targetNorm && (cn.includes(targetNorm) || targetNorm.includes(cn));
          });
          setSelectedKey(match ? match.key : merged[0].key);
        } else if (merged.length > 0) {
          setSelectedKey(merged[0].key);
        }
      })
      .catch(() => toast.error("Failed to fetch declared IPOs"))
      .finally(() => {
        if (active) setLoadingIpos(false);
      });
    return () => {
      active = false;
    };
  }, [initialIpoName]);

  const filteredIpos = useMemo(() => {
    const q = ipoSearch.trim().toLowerCase();
    if (!q) return ipos;
    return ipos.filter((i) => i.name.toLowerCase().includes(q));
  }, [ipos, ipoSearch]);

  const selectedIpo = useMemo(
    () => ipos.find((i) => i.key === selectedKey) || filteredIpos[0] || null,
    [ipos, filteredIpos, selectedKey]
  );

  const handleCheckAll = async (target?: UnifiedIpo) => {
    const ipo = target || selectedIpo;
    if (!ipo) return toast.error("Select an IPO first");
    if (profiles.length === 0) {
      setAddingPan(true);
      return toast.error("Add a PAN first");
    }

    setChecking(true);
    setResultsByPan({});
    setSyncedMap({});
    setCheckedIpoName(ipo.name);
    try {
      const res = await fetch("/api/ipo/allotment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          registrar: ipo.registrar,
          companyId: ipo.id,
          pans: profiles.map((p) => ({ id: p.id, name: p.name, pan: p.pan })),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.results) throw new Error(json?.error || "Check failed");

      const map: Record<string, AllotmentResult> = {};
      (json.results as AllotmentResult[]).forEach((r) => {
        if (r.pan) map[r.pan.toUpperCase()] = r;
      });
      setResultsByPan(map);
      toast.success(`Checked ${profiles.length} PAN(s)`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to check allotment");
    } finally {
      setChecking(false);
    }
  };

  const handleAddPan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return toast.error("Please login first");
    const cleanPan = newPan.trim().toUpperCase();
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(cleanPan)) {
      return toast.error("Enter a valid 10-character PAN");
    }
    if (profiles.some((p) => p.pan === cleanPan && !p.id.startsWith("temp_"))) {
      return toast.error("PAN already added");
    }
    setSavingPan(true);
    try {
      const ref = doc(collection(db, "user_saved_pans"));
      const cleanName = newName.trim() || `Account ${profiles.length + 1}`;
      await setDoc(ref, {
        id: ref.id,
        owner_uid: user.uid,
        name: cleanName,
        pan: cleanPan,
        relation: "Family",
        created_at: new Date().toISOString(),
      });
      setProfiles((prev) => [
        ...prev.filter((p) => p.pan !== cleanPan),
        { id: ref.id, name: cleanName, pan: cleanPan, relation: "Family" },
      ]);
      setNewName("");
      setNewPan("");
      setAddingPan(false);
      toast.success(`Added ${cleanName}`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to save PAN");
    } finally {
      setSavingPan(false);
    }
  };

  const handleRemovePan = async (id: string, name: string) => {
    if (id.startsWith("temp_")) {
      setProfiles((prev) => prev.filter((p) => p.id !== id));
      return;
    }
    try {
      await deleteDoc(doc(db, "user_saved_pans", id));
      setProfiles((prev) => prev.filter((p) => p.id !== id));
      toast.success(`Removed ${name}`);
    } catch {
      toast.error("Failed to remove PAN");
    }
  };

  const findExistingApp = useCallback(
    (ipoName: string, pan: string) => {
      const targetNorm = normalizeName(ipoName);
      const upperPan = pan.toUpperCase();
      return userApps.find((a) => {
        const appPan = (a.pan_number || "").toUpperCase();
        const appNorm = normalizeName(a.ipo_name);
        return (
          appPan === upperPan &&
          appNorm &&
          targetNorm &&
          (appNorm === targetNorm || appNorm.includes(targetNorm) || targetNorm.includes(appNorm))
        );
      });
    },
    [userApps]
  );

  const handleSaveToPortfolio = async (
    item: AllotmentResult,
    silent = false
  ): Promise<"added" | "updated" | "skipped" | "error"> => {
    if (!user || !checkedIpoName) return "error";
    if (item.status !== "ALLOTTED" && item.status !== "NOT_ALLOTTED") return "skipped";

    const upperPan = item.pan.toUpperCase();
    const targetNorm = normalizeName(checkedIpoName);
    const existing = findExistingApp(checkedIpoName, upperPan);
    const newStatus = item.status === "ALLOTTED" ? "Allotted" : "Rejected";

    // Strictly block duplicate entry if identical IPO + PAN + status already exists
    if (existing && existing.status === newStatus) {
      setSyncedMap((prev) => ({ ...prev, [item.pan]: true }));
      if (!silent) toast("Already in My Applied — duplicate skipped");
      return "skipped";
    }

    setSyncingPan(item.pan);
    try {
      const deterministicId = existing?.id || `ipo_${user.uid}_${targetNorm}_${upperPan}`;
      const ref = doc(db, "ipo_applications", deterministicId);

      const payload = {
        id: deterministicId,
        owner_uid: user.uid,
        ipo_name: existing?.ipo_name || checkedIpoName,
        symbol:
          existing?.symbol ||
          checkedIpoName.replace(/[^a-zA-Z0-9]/g, "").slice(0, 10).toUpperCase(),
        application_date: existing?.application_date || new Date().toISOString().split("T")[0],
        application_number: item.applicationNumber || existing?.application_number || "",
        pan_number: upperPan,
        applied_account_name: item.name || existing?.applied_account_name || "Self",
        status: newStatus,
        lots_applied: 1,
        lots_allotted: item.status === "ALLOTTED" ? 1 : 0,
        offer_price: item.offerPrice || existing?.offer_price || 0,
        total_amount: existing?.total_amount || item.refundAmount || 0,
        updated_at: new Date().toISOString(),
      };

      await setDoc(ref, payload, { merge: true });

      setUserApps((prev) => {
        const idx = prev.findIndex((a) => a.id === deterministicId);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = { ...copy[idx], ...payload };
          return copy;
        }
        return [...prev, payload];
      });

      setSyncedMap((prev) => ({ ...prev, [item.pan]: true }));
      if (!silent) {
        toast.success(
          existing
            ? `Updated ${item.name || upperPan} in My Applied`
            : `Added ${item.name || upperPan} to My Applied`
        );
      }
      return existing ? "updated" : "added";
    } catch (e: any) {
      if (!silent) toast.error(e?.message || "Save failed");
      return "error";
    } finally {
      setSyncingPan(null);
    }
  };

  const handleSaveAllToPortfolio = async () => {
    const savable = Object.values(resultsByPan).filter(
      (r) => r.status === "ALLOTTED" || r.status === "NOT_ALLOTTED"
    );
    if (savable.length === 0) return;
    let added = 0;
    let updated = 0;
    let skipped = 0;
    for (const item of savable) {
      const outcome = await handleSaveToPortfolio(item, true);
      if (outcome === "added") added++;
      else if (outcome === "updated") updated++;
      else if (outcome === "skipped") skipped++;
    }
    if (added === 0 && updated === 0) {
      toast("All entries already exist — no duplicates added");
    } else {
      const parts = [];
      if (added > 0) parts.push(`Added ${added}`);
      if (updated > 0) parts.push(`Updated ${updated}`);
      if (skipped > 0) parts.push(`Skipped ${skipped} duplicate${skipped === 1 ? "" : "s"}`);
      toast.success(parts.join(" • "));
    }
  };

  const hasResults = Object.keys(resultsByPan).length > 0;
  const resultList = Object.values(resultsByPan);
  const allottedCount = resultList.filter((r) => r.status === "ALLOTTED").length;
  const notAllottedCount = resultList.filter((r) => r.status === "NOT_ALLOTTED").length;
  const appliedCount = allottedCount + notAllottedCount;
  const notAppliedCount = resultList.filter(
    (r) => r.status === "NOT_APPLIED" || r.status === "NOT_FOUND"
  ).length;
  const unsavedCount = checkedIpoName
    ? resultList.filter((r) => {
        if (r.status !== "ALLOTTED" && r.status !== "NOT_ALLOTTED") return false;
        const targetStatus = r.status === "ALLOTTED" ? "Allotted" : "Rejected";
        const ex = findExistingApp(checkedIpoName, r.pan);
        return !syncedMap[r.pan] && !(ex && ex.status === targetStatus);
      }).length
    : 0;

  return (
    <div className="w-full max-w-4xl mx-auto min-w-0 space-y-5 pb-16 animate-fade-in">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/dashboard/ipos"
            className="w-10 h-10 rounded-xl bg-surface border border-default hover:bg-elevated flex items-center justify-center shrink-0 transition-colors shadow-xs"
            aria-label="Back to IPOs"
          >
            <i className="las la-arrow-left text-lg" style={{ color: "var(--text-primary)" }}></i>
          </Link>
          <div className="min-w-0">
            <h1
              style={{ color: "var(--text-primary)" }}
              className="text-lg sm:text-2xl font-extrabold tracking-tight truncate"
            >
              Allotment Checker
            </h1>
            <p className="text-[11px] sm:text-xs text-secondary truncate">
              Choose an IPO from the dropdown to check all your PANs at once
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setAddingPan((v) => !v)}
          style={{ color: "var(--text-primary)" }}
          className="px-3.5 py-2 rounded-xl bg-surface border border-default hover:border-blue-500/50 text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0 shadow-xs min-h-[40px]"
        >
          <i className={`las ${addingPan ? "la-times" : "la-user-plus"} text-base text-blue-600 dark:text-blue-400`}></i>
          <span>{addingPan ? "Close" : "Add PAN"}</span>
        </button>
      </div>

      {/* Unified Searchable Dropdown + Check All Bar */}
      <div className="rounded-2xl sm:rounded-3xl bg-surface border border-default p-4 sm:p-5 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          {/* Custom Searchable Scrollable Dropdown */}
          <div className="relative flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setIsDropdownOpen((v) => !v)}
              className="w-full px-4 py-3 rounded-xl bg-base border border-default hover:border-blue-500/60 flex items-center justify-between gap-3 transition-colors cursor-pointer min-h-[46px]"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <i className="las la-landmark text-blue-600 dark:text-blue-400 text-base shrink-0"></i>
                <span
                  style={{ color: "var(--text-primary)" }}
                  className="text-xs sm:text-sm font-bold truncate"
                >
                  {loadingIpos
                    ? "Loading IPOs…"
                    : selectedIpo
                      ? selectedIpo.name
                      : "Select an IPO"}
                </span>
              </div>
              <i
                className={`las la-angle-down text-secondary text-base shrink-0 transition-transform ${
                  isDropdownOpen ? "rotate-180" : ""
                }`}
              ></i>
            </button>

            {isDropdownOpen && (
              <>
                <div
                  className="fixed inset-0 z-30"
                  onClick={() => setIsDropdownOpen(false)}
                />
                <div className="absolute left-0 right-0 top-full mt-2 z-40 rounded-2xl bg-surface border border-default shadow-2xl overflow-hidden flex flex-col">
                  {/* Search inside dropdown */}
                  <div className="p-2.5 border-b border-default bg-elevated/80">
                    <div className="relative">
                      <i className="las la-search absolute left-3 top-1/2 -translate-y-1/2 text-secondary text-sm"></i>
                      <input
                        type="text"
                        autoFocus
                        value={ipoSearch}
                        onChange={(e) => setIpoSearch(e.target.value)}
                        placeholder={`Search from ${ipos.length} IPOs…`}
                        style={{ color: "var(--text-primary)" }}
                        className="w-full bg-surface border border-default rounded-xl pl-9 pr-8 py-2 text-xs focus:outline-none focus:border-blue-500"
                      />
                      {ipoSearch && (
                        <button
                          type="button"
                          onClick={() => setIpoSearch("")}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-secondary hover:text-primary cursor-pointer"
                          aria-label="Clear search"
                        >
                          <i className="las la-times text-sm"></i>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Scrollable IPO options */}
                  <div className="max-h-72 overflow-y-auto divide-y divide-default">
                    {filteredIpos.length === 0 ? (
                      <div className="p-6 text-center text-xs text-secondary">
                        No IPOs found for &ldquo;{ipoSearch}&rdquo;
                      </div>
                    ) : (
                      filteredIpos.map((ipo) => {
                        const active = selectedIpo?.key === ipo.key;
                        return (
                          <button
                            key={ipo.key}
                            type="button"
                            onClick={() => {
                              setSelectedKey(ipo.key);
                              setResultsByPan({});
                              setCheckedIpoName("");
                              setIsDropdownOpen(false);
                              setIpoSearch("");
                            }}
                            className={`w-full text-left px-4 py-3 flex items-center justify-between gap-2 text-xs sm:text-sm transition-colors cursor-pointer ${
                              active
                                ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 font-bold"
                                : "hover:bg-elevated/60"
                            }`}
                          >
                            <span
                              style={active ? undefined : { color: "var(--text-primary)" }}
                              className="truncate font-semibold"
                            >
                              {ipo.name}
                            </span>
                            <div className="flex items-center gap-2 shrink-0">
                              {ipo.dateLabel && (
                                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-elevated text-secondary border border-default">
                                  {ipo.dateLabel}
                                </span>
                              )}
                              {active && <i className="las la-check text-blue-600 dark:text-blue-400 shrink-0"></i>}
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Primary Check All Button */}
          <button
            type="button"
            onClick={() => handleCheckAll()}
            disabled={checking || !selectedIpo || profiles.length === 0}
            className="w-full sm:w-auto px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 transition-colors shrink-0 shadow-xs min-h-[46px]"
          >
            {checking ? (
              <>
                <LoadingSpinner className="w-4 h-4 text-white" />
                <span>Checking…</span>
              </>
            ) : (
              <>
                <i className="las la-bolt text-base"></i>
                <span>Check All ({profiles.length})</span>
              </>
            )}
          </button>
        </div>

        {/* Result Summary Counts + Save All */}
        {hasResults && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-default text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-1 rounded-full font-bold bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-500/25">
                {appliedCount} Applied
              </span>
              <span className="px-2.5 py-1 rounded-full font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25">
                {allottedCount} Allotted
              </span>
              <span className="px-2.5 py-1 rounded-full font-bold bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/25">
                {notAllottedCount} Not Allotted
              </span>
              {notAppliedCount > 0 && (
                <span className="px-2.5 py-1 rounded-full font-semibold bg-elevated text-secondary border border-default">
                  {notAppliedCount} Not Applied
                </span>
              )}
            </div>

            {appliedCount > 0 &&
              (unsavedCount === 0 ? (
                <span className="px-3.5 py-1.5 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 text-xs font-bold flex items-center gap-1.5">
                  <i className="las la-check-circle text-sm"></i>
                  <span>All Saved</span>
                </span>
              ) : (
                <button
                  type="button"
                  disabled={syncingPan !== null}
                  onClick={handleSaveAllToPortfolio}
                  className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60 shadow-xs"
                >
                  <i className="las la-cloud-upload-alt text-sm"></i>
                  <span>Save All ({unsavedCount}) to My Applied</span>
                </button>
              ))}
          </div>
        )}
      </div>

      {/* Inline Add PAN Form */}
      {addingPan && (
        <form
          onSubmit={handleAddPan}
          className="rounded-2xl bg-surface border border-blue-500/30 p-4 shadow-xs space-y-3"
        >
          <p
            style={{ color: "var(--text-primary)" }}
            className="text-xs font-extrabold uppercase tracking-wider"
          >
            Add Family PAN
          </p>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              placeholder="Name (e.g. Dad, Mom)"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              style={{ color: "var(--text-primary)" }}
              className="sm:w-44 bg-base border border-default rounded-xl px-3.5 py-2.5 text-xs focus:outline-none focus:border-blue-500"
            />
            <input
              type="text"
              required
              maxLength={10}
              placeholder="PAN (ABCDE1234F)"
              value={newPan}
              onChange={(e) => setNewPan(e.target.value.toUpperCase())}
              style={{ color: "var(--text-primary)" }}
              className="flex-1 bg-base border border-default rounded-xl px-3.5 py-2.5 text-xs font-mono uppercase focus:outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              disabled={savingPan}
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60 shrink-0 min-h-[40px]"
            >
              {savingPan ? "Saving…" : "Save PAN"}
            </button>
          </div>
        </form>
      )}

      {/* Scrollable PAN + Live Status List */}
      <div className="rounded-2xl sm:rounded-3xl bg-surface border border-default overflow-hidden shadow-sm">
        <div className="px-4 sm:px-5 py-3 border-b border-default bg-elevated/70 flex items-center justify-between">
          <span
            style={{ color: "var(--text-primary)" }}
            className="text-[11px] font-extrabold uppercase tracking-wider"
          >
            Your PANs ({profiles.length})
          </span>
          {loadingProfiles && <LoadingSpinner className="w-3.5 h-3.5 text-blue-500" />}
        </div>

        <div className="max-h-[60vh] overflow-y-auto divide-y divide-default">
          {loadingProfiles ? (
            <div className="p-10 flex items-center justify-center gap-2 text-xs text-secondary">
              <LoadingSpinner className="w-5 h-5 text-blue-500" /> Loading your PANs…
            </div>
          ) : profiles.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-blue-500/10 border border-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center text-2xl mx-auto">
                <i className="las la-id-card"></i>
              </div>
              <p style={{ color: "var(--text-primary)" }} className="text-sm font-bold">
                No PANs saved yet
              </p>
              <button
                type="button"
                onClick={() => setAddingPan(true)}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
              >
                + Add First PAN
              </button>
            </div>
          ) : (
            profiles.map((p) => {
              const r = resultsByPan[p.pan.toUpperCase()];
              const isAllotted = r?.status === "ALLOTTED";
              const isNotAllotted = r?.status === "NOT_ALLOTTED";
              const isNotApplied = r?.status === "NOT_APPLIED" || r?.status === "NOT_FOUND";

              return (
                <div
                  key={p.id}
                  className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                    isAllotted
                      ? "bg-emerald-500/5 border-l-4 border-l-emerald-500"
                      : isNotAllotted
                        ? "bg-rose-500/5 border-l-4 border-l-rose-500"
                        : isNotApplied
                          ? "bg-elevated/30 border-l-4 border-l-slate-400/60"
                          : "hover:bg-elevated/40 border-l-4 border-l-transparent"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-full flex items-center justify-center font-extrabold text-sm shrink-0 border ${
                        isAllotted
                          ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                          : isNotAllotted
                            ? "bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30"
                            : isNotApplied
                              ? "bg-elevated text-slate-500 dark:text-slate-400 border-default"
                              : "bg-elevated text-blue-600 dark:text-blue-400 border-default"
                      }`}
                    >
                      {isAllotted ? (
                        <i className="las la-check text-lg"></i>
                      ) : isNotAllotted ? (
                        <i className="las la-times text-lg"></i>
                      ) : isNotApplied ? (
                        <i className="las la-minus text-lg"></i>
                      ) : (
                        p.name.charAt(0).toUpperCase()
                      )}
                    </div>
                    <div className="min-w-0">
                      <p style={{ color: "var(--text-primary)" }} className="text-sm font-bold truncate">
                        {p.name}
                      </p>
                      <p className="text-xs font-mono text-secondary truncate">
                        {p.pan}
                        {r?.holderName ? ` • ${r.holderName}` : ""}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0 flex-wrap">
                    {!r ? (
                      <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-elevated text-secondary border border-default">
                        {checking ? "Checking…" : "Ready"}
                      </span>
                    ) : isAllotted ? (
                      <div className="flex flex-col sm:items-end gap-1">
                        <span className="inline-flex w-fit px-3 py-0.5 rounded-full text-[11px] font-extrabold bg-emerald-600 text-white">
                          Allotted
                        </span>
                        <span className="text-[11px] font-mono text-secondary">
                          Applied: <strong style={{ color: "var(--text-primary)" }}>1 Lot</strong>{" "}
                          &bull; Allotted:{" "}
                          <strong className="text-emerald-600 dark:text-emerald-400">1 Lot</strong>
                        </span>
                      </div>
                    ) : isNotAllotted ? (
                      <div className="flex flex-col sm:items-end gap-1">
                        <span className="inline-flex w-fit px-3 py-0.5 rounded-full text-[11px] font-extrabold bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/25">
                          Not Allotted
                        </span>
                        <span className="text-[11px] font-mono text-secondary">
                          Applied: <strong style={{ color: "var(--text-primary)" }}>1 Lot</strong>{" "}
                          &bull; Allotted:{" "}
                          <strong className="text-rose-600 dark:text-rose-400">0 Lot</strong>
                          {r.refundAmount ? (
                            <>
                              {" "}&bull; Refund:{" "}
                              <strong style={{ color: "var(--text-primary)" }}>₹{r.refundAmount.toLocaleString("en-IN")}</strong>
                            </>
                          ) : null}
                        </span>
                      </div>
                    ) : isNotApplied ? (
                      <div className="flex flex-col sm:items-end gap-1">
                        <span className="inline-flex w-fit px-3 py-0.5 rounded-full text-[11px] font-bold bg-elevated text-slate-600 dark:text-slate-300 border border-default">
                          Not Applied
                        </span>
                        <span className="text-[11px] font-mono text-secondary">
                          Applied: <strong style={{ color: "var(--text-primary)" }}>0 Lot</strong> &bull; No bid found
                        </span>
                      </div>
                    ) : (
                      <div className="flex flex-col sm:items-end gap-1">
                        <span className="inline-flex w-fit px-3 py-0.5 rounded-full text-[11px] font-bold bg-elevated text-slate-600 dark:text-slate-300 border border-default">
                          {r.status === "INVALID_PAN"
                            ? "Invalid PAN"
                            : r.status === "REJECTED"
                              ? "Rejected"
                              : r.status === "APPLIED_PENDING"
                                ? "Pending"
                                : "Not Applied"}
                        </span>
                        <span className="text-[11px] text-secondary">
                          {r.status === "INVALID_PAN"
                            ? "Please check the PAN number"
                            : r.status === "REJECTED"
                              ? "Application was rejected"
                              : r.status === "APPLIED_PENDING"
                                ? "Allotment result awaited"
                                : "No application found for this PAN"}
                        </span>
                      </div>
                    )}

                    {(isAllotted || isNotAllotted) &&
                      (() => {
                        const existingApp = checkedIpoName ? findExistingApp(checkedIpoName, r.pan) : null;
                        const targetStatus = isAllotted ? "Allotted" : "Rejected";
                        const isAlreadySynced =
                          syncedMap[r.pan] || (existingApp && existingApp.status === targetStatus);

                        if (isAlreadySynced) {
                          return (
                            <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 px-2">
                              <i className="las la-check-circle"></i> Added
                            </span>
                          );
                        }
                        return (
                          <button
                            type="button"
                            disabled={syncingPan === r.pan}
                            onClick={() => handleSaveToPortfolio(r)}
                            className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60 shadow-xs"
                          >
                            {syncingPan === r.pan ? "Saving…" : existingApp ? "Update" : "Add to Applied"}
                          </button>
                        );
                      })()}

                    <button
                      type="button"
                      onClick={() => handleRemovePan(p.id, p.name)}
                      className="p-2 rounded-xl text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 border border-transparent hover:border-rose-500/20 transition-colors cursor-pointer"
                      title="Remove PAN"
                      aria-label="Remove PAN"
                    >
                      <i className="las la-trash text-lg"></i>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

export default function IpoAllotmentPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col items-center justify-center min-h-[50vh] gap-3">
          <LoadingSpinner className="w-8 h-8 text-blue-600" />
          <p className="text-xs text-secondary font-medium">Loading Allotment Checker…</p>
        </div>
      }
    >
      <UnifiedAllotmentScreen />
    </Suspense>
  );
}
