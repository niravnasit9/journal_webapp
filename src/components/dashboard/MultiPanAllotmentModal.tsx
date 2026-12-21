"use client";
import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "@/lib/firebase/authContext";
import { db } from "@/lib/firebase/config";
import {
  collection,
  query,
  where,
  getDocs,
  setDoc,
  deleteDoc,
  doc,
} from "firebase/firestore";
import { Button } from "@/components/ui/Button";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import toast from "react-hot-toast";

export interface PanProfile {
  id: string;
  name: string;
  pan: string;
  relation?: string;
}

export interface AllotmentResultItem {
  name?: string;
  pan: string;
  holderName?: string;
  status: "ALLOTTED" | "NOT_ALLOTTED" | "APPLIED_PENDING" | "NOT_APPLIED" | "NOT_FOUND" | "REJECTED" | "INVALID_PAN" | "ERROR";
  sharesApplied?: number;
  sharesAllotted?: number;
  refundAmount?: number;
  offerPrice?: number;
  applicationNumber?: string;
  dpClientId?: string;
  category?: string;
  message?: string;
  rejectionReason?: string;
}

export function matchesIpoName(target?: string, candidate?: string): boolean {
  if (!target || !candidate) return false;
  const clean1 = target.toLowerCase().replace(/[^a-z0-9]/g, "");
  const clean2 = candidate.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (clean1.includes(clean2) || clean2.includes(clean1)) return true;

  const stopWords = new Set(["limited", "ltd", "ipo", "fpo", "sme", "the", "and", "o"]);
  const tokens1 = target
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .split(/\s+/)
    .filter((t) => t.length > 2 && !stopWords.has(t));
  const tokens2 = candidate
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .split(/\s+/)
    .filter((t) => t.length > 2 && !stopWords.has(t));

  if (tokens1.length > 0 && tokens2.length > 0) {
    const matchCount = tokens1.filter((t) =>
      tokens2.some((c) => c.includes(t) || t.includes(c))
    ).length;
    if (matchCount >= Math.min(tokens1.length, 2)) return true;
  }
  return false;
} 

interface MultiPanAllotmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialIpoName?: string;
  initialPan?: string;
  onApplicationSaved?: () => void;
  onPanUpdated?: () => void;
  variant?: "modal" | "page";
}

export default function MultiPanAllotmentModal({
  isOpen,
  onClose,
  initialIpoName,
  initialPan,
  onApplicationSaved,
  onPanUpdated,
  variant = "modal",
}: MultiPanAllotmentModalProps) {
  const { user } = useAuth();
  const [mounted, setMounted] = useState(false);
  const resultsRef = useRef<HTMLDivElement | null>(null);
  const [activeTab, setActiveTab] = useState<"CHECK" | "MANAGE_PANS">("CHECK");

  // Registrars & Companies
  const [registrar, setRegistrar] = useState<
    "ALL" | "LINK_INTIME" | "KFINTECH" | "BIGSHARE"
  >("ALL");
  const [loadingCompanies, setLoadingCompanies] = useState(false);
  const [companies, setCompanies] = useState<{
    linkIntime: Array<{ id: string; name: string }>;
    bigshare: Array<{ id: string; name: string }>;
    kfintech: Array<{ id: string; name: string }>;
  }>({
    linkIntime: [],
    bigshare: [],
    kfintech: [],
  });

  const [selectedIpoKey, setSelectedIpoKey] = useState<string>("");
  const [searchIpoQuery, setSearchIpoQuery] = useState("");

  // Saved PAN Profiles from Firebase
  const [profiles, setProfiles] = useState<PanProfile[]>([]);
  const [loadingProfiles, setLoadingProfiles] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPan, setNewPan] = useState("");
  const [newRelation, setNewRelation] = useState("Self");
  const [savingPan, setSavingPan] = useState(false);

  // Quick Add PAN on Check View
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [quickName, setQuickName] = useState("");
  const [quickPan, setQuickPan] = useState("");
  const [quickRelation, setQuickRelation] = useState("Self");
  const [savingQuickPan, setSavingQuickPan] = useState(false);

  // Checking state & results
  const [checking, setChecking] = useState(false);
  const [results, setResults] = useState<AllotmentResultItem[] | null>(null);

  // State to track which results have been saved to Firestore
  const [savingAppPan, setSavingAppPan] = useState<string | null>(null);
  const [savedPanRecords, setSavedPanRecords] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setMounted(true);
  }, []);

  // 1. Fetch saved PAN profiles from Firebase Firestore (tied to user.uid)
  const loadSavedPans = useCallback(async () => {
    if (!user) {
      setProfiles([]);
      return;
    }
    setLoadingProfiles(true);
    try {
      const q = query(
        collection(db, "user_saved_pans"),
        where("owner_uid", "==", user.uid)
      );
      const snap = await getDocs(q);
      const list: PanProfile[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          name: d.name || "Family Member",
          pan: (d.pan || "").toUpperCase(),
          relation: d.relation || "Self",
        };
      });

      // If initialPan is passed and not in list, add temporarily to check list without writing dummy to db
      if (initialPan) {
        const cleanInit = initialPan.trim().toUpperCase();
        if (cleanInit.length === 10 && !list.some((p) => p.pan === cleanInit)) {
          list.push({
            id: `temp_${cleanInit}`,
            name: "Current Application",
            pan: cleanInit,
            relation: "Self",
          });
        }
      }

      setProfiles(list);
    } catch (err) {
      console.error("Error loading saved PANs from Firebase:", err);
      toast.error("Failed to load saved PAN accounts");
    } finally {
      setLoadingProfiles(false);
    }
  }, [user, initialPan]);

  // 1b. Fetch user's existing portfolio IPO applications from Firebase
  const [userApplications, setUserApplications] = useState<any[]>([]);

  const loadUserApplications = useCallback(async () => {
    if (!user) {
      setUserApplications([]);
      return;
    }
    try {
      const q = query(
        collection(db, "ipo_applications"),
        where("owner_uid", "==", user.uid)
      );
      const snap = await getDocs(q);
      const list = snap.docs.map((docSnap) => docSnap.data());
      setUserApplications(list);
    } catch (e) {
      console.error("Failed to load user applications in modal:", e);
    }
  }, [user]);

  useEffect(() => {
    if (isOpen) {
      loadSavedPans();
      loadUserApplications();
    }
  }, [isOpen, loadSavedPans, loadUserApplications]);

  // Add new PAN to Firebase
  const handleAddPan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      toast.error("Please login to save PAN accounts to Firebase");
      return;
    }

    const cleanPan = newPan.trim().toUpperCase();
    const panRegex = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
    if (!cleanPan || !panRegex.test(cleanPan)) {
      toast.error("Please enter a valid 10-digit PAN (e.g. ABCDE1234F)");
      return;
    }

    const cleanName = newName.trim() || `Account ${profiles.length + 1}`;

    if (profiles.some((p) => p.pan === cleanPan && !p.id.startsWith("temp_"))) {
      toast.error("This PAN is already in your saved accounts");
      return;
    }

    setSavingPan(true);
    try {
      const docRef = doc(collection(db, "user_saved_pans"));
      const newProfile: any = {
        id: docRef.id,
        owner_uid: user.uid,
        name: cleanName,
        pan: cleanPan,
        relation: newRelation,
        created_at: new Date().toISOString(),
      };
      await setDoc(docRef, newProfile);

      setProfiles((prev) => [
        ...prev.filter((p) => p.pan !== cleanPan),
        {
          id: docRef.id,
          name: cleanName,
          pan: cleanPan,
          relation: newRelation,
        },
      ]);
      setNewName("");
      setNewPan("");
      setNewRelation("Self");
      toast.success(`Saved ${cleanName} (${cleanPan}) to Firebase`);
      if (onPanUpdated) onPanUpdated();
    } catch (err: any) {
      console.error("Failed to save PAN to Firebase:", err);
      toast.error(err.message || "Failed to save PAN account");
    } finally {
      setSavingPan(false);
    }
  };

  // Quick Add PAN directly from the Check view
  const handleQuickAddPan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      toast.error("Please login to save PAN accounts");
      return;
    }
    const cleanPan = quickPan.trim().toUpperCase();
    const panRegex = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
    if (!cleanPan || !panRegex.test(cleanPan)) {
      toast.error("Please enter a valid 10-digit PAN (e.g. ABCDE1234F)");
      return;
    }
    const cleanName = quickName.trim() || `Account ${profiles.length + 1}`;
    if (profiles.some((p) => p.pan === cleanPan && !p.id.startsWith("temp_"))) {
      toast.error("This PAN is already in your saved accounts");
      return;
    }

    setSavingQuickPan(true);
    try {
      const docRef = doc(collection(db, "user_saved_pans"));
      const newProfile: any = {
        id: docRef.id,
        owner_uid: user.uid,
        name: cleanName,
        pan: cleanPan,
        relation: quickRelation,
        created_at: new Date().toISOString(),
      };
      await setDoc(docRef, newProfile);

      setProfiles((prev) => [
        ...prev.filter((p) => p.pan !== cleanPan),
        {
          id: docRef.id,
          name: cleanName,
          pan: cleanPan,
          relation: quickRelation,
        },
      ]);
      setQuickName("");
      setQuickPan("");
      setShowQuickAdd(false);
      toast.success(`Saved ${cleanName} (${cleanPan}) to Firebase!`);
      if (onPanUpdated) onPanUpdated();
    } catch (err: any) {
      toast.error(err.message || "Failed to save PAN account");
    } finally {
      setSavingQuickPan(false);
    }
  };

  // Delete PAN from Firebase
  const handleRemovePan = async (id: string, name: string) => {
    if (!user) return;
    try {
      await deleteDoc(doc(db, "user_saved_pans", id));
      setProfiles((prev) => prev.filter((p) => p.id !== id));
      toast.success(`Removed ${name}`);
      if (onPanUpdated) onPanUpdated();
    } catch (err: any) {
      console.error("Failed to delete PAN from Firebase:", err);
      toast.error("Failed to remove PAN account");
    }
  };

  // 2. Fetch live active IPO lists from all registrars
  useEffect(() => {
    if (!isOpen) return;

    let isMounted = true;
    setLoadingCompanies(true);

    fetch("/api/ipo/allotment")
      .then((res) => res.json())
      .then((data) => {
        if (!isMounted) return;
        if (data.success && data.data) {
          setCompanies(data.data);

          let matchedKey = "";
          if (initialIpoName) {
            const linkMatch = data.data.linkIntime.find((c: any) =>
              matchesIpoName(initialIpoName, c.name)
            );
            if (linkMatch) matchedKey = `LINK_INTIME:${linkMatch.id}`;

            if (!matchedKey) {
              const kfinMatch = data.data.kfintech.find((c: any) =>
                matchesIpoName(initialIpoName, c.name)
              );
              if (kfinMatch) matchedKey = `KFINTECH:${kfinMatch.id}`;
            }

            if (!matchedKey) {
              const bigMatch = data.data.bigshare.find((c: any) =>
                matchesIpoName(initialIpoName, c.name)
              );
              if (bigMatch) matchedKey = `BIGSHARE:${bigMatch.id}`;
            }

            // CRITICAL: If not in registrar, keep selected as CUSTOM so it matches the user's selected IPO and does NOT switch to a random company!
            if (!matchedKey) {
              matchedKey = `CUSTOM:${initialIpoName}`;
            }
          }

          if (!matchedKey) {
            if (data.data.linkIntime.length > 0) {
              matchedKey = `LINK_INTIME:${data.data.linkIntime[0].id}`;
            } else if (data.data.kfintech.length > 0) {
              matchedKey = `KFINTECH:${data.data.kfintech[0].id}`;
            } else if (data.data.bigshare.length > 0) {
              matchedKey = `BIGSHARE:${data.data.bigshare[0].id}`;
            }
          }

          if (matchedKey) setSelectedIpoKey(matchedKey);
        }
      })
      .catch((err) => {
        console.error("Error loading registrar IPOs:", err);
        toast.error("Failed to load registrar companies");
      })
      .finally(() => {
        if (isMounted) setLoadingCompanies(false);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen, initialIpoName]);

  // Combined searchable IPO list
  const allIposList = useMemo(() => {
    const list: Array<{
      key: string;
      registrar: "LINK_INTIME" | "KFINTECH" | "BIGSHARE" | "CUSTOM";
      id: string;
      name: string;
      regLabel: string;
    }> = [];

    if (initialIpoName) {
      const isFoundInRegistrars =
        companies.linkIntime.some((c) => matchesIpoName(initialIpoName, c.name)) ||
        companies.kfintech.some((c) => matchesIpoName(initialIpoName, c.name)) ||
        companies.bigshare.some((c) => matchesIpoName(initialIpoName, c.name));

      if (!isFoundInRegistrars) {
        list.push({
          key: `CUSTOM:${initialIpoName}`,
          registrar: "CUSTOM",
          id: "custom",
          name: `${initialIpoName}`,
          regLabel: "Allotment Pending",
        });
      }
    }

    companies.linkIntime.forEach((c) => {
      list.push({
        key: `LINK_INTIME:${c.id}`,
        registrar: "LINK_INTIME",
        id: c.id,
        name: c.name,
        regLabel: "Link Intime",
      });
    });
    companies.kfintech.forEach((c) => {
      list.push({
        key: `KFINTECH:${c.id}`,
        registrar: "KFINTECH",
        id: c.id,
        name: c.name,
        regLabel: "KFintech",
      });
    });
    companies.bigshare.forEach((c) => {
      list.push({
        key: `BIGSHARE:${c.id}`,
        registrar: "BIGSHARE",
        id: c.id,
        name: c.name,
        regLabel: "Bigshare",
      });
    });

    return list;
  }, [companies, initialIpoName]);

  // Filtered by registrar filter and search query
  const filteredIpos = useMemo(() => {
    return allIposList.filter((item) => {
      const matchReg = registrar === "ALL" || item.registrar === registrar || item.registrar === "CUSTOM";
      const matchSearch =
        !searchIpoQuery.trim() ||
        item.name.toLowerCase().includes(searchIpoQuery.toLowerCase());
      return matchReg && matchSearch;
    });
  }, [allIposList, registrar, searchIpoQuery]);

  const selectedIpo = useMemo(() => {
    return allIposList.find((i) => i.key === selectedIpoKey);
  }, [allIposList, selectedIpoKey]);

  // Execute check for all saved accounts
  const handleCheck = async (targetIpoKey?: string) => {
    const keyToUse = targetIpoKey || selectedIpoKey;
    const ipoObj = allIposList.find((i) => i.key === keyToUse);

    if (!ipoObj) {
      toast.error("Please select an IPO to check");
      return;
    }
    if (profiles.length === 0) {
      toast.error("Please add at least one PAN account to check");
      setActiveTab("MANAGE_PANS");
      return;
    }

    setChecking(true);
    setResults(null);
    setSavedPanRecords({});

    // 1. If registrar is CUSTOM (Allotment not declared yet by registrar)
    if (ipoObj.registrar === "CUSTOM") {
      setTimeout(() => {
        const customResults: AllotmentResultItem[] = profiles.map((p) => {
          const cleanPan = (p.pan || "").toUpperCase();
          const existingApp = userApplications.find(
            (a) =>
              (a.pan_number || "").toUpperCase() === cleanPan &&
              matchesIpoName(a.ipo_name, initialIpoName || ipoObj.name)
          );

          if (existingApp) {
            const appliedShares =
              existingApp.shares_applied ||
              (existingApp.lots_applied ? existingApp.lots_applied * (existingApp.lot_size || 15) : 15);
            const isAllotted = existingApp.status === "Allotted";

            return {
              name: p.name,
              pan: p.pan,
              holderName: existingApp.applied_account_name || p.name,
              status: isAllotted ? "ALLOTTED" : "APPLIED_PENDING",
              sharesApplied: appliedShares,
              sharesAllotted: isAllotted ? existingApp.shares_allotted || appliedShares : 0,
              applicationNumber: existingApp.application_number,
              offerPrice: existingApp.offer_price,
              message: isAllotted
                ? `Allotted ${existingApp.shares_allotted || appliedShares} shares (Recorded in portfolio)`
                : `Bid Active (${existingApp.lots_applied || 1} lot, ${appliedShares} shares). Allotment not declared by registrar yet.`,
            };
          } else {
            return {
              name: p.name,
              pan: p.pan,
              status: "NOT_APPLIED",
              sharesApplied: 0,
              sharesAllotted: 0,
              message: "Not applied with this account for this IPO",
            };
          }
        });

        setResults(customResults);
        setChecking(false);
      }, 300);
      return;
    }

    try {
      const res = await fetch("/api/ipo/allotment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          registrar: ipoObj.registrar,
          companyId: ipoObj.id,
          pans: profiles.map((p) => ({
            id: p.id,
            name: p.name,
            pan: p.pan,
          })),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to query registrar");
      }

      const rawResults: AllotmentResultItem[] = data.results || [];
      const enhancedResults: AllotmentResultItem[] = rawResults.map((r) => {
        // If registrar returned NOT_APPLIED, cross-check userApplications
        if (r.status === "NOT_APPLIED" || r.status === "NOT_FOUND") {
          const cleanPan = (r.pan || "").toUpperCase();
          const existingApp = userApplications.find(
            (a) =>
              (a.pan_number || "").toUpperCase() === cleanPan &&
              matchesIpoName(a.ipo_name, ipoObj.name)
          );
          if (existingApp) {
            return {
              ...r,
              status: "APPLIED_PENDING",
              sharesApplied: existingApp.shares_applied || 15,
              applicationNumber: existingApp.application_number,
              message: "Application recorded in your portfolio. Registrar has not indexed this PAN in the current upload batch yet.",
            };
          }
        }
        return r;
      });

      setResults(enhancedResults);
      const allottedCount = enhancedResults.filter(
        (r: AllotmentResultItem) => r.status === "ALLOTTED"
      ).length;

      if (allottedCount > 0) {
        toast.success(`Allotted in ${allottedCount} of your account(s)!`);
      } else {
        toast("Checked all accounts live from registrar", { icon: "ℹ️" });
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to query registrar");
    } finally {
      setChecking(false);
    }
  };

  const handleNextPrevIpo = (direction: "next" | "prev", andCheck = false) => {
    if (filteredIpos.length === 0) return;
    const currentIndex = filteredIpos.findIndex((i) => i.key === selectedIpoKey);
    let nextIndex = 0;
    if (direction === "next") {
      nextIndex = currentIndex < filteredIpos.length - 1 ? currentIndex + 1 : 0;
    } else {
      nextIndex = currentIndex > 0 ? currentIndex - 1 : filteredIpos.length - 1;
    }
    const nextKey = filteredIpos[nextIndex].key;
    setSelectedIpoKey(nextKey);
    setResults(null);
    setSavedPanRecords({});

    if (andCheck) {
      setTimeout(() => {
        handleCheck(nextKey);
      }, 50);
    }
  };

  // 3. Save single result item to Firebase Firestore (ipo_applications collection)
  const handleSaveResultToFirebase = async (item: AllotmentResultItem) => {
    if (!user) {
      toast.error("Please login to save to your portfolio");
      return;
    }
    if (!selectedIpo) return;

    setSavingAppPan(item.pan);
    try {
      const cleanIpo = selectedIpo.name.replace(/[^a-zA-Z0-9]/g, "").slice(0, 20);
      const docId = `app_${user.uid}_${cleanIpo}_${item.pan}`;
      const appRef = doc(db, "ipo_applications", docId);

      const isAllotted = item.status === "ALLOTTED";
      const totalAmount =
        item.refundAmount !== undefined && item.refundAmount > 0
          ? item.refundAmount
          : (item.sharesApplied || 0) * (item.offerPrice || 0) || 15000;

      const payload = {
        id: docId,
        owner_uid: user.uid,
        ipo_name: selectedIpo.name,
        symbol: cleanIpo.toUpperCase(),
        application_date: new Date().toISOString().split("T")[0],
        application_number: item.applicationNumber || `APP-${Date.now().toString().slice(-6)}`,
        pan_number: item.pan,
        applied_account_name: item.name || item.holderName || "Family Account",
        status: isAllotted ? "Allotted" : "Rejected",
        lots_applied: item.sharesApplied ? Math.max(1, Math.round(item.sharesApplied / 15)) : 1,
        total_amount: totalAmount,
        shares_applied: item.sharesApplied || 0,
        shares_allotted: item.sharesAllotted || 0,
        lots_allotted: isAllotted ? Math.max(1, Math.round((item.sharesAllotted || 15) / 15)) : 0,
        refund_amount: item.refundAmount || 0,
        offer_price: item.offerPrice || 0,
        lot_size: item.sharesAllotted || 1,
        is_sold: false,
        profit_loss: 0,
        registrar: selectedIpo.regLabel,
        updated_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
      };

      await setDoc(appRef, payload, { merge: true });

      setSavedPanRecords((prev) => ({ ...prev, [item.pan]: true }));
      toast.success(
        isAllotted
          ? `Saved ALLOTTED record for ${item.pan} to Firebase!`
          : `Saved application record for ${item.pan} to Firebase!`
      );

      if (onApplicationSaved) {
        onApplicationSaved();
      }
    } catch (err: any) {
      console.error("Failed to save application to Firebase:", err);
      toast.error(err.message || "Failed to save to Firebase");
    } finally {
      setSavingAppPan(null);
    }
  };

  // 4. Batch Save All valid results to Firebase Firestore
  const handleSaveAllResults = async () => {
    if (!user || !results || results.length === 0) return;

    const validItems = results.filter(
      (r) => r.status === "ALLOTTED" || r.status === "NOT_ALLOTTED"
    );

    if (validItems.length === 0) {
      toast("No applied or allotted records found to save", { icon: "ℹ️" });
      return;
    }

    setSavingAppPan("ALL");
    let savedCount = 0;

    for (const item of validItems) {
      try {
        const cleanIpo = (selectedIpo?.name || "IPO")
          .replace(/[^a-zA-Z0-9]/g, "")
          .slice(0, 20);
        const docId = `app_${user.uid}_${cleanIpo}_${item.pan}`;
        const appRef = doc(db, "ipo_applications", docId);
        const isAllotted = item.status === "ALLOTTED";

        await setDoc(
          appRef,
          {
            id: docId,
            owner_uid: user.uid,
            ipo_name: selectedIpo?.name || "IPO",
            symbol: cleanIpo.toUpperCase(),
            application_date: new Date().toISOString().split("T")[0],
            application_number: item.applicationNumber || `APP-${Date.now().toString().slice(-6)}`,
            pan_number: item.pan,
            applied_account_name: item.name || item.holderName || "Family Account",
            status: isAllotted ? "Allotted" : "Rejected",
            lots_applied: item.sharesApplied ? Math.max(1, Math.round(item.sharesApplied / 15)) : 1,
            total_amount: (item.sharesApplied || 0) * (item.offerPrice || 0) || 15000,
            shares_applied: item.sharesApplied || 0,
            shares_allotted: item.sharesAllotted || 0,
            lots_allotted: isAllotted ? 1 : 0,
            refund_amount: item.refundAmount || 0,
            offer_price: item.offerPrice || 0,
            lot_size: item.sharesAllotted || 1,
            is_sold: false,
            profit_loss: 0,
            registrar: selectedIpo?.regLabel,
            updated_at: new Date().toISOString(),
            created_at: new Date().toISOString(),
          },
          { merge: true }
        );

        setSavedPanRecords((prev) => ({ ...prev, [item.pan]: true }));
        savedCount++;
      } catch (e) {
        console.error("Batch save error for PAN", item.pan, e);
      }
    }

    setSavingAppPan(null);
    toast.success(`Saved ${savedCount} application(s) to Firebase!`);
    if (onApplicationSaved) onApplicationSaved();
  };

  const isPage = variant === "page";
  if (!isPage && (!isOpen || !mounted || typeof document === "undefined")) return null;

  const content = (
      <div
        className={
          isPage
            ? "w-full min-w-0 bg-surface border border-default shadow-sm rounded-3xl flex flex-col overflow-hidden text-primary transition-colors"
            : "w-full max-w-5xl bg-surface border-t sm:border border-default shadow-2xl rounded-t-3xl sm:rounded-2xl flex flex-col max-h-[94vh] sm:max-h-[90vh] overflow-hidden text-primary transition-colors"
        }
      >
        {/* Mobile Swipe Handle */}
        {!isPage && (
          <div className="w-12 h-1 bg-default rounded-full mx-auto sm:hidden mt-2 mb-1 shrink-0"></div>
        )}

        {/* Header */}
        <div className="px-4 py-3.5 sm:px-6 sm:py-4 border-b border-default flex flex-wrap items-center justify-between gap-3 bg-elevated shrink-0">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-600 dark:text-blue-400 text-xl shadow-xs shrink-0">
              <i className="las la-poll-h"></i>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2
                  style={{ color: "var(--text-primary)" }}
                  className="text-base sm:text-lg font-extrabold tracking-tight truncate"
                >
                  Multi-PAN Allotment Checker
                </h2>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                  Live
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-secondary truncate">
                {profiles.length > 0
                  ? `Ready to check ${profiles.length} saved PAN account${profiles.length > 1 ? "s" : ""} across Link Intime, KFintech & Bigshare`
                  : "Save your family PANs in Firebase to check all accounts in 1 tap"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* View Switcher Tabs */}
            <div className="flex bg-base p-1 rounded-xl border border-default text-xs font-bold">
              <button
                type="button"
                onClick={() => setActiveTab("CHECK")}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${activeTab === "CHECK"
                    ? "bg-blue-600 text-white shadow-xs"
                    : "text-secondary hover:text-primary"
                  }`}
              >
                Check
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("MANAGE_PANS")}
                className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${activeTab === "MANAGE_PANS"
                    ? "bg-blue-600 text-white shadow-xs"
                    : "text-secondary hover:text-primary"
                  }`}
              >
                <span>Accounts</span>
                <span
                  className={`text-[10px] px-1.5 rounded-full font-bold ${
                    activeTab === "MANAGE_PANS"
                      ? "bg-white/20 text-white"
                      : "bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20"
                  }`}
                >
                  {profiles.length}
                </span>
              </button>
            </div>

            {!isPage && (
              <button
                onClick={onClose}
                className="w-8 h-8 rounded-lg text-secondary hover:text-primary hover:bg-elevated flex items-center justify-center transition-colors ml-1"
                aria-label="Close"
              >
                <i className="las la-times text-lg"></i>
              </button>
            )}
          </div>
        </div>

        {/* Content Body */}
        <div className={isPage ? "p-4 sm:p-6 space-y-5 flex-1" : "p-4 sm:p-6 space-y-4 overflow-y-auto flex-1"}>
          {/* TAB 1: ALLOTMENT CHECK VIEW (2-Column Split Cockpit) */}
          {activeTab === "CHECK" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* LEFT PANE: Issue Selector, Saved PANs & Check CTA */}
              <div className="lg:col-span-5 space-y-3.5 min-w-0">
              {/* If no PANs saved, show friendly prompt to add PANs */}
              {profiles.length === 0 && !loadingProfiles && (
                <div className="p-4 rounded-xl bg-blue-500/5 border border-blue-500/20 text-xs space-y-2.5 text-center">
                  <div className="w-9 h-9 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center text-lg mx-auto border border-blue-500/20">
                    <i className="las la-id-card"></i>
                  </div>
                  <div>
                    <h3 className="font-bold text-primary text-sm">
                      No PAN Accounts Added Yet
                    </h3>
                    <p className="text-[11px] text-secondary max-w-md mx-auto mt-0.5">
                      Save your PAN and family member PANs in your secure account. You will be able to check all of them across any IPO with a single tap.
                    </p>
                  </div>
                  <Button
                    onClick={() => setActiveTab("MANAGE_PANS")}
                    className="py-1.5 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-xs"
                  >
                    <i className="las la-plus mr-1"></i> Add My First PAN
                  </Button>
                </div>
              )}

              {/* IPO Selector Card */}
              <div className="rounded-xl bg-base border border-default p-4 space-y-3">
                <div className="flex flex-col gap-2">
                  <label className="text-[11px] font-bold text-secondary uppercase tracking-wider flex items-center justify-between gap-1.5">
                    <span>1. Select Issue &amp; Registrar</span>
                    {loadingCompanies && (
                      <span className="text-muted font-normal lowercase flex items-center gap-1">
                        <LoadingSpinner className="w-3 h-3 text-blue-500" /> fetching...
                      </span>
                    )}
                  </label>

                  {/* Registrar Filter Pills */}
                  <div className="flex items-center gap-1 text-[10px] font-semibold overflow-x-auto pb-0.5 no-scrollbar">
                    {(["ALL", "LINK_INTIME", "KFINTECH", "BIGSHARE"] as const).map(
                      (reg) => (
                        <button
                          key={reg}
                          type="button"
                          onClick={() => {
                            setRegistrar(reg);
                            setResults(null);
                            setSavedPanRecords({});
                          }}
                          className={`px-2.5 py-1 rounded-lg whitespace-nowrap transition-all border cursor-pointer ${registrar === reg
                              ? "bg-blue-600 text-white border-blue-600"
                              : "bg-surface text-secondary border-default hover:text-primary"
                            }`}
                        >
                          {reg === "ALL"
                            ? "All"
                            : reg === "LINK_INTIME"
                              ? "Link Intime"
                              : reg === "KFINTECH"
                                ? "KFintech"
                                : "Bigshare"}
                        </button>
                      )
                    )}
                  </div>
                </div>

                {/* Search + Dropdown with Quick Next/Prev controls */}
                <div className="space-y-2">
                  <div className="relative">
                    <i className="las la-search absolute left-3 top-1/2 -translate-y-1/2 text-muted text-sm" />
                    <input
                      type="text"
                      placeholder="Filter IPO name..."
                      value={searchIpoQuery}
                      onChange={(e) => setSearchIpoQuery(e.target.value)}
                      className="w-full bg-surface border border-default rounded-xl pl-8 pr-3 py-2 text-xs text-primary placeholder:text-muted focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 min-w-0">
                    <select
                      className="flex-1 min-w-0 bg-surface border border-default rounded-xl px-3 py-2 text-xs font-semibold text-primary focus:outline-none focus:border-blue-500 cursor-pointer transition-colors truncate"
                      value={selectedIpoKey}
                      onChange={(e) => {
                        setSelectedIpoKey(e.target.value);
                        setResults(null);
                        setSavedPanRecords({});
                      }}
                      disabled={loadingCompanies || filteredIpos.length === 0}
                    >
                      {filteredIpos.length === 0 ? (
                        <option value="">
                          {loadingCompanies
                            ? "Connecting to registrar servers..."
                            : "No active issues found"}
                        </option>
                      ) : (
                        filteredIpos.map((item) => (
                          <option
                            key={item.key}
                            value={item.key}
                            className="bg-surface text-primary"
                          >
                            [{item.regLabel}] {item.name}
                          </option>
                        ))
                      )}
                    </select>

                    <button
                      type="button"
                      onClick={() => handleNextPrevIpo("prev")}
                      disabled={filteredIpos.length <= 1 || checking}
                      className="w-9 h-9 shrink-0 bg-surface hover:bg-elevated border border-default rounded-xl flex items-center justify-center text-secondary hover:text-primary transition-colors disabled:opacity-40 cursor-pointer"
                      title="Previous IPO"
                    >
                      <i className="las la-angle-left text-base"></i>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleNextPrevIpo("next")}
                      disabled={filteredIpos.length <= 1 || checking}
                      className="w-9 h-9 shrink-0 bg-surface hover:bg-elevated border border-default rounded-xl flex items-center justify-center text-secondary hover:text-primary transition-colors disabled:opacity-40 cursor-pointer"
                      title="Next IPO"
                    >
                      <i className="las la-angle-right text-base"></i>
                    </button>
                  </div>
                </div>

                {selectedIpo && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-secondary pt-1 border-t border-subtle">
                    <span>
                      Registrar:{" "}
                      <strong className="text-primary font-bold">
                        {selectedIpo.regLabel}
                      </strong>
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowQuickAdd((prev) => !prev)}
                        className="text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 font-semibold cursor-pointer"
                      >
                        <i className={`las ${showQuickAdd ? "la-times" : "la-plus-circle"}`}></i>
                        <span>{showQuickAdd ? "Close" : "+ Add PAN"}</span>
                      </button>
                      <span className="text-muted">•</span>
                      <button
                        type="button"
                        onClick={() => setActiveTab("MANAGE_PANS")}
                        className="text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 font-semibold cursor-pointer"
                      >
                        {profiles.length} PAN{profiles.length !== 1 ? "s" : ""}
                      </button>
                    </div>
                  </div>
                )}

                {/* Saved PANs Quick Preview Strip */}
                {profiles.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {profiles.slice(0, 6).map((p) => (
                      <span
                        key={p.id}
                        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-surface border border-subtle text-[11px] font-medium text-primary"
                      >
                        <span className="font-semibold">{p.name}</span>
                        <span className="font-mono text-muted text-[10px]">
                          {p.pan.slice(0, 5)}••{p.pan.slice(-2)}
                        </span>
                      </span>
                    ))}
                    {profiles.length > 6 && (
                      <span className="text-[11px] font-semibold text-secondary px-1">
                        +{profiles.length - 6} more
                      </span>
                    )}
                  </div>
                )}

                {/* Inline Quick Add PAN Drawer */}
                {showQuickAdd && (
                  <form
                    onSubmit={handleQuickAddPan}
                    className="p-3 bg-blue-500/5 border border-blue-500/20 rounded-xl space-y-2 animate-fade-in text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-primary flex items-center gap-1">
                        <i className="las la-user-plus text-blue-600"></i>
                        <span>Add PAN Account</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowQuickAdd(false)}
                        className="text-muted hover:text-primary text-xs"
                      >
                        <i className="las la-times"></i>
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-2">
                      <input
                        type="text"
                        placeholder="Member Name (e.g. Dad)"
                        className="bg-surface border border-default rounded-lg px-2.5 py-1.5 text-xs text-primary placeholder:text-muted focus:outline-none focus:border-blue-500"
                        value={quickName}
                        onChange={(e) => setQuickName(e.target.value)}
                        required
                      />
                      <input
                        type="text"
                        placeholder="PAN (10 chars, e.g. ABCDE1234F)"
                        maxLength={10}
                        className="bg-surface border border-default rounded-lg px-2.5 py-1.5 text-xs font-mono uppercase text-primary placeholder:text-muted focus:outline-none focus:border-blue-500"
                        value={quickPan}
                        onChange={(e) => setQuickPan(e.target.value.toUpperCase())}
                        required
                      />
                      <div className="flex items-center gap-1.5">
                        <select
                          value={quickRelation}
                          onChange={(e) => setQuickRelation(e.target.value)}
                          className="flex-1 bg-surface border border-default rounded-lg px-2 py-1.5 text-xs text-primary focus:outline-none focus:border-blue-500"
                        >
                          <option value="Self">Self</option>
                          <option value="Father">Father</option>
                          <option value="Mother">Mother</option>
                          <option value="Spouse">Spouse</option>
                          <option value="Sibling">Sibling</option>
                          <option value="Other">Other</option>
                        </select>
                        <Button
                          type="submit"
                          disabled={savingQuickPan}
                          className="py-1.5 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold shrink-0"
                        >
                          {savingQuickPan ? <LoadingSpinner className="w-3 h-3 text-white" /> : "Save"}
                        </Button>
                      </div>
                    </div>
                  </form>
                )}
              </div>

              {/* Check Action Buttons */}
              <div className="grid grid-cols-4 gap-2">
                <Button
                  onClick={() => {
                    handleCheck();
                    setTimeout(() => {
                      resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
                    }, 350);
                  }}
                  disabled={checking || !selectedIpoKey || profiles.length === 0}
                  className="col-span-3 py-2.5 px-3 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white font-bold rounded-xl text-xs sm:text-sm flex items-center justify-center gap-2 transition-all min-h-[44px]"
                >
                  {checking ? (
                    <>
                      <LoadingSpinner className="w-4 h-4 text-white shrink-0" />
                      <span className="truncate">Querying...</span>
                    </>
                  ) : (
                    <>
                      <i className="las la-search text-base shrink-0"></i>
                      <span className="truncate">Check ({profiles.length} PANs)</span>
                    </>
                  )}
                </Button>

                <Button
                  onClick={() => handleNextPrevIpo("next", true)}
                  disabled={checking || filteredIpos.length <= 1 || profiles.length === 0}
                  className="col-span-1 py-2.5 px-2 bg-elevated hover:bg-surface border border-default text-primary font-bold rounded-xl text-xs flex items-center justify-center gap-1 transition-all min-h-[44px]"
                  title="Move to next IPO and check all accounts"
                >
                  <i className="las la-forward text-sm"></i>
                  <span className="hidden xs:inline">Next</span>
                </Button>
              </div>
              </div>

              {/* RIGHT PANE: Results View */}
              <div ref={resultsRef} className="lg:col-span-7 min-w-0">
              {!results ? (
                <div className="rounded-xl bg-base border border-dashed border-default p-8 sm:p-12 text-center space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-blue-500/10 border border-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center text-2xl mx-auto">
                    <i className="las la-poll-h" />
                  </div>
                  <h3 className="text-sm sm:text-base font-bold text-primary">
                    Ready to Check Allotment
                  </h3>
                  <p className="text-xs text-secondary max-w-sm mx-auto leading-relaxed">
                    {selectedIpo
                      ? `Selected "${selectedIpo.name}" on ${selectedIpo.regLabel}. Click Check to query all ${profiles.length} saved PAN account${profiles.length !== 1 ? "s" : ""} simultaneously.`
                      : "Select an IPO issue on the left and click Check to query all saved PAN accounts."}
                  </p>
                </div>
              ) : (
                <div className="space-y-3 animate-fade-in">
                  {/* Informative Banner when Registrar Allotment is Not Declared Yet */}
                  {selectedIpo?.registrar === "CUSTOM" && (
                    <div className="p-3.5 rounded-xl bg-blue-500/10 border border-blue-500/20 text-xs flex items-start gap-2.5">
                      <div className="w-7 h-7 rounded-lg bg-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 mt-0.5">
                        <i className="las la-clock text-base"></i>
                      </div>
                      <div className="flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="font-bold text-primary text-xs sm:text-sm">
                            Registrar Allotment Pending
                          </h4>
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-600 dark:text-blue-400">
                            Basis Not Published Yet
                          </span>
                        </div>
                        <p className="text-[11px] text-secondary mt-1 leading-relaxed">
                          The registrar has not published the official basis of allotment for <strong>{initialIpoName}</strong> yet (usually declared 2–3 days after bidding closes). We matched your saved accounts with your portfolio bids below. Live querying will be enabled the moment the registrar uploads the data.
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-bold text-secondary uppercase tracking-wider mr-1">
                        Results:
                      </span>
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                        {results.filter((r) => r.status === "ALLOTTED").length} Allotted
                      </span>
                      {results.some((r) => r.status === "APPLIED_PENDING") && (
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                          {results.filter((r) => r.status === "APPLIED_PENDING").length} Applied (Pending)
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">
                        {results.filter((r) => r.status === "NOT_ALLOTTED").length} Not Allotted
                      </span>
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-elevated text-secondary border border-default">
                        {results.filter((r) => r.status === "NOT_APPLIED" || r.status === "NOT_FOUND").length} Not Applied
                      </span>
                      {results.some((r) => r.status === "REJECTED") && (
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                          {results.filter((r) => r.status === "REJECTED").length} Rejected
                        </span>
                      )}
                    </div>

                    {/* Batch Save Button */}
                    {results.some(
                      (r) => r.status === "ALLOTTED" || r.status === "NOT_ALLOTTED"
                    ) && (
                        <button
                          type="button"
                          onClick={handleSaveAllResults}
                          disabled={savingAppPan === "ALL"}
                          className="self-start sm:self-auto text-xs font-bold px-3 py-1.5 rounded-lg bg-blue-500/10 hover:bg-blue-500/20 text-blue-600 dark:text-blue-400 border border-blue-500/20 flex items-center gap-1.5 transition-colors disabled:opacity-50"
                        >
                          {savingAppPan === "ALL" ? (
                            <LoadingSpinner className="w-3.5 h-3.5 text-blue-600" />
                          ) : (
                            <i className="las la-cloud-upload-alt text-base"></i>
                          )}
                          <span>Sync Applied to Portfolio</span>
                        </button>
                      )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {results.map((item, idx) => {
                      const isAllotted = item.status === "ALLOTTED";
                      const isNotAllotted = item.status === "NOT_ALLOTTED";
                      const isAppliedPending = item.status === "APPLIED_PENDING";
                      const isNotApplied = item.status === "NOT_APPLIED" || item.status === "NOT_FOUND";
                      const isRejected = item.status === "REJECTED";
                      const isInvalidPan = item.status === "INVALID_PAN";
                      const isError = item.status === "ERROR";
                      const isAlreadySaved = savedPanRecords[item.pan];
                      const isCurrentSaving = savingAppPan === item.pan;

                      return (
                        <div
                          key={idx}
                          className={`p-3.5 rounded-xl border transition-all text-xs flex flex-col justify-between ${isAllotted
                              ? "bg-emerald-500/5 border-emerald-500/40 shadow-xs"
                              : isNotAllotted
                                ? "bg-rose-500/5 border-rose-500/30"
                                : isAppliedPending
                                  ? "bg-blue-500/5 border-blue-500/30 shadow-xs"
                                  : isRejected
                                    ? "bg-amber-500/5 border-amber-500/30"
                                    : isNotApplied
                                      ? "bg-slate-50/60 dark:bg-zinc-800/40 border-slate-200 dark:border-zinc-800"
                                      : "bg-surface border-default"
                            }`}
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2 mb-2">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-bold text-primary truncate">
                                    {item.name || "Account"}
                                  </span>
                                  <span className="font-mono text-[11px] text-muted font-semibold shrink-0">
                                    ({item.pan})
                                  </span>
                                </div>
                                {item.holderName && (
                                  <p className="text-[11px] text-secondary truncate font-medium mt-0.5">
                                    {item.holderName}
                                  </p>
                                )}
                              </div>

                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase tracking-wider border shrink-0 ${isAllotted
                                    ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                                    : isNotAllotted
                                      ? "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20"
                                      : isAppliedPending
                                        ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20"
                                        : isRejected
                                          ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20"
                                          : isNotApplied
                                            ? "bg-slate-200/60 dark:bg-zinc-800 text-slate-600 dark:text-zinc-400 border-slate-300 dark:border-zinc-700"
                                            : "bg-elevated text-secondary border-default"
                                  }`}
                              >
                                {isAllotted
                                  ? "ALLOTTED"
                                  : isNotAllotted
                                    ? "NOT ALLOTTED"
                                    : isAppliedPending
                                      ? "APPLIED (PENDING)"
                                      : isRejected
                                        ? "REJECTED"
                                        : isNotApplied
                                          ? "NOT APPLIED"
                                          : isInvalidPan
                                            ? "INVALID PAN"
                                            : "SERVER BUSY"}
                              </span>
                            </div>

                            {/* Status specific details */}
                            {isAllotted && (
                              <div className="space-y-2 pt-2 border-t border-emerald-500/20">
                                <div className="grid grid-cols-2 gap-2">
                                  <div>
                                    <span className="text-[10px] uppercase font-bold text-muted block">
                                      Shares Applied
                                    </span>
                                    <span className="font-semibold text-primary">
                                      {item.sharesApplied ?? "--"} shares
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-[10px] uppercase font-bold text-emerald-600 dark:text-emerald-400 block">
                                      Shares Allotted
                                    </span>
                                    <span className="font-mono font-extrabold text-sm text-emerald-600 dark:text-emerald-400">
                                      {item.sharesAllotted} shares
                                    </span>
                                  </div>
                                  {item.offerPrice !== undefined && item.offerPrice > 0 && (
                                    <div>
                                      <span className="text-[10px] uppercase font-bold text-muted block">
                                        Offer Price
                                      </span>
                                      <span className="font-mono text-primary font-medium">
                                        ₹{item.offerPrice}
                                      </span>
                                    </div>
                                  )}
                                  {item.category && (
                                    <div>
                                      <span className="text-[10px] uppercase font-bold text-muted block">
                                        Category
                                      </span>
                                      <span className="text-secondary font-medium truncate block">
                                        {item.category}
                                      </span>
                                    </div>
                                  )}
                                </div>
                                {item.dpClientId && (
                                  <div className="text-[10px] text-muted truncate">
                                    DP / Client ID: <span className="font-mono text-secondary">{item.dpClientId}</span>
                                  </div>
                                )}
                              </div>
                            )}

                            {isAppliedPending && (
                              <div className="space-y-2 pt-2 border-t border-blue-500/20">
                                <div className="grid grid-cols-2 gap-2">
                                  <div>
                                    <span className="text-[10px] uppercase font-bold text-muted block">
                                      Shares Applied
                                    </span>
                                    <span className="font-semibold text-primary">
                                      {item.sharesApplied ?? "--"} shares
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-[10px] uppercase font-bold text-blue-600 dark:text-blue-400 block">
                                      Allotment Status
                                    </span>
                                    <span className="font-mono font-bold text-xs text-blue-600 dark:text-blue-400 flex items-center gap-1">
                                      <i className="las la-clock"></i> Pending Release
                                    </span>
                                  </div>
                                </div>
                                <div className="bg-blue-500/10 border border-blue-500/20 p-2 rounded-lg text-[11px] text-blue-700 dark:text-blue-300">
                                  <div className="flex items-center gap-1 font-bold mb-0.5">
                                    <i className="las la-check-circle"></i>
                                    <span>Application Active in Portfolio</span>
                                  </div>
                                  <p className="text-[10px] opacity-90">
                                    {item.message || "Bid recorded in portfolio. Registrar allotment basis has not been declared yet."}
                                  </p>
                                </div>
                              </div>
                            )}

                            {isNotAllotted && (
                              <div className="space-y-2 pt-2 border-t border-rose-500/20">
                                <div className="grid grid-cols-2 gap-2">
                                  <div>
                                    <span className="text-[10px] uppercase font-bold text-muted block">
                                      Shares Applied
                                    </span>
                                    <span className="font-semibold text-primary">
                                      {item.sharesApplied ?? "--"} shares
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-[10px] uppercase font-bold text-rose-600 dark:text-rose-400 block">
                                      Shares Allotted
                                    </span>
                                    <span className="font-mono font-bold text-sm text-rose-600 dark:text-rose-400">
                                      0 shares
                                    </span>
                                  </div>
                                  {item.refundAmount !== undefined && item.refundAmount > 0 && (
                                    <div className="col-span-2">
                                      <span className="text-[10px] uppercase font-bold text-muted block">
                                        Refund / Unblock Amount
                                      </span>
                                      <span className="font-mono text-primary font-semibold">
                                        ₹{item.refundAmount.toLocaleString()}
                                      </span>
                                    </div>
                                  )}
                                </div>
                                <p className="text-[11px] text-rose-600/90 dark:text-rose-400/90 italic">
                                  Applied for this issue. Not selected in the allotment lottery (Refund issued to bank).
                                </p>
                              </div>
                            )}

                            {isNotApplied && (
                              <div className="pt-2 border-t border-default text-[11px] text-secondary space-y-1">
                                <div className="flex items-center gap-1.5 text-slate-500 dark:text-zinc-400 font-medium">
                                  <i className="las la-minus-circle text-base"></i>
                                  <span>Not Applied in this IPO</span>
                                </div>
                                <p className="text-[10px] text-muted">
                                  No bid or application was submitted under this PAN in registrar records or portfolio.
                                </p>
                              </div>
                            )}

                            {isRejected && (
                              <div className="pt-2 border-t border-amber-500/20 text-[11px] space-y-1">
                                <div className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-bold">
                                  <i className="las la-exclamation-triangle text-base"></i>
                                  <span>Application Rejected by Registrar</span>
                                </div>
                                <p className="text-[10px] text-amber-700 dark:text-amber-300 font-medium bg-amber-500/10 p-1.5 rounded">
                                  Reason: {item.rejectionReason || item.message || "Mandate failed or invalid bid."}
                                </p>
                              </div>
                            )}

                            {(isInvalidPan || isError) && (
                              <div className="pt-2 border-t border-default text-[11px] text-secondary flex items-start gap-1.5">
                                <i className="las la-info-circle text-amber-500 text-sm mt-0.5 shrink-0"></i>
                                <span>{item.message || "Registrar server is currently busy or allotment is pending."}</span>
                              </div>
                            )}
                          </div>

                          {/* Save to Firebase Action - only on Applied/Allotted */}
                          {(isAllotted || isNotAllotted) && (
                            <div className="pt-2.5 mt-2.5 border-t border-default flex items-center justify-between">
                              <span className="text-[10px] text-muted font-medium">
                                {isAllotted ? "Allotted status" : "Non-allottee status"}
                              </span>

                              <button
                                type="button"
                                onClick={() => handleSaveResultToFirebase(item)}
                                disabled={isCurrentSaving || isAlreadySaved}
                                className={`text-[11px] font-bold px-2.5 py-1 rounded-md transition-colors flex items-center gap-1 border ${isAlreadySaved
                                    ? "bg-elevated text-secondary border-default cursor-default"
                                    : isAllotted
                                      ? "bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600 shadow-xs"
                                      : "bg-surface hover:bg-elevated text-primary border-default"
                                  }`}
                              >
                                {isCurrentSaving ? (
                                  <LoadingSpinner className="w-3 h-3 text-current" />
                                ) : isAlreadySaved ? (
                                  <>
                                    <i className="las la-check text-emerald-600"></i>
                                    <span>Synced to Firebase</span>
                                  </>
                                ) : (
                                  <>
                                    <i className="las la-save"></i>
                                    <span>{isAllotted ? "Save Allotment" : "Save Application"}</span>
                                  </>
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              </div>
            </div>
          )}

          {/* TAB 2: MANAGE SAVED ACCOUNTS (STORED IN FIREBASE) */}
          {activeTab === "MANAGE_PANS" && (
            <div className="space-y-4 animate-fade-in">
              <div className="bg-elevated border border-default p-4 rounded-xl">
                <h3 className="text-xs sm:text-sm font-bold text-primary mb-1 flex items-center gap-1.5">
                  <i className="las la-user-plus text-blue-600 dark:text-blue-400 text-base"></i>{" "}
                  Add Account / Family Member
                </h3>
                <p className="text-[11px] text-secondary mb-3">
                  All accounts are securely stored in your personal Firebase database. No dummy PANs, strictly your own entries.
                </p>

                <form onSubmit={handleAddPan} className="space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      placeholder="Account Name (e.g. Dad, Mom, Self)"
                      className="bg-surface border border-default rounded-lg px-3 py-2 text-xs text-primary placeholder:text-muted focus:outline-none focus:border-blue-500"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                    />
                    <input
                      type="text"
                      placeholder="PAN (10 chars, e.g. ABCDE1234F)"
                      maxLength={10}
                      className="bg-surface border border-default rounded-lg px-3 py-2 text-xs font-mono uppercase text-primary placeholder:text-muted focus:outline-none focus:border-blue-500"
                      value={newPan}
                      onChange={(e) => setNewPan(e.target.value.toUpperCase())}
                    />
                    <select
                      value={newRelation}
                      onChange={(e) => setNewRelation(e.target.value)}
                      className="bg-surface border border-default rounded-lg px-3 py-2 text-xs text-primary focus:outline-none focus:border-blue-500 cursor-pointer"
                    >
                      <option value="Self">Self</option>
                      <option value="Father">Father</option>
                      <option value="Mother">Mother</option>
                      <option value="Spouse">Spouse</option>
                      <option value="Sibling">Sibling</option>
                      <option value="HUF">HUF Account</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>

                  <div className="flex justify-end">
                    <Button
                      type="submit"
                      disabled={savingPan || !newPan.trim()}
                      className="text-xs py-2 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold flex items-center gap-1.5"
                    >
                      {savingPan ? (
                        <>
                          <LoadingSpinner className="w-3.5 h-3.5 text-white" />
                          <span>Saving to Firebase...</span>
                        </>
                      ) : (
                        <>
                          <i className="las la-plus text-sm"></i>
                          <span>Save Account to Firebase</span>
                        </>
                      )}
                    </Button>
                  </div>
                </form>
              </div>

              {/* Saved Accounts List */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-secondary font-bold uppercase tracking-wider px-1">
                  <span>Saved Accounts ({profiles.length})</span>
                  {loadingProfiles && (
                    <span className="text-[10px] text-blue-600 flex items-center gap-1 lowercase">
                      <LoadingSpinner className="w-3 h-3 text-blue-600" /> loading...
                    </span>
                  )}
                </div>

                {profiles.length === 0 ? (
                  <div className="p-8 text-center rounded-xl border border-default bg-surface border-dashed space-y-1">
                    <p className="text-xs font-bold text-primary">
                      No PAN accounts saved yet
                    </p>
                    <p className="text-[11px] text-muted">
                      Add your family PANs above. They will be stored in your Firebase cloud account.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-default border border-default rounded-xl overflow-hidden bg-surface shadow-xs">
                    {profiles.map((p) => (
                      <div
                        key={p.id}
                        className="p-3.5 flex items-center justify-between gap-3 hover:bg-elevated transition-colors"
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center font-bold text-xs text-blue-600 dark:text-blue-400 shrink-0">
                            {p.name.charAt(0).toUpperCase()}
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <p className="text-xs font-bold text-primary">
                                {p.name}
                              </p>
                              {p.relation && (
                                <span className="text-[10px] px-1.5 py-0.2 rounded font-semibold bg-elevated text-secondary border border-default">
                                  {p.relation}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] font-mono font-bold text-blue-600 dark:text-blue-400">
                              {p.pan}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleRemovePan(p.id, p.name)}
                          className="text-secondary hover:text-rose-500 p-2 rounded-lg hover:bg-elevated transition-colors"
                          title="Remove Account"
                        >
                          <i className="las la-trash text-base"></i>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-2 flex justify-end">
                <Button
                  onClick={() => setActiveTab("CHECK")}
                  className="text-xs py-2 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold"
                >
                  Back to Check Allotment <i className="las la-arrow-right ml-1"></i>
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Minimal Footer */}
        <div className="px-4 py-2.5 sm:px-6 sm:py-3 border-t border-default bg-elevated flex items-center justify-between text-[11px] text-secondary shrink-0">
          <span className="flex items-center gap-1.5 truncate">
            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"></span>
            Direct live registrar query &bull; Synced with Firebase
          </span>
          {!isPage && (
            <button
              onClick={onClose}
              className="text-primary hover:text-blue-600 font-semibold transition-colors shrink-0 ml-2"
            >
              Done
            </button>
          )}
        </div>
      </div>
  );

  if (isPage) {
    return content;
  }

  return createPortal(
    <div className="fixed inset-0 z-[999] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto animate-fade-in">
      {content}
    </div>,
    document.body
  );
}
