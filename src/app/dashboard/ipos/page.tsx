"use client";
import React, { useState, useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "@/lib/firebase/authContext";
import { db } from "@/lib/firebase/config";
import {
  collection,
  query,
  where,
  getDocs,
  updateDoc,
  doc,
  setDoc,
  deleteDoc,
} from "firebase/firestore";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { IpoApplicationDoc, AccountDoc } from "@/lib/firebase/schema";
import { Button } from "@/components/ui/Button";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import toast from "react-hot-toast";
import MultiPanAllotmentModal from "@/components/dashboard/MultiPanAllotmentModal";

async function fetchUpcomingIpos() {
  const res = await fetch("/api/ipos");
  if (!res.ok) throw new Error("Failed to fetch IPOs");
  return await res.json();
}

type MainTab = "APPLICATIONS" | "UPCOMING" | "COMPARE" | "LISTED" | "NEWS";
type AppFilter = "ALL" | "APPLIED" | "ALLOTTED" | "SOLD";
type CompareSort = "PRIORITY" | "DATE";

function parseGmpInfo(gmpStr?: string): { rupees: number; percent: number; fires: number } {
  if (!gmpStr || gmpStr.includes("--") || gmpStr === "No Rating") {
    return { rupees: 0, percent: 0, fires: 0 };
  }
  const fires = (gmpStr.match(/🔥/g) || []).length;
  if (fires > 0) {
    return { rupees: fires, percent: fires * 10, fires };
  }
  const pctMatch = gmpStr.match(/\(([-+]?\d+(?:\.\d+)?)%\)/);
  const rsMatch = gmpStr.replace(/,/g, "").match(/([-+]?\d+(?:\.\d+)?)/);
  return {
    rupees: rsMatch ? Number(rsMatch[1]) || 0 : 0,
    percent: pctMatch ? Number(pctMatch[1]) || 0 : 0,
    fires: 0,
  };
}

function parseSubsMultiplier(subsStr?: string): number {
  if (!subsStr || subsStr === "--" || subsStr === "-") return 0;
  const m = subsStr.replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) || 0 : 0;
}

function parseIpoDateMs(dateStr?: string): number | null {
  if (!dateStr || dateStr === "TBA" || dateStr === "--") return null;
  const t = Date.parse(dateStr);
  return Number.isFinite(t) ? t : null;
}

function getAllotmentChance(ipo: any): {
  label: string;
  pct: number | null;
  tone: "emerald" | "amber" | "rose" | "slate";
} {
  if (ipo.status === "Upcoming") {
    return { label: "Not Opened Yet", pct: null, tone: "slate" };
  }
  const retailSubs = parseSubsMultiplier(ipo.subsRetail);
  const totalSubs = parseSubsMultiplier(ipo.subs || ipo.subscription);
  const effectiveSubs = retailSubs > 0 ? retailSubs : totalSubs;

  if (effectiveSubs <= 0) {
    return {
      label: ipo.status === "Live" || ipo.status === "Closing Today" ? "Awaiting Bids" : "Data Pending",
      pct: null,
      tone: "slate",
    };
  }
  if (effectiveSubs <= 1) {
    return { label: "~100% (Easy)", pct: 100, tone: "emerald" };
  }
  const pct = Math.min(99, Math.max(0.5, (1 / effectiveSubs) * 100));
  const oddsText = `${pct >= 10 ? pct.toFixed(0) : pct.toFixed(1)}% (1 in ${effectiveSubs.toFixed(1)}x)`;
  if (pct >= 25) return { label: oddsText, pct, tone: "emerald" };
  if (pct >= 8) return { label: oddsText, pct, tone: "amber" };
  return { label: oddsText, pct, tone: "rose" };
}

export default function IpoDashboard() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const router = useRouter();
  const openAllotmentPage = (ipoName?: string, pan?: string) => {
    const params = new URLSearchParams();
    if (ipoName) params.set("ipo", ipoName);
    if (pan) params.set("pan", pan);
    const qs = params.toString();
    router.push(qs ? `/dashboard/ipos/allotment?${qs}` : "/dashboard/ipos/allotment");
  };
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<MainTab>("UPCOMING");
  const [appFilter, setAppFilter] = useState<AppFilter>("ALL");

  // IPO Market Data
  const [upcomingIpos, setUpcomingIpos] = useState<any[]>([]);
  const [listedIpos, setListedIpos] = useState<any[]>([]);
  const [myApplications, setMyApplications] = useState<IpoApplicationDoc[]>([]);
  const [userAccounts, setUserAccounts] = useState<AccountDoc[]>([]);
  const [savedPans, setSavedPans] = useState<
    Array<{ id: string; name: string; pan: string; relation?: string }>
  >([]);
  const [ipoNews, setIpoNews] = useState<any[]>([]);

  // Filter & Search states
  const [ipoCategory, setIpoCategory] = useState<"MAINBOARD" | "SME">("MAINBOARD");
  const [searchQuery, setSearchQuery] = useState("");
  const [compareSort, setCompareSort] = useState<CompareSort>("PRIORITY");
  const [compareCategory, setCompareCategory] = useState<"ALL" | "MAINBOARD" | "SME">("ALL");
  const [selectedCompareNames, setSelectedCompareNames] = useState<string[]>([]);
  const hasFetched = useRef(false);

  // Live Multi-PAN Allotment Modal State
  const [isMultiAllotmentOpen, setIsMultiAllotmentOpen] = useState(false);
  const [activeAllotmentTarget, setActiveAllotmentTarget] = useState<{
    ipoName?: string;
    pan?: string;
  } | null>(null);

  // Application Modal State (Add & Edit)
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    ipo_name: "",
    symbol: "",
    application_date: new Date().toISOString().split("T")[0],
    application_number: "",
    pan_number: "",
    status: "Pending",
    lots_applied: 1,
    total_amount: 15000,
    applied_account_id: "",
    applied_account_name: "",
    allotted_account_id: "",
    lots_allotted: 0,
    is_sold: false,
    sell_date: new Date().toISOString().split("T")[0],
    sell_price: 0,
    offer_price: 0,
    lot_size: 1,
    taxes_and_charges: 0,
  });

  // Dedicated Fast Exit / Sell Modal State
  const [isSellModalOpen, setIsSellModalOpen] = useState(false);
  const [sellTargetApp, setSellTargetApp] = useState<IpoApplicationDoc | null>(null);
  const [sellFormData, setSellFormData] = useState({
    sell_price: 0,
    sell_date: new Date().toISOString().split("T")[0],
    taxes_and_charges: 25,
    account_id: "",
  });
  const [savingSell, setSavingSell] = useState(false);

  useEffect(() => {
    if (!user) return;

    if (!hasFetched.current) {
      hasFetched.current = true;
      loadData();
    }

    const interval = setInterval(() => {
      loadData(true);
    }, 15 * 1000);

    return () => clearInterval(interval);
  }, [user]);

  // Handle URL query params (e.g. ?log=true&symbol=xyz&lots=2&amount=30000)
  const hasHandledLogParam = useRef(false);
  useEffect(() => {
    const shouldLog = searchParams.get("log");
    const sym = searchParams.get("symbol");
    const lotsParam = Number(searchParams.get("lots")) || undefined;
    const amountParam = Number(searchParams.get("amount")) || undefined;

    if (shouldLog && !hasHandledLogParam.current && upcomingIpos.length > 0) {
      hasHandledLogParam.current = true;
      if (typeof window !== "undefined") {
        window.history.replaceState(null, "", window.location.pathname);
      }
      const match = upcomingIpos.find(
        (i) => i.symbol === sym || i.name?.toLowerCase().includes((sym || "").toLowerCase())
      );
      if (match) {
        handleOpenAddModal(match, lotsParam, amountParam);
      } else {
        handleOpenAddModal(undefined, lotsParam, amountParam);
      }
    }
  }, [searchParams, upcomingIpos]);

  const loadData = async (isBackground = false) => {
    if (!isBackground) setLoading(true);
    try {
      const ipos = await fetchUpcomingIpos();
      setUpcomingIpos(ipos.filter((i: any) => i.status !== "Listed"));
      setListedIpos(ipos.filter((i: any) => i.status === "Listed"));

      // 1. Applications from Firestore
      const q = query(
        collection(db, "ipo_applications"),
        where("owner_uid", "==", user?.uid)
      );
      const snap = await getDocs(q);
      const apps = snap.docs.map((docSnap) => docSnap.data() as IpoApplicationDoc);
      apps.sort(
        (a, b) =>
          new Date(b.application_date).getTime() -
          new Date(a.application_date).getTime()
      );
      setMyApplications(apps);

      // 2. Saved PANs from Firestore
      const panQuery = query(
        collection(db, "user_saved_pans"),
        where("owner_uid", "==", user?.uid)
      );
      const panSnap = await getDocs(panQuery);
      const pans = panSnap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          name: data.name || "Family Member",
          pan: (data.pan || "").toUpperCase(),
          relation: data.relation || "Self",
        };
      });
      setSavedPans(pans);

      // 3. User Accounts from Firestore
      const accQuery = query(
        collection(db, "accounts"),
        where("owner_uid", "==", user?.uid)
      );
      const accSnap = await getDocs(accQuery);
      const accounts = accSnap.docs
        .map((docSnap) => docSnap.data() as AccountDoc)
        .filter((acc) => acc.market_type === "DOMESTIC" || acc.currency === "INR");
      setUserAccounts(accounts);

      // 4. Market News
      try {
        const newsRes = await fetch("/api/ipo-news");
        if (newsRes.ok) {
          const newsData = await newsRes.json();
          setIpoNews(newsData);
        }
      } catch (err) {
        console.error("Failed to fetch news", err);
      }
    } catch (error: any) {
      console.error(error);
      if (!isBackground) toast.error(error.message || "Failed to load IPO data");
    } finally {
      if (!isBackground) setLoading(false);
    }
  };

  // Open Add Modal with optional prefill from IPO object
  const handleOpenAddModal = (
    prefillIpo?: any,
    customLots?: number,
    customAmount?: number
  ) => {
    setEditId(null);
    const defaultPan = savedPans.length > 0 ? savedPans[0].pan : "";
    const defaultName = savedPans.length > 0 ? savedPans[0].name : "Self";

    if (prefillIpo) {
      const minLt = prefillIpo.minLot || 1;
      const minAmt = prefillIpo.minAmount || 15000;
      let price = 0;
      if (prefillIpo.priceRange) {
        const parts = prefillIpo.priceRange.match(/\d+/g);
        if (parts && parts.length > 0) {
          price = Number(parts[parts.length - 1]);
        }
      }
      const lots = customLots || 1;
      const totalAmount = customAmount || (lots * minAmt);

      setFormData({
        ipo_name: prefillIpo.name || "",
        symbol: prefillIpo.symbol || "",
        application_date: new Date().toISOString().split("T")[0],
        application_number: "",
        pan_number: defaultPan,
        status: "Pending",
        lots_applied: lots,
        total_amount: totalAmount,
        applied_account_id: "",
        applied_account_name: defaultName,
        allotted_account_id: "",
        lots_allotted: 0,
        is_sold: false,
        sell_date: new Date().toISOString().split("T")[0],
        sell_price: 0,
        offer_price: price || (minLt > 0 ? Math.round(minAmt / minLt) : 100),
        lot_size: minLt,
        taxes_and_charges: 0,
      });
    } else {
      setFormData({
        ipo_name: "",
        symbol: "",
        application_date: new Date().toISOString().split("T")[0],
        application_number: "",
        pan_number: defaultPan,
        status: "Pending",
        lots_applied: customLots || 1,
        total_amount: customAmount || 15000,
        applied_account_id: "",
        applied_account_name: defaultName,
        allotted_account_id: "",
        lots_allotted: 0,
        is_sold: false,
        sell_date: new Date().toISOString().split("T")[0],
        sell_price: 0,
        offer_price: 0,
        lot_size: 1,
        taxes_and_charges: 0,
      });
    }
    setIsModalOpen(true);
  };

  // Open Edit Modal with prefilled existing record
  const handleOpenEditModal = (app: IpoApplicationDoc) => {
    setEditId(app.id);
    setFormData({
      ipo_name: app.ipo_name || "",
      symbol: app.symbol || "",
      application_date: app.application_date || new Date().toISOString().split("T")[0],
      application_number: app.application_number || "",
      pan_number: app.pan_number || "",
      status: app.status || "Pending",
      lots_applied: app.lots_applied || 1,
      total_amount: app.total_amount || 0,
      applied_account_id: app.applied_account_id || "",
      applied_account_name: app.applied_account_name || "",
      allotted_account_id: app.allotted_account_id || "",
      lots_allotted: app.lots_allotted || 0,
      is_sold: app.is_sold || false,
      sell_date: app.sell_date || new Date().toISOString().split("T")[0],
      sell_price: app.sell_price || 0,
      offer_price: app.offer_price || 0,
      lot_size: app.lot_size || 1,
      taxes_and_charges: app.taxes_and_charges || 0,
    });
    setIsModalOpen(true);
  };

  // Save Application (Add or Edit) to Firebase
  const handleSaveApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    try {
      const newRef = editId
        ? doc(db, "ipo_applications", editId)
        : doc(collection(db, "ipo_applications"));

      let profit_loss = 0;
      let gross_profit = 0;
      const lotSize = Number(formData.lot_size) || 1;
      const lotsAllotted = Number(formData.lots_allotted) || 1;
      const offerPrice =
        Number(formData.offer_price) ||
        (formData.total_amount && formData.lots_applied
          ? Math.round(Number(formData.total_amount) / (Number(formData.lots_applied) * lotSize))
          : 0);

      if (formData.is_sold && formData.status === "Allotted") {
        const shares = lotSize * lotsAllotted;
        gross_profit = (Number(formData.sell_price) - offerPrice) * shares;
        profit_loss = gross_profit - Number(formData.taxes_and_charges || 0);
      }

      const payload: any = {
        id: editId || newRef.id,
        owner_uid: user.uid,
        ipo_name: formData.ipo_name.trim(),
        symbol: (formData.symbol || formData.ipo_name.replace(/[^a-zA-Z0-9]/g, "").slice(0, 10)).toUpperCase(),
        application_date: formData.application_date,
        application_number: formData.application_number.trim(),
        pan_number: formData.pan_number.trim().toUpperCase(),
        status: formData.status as any,
        lots_applied: Number(formData.lots_applied) || 1,
        total_amount: Number(formData.total_amount) || 0,
        applied_account_id: formData.applied_account_id,
        applied_account_name: formData.applied_account_name.trim() || "Self",
        allotted_account_id: formData.allotted_account_id,
        lots_allotted: formData.status === "Allotted" ? lotsAllotted : 0,
        is_sold: formData.status === "Allotted" ? formData.is_sold : false,
        sell_date: formData.sell_date,
        sell_price: Number(formData.sell_price) || 0,
        offer_price: offerPrice,
        lot_size: lotSize,
        taxes_and_charges: Number(formData.taxes_and_charges) || 0,
        profit_loss: profit_loss,
        updated_at: new Date().toISOString(),
      };

      if (!editId) {
        payload.created_at = new Date().toISOString();
      }

      await setDoc(newRef, payload, { merge: true });

      // Auto-save PAN to user_saved_pans if not already saved so it persists across all IPOs
      if (formData.pan_number && formData.pan_number.length === 10) {
        const cleanPan = formData.pan_number.trim().toUpperCase();
        if (!savedPans.some((p) => p.pan === cleanPan)) {
          try {
            const panDoc = doc(collection(db, "user_saved_pans"));
            const newPanData = {
              id: panDoc.id,
              owner_uid: user.uid,
              name: formData.applied_account_name.trim() || "Family Account",
              pan: cleanPan,
              relation: "Self",
              created_at: new Date().toISOString(),
            };
            await setDoc(panDoc, newPanData);
            setSavedPans((prev) => [...prev, newPanData]);
          } catch (e) {
            console.error("Auto-save PAN to user_saved_pans failed:", e);
          }
        }
      }

      // If marked as sold, update linked account balance & trades collection
      if (formData.is_sold && formData.allotted_account_id && profit_loss !== 0) {
        const accRef = doc(db, "accounts", formData.allotted_account_id);
        const accSnap = await getDocs(
          query(collection(db, "accounts"), where("id", "==", formData.allotted_account_id))
        );
        if (!accSnap.empty) {
          const accData = accSnap.docs[0].data();
          await updateDoc(accRef, {
            current_balance:
              (accData.current_balance ?? accData.initial_balance ?? 0) + profit_loss,
          });
        }

        const tradeRef = doc(db, "trades", `ipo-${newRef.id}`);
        await setDoc(
          tradeRef,
          {
            id: tradeRef.id,
            account_id: formData.allotted_account_id,
            symbol: `${formData.ipo_name} (IPO)`,
            direction: "BUY",
            open_price: Number(formData.offer_price),
            close_price: Number(formData.sell_price),
            open_time: new Date(formData.application_date).toISOString(),
            close_time: new Date(formData.sell_date).toISOString(),
            profit_loss: profit_loss,
            gross_pnl: gross_profit,
            net_pnl: profit_loss,
            total_taxes: Number(formData.taxes_and_charges),
            commission: Number(formData.taxes_and_charges),
            domestic_segment: "IPO",
            quantity: Number(formData.lot_size) * Number(formData.lots_allotted || 1),
            comment: "Auto-logged from IPO Suite",
          },
          { merge: true }
        );
      }

      toast.success(editId ? "Application updated successfully!" : "IPO Application Logged in Firebase!");
      setIsModalOpen(false);
      if (typeof window !== "undefined") {
        window.history.replaceState(null, "", window.location.pathname);
      }
      loadData(true);
    } catch (error: any) {
      console.error("Save error:", error);
      toast.error(error.message || "Failed to save application");
    }
  };

  // Fast Log Exit / Record P&L from card
  const handleRecordExit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !sellTargetApp) return;

    setSavingSell(true);
    try {
      const shares = (sellTargetApp.lot_size || 1) * (sellTargetApp.lots_allotted || 1);
      const offerPrice = sellTargetApp.offer_price || 0;
      const sellPrice = Number(sellFormData.sell_price);
      const taxes = Number(sellFormData.taxes_and_charges) || 0;
      const grossProfit = (sellPrice - offerPrice) * shares;
      const netProfit = grossProfit - taxes;

      const appRef = doc(db, "ipo_applications", sellTargetApp.id);
      await updateDoc(appRef, {
        is_sold: true,
        sell_price: sellPrice,
        sell_date: sellFormData.sell_date,
        taxes_and_charges: taxes,
        profit_loss: netProfit,
        allotted_account_id: sellFormData.account_id || sellTargetApp.allotted_account_id || "",
        updated_at: new Date().toISOString(),
      });

      // Credit account balance if selected
      if (sellFormData.account_id) {
        const accRef = doc(db, "accounts", sellFormData.account_id);
        const accSnap = await getDocs(
          query(collection(db, "accounts"), where("id", "==", sellFormData.account_id))
        );
        if (!accSnap.empty) {
          const accData = accSnap.docs[0].data();
          await updateDoc(accRef, {
            current_balance:
              (accData.current_balance ?? accData.initial_balance ?? 0) + netProfit,
          });
        }

        const tradeRef = doc(db, "trades", `ipo-${sellTargetApp.id}`);
        await setDoc(
          tradeRef,
          {
            id: tradeRef.id,
            account_id: sellFormData.account_id,
            symbol: `${sellTargetApp.ipo_name} (IPO)`,
            direction: "BUY",
            open_price: offerPrice,
            close_price: sellPrice,
            open_time: new Date(sellTargetApp.application_date).toISOString(),
            close_time: new Date(sellFormData.sell_date).toISOString(),
            profit_loss: netProfit,
            gross_pnl: grossProfit,
            net_pnl: netProfit,
            total_taxes: taxes,
            commission: taxes,
            domestic_segment: "IPO",
            quantity: shares,
            comment: "Realized P&L from IPO Allotment Exit",
          },
          { merge: true }
        );
      }

      toast.success(
        `Recorded Realized P&L: ${netProfit >= 0 ? "+" : ""}₹${netProfit.toLocaleString()}!`
      );
      setIsSellModalOpen(false);
      setSellTargetApp(null);
      loadData(true);
    } catch (err: any) {
      console.error("Failed to record exit:", err);
      toast.error(err.message || "Failed to record exit");
    } finally {
      setSavingSell(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (confirm("Are you sure you want to delete this application?")) {
      await deleteDoc(doc(db, "ipo_applications", id));
      toast.success("Application deleted");
      loadData(true);
    }
  };

  // Executive Stats
  const stats = useMemo(() => {
    const totalApplied = myApplications.length;
    const allotted = myApplications.filter((a) => a.status === "Allotted").length;
    const pending = myApplications.filter(
      (a) => a.status === "Pending" || a.status !== "Allotted"
    ).length;
    const totalCapital = myApplications.reduce(
      (acc, a) => acc + (a.total_amount || 0),
      0
    );
    const realizedPnL = myApplications.reduce(
      (acc, a) => acc + (a.profit_loss || 0),
      0
    );
    const hitRate =
      totalApplied > 0 ? Math.round((allotted / totalApplied) * 100) : 0;

    return {
      totalApplied,
      allotted,
      pending,
      totalCapital,
      realizedPnL,
      hitRate,
    };
  }, [myApplications]);

  // Filtered Applications
  const filteredApplications = useMemo(() => {
    return myApplications.filter((app) => {
      const matchFilter =
        appFilter === "ALL" ||
        (appFilter === "APPLIED" && app.status !== "Allotted") ||
        (appFilter === "ALLOTTED" && app.status === "Allotted" && !app.is_sold) ||
        (appFilter === "SOLD" && app.status === "Allotted" && app.is_sold);

      const matchSearch =
        !searchQuery.trim() ||
        app.ipo_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        app.symbol?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        app.pan_number?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        app.applied_account_name?.toLowerCase().includes(searchQuery.toLowerCase());

      return matchFilter && matchSearch;
    });
  }, [myApplications, appFilter, searchQuery]);

  // Filtered Market IPOs
  const marketIpos = useMemo(() => {
    const pool = activeTab === "LISTED" ? listedIpos : upcomingIpos;
    return pool.filter((ipo) => {
      const isSme =
        ipo.exchange === "SME" || (ipo.name && ipo.name.includes("SME"));
      const matchCategory = ipoCategory === "MAINBOARD" ? !isSme : isSme;
      const matchSearch =
        !searchQuery.trim() ||
        ipo.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        ipo.symbol?.toLowerCase().includes(searchQuery.toLowerCase());
      return matchCategory && matchSearch;
    });
  }, [activeTab, listedIpos, upcomingIpos, ipoCategory, searchQuery]);

  // Comparison & Priority Ranking (Active Live, Closing Today, Upcoming, Allotment Awaited)
  const compareCandidates = useMemo(() => {
    return upcomingIpos.filter((ipo) => {
      const isSme = ipo.exchange === "SME" || (ipo.name && ipo.name.includes("SME"));
      const matchCat =
        compareCategory === "ALL" ||
        (compareCategory === "MAINBOARD" ? !isSme : isSme);
      const matchSearch =
        !searchQuery.trim() ||
        ipo.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        ipo.symbol?.toLowerCase().includes(searchQuery.toLowerCase());
      const isRelevantStatus = ipo.status !== "Listed";
      return matchCat && matchSearch && isRelevantStatus;
    });
  }, [upcomingIpos, compareCategory, searchQuery]);

  const comparedIpos = useMemo(() => {
    const baseList =
      selectedCompareNames.length >= 2
        ? compareCandidates.filter((i) => selectedCompareNames.includes(i.name))
        : compareCandidates;

    const enriched = baseList.map((ipo) => {
      const gmpInfo = parseGmpInfo(ipo.gmp);
      const chance = getAllotmentChance(ipo);
      const totalSubs = parseSubsMultiplier(ipo.subs || ipo.subscription);
      const retailSubs = parseSubsMultiplier(ipo.subsRetail);
      const openMs = parseIpoDateMs(ipo.date);
      const closeMs = parseIpoDateMs(ipo.closeDate);
      const allotMs = parseIpoDateMs(ipo.allotmentDate);

      const isActionable =
        ipo.status === "Live" || ipo.status === "Closing Today" || ipo.status === "Upcoming";
      const statusBoost =
        ipo.status === "Closing Today"
          ? 20
          : ipo.status === "Live"
            ? 15
            : ipo.status === "Upcoming"
              ? 8
              : -50;
      const oddsBonus = chance.pct !== null ? Math.min(20, chance.pct * 0.25) : 5;
      const priorityScore = gmpInfo.percent * 2 + oddsBonus + statusBoost;

      return {
        ...ipo,
        gmpInfo,
        chance,
        totalSubs,
        retailSubs,
        openMs,
        closeMs,
        allotMs,
        isActionable,
        priorityScore,
      };
    });

    if (compareSort === "DATE") {
      return [...enriched].sort((a, b) => {
        const aTime = a.allotMs ?? a.closeMs ?? a.openMs ?? Number.MAX_SAFE_INTEGER;
        const bTime = b.allotMs ?? b.closeMs ?? b.openMs ?? Number.MAX_SAFE_INTEGER;
        if (aTime !== bTime) return aTime - bTime;
        return b.priorityScore - a.priorityScore;
      });
    }

    return [...enriched].sort((a, b) => b.priorityScore - a.priorityScore);
  }, [compareCandidates, selectedCompareNames, compareSort]);

  const toggleCompareSelection = (name: string) => {
    setSelectedCompareNames((prev) =>
      prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]
    );
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
        <LoadingSpinner className="w-8 h-8 text-blue-600" />
        <p className="text-xs text-secondary font-medium">
          Loading IPO Suite & Firebase data...
        </p>
      </div>
    );
  }

  return (
    <div className="w-full max-w-7xl mx-auto min-w-0 space-y-4 sm:space-y-6 animate-fade-in text-primary pb-24 sm:pb-8">
      {/* 1. COCKPIT HERO CARD */}
      <div className="rounded-2xl bg-surface border border-default overflow-hidden shadow-sm">
        <div className="h-1 w-full bg-emerald-600" />
        <div className="p-4 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3 sm:gap-4 min-w-0 flex-1">
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center shrink-0 text-emerald-600 dark:text-emerald-400">
              <i className="las la-landmark text-xl sm:text-2xl"></i>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg sm:text-2xl font-extrabold tracking-tight text-primary">
                  IPO &amp; Multi-PAN Tracker
                </h1>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 mr-1.5"></span>
                  Live Registrar Sync
                </span>
              </div>
              <p className="text-xs sm:text-sm text-secondary mt-1 max-w-2xl">
                Track family PAN applications, check live allotments across Link Intime, KFintech &amp; Bigshare, and log listing gains.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2.5 w-full lg:w-auto shrink-0">
            <Button
              onClick={() => openAllotmentPage()}
              variant="primary"
              className="w-full sm:w-auto py-2.5 px-4 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 whitespace-nowrap"
            >
              <i className="las la-poll-h text-base"></i>
              <span>Multi-PAN Checker</span>
            </Button>

            <Button
              onClick={() => handleOpenAddModal()}
              variant="outline"
              className="w-full sm:w-auto py-2.5 px-4 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap"
            >
              <i className="las la-plus text-base"></i>
              <span>Log Application</span>
            </Button>
          </div>
        </div>
      </div>

      {/* 2. EXECUTIVE STATS STRIP */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4 min-w-0">
        <div
          className={`p-3.5 sm:p-5 rounded-2xl bg-surface border border-default border-t-2 flex flex-col justify-between min-w-0 ${
            stats.realizedPnL >= 0 ? "border-t-emerald-500" : "border-t-rose-500"
          }`}
        >
          <div className="flex items-center justify-between text-muted text-[10px] sm:text-[11px] uppercase font-bold tracking-wider mb-1.5">
            <span className="truncate">Realized P&amp;L</span>
            <i className="las la-wallet text-base text-blue-600 dark:text-blue-400 shrink-0"></i>
          </div>
          <div className="min-w-0">
            <p
              className={`text-lg sm:text-2xl font-mono font-extrabold truncate ${
                stats.realizedPnL >= 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-rose-600 dark:text-rose-400"
              }`}
            >
              {stats.realizedPnL >= 0 ? "+" : ""}₹
              {stats.realizedPnL.toLocaleString("en-IN")}
            </p>
            <p className="text-[11px] text-secondary mt-1 truncate">From sold allotments</p>
          </div>
        </div>

        <div className="p-3.5 sm:p-5 rounded-2xl bg-surface border border-default border-t-2 border-t-blue-500 flex flex-col justify-between min-w-0">
          <div className="flex items-center justify-between text-muted text-[10px] sm:text-[11px] uppercase font-bold tracking-wider mb-1.5">
            <span className="truncate">Capital Applied</span>
            <i className="las la-coins text-base text-blue-600 dark:text-blue-400 shrink-0"></i>
          </div>
          <div className="min-w-0">
            <p className="text-lg sm:text-2xl font-mono font-extrabold text-primary truncate">
              ₹{stats.totalCapital.toLocaleString("en-IN")}
            </p>
            <p className="text-[11px] text-secondary mt-1 truncate">
              Across {stats.totalApplied} application{stats.totalApplied !== 1 ? "s" : ""}
            </p>
          </div>
        </div>

        <div className="p-3.5 sm:p-5 rounded-2xl bg-surface border border-default border-t-2 border-t-emerald-500 flex flex-col justify-between min-w-0">
          <div className="flex items-center justify-between text-muted text-[10px] sm:text-[11px] uppercase font-bold tracking-wider mb-1.5">
            <span className="truncate">Allotment Rate</span>
            <i className="las la-bullseye text-base text-emerald-600 dark:text-emerald-400 shrink-0"></i>
          </div>
          <div className="min-w-0">
            <div className="flex items-baseline gap-1.5 flex-wrap">
              <p className="text-lg sm:text-2xl font-mono font-extrabold text-emerald-600 dark:text-emerald-400">
                {stats.hitRate}%
              </p>
              <span className="text-xs text-muted font-mono">
                ({stats.allotted}/{stats.totalApplied})
              </span>
            </div>
            <p className="text-[11px] text-secondary mt-1 truncate">Success ratio</p>
          </div>
        </div>

        <div className="p-3.5 sm:p-5 rounded-2xl bg-surface border border-default border-t-2 border-t-amber-500 flex flex-col justify-between min-w-0">
          <div className="flex items-center justify-between text-muted text-[10px] sm:text-[11px] uppercase font-bold tracking-wider mb-1.5">
            <span className="truncate">Saved PANs</span>
            <i className="las la-id-card text-base text-amber-600 dark:text-amber-400 shrink-0"></i>
          </div>
          <div className="min-w-0">
            <div className="flex items-baseline gap-1.5">
              <p className="text-lg sm:text-2xl font-mono font-extrabold text-primary">
                {savedPans.length}
              </p>
              <span className="text-xs text-muted">accounts</span>
            </div>
            <p className="text-[11px] text-secondary mt-1 truncate">Family &amp; personal PANs</p>
          </div>
        </div>
      </div>

      {/* Saved PANs Quick Bar */}
      {savedPans.length > 0 && (
        <div className="rounded-2xl bg-surface border border-default px-3.5 sm:px-4 py-3 flex flex-wrap items-center justify-between gap-2.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted mr-1">
              Saved PANs:
            </span>
            {savedPans.slice(0, 6).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => openAllotmentPage(undefined, p.pan)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-base border border-subtle hover:border-blue-500/40 text-xs transition-colors cursor-pointer"
                title={`Check allotment for ${p.name} (${p.pan})`}
              >
                <span className="font-semibold text-primary">{p.name}</span>
                <span className="font-mono text-[11px] text-muted">
                  {p.pan.slice(0, 5)}•••{p.pan.slice(-2)}
                </span>
              </button>
            ))}
            {savedPans.length > 6 && (
              <span className="text-xs text-secondary font-medium">
                +{savedPans.length - 6} more
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => openAllotmentPage()}
            className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer shrink-0"
          >
            Manage &amp; Check All →
          </button>
        </div>
      )}

      {/* 3. SEGMENTED PILL TABS & SEARCH BAR */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1 min-w-0 w-full">
        <div className="w-full lg:w-auto max-w-full min-w-0 bg-surface border border-default rounded-2xl p-1.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setActiveTab("APPLICATIONS")}
            className={`py-2 px-3.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-2 whitespace-nowrap cursor-pointer ${activeTab === "APPLICATIONS"
                ? "bg-blue-600 text-white shadow-sm"
                : "text-secondary hover:text-primary hover:bg-elevated"
              }`}
          >
            <i className="las la-file-alt text-sm"></i>
            <span>My Applications</span>
            <span className={`text-[10px] px-1.5 rounded-full font-bold ${activeTab === "APPLICATIONS" ? "bg-white/20 text-white" : "bg-elevated border border-subtle text-secondary"}`}>
              {myApplications.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("UPCOMING")}
            className={`py-2 px-3.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-2 whitespace-nowrap cursor-pointer ${activeTab === "UPCOMING"
                ? "bg-blue-600 text-white shadow-sm"
                : "text-secondary hover:text-primary hover:bg-elevated"
              }`}
          >
            <i className="las la-fire text-sm"></i>
            <span>Live &amp; Upcoming</span>
            {upcomingIpos.length > 0 && (
              <span className={`text-[10px] px-1.5 rounded-full font-bold ${activeTab === "UPCOMING" ? "bg-white/20 text-white" : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"}`}>
                {upcomingIpos.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("COMPARE")}
            className={`py-2 px-3.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-2 whitespace-nowrap cursor-pointer ${activeTab === "COMPARE"
                ? "bg-blue-600 text-white shadow-sm"
                : "text-secondary hover:text-primary hover:bg-elevated"
              }`}
          >
            <i className="las la-balance-scale text-sm"></i>
            <span>Compare &amp; Priority</span>
            {selectedCompareNames.length > 0 && (
              <span className={`text-[10px] px-1.5 rounded-full font-bold ${activeTab === "COMPARE" ? "bg-white/20 text-white" : "bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20"}`}>
                {selectedCompareNames.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("LISTED")}
            className={`py-2 px-3.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-2 whitespace-nowrap cursor-pointer ${activeTab === "LISTED"
                ? "bg-blue-600 text-white shadow-sm"
                : "text-secondary hover:text-primary hover:bg-elevated"
              }`}
          >
            <i className="las la-chart-bar text-sm"></i>
            <span>Listed Tracker</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("NEWS")}
            className={`py-2 px-3.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-2 whitespace-nowrap cursor-pointer ${activeTab === "NEWS"
                ? "bg-blue-600 text-white shadow-sm"
                : "text-secondary hover:text-primary hover:bg-elevated"
              }`}
          >
            <i className="las la-newspaper text-sm"></i>
            <span>News</span>
            {ipoNews.length > 0 && (
              <span className={`text-[10px] px-1.5 rounded-full font-bold ${activeTab === "NEWS" ? "bg-white/20 text-white" : "bg-elevated border border-subtle text-secondary"}`}>
                {ipoNews.length}
              </span>
            )}
          </button>
        </div>

        {/* Search Bar & Market Filter */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full lg:w-auto min-w-0">
          <div className="relative flex-1 md:w-64 min-w-0">
            <i className="las la-search absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm"></i>
            <input
              type="text"
              placeholder="Search company or PAN..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-surface border border-default rounded-xl pl-9 pr-3 py-2 sm:py-1.5 text-xs text-primary placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-blue-500 transition-colors"
            />
          </div>

          {(activeTab === "UPCOMING" || activeTab === "LISTED") && (
            <div className="flex bg-elevated p-0.5 rounded-lg border border-default text-xs font-semibold shrink-0 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setIpoCategory("MAINBOARD")}
                className={`px-2.5 py-1 rounded-md transition-all ${ipoCategory === "MAINBOARD"
                    ? "bg-surface text-blue-600 dark:text-blue-400 shadow-xs"
                    : "text-secondary hover:text-primary"
                  }`}
              >
                Mainboard
              </button>
              <button
                type="button"
                onClick={() => setIpoCategory("SME")}
                className={`px-2.5 py-1 rounded-md transition-all ${ipoCategory === "SME"
                    ? "bg-surface text-blue-600 dark:text-blue-400 shadow-xs"
                    : "text-secondary hover:text-primary"
                  }`}
              >
                SME
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 4. TAB CONTENTS */}

      {/* === TAB 1: MY APPLICATIONS === */}
      {activeTab === "APPLICATIONS" && (
        <div className="space-y-4">
          {/* Sub-filter pills */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-xs w-full sm:w-auto min-w-0">
              {(
                [
                  { key: "ALL", label: "All" },
                  { key: "APPLIED", label: "Applied (Pending)" },
                  { key: "ALLOTTED", label: "Allotted" },
                  { key: "SOLD", label: "Sold (P&L Logged)" },
                ] as const
              ).map((f) => (
                <button
                  key={f.key}
                  onClick={() => setAppFilter(f.key)}
                  className={`px-3 py-1.5 sm:py-1 rounded-lg font-semibold transition-all border whitespace-nowrap shrink-0 ${appFilter === f.key
                      ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                      : "bg-surface text-secondary border-default hover:border-slate-300 dark:hover:border-zinc-700"
                    }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <span className="text-xs text-secondary shrink-0">
              Showing {filteredApplications.length} of {myApplications.length}
            </span>
          </div>

          {filteredApplications.length === 0 ? (
            <div className="p-8 sm:p-12 text-center rounded-2xl bg-surface border border-default border-dashed space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center text-2xl mx-auto border border-blue-500/20">
                <i className="las la-rocket"></i>
              </div>
              <h3 className="text-base font-bold text-primary">
                No Applications Found
              </h3>
              <p className="text-xs text-secondary max-w-sm mx-auto">
                {myApplications.length === 0
                  ? "You haven't logged any IPO applications yet. Use the Live Allotment Checker to scan and sync your applications with 1 click."
                  : "No applications match your active filter."}
              </p>
              <div className="flex flex-col xs:flex-row items-stretch xs:items-center justify-center gap-2 pt-1">
                <Button
                  onClick={() => openAllotmentPage()}
                  className="text-xs py-2 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold"
                >
                  <i className="las la-poll-h mr-1.5"></i> Open Allotment Checker
                </Button>
                <Button
                  onClick={() => handleOpenAddModal()}
                  variant="outline"
                  className="text-xs py-2 px-4 rounded-xl font-bold"
                >
                  <i className="las la-plus mr-1.5"></i> Log Application
                </Button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4">
              {filteredApplications.map((app) => {
                const isAllotted = app.status === "Allotted";
                const isRejected = app.status === "Rejected";

                return (
                  <div
                    key={app.id}
                    className={`p-4 rounded-2xl bg-surface border transition-all flex flex-col justify-between shadow-xs hover:shadow-md ${isAllotted
                        ? "border-emerald-500/50 dark:border-emerald-500/40"
                        : "border-default hover:border-blue-500/50"
                      }`}
                  >
                    <div>
                      {/* Card Header */}
                      <div className="flex items-start justify-between gap-2.5 mb-3">
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <div
                            className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-sm shrink-0 border ${isAllotted
                                ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
                                : "bg-elevated border-default text-blue-600 dark:text-blue-400"
                              }`}
                          >
                            {app.ipo_name.charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0 flex-1">
                            {/* Company Name with 100% Guaranteed High-Contrast Colors */}
                            <Link
                              href={`/dashboard/ipos/${encodeURIComponent(app.symbol || app.ipo_name)}`}
                              style={{ color: "var(--text-primary)" }}
                              className="font-bold text-sm sm:text-base leading-tight hover:!text-blue-600 dark:hover:!text-blue-400 transition-colors line-clamp-2 block"
                            >
                              {app.ipo_name}
                            </Link>
                            <p className="text-[11px] font-mono text-secondary mt-0.5 flex items-center gap-1.5 flex-wrap">
                              <span className="font-medium text-slate-800 dark:text-zinc-200">
                                {app.applied_account_name || "Self"}
                              </span>
                              {app.pan_number && (
                                <span className="text-[10px] bg-elevated text-slate-700 dark:text-zinc-300 px-1.5 py-0.2 rounded border border-default font-bold">
                                  {app.pan_number}
                                </span>
                              )}
                            </p>
                          </div>
                        </div>

                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase tracking-wider border shrink-0 ${isAllotted
                              ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                              : isRejected
                                ? "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20"
                                : "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20"
                            }`}
                        >
                          {app.status === "Rejected"
                            ? "NOT ALLOTTED"
                            : app.status}
                        </span>
                      </div>

                      {/* Application Metrics */}
                      <div className="grid grid-cols-3 gap-2 py-2.5 px-3 rounded-xl bg-elevated border border-default text-xs mb-3">
                        <div className="min-w-0">
                          <span className="text-[10px] text-secondary uppercase font-bold block truncate">
                            Applied Date
                          </span>
                          <span className="font-semibold text-primary block truncate">
                            {new Date(app.application_date).toLocaleDateString(
                              "en-US",
                              { month: "short", day: "numeric" }
                            )}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <span className="text-[10px] text-secondary uppercase font-bold block truncate">
                            Lots Applied
                          </span>
                          <span className="font-semibold text-primary block truncate">
                            {app.lots_applied || 1} Lot
                          </span>
                        </div>
                        <div className="min-w-0">
                          <span className="text-[10px] text-secondary uppercase font-bold block truncate">
                            Investment
                          </span>
                          <span className="font-mono font-bold text-primary block truncate">
                            ₹{app.total_amount?.toLocaleString() || "--"}
                          </span>
                        </div>
                      </div>

                      {/* Allotment & P&L Info (If Allotted) */}
                      {isAllotted && (
                        <div className="p-3 rounded-xl bg-emerald-500/5 dark:bg-emerald-950/20 border border-emerald-500/20 text-xs space-y-2 mb-3">
                          <div className="flex justify-between items-center gap-2 flex-wrap">
                            <span className="text-slate-600 dark:text-zinc-300 font-medium">
                              Allotted Shares:
                            </span>
                            <span className="font-bold text-emerald-600 dark:text-emerald-400 font-mono">
                              {(app.lot_size || 1) * (app.lots_allotted || 1)} Shares
                              {app.offer_price ? ` @ ₹${app.offer_price}` : ""}
                            </span>
                          </div>

                          {app.is_sold && app.profit_loss !== undefined ? (
                            <div className="pt-2 border-t border-emerald-500/20 flex justify-between items-center">
                              <div>
                                <span className="text-[10px] uppercase font-bold text-muted block">
                                  Realized P&L
                                </span>
                                <span className="text-[11px] text-secondary">
                                  Sold @ ₹{app.sell_price}
                                </span>
                              </div>
                              <span
                                className={`font-mono font-extrabold text-sm ${app.profit_loss >= 0
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : "text-rose-600"
                                  }`}
                              >
                                {app.profit_loss >= 0 ? "+" : ""}₹
                                {app.profit_loss.toLocaleString()}
                              </span>
                            </div>
                          ) : (
                            <div className="pt-1.5 flex justify-end">
                              <button
                                type="button"
                                onClick={() => {
                                  setSellTargetApp(app);
                                  setSellFormData({
                                    sell_price: (app.offer_price || 100) * 1.3,
                                    sell_date: new Date().toISOString().split("T")[0],
                                    taxes_and_charges: 25,
                                    account_id: app.allotted_account_id || (userAccounts[0]?.id || ""),
                                  });
                                  setIsSellModalOpen(true);
                                }}
                                className="w-full py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs transition-colors"
                              >
                                <i className="las la-hand-holding-usd text-sm"></i>
                                <span>Record Exit / Sell P&L</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Card Actions */}
                    <div className="pt-3 border-t border-default flex items-center justify-between gap-2 flex-wrap text-xs">
                      {app.status === "Pending" ? (
                        <button
                          onClick={() => openAllotmentPage(app.ipo_name, app.pan_number)}
                          className="text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 font-bold flex items-center gap-1 transition-colors min-h-[36px] cursor-pointer"
                        >
                          <i className="las la-poll-h text-sm"></i> Check Registrar
                        </button>
                      ) : (
                        <Link
                          href={`/dashboard/ipos/${encodeURIComponent(app.symbol || app.ipo_name)}`}
                          className="text-secondary hover:text-primary font-semibold flex items-center gap-1 transition-colors min-h-[36px]"
                        >
                          <i className="las la-info-circle text-sm"></i> Details
                        </Link>
                      )}

                      <div className="flex items-center gap-3 text-secondary ml-auto">
                        <button
                          onClick={() => handleOpenEditModal(app)}
                          className="hover:text-primary transition-colors flex items-center gap-1 p-1 font-semibold"
                        >
                          <i className="las la-edit"></i> Edit
                        </button>

                        <button
                          onClick={() => handleDelete(app.id)}
                          className="hover:text-rose-600 p-1 transition-colors flex items-center gap-1 font-semibold"
                        >
                          <i className="las la-trash"></i> Delete
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* === TAB 2B: COMPARE & PRIORITY PLANNER === */}
      {activeTab === "COMPARE" && (
        <div className="space-y-4 w-full min-w-0">
          {/* Controls Bar */}
          <div className="rounded-2xl bg-surface border border-default p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-extrabold text-primary flex items-center gap-2">
                  <i className="las la-balance-scale text-blue-600 dark:text-blue-400 text-lg"></i>
                  <span>IPO Comparison &amp; First-Priority Planner</span>
                </h2>
                <p className="text-[11px] sm:text-xs text-secondary mt-0.5">
                  Compare GMP, live subscription, allotment chances &amp; allotment dates so you know which IPO to apply first with the same capital.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {/* Category Filter */}
                <div className="flex bg-elevated p-0.5 rounded-lg border border-default text-[11px] font-semibold">
                  {(["ALL", "MAINBOARD", "SME"] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCompareCategory(cat)}
                      className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                        compareCategory === cat
                          ? "bg-surface text-primary shadow-xs border border-default"
                          : "text-secondary hover:text-primary"
                      }`}
                    >
                      {cat === "ALL" ? "All" : cat === "MAINBOARD" ? "Mainboard" : "SME"}
                    </button>
                  ))}
                </div>

                {/* Sort Switcher */}
                <div className="flex bg-elevated p-0.5 rounded-lg border border-default text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setCompareSort("PRIORITY")}
                    className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                      compareSort === "PRIORITY"
                        ? "bg-blue-600 text-white shadow-xs"
                        : "text-secondary hover:text-primary"
                    }`}
                  >
                    First Priority
                  </button>
                  <button
                    type="button"
                    onClick={() => setCompareSort("DATE")}
                    className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                      compareSort === "DATE"
                        ? "bg-blue-600 text-white shadow-xs"
                        : "text-secondary hover:text-primary"
                    }`}
                  >
                    By Allotment Date
                  </button>
                </div>
              </div>
            </div>

            {/* Quick Multi-Select Picker Chips */}
            {compareCandidates.length > 0 && (
              <div className="pt-2 border-t border-default space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-bold uppercase tracking-wider text-muted">
                    Select 2+ IPOs to compare head-to-head ({selectedCompareNames.length > 0 ? `${selectedCompareNames.length} selected` : "showing all"}):
                  </span>
                  {selectedCompareNames.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedCompareNames([])}
                      className="text-blue-600 dark:text-blue-400 font-semibold hover:underline cursor-pointer shrink-0"
                    >
                      Clear selection
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                  {compareCandidates.map((ipo) => {
                    const isPicked = selectedCompareNames.includes(ipo.name);
                    return (
                      <button
                        key={ipo.name}
                        type="button"
                        onClick={() => toggleCompareSelection(ipo.name)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap border transition-all cursor-pointer shrink-0 flex items-center gap-1.5 ${
                          isPicked
                            ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                            : "bg-base text-primary border-default hover:border-blue-500/50"
                        }`}
                      >
                        <i className={`las ${isPicked ? "la-check-circle" : "la-plus-circle"} text-xs`}></i>
                        <span>{ipo.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {comparedIpos.length === 0 ? (
            <div className="p-8 text-center rounded-2xl bg-surface border border-default border-dashed text-xs text-secondary">
              No active or upcoming IPOs match your current filter.
            </div>
          ) : (
            <>
              {/* Priority & Date-Wise Comparison Cards (Mobile + Tablet + Quick Scan) */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4">
                {comparedIpos.map((ipo, idx) => {
                  const isFirstPriority = compareSort === "PRIORITY" && idx === 0 && ipo.isActionable;
                  const isLive = ipo.status === "Live";
                  const isClosing = ipo.status === "Closing Today";
                  const isUpcoming = ipo.status === "Upcoming";
                  const isAllotmentOut = ipo.status === "Allotment Out";
                  const hasPositiveGmp = ipo.gmpInfo.rupees > 0 || ipo.gmpInfo.percent > 0;
                  const hasNegativeGmp = ipo.gmpInfo.rupees < 0 || ipo.gmpInfo.percent < 0;

                  // Capital rotation check against the #1 priority IPO
                  const topIpo = comparedIpos[0];
                  let rotationNote: { text: string; freeInTime: boolean } | null = null;
                  if (idx > 0 && topIpo?.allotMs && ipo.closeMs) {
                    if (topIpo.allotMs < ipo.closeMs) {
                      rotationNote = {
                        text: `Funds from #1 (${topIpo.allotmentDate}) free before close (${ipo.closeDate})`,
                        freeInTime: true,
                      };
                    } else {
                      rotationNote = {
                        text: `Overlaps with #1 (${topIpo.name}) — needs separate capital`,
                        freeInTime: false,
                      };
                    }
                  }

                  return (
                    <div
                      key={ipo.name + idx}
                      className={`p-4 rounded-2xl bg-surface border flex flex-col justify-between transition-all shadow-xs min-w-0 ${
                        isFirstPriority
                          ? "border-emerald-500 ring-1 ring-emerald-500/30"
                          : "border-default hover:border-blue-500/50"
                      }`}
                    >
                      <div className="space-y-3">
                        {/* Rank + Status Header */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <span
                              className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold uppercase tracking-wider shrink-0 border ${
                                isFirstPriority
                                  ? "bg-emerald-600 text-white border-emerald-600"
                                  : "bg-elevated text-primary border-default"
                              }`}
                            >
                              {isFirstPriority ? "#1 First Priority" : `#${idx + 1}`}
                            </span>
                            <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-elevated text-secondary border border-default shrink-0">
                              {ipo.exchange === "SME" || ipo.name?.includes("SME") ? "SME" : "Mainboard"}
                            </span>
                          </div>

                          <span
                            className={`inline-flex items-center rounded-lg px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider whitespace-nowrap border shrink-0 ${
                              isLive
                                ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                                : isClosing
                                  ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20"
                                  : isUpcoming
                                    ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20"
                                    : isAllotmentOut
                                      ? "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20"
                                      : "bg-elevated text-secondary border-default"
                            }`}
                          >
                            {isUpcoming ? "Upcoming" : ipo.status === "Allotment Awaited" ? "Closed" : ipo.status}
                          </span>
                        </div>

                        {/* Company Title */}
                        <div className="min-w-0">
                          <Link
                            href={`/dashboard/ipos/${encodeURIComponent(ipo.symbol || ipo.name)}`}
                            style={{ color: "var(--text-primary)" }}
                            className="font-bold text-sm sm:text-base hover:!text-blue-600 dark:hover:!text-blue-400 transition-colors line-clamp-2 block"
                          >
                            {ipo.name}
                          </Link>
                          <p className="text-[11px] text-secondary mt-0.5">
                            Min:{" "}
                            <strong className="font-mono text-primary">
                              {ipo.minAmount ? `₹${ipo.minAmount.toLocaleString("en-IN")}` : "TBA"}
                            </strong>
                            {ipo.minLot ? ` (${ipo.minLot})` : ""} &bull; Size:{" "}
                            <strong className="font-mono text-primary">
                              {ipo.issueSize || "TBA"}
                            </strong>
                          </p>
                        </div>

                        {/* Core Comparison Metrics */}
                        <div className="grid grid-cols-3 gap-2 p-2.5 rounded-xl bg-elevated border border-default text-xs">
                          <div className="min-w-0">
                            <span className="text-[10px] text-secondary uppercase font-bold block truncate">
                              GMP (Est.)
                            </span>
                            <span
                              className={`font-mono font-extrabold block truncate ${
                                hasPositiveGmp
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : hasNegativeGmp
                                    ? "text-rose-600 dark:text-rose-400"
                                    : "text-secondary"
                              }`}
                            >
                              {ipo.gmp || "₹0 (0%)"}
                            </span>
                          </div>

                          <div className="min-w-0">
                            <span className="text-[10px] text-secondary uppercase font-bold block truncate">
                              Subscription
                            </span>
                            <span className="font-semibold text-primary block truncate">
                              {isUpcoming
                                ? "Not Opened"
                                : ipo.status === "Allotment Awaited" || ipo.status === "Closed"
                                  ? `Closed (${ipo.subs || "0x"})`
                                  : ipo.subsRetail && ipo.subsRetail !== "--"
                                    ? `R: ${ipo.subsRetail}`
                                    : ipo.subs || "0.00x"}
                            </span>
                          </div>

                          <div className="min-w-0">
                            <span className="text-[10px] text-secondary uppercase font-bold block truncate">
                              Allot Chance
                            </span>
                            <span
                              className={`font-bold block truncate ${
                                ipo.chance.tone === "emerald"
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : ipo.chance.tone === "amber"
                                    ? "text-amber-600 dark:text-amber-400"
                                    : ipo.chance.tone === "rose"
                                      ? "text-rose-600 dark:text-rose-400"
                                      : "text-secondary"
                              }`}
                            >
                              {ipo.chance.label}
                            </span>
                          </div>
                        </div>

                        {/* Date & Allotment Rotation Window */}
                        <div className="p-2.5 rounded-xl bg-base border border-default text-[11px] space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-secondary">Bidding Window:</span>
                            <span className="font-semibold text-primary">
                              {ipo.date !== "TBA" ? ipo.date : "TBA"} → {ipo.closeDate !== "TBA" ? ipo.closeDate : "TBA"}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-secondary">Allotment Date:</span>
                            <span className="font-bold text-primary">
                              {ipo.allotmentDate && ipo.allotmentDate !== "TBA" ? ipo.allotmentDate : "TBA"}
                            </span>
                          </div>
                          {rotationNote && (
                            <p
                              className={`text-[10px] font-semibold pt-1 border-t border-default ${
                                rotationNote.freeInTime
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-amber-600 dark:text-amber-400"
                              }`}
                            >
                              <i className={`las ${rotationNote.freeInTime ? "la-sync" : "la-exclamation-triangle"} mr-1`}></i>
                              {rotationNote.text}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Card Actions */}
                      <div className="pt-3 mt-3 border-t border-default flex items-center gap-2">
                        {isAllotmentOut && (
                          <Button
                            variant="outline"
                            onClick={() => openAllotmentPage(ipo.name)}
                            className="flex-1 py-1.5 text-xs rounded-xl flex items-center justify-center gap-1 bg-surface border-default text-primary hover:border-blue-500 min-h-[38px]"
                          >
                            <i className="las la-poll-h text-sm"></i>
                            <span>Check Allotment</span>
                          </Button>
                        )}

                        {(isLive || isClosing) ? (
                          <Button
                            onClick={() => handleOpenAddModal(ipo)}
                            className="flex-1 py-1.5 text-xs bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl flex items-center justify-center gap-1 min-h-[38px]"
                          >
                            <i className="las la-plus text-sm"></i>
                            <span>Log Bid</span>
                          </Button>
                        ) : isUpcoming ? (
                          <div
                            className="flex-1 py-1.5 px-3 text-xs rounded-xl border border-default bg-elevated text-secondary font-semibold flex items-center justify-center gap-1.5 min-h-[38px] cursor-not-allowed opacity-85"
                          >
                            <i className="las la-clock text-sm"></i>
                            <span>Not Opened</span>
                          </div>
                        ) : (
                          <Link
                            href={`/dashboard/ipos/${encodeURIComponent(ipo.symbol || ipo.name)}`}
                            className="flex-1 py-1.5 text-xs rounded-xl border border-default bg-elevated text-primary hover:bg-surface font-semibold flex items-center justify-center gap-1 min-h-[38px]"
                          >
                            <i className="las la-external-link-alt text-sm"></i>
                            <span>View Details</span>
                          </Link>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* === TAB 2 & 3: MARKET OVERVIEW (LIVE / UPCOMING & LISTED) === */}
      {(activeTab === "UPCOMING" || activeTab === "LISTED") && (
        <div className="space-y-4">
          <div className="flex items-center justify-between text-xs text-secondary px-1">
            <span>
              Showing {marketIpos.length} {ipoCategory}{" "}
              {activeTab === "UPCOMING" ? "Live & Upcoming" : "Listed"} issues
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4">
            {marketIpos.map((ipo, idx) => {
              const isLive = ipo.status === "Live";
              const isClosing = ipo.status === "Closing Today";
              const isUpcoming = ipo.status === "Upcoming";
              const isAllotmentOut = ipo.status === "Allotment Out";
              const gmpParsed = parseGmpInfo(ipo.gmp);
              const hasGmp = gmpParsed.rupees > 0 || gmpParsed.percent > 0;
              const hasNegGmp = gmpParsed.rupees < 0 || gmpParsed.percent < 0;

              return (
                <div
                  key={idx}
                  className="p-4 rounded-2xl bg-surface border border-default hover:border-blue-500/50 shadow-xs hover:shadow-md transition-all flex flex-col justify-between group"
                >
                  <div>
                    {/* Header */}
                    <div className="flex items-start justify-between gap-2.5 mb-3">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div className="w-10 h-10 rounded-xl bg-elevated border border-default flex items-center justify-center font-bold text-sm text-blue-600 dark:text-blue-400 shrink-0">
                          {ipo.name.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <Link
                            href={`/dashboard/ipos/${encodeURIComponent(ipo.symbol || ipo.name)}`}
                            style={{ color: "var(--text-primary)" }}
                            className="font-bold text-sm sm:text-base leading-tight group-hover:!text-blue-600 dark:group-hover:!text-blue-400 transition-colors line-clamp-2 block"
                          >
                            {ipo.name}
                          </Link>
                          <p className="text-[11px] text-secondary mt-0.5 flex items-center gap-1.5 truncate">
                            <i className="las la-calendar text-xs"></i>
                            <span>
                              {ipo.date !== "TBA" ? ipo.date : "Dates TBA"}
                              {ipo.closeDate && ipo.closeDate !== "TBA"
                                ? ` - ${ipo.closeDate}`
                                : ""}
                            </span>
                          </p>
                        </div>
                      </div>

                      <span
                        className={`inline-flex items-center rounded-lg px-2 py-1 text-[10px] font-bold uppercase tracking-wider whitespace-nowrap border shrink-0 ${isLive
                            ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                            : isClosing
                              ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20 animate-pulse"
                              : isAllotmentOut
                                ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20"
                                : "bg-elevated text-slate-700 dark:text-zinc-300 border-default"
                          }`}
                      >
                        {isLive ? (
                          <span className="flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>{" "}
                            Live
                          </span>
                        ) : (
                          ipo.status || "Upcoming"
                        )}
                      </span>
                    </div>

                    {/* Metrics Grid */}
                    <div className="grid grid-cols-3 gap-2 py-2.5 px-3 rounded-xl bg-elevated border border-default text-xs mb-3">
                      <div>
                        <span className="text-[10px] text-secondary uppercase font-bold block">
                          {activeTab === "LISTED" ? "Issue Price" : "Price Band"}
                        </span>
                        <span className="font-semibold text-primary truncate block">
                          {ipo.priceRange || ipo.issuePrice || "TBA"}
                        </span>
                      </div>

                      <div>
                        <span className="text-[10px] text-secondary uppercase font-bold block">
                          {activeTab === "LISTED" ? "Listing Gain" : "GMP (Est.)"}
                        </span>
                        <span
                          className={`font-bold font-mono truncate block ${hasGmp
                              ? "text-emerald-600 dark:text-emerald-400"
                              : hasNegGmp
                                ? "text-rose-600 dark:text-rose-400"
                                : "text-secondary"
                            }`}
                        >
                          {ipo.gmp || ipo.listingGain || "--"}
                        </span>
                      </div>

                      <div>
                        <span className="text-[10px] text-secondary uppercase font-bold block">
                          {activeTab === "LISTED" ? "Current LTP" : "Subscription"}
                        </span>
                        <span className="font-semibold text-primary truncate block">
                          {activeTab === "LISTED"
                            ? ipo.currentLtp || "--"
                            : isUpcoming
                              ? "Not Opened"
                              : ipo.status === "Allotment Awaited" || ipo.status === "Closed"
                                ? `Closed (${ipo.subs || "0x"})`
                                : ipo.subscription || ipo.subs || "0.00x"}
                        </span>
                      </div>
                    </div>

                    {/* Secondary Details */}
                    {activeTab === "UPCOMING" ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-secondary mb-3 px-1">
                        <span>
                          Min:{" "}
                          <strong className="text-primary font-mono">
                            {ipo.minAmount ? `₹${ipo.minAmount.toLocaleString()}` : "TBA"}
                          </strong>
                          {ipo.minLot ? ` (${ipo.minLot})` : ""}
                          {ipo.issueSize ? (
                            <>
                              {" "}&bull; Size:{" "}
                              <strong className="text-primary font-mono">{ipo.issueSize}</strong>
                            </>
                          ) : null}
                        </span>
                        {(() => {
                          const ch = getAllotmentChance(ipo);
                          return (
                            <span
                              className={`font-bold ${
                                ch.tone === "emerald"
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : ch.tone === "amber"
                                    ? "text-amber-600 dark:text-amber-400"
                                    : ch.tone === "rose"
                                      ? "text-rose-600 dark:text-rose-400"
                                      : "text-secondary"
                              }`}
                            >
                              Chance: {ch.pct !== null ? `${ch.pct >= 10 ? ch.pct.toFixed(0) : ch.pct.toFixed(1)}%` : ch.label}
                            </span>
                          );
                        })()}
                      </div>
                    ) : ipo.issueSize ? (
                      <div className="flex items-center justify-between text-[11px] text-secondary mb-3 px-1">
                        <span>
                          Issue Size:{" "}
                          <strong className="text-primary font-mono">{ipo.issueSize}</strong>
                        </span>
                        {ipo.minLot ? (
                          <span>
                            Lot: <strong className="text-primary">{ipo.minLot} shares</strong>
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  {/* Card Action Controls */}
                  <div className="pt-3 border-t border-default flex items-center gap-2">
                    {isAllotmentOut && (
                      <Button
                        variant="outline"
                        onClick={() => openAllotmentPage(ipo.name)}
                        className="flex-1 py-1.5 text-xs rounded-xl flex items-center justify-center gap-1 bg-surface border-default text-primary hover:border-blue-500 min-h-[38px]"
                      >
                        <i className="las la-poll-h text-sm"></i>
                        <span>Check Allotment</span>
                      </Button>
                    )}

                    {(isLive || isClosing) ? (
                      <Button
                        onClick={() => handleOpenAddModal(ipo)}
                        className="flex-1 py-1.5 text-xs bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl flex items-center justify-center gap-1 min-h-[38px]"
                      >
                        <i className="las la-plus text-sm"></i>
                        <span>Log Bid</span>
                      </Button>
                    ) : isUpcoming ? (
                      <div
                        className="flex-1 py-1.5 px-3 text-xs rounded-xl border border-default bg-elevated text-secondary font-semibold flex items-center justify-center gap-1.5 min-h-[38px] cursor-not-allowed opacity-85"
                      >
                        <i className="las la-clock text-sm"></i>
                        <span>Not Opened</span>
                      </div>
                    ) : (
                      <Link
                        href={`/dashboard/ipos/${encodeURIComponent(ipo.symbol || ipo.name)}`}
                        className="flex-1 py-1.5 text-xs rounded-xl border border-default bg-elevated text-primary hover:bg-surface font-semibold flex items-center justify-center gap-1 min-h-[38px]"
                      >
                        <i className="las la-info-circle text-sm"></i>
                        <span>View Details</span>
                      </Link>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* === TAB 4: IPO NEWS & BUZZ === */}
      {activeTab === "NEWS" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between text-xs text-secondary px-1">
            <span>Latest IPO News & Market Updates ({ipoNews.length})</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
            {ipoNews.map((news, idx) => (
              <a
                key={idx}
                href={news.link}
                target="_blank"
                rel="noreferrer"
                className="p-4 rounded-2xl bg-surface border border-default hover:border-blue-500/50 shadow-xs hover:shadow-md transition-all flex flex-col justify-between group"
              >
                <div>
                  <h4 className="text-sm font-bold text-primary group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors line-clamp-2 leading-snug">
                    {news.title}
                  </h4>
                  {news.snippet && (
                    <p className="text-xs text-secondary mt-1.5 line-clamp-2 leading-relaxed">
                      {news.snippet}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between mt-4 pt-3 border-t border-default text-[11px] text-muted">
                  <span className="font-semibold text-blue-600 dark:text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded-md border border-blue-500/20">
                    {news.source || "Market News"}
                  </span>
                  <span>
                    {new Date(news.pubDate || Date.now()).toLocaleDateString(
                      "en-US",
                      { month: "short", day: "numeric", year: "numeric" }
                    )}
                  </span>
                </div>
              </a>
            ))}
          </div>
        </div>
      )}

      {/* 5. ADD & EDIT APPLICATION MODAL */}
      {isModalOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed inset-0 z-[999] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto animate-fade-in">
            <div className="w-full max-w-lg bg-surface border-t sm:border border-default shadow-2xl rounded-t-3xl sm:rounded-2xl flex flex-col max-h-[92vh] sm:max-h-[88vh] overflow-hidden text-primary">
              {/* Mobile Swipe Handle */}
              <div className="w-12 h-1 bg-slate-300 dark:bg-zinc-700 rounded-full mx-auto sm:hidden mt-2 mb-1 shrink-0"></div>

              <div className="p-4 sm:p-5 border-b border-default flex items-center justify-between bg-slate-50 dark:bg-zinc-900/90 shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-600 dark:text-blue-400 text-lg">
                    <i className={editId ? "las la-edit" : "las la-plus-circle"}></i>
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-primary">
                      {editId ? "Edit Application" : "Log IPO Application"}
                    </h3>
                    <p className="text-xs text-secondary">
                      {editId ? "Update bid, status, or exit P&L" : "Record new IPO bid in your Firebase portfolio"}
                    </p>
                  </div>
                </div>

                <button
                  onClick={() => {
                    setIsModalOpen(false);
                    if (typeof window !== "undefined") {
                      window.history.replaceState(null, "", window.location.pathname);
                    }
                  }}
                  className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-zinc-800 flex items-center justify-center transition-colors"
                >
                  <i className="las la-times text-lg"></i>
                </button>
              </div>

              <form
                onSubmit={handleSaveApplication}
                className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1 text-primary"
              >
                {/* 1. Quick Select From Live IPOs (when Adding new) */}
                {!editId && upcomingIpos.length > 0 && (
                  <div>
                    <label className="block text-[11px] font-bold text-secondary uppercase tracking-wider mb-1.5 flex items-center gap-1">
                      <i className="las la-fire text-orange-500"></i>
                      <span>Quick Select Active IPO:</span>
                    </label>
                    <select
                      className="w-full bg-base border border-default rounded-xl px-3 py-2 text-xs text-primary focus:outline-none focus:border-blue-500 cursor-pointer"
                      onChange={(e) => {
                        const target = upcomingIpos.find((i) => i.name === e.target.value);
                        if (target) handleOpenAddModal(target);
                      }}
                      value={formData.ipo_name}
                    >
                      <option value="">-- Choose from {upcomingIpos.length} live/upcoming IPOs --</option>
                      {upcomingIpos.map((ipo, idx) => (
                        <option key={idx} value={ipo.name}>
                          {ipo.name} ({ipo.priceRange || "TBA"})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Company Name */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 uppercase tracking-wider mb-1">
                    Company / IPO Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Swiggy Limited"
                    className="w-full bg-base border border-default rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-primary placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-blue-500 transition-colors"
                    value={formData.ipo_name}
                    onChange={(e) =>
                      setFormData({ ...formData, ipo_name: e.target.value })
                    }
                  />
                </div>

                {/* 2. Quick Select from Saved Family PANs */}
                {savedPans.length > 0 && (
                  <div>
                    <label className="block text-[11px] font-bold text-secondary uppercase tracking-wider mb-1.5 flex items-center gap-1">
                      <i className="las la-id-card text-blue-600"></i>
                      <span>Select Saved Family PAN:</span>
                    </label>
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                      {savedPans.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setFormData({
                              ...formData,
                              pan_number: p.pan,
                              applied_account_name: p.name,
                            });
                          }}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-all border ${formData.pan_number === p.pan
                              ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                              : "bg-elevated text-slate-700 dark:text-zinc-300 border-default hover:border-slate-300"
                            }`}
                        >
                          {p.name} ({p.pan})
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* PAN Number & Holder / Broker Account */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 uppercase tracking-wider mb-1">
                      PAN Number <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      maxLength={10}
                      required
                      placeholder="e.g. ABCDE1234F"
                      className="w-full bg-base border border-default rounded-xl px-3 py-2 text-xs sm:text-sm font-mono uppercase text-primary placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-blue-500 transition-colors"
                      value={formData.pan_number}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          pan_number: e.target.value.toUpperCase(),
                        })
                      }
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 uppercase tracking-wider mb-1">
                      Account / Holder Name
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Dad, Self, Dhan, Kotak"
                      className="w-full bg-base border border-default rounded-xl px-3 py-2 text-xs sm:text-sm text-primary placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-blue-500 transition-colors"
                      value={formData.applied_account_name}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          applied_account_name: e.target.value,
                        })
                      }
                    />
                  </div>
                </div>

                {/* Application Date & Status */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 uppercase tracking-wider mb-1">
                      Application Date
                    </label>
                    <input
                      type="date"
                      required
                      className="w-full bg-base border border-default rounded-xl px-3 py-2 text-xs sm:text-sm text-primary focus:outline-none focus:border-blue-500 transition-colors"
                      value={formData.application_date}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          application_date: e.target.value,
                        })
                      }
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 uppercase tracking-wider mb-1">
                      Status
                    </label>
                    <select
                      className="w-full bg-base border border-default rounded-xl px-3 py-2 text-xs sm:text-sm text-primary focus:outline-none focus:border-blue-500 transition-colors cursor-pointer"
                      value={formData.status}
                      onChange={(e) =>
                        setFormData({ ...formData, status: e.target.value })
                      }
                    >
                      <option value="Pending">Applied (Pending Allotment)</option>
                      <option value="Allotted">Allotted (Shares Received)</option>
                      <option value="Rejected">Not Allotted / Refunded</option>
                    </select>
                  </div>
                </div>

                {/* Lots Applied & Investment Amount */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 uppercase tracking-wider mb-1">
                      Lots Applied
                    </label>
                    <input
                      type="number"
                      required
                      min="1"
                      className="w-full bg-base border border-default rounded-xl px-3 py-2 text-xs sm:text-sm text-primary focus:outline-none focus:border-blue-500 transition-colors"
                      value={formData.lots_applied}
                      onChange={(e) => {
                        const lots = Number(e.target.value) || 1;
                        const perLot = formData.offer_price && formData.lot_size
                          ? formData.offer_price * formData.lot_size
                          : formData.total_amount / (formData.lots_applied || 1);
                        setFormData({
                          ...formData,
                          lots_applied: lots,
                          total_amount: Math.round(lots * perLot),
                        });
                      }}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 uppercase tracking-wider mb-1">
                      Total Investment (₹)
                    </label>
                    <input
                      type="number"
                      required
                      min="0"
                      className="w-full bg-base border border-default rounded-xl px-3 py-2 text-xs sm:text-sm font-mono text-primary focus:outline-none focus:border-blue-500 transition-colors"
                      value={formData.total_amount}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          total_amount: Number(e.target.value),
                        })
                      }
                    />
                  </div>
                </div>

                {/* Extended Details when Status is Allotted */}
                {formData.status === "Allotted" && (
                  <div className="p-3.5 rounded-xl bg-emerald-500/5 dark:bg-emerald-950/20 border border-emerald-500/20 space-y-3">
                    <h4 className="text-xs font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                      <i className="las la-award"></i> Allotment & Share Receipt
                    </h4>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 uppercase tracking-wider mb-1">
                          Lots Allotted
                        </label>
                        <input
                          type="number"
                          min="1"
                          className="w-full bg-base border border-default rounded-lg px-3 py-1.5 text-xs text-primary focus:outline-none focus:border-blue-500"
                          value={formData.lots_allotted || 1}
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              lots_allotted: Number(e.target.value),
                            })
                          }
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 uppercase tracking-wider mb-1">
                          Issue / Offer Price (₹)
                        </label>
                        <input
                          type="number"
                          step="any"
                          className="w-full bg-base border border-default rounded-lg px-3 py-1.5 text-xs text-primary focus:outline-none focus:border-blue-500"
                          value={formData.offer_price}
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              offer_price: Number(e.target.value),
                            })
                          }
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="checkbox"
                        id="is_sold_app"
                        className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300 dark:border-zinc-700"
                        checked={formData.is_sold}
                        onChange={(e) =>
                          setFormData({ ...formData, is_sold: e.target.checked })
                        }
                      />
                      <label
                        htmlFor="is_sold_app"
                        className="text-xs font-bold text-primary cursor-pointer"
                      >
                        I have already sold this IPO on exchange
                      </label>
                    </div>

                    {formData.is_sold && (
                      <div className="space-y-3 pt-2 border-t border-emerald-500/20">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[11px] font-bold text-secondary uppercase mb-1">
                              Sell Price (₹)
                            </label>
                            <input
                              type="number"
                              step="any"
                              className="w-full bg-base border border-default rounded-lg px-3 py-1.5 text-xs text-primary font-mono"
                              value={formData.sell_price}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  sell_price: Number(e.target.value),
                                })
                              }
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-secondary uppercase mb-1">
                              Sell Date
                            </label>
                            <input
                              type="date"
                              className="w-full bg-base border border-default rounded-lg px-3 py-1.5 text-xs text-primary"
                              value={formData.sell_date}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  sell_date: e.target.value,
                                })
                              }
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[11px] font-bold text-secondary uppercase mb-1">
                              Taxes & Charges (₹)
                            </label>
                            <input
                              type="number"
                              step="any"
                              className="w-full bg-base border border-default rounded-lg px-3 py-1.5 text-xs text-primary font-mono"
                              value={formData.taxes_and_charges}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  taxes_and_charges: Number(e.target.value),
                                })
                              }
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-secondary uppercase mb-1">
                              Credit To Account
                            </label>
                            <select
                              className="w-full bg-base border border-default rounded-lg px-3 py-1.5 text-xs text-primary"
                              value={formData.allotted_account_id}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  allotted_account_id: e.target.value,
                                })
                              }
                            >
                              <option value="">-- No Account Sync --</option>
                              {userAccounts.map((acc) => (
                                <option key={acc.id} value={acc.id}>
                                  {acc.label} ({acc.broker || "Broker"})
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        {/* Net Realized P&L Preview */}
                        {(() => {
                          const shares = Number(formData.lot_size || 1) * Number(formData.lots_allotted || 1);
                          const gross = (Number(formData.sell_price) - Number(formData.offer_price)) * shares;
                          const net = gross - Number(formData.taxes_and_charges || 0);
                          return (
                            <div className="p-2.5 rounded-lg bg-emerald-500/10 text-center">
                              <span className="text-[10px] uppercase font-bold text-secondary block">
                                Realized Net P&L Preview
                              </span>
                              <p className={`text-base font-extrabold font-mono ${net >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600"}`}>
                                {net >= 0 ? "+" : ""}₹{net.toLocaleString()} ({shares} shares)
                              </p>
                            </div>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                )}

                <div className="pt-2">
                  <Button
                    type="submit"
                    className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs sm:text-sm font-bold min-h-[44px]"
                  >
                    {editId ? "Save Changes" : "Record Application in Firebase"}
                  </Button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* 6. DEDICATED FAST EXIT / SELL P&L MODAL */}
      {isSellModalOpen &&
        sellTargetApp &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed inset-0 z-[999] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto animate-fade-in">
            <div className="w-full max-w-md bg-surface border-t sm:border border-default shadow-2xl rounded-t-3xl sm:rounded-2xl flex flex-col max-h-[92vh] sm:max-h-[88vh] overflow-hidden text-primary">
              {/* Mobile Swipe Handle */}
              <div className="w-12 h-1 bg-slate-300 dark:bg-zinc-700 rounded-full mx-auto sm:hidden mt-2 mb-1 shrink-0"></div>

              <div className="p-4 sm:p-5 border-b border-default flex items-center justify-between bg-slate-50 dark:bg-zinc-900/90 shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-600 dark:text-emerald-400 text-lg">
                    <i className="las la-hand-holding-usd"></i>
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-primary">
                      Record Exit & P&L
                    </h3>
                    <p className="text-xs text-secondary">
                      {sellTargetApp.ipo_name} &bull; {sellTargetApp.applied_account_name || "Self"}
                    </p>
                  </div>
                </div>

                <button
                  onClick={() => setIsSellModalOpen(false)}
                  className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-zinc-800 flex items-center justify-center transition-colors"
                >
                  <i className="las la-times text-lg"></i>
                </button>
              </div>

              <form onSubmit={handleRecordExit} className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
                {/* Real-time P&L Preview Banner */}
                {(() => {
                  const shares =
                    (sellTargetApp.lot_size || 1) * (sellTargetApp.lots_allotted || 1);
                  const offerPrice = sellTargetApp.offer_price || 0;
                  const sellPrice = Number(sellFormData.sell_price) || 0;
                  const taxes = Number(sellFormData.taxes_and_charges) || 0;
                  const gross = (sellPrice - offerPrice) * shares;
                  const net = gross - taxes;
                  const invested = offerPrice * shares || 1;
                  const returnPct = ((net / invested) * 100).toFixed(1);

                  return (
                    <div className="p-3.5 rounded-xl bg-elevated border border-default text-center space-y-1">
                      <span className="text-[10px] uppercase font-bold text-secondary">
                        Estimated Realized Return
                      </span>
                      <p
                        className={`text-2xl font-mono font-extrabold ${net >= 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                          }`}
                      >
                        {net >= 0 ? "+" : ""}₹{net.toLocaleString()}{" "}
                        <span className="text-xs font-semibold">({returnPct}%)</span>
                      </p>
                      <p className="text-[11px] text-secondary">
                        {shares} shares &bull; Issue Price ₹{offerPrice} &rarr; Sell Price ₹{sellPrice}
                      </p>
                    </div>
                  );
                })()}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 uppercase tracking-wider mb-1">
                      Sell Price per Share (₹)
                    </label>
                    <input
                      type="number"
                      step="any"
                      required
                      className="w-full bg-base border border-default rounded-xl px-3 py-2 text-xs sm:text-sm font-mono text-primary focus:outline-none focus:border-blue-500"
                      value={sellFormData.sell_price}
                      onChange={(e) =>
                        setSellFormData({
                          ...sellFormData,
                          sell_price: Number(e.target.value),
                        })
                      }
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 uppercase tracking-wider mb-1">
                      Sell / Exit Date
                    </label>
                    <input
                      type="date"
                      required
                      className="w-full bg-base border border-default rounded-xl px-3 py-2 text-xs sm:text-sm text-primary focus:outline-none focus:border-blue-500"
                      value={sellFormData.sell_date}
                      onChange={(e) =>
                        setSellFormData({
                          ...sellFormData,
                          sell_date: e.target.value,
                        })
                      }
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 uppercase tracking-wider mb-1">
                      Brokerage & Taxes (₹)
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      className="w-full bg-base border border-default rounded-xl px-3 py-2 text-xs sm:text-sm font-mono text-primary focus:outline-none focus:border-blue-500"
                      value={sellFormData.taxes_and_charges}
                      onChange={(e) =>
                        setSellFormData({
                          ...sellFormData,
                          taxes_and_charges: Number(e.target.value),
                        })
                      }
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 uppercase tracking-wider mb-1">
                      Credit to Trading Account
                    </label>
                    <select
                      className="w-full bg-base border border-default rounded-xl px-3 py-2 text-xs sm:text-sm text-primary focus:outline-none focus:border-blue-500 cursor-pointer"
                      value={sellFormData.account_id}
                      onChange={(e) =>
                        setSellFormData({
                          ...sellFormData,
                          account_id: e.target.value,
                        })
                      }
                    >
                      <option value="">None (Tracking Only)</option>
                      {userAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="pt-2">
                  <Button
                    type="submit"
                    disabled={savingSell || sellFormData.sell_price <= 0}
                    className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs sm:text-sm font-bold min-h-[44px] flex items-center justify-center gap-1.5"
                  >
                    {savingSell ? (
                      <>
                        <LoadingSpinner className="w-4 h-4 text-white" />
                        <span>Saving P&L to Firebase...</span>
                      </>
                    ) : (
                      <>
                        <i className="las la-check-circle text-base"></i>
                        <span>Save Realized P&L in Firebase</span>
                      </>
                    )}
                  </Button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* 7. LIVE MULTI-PAN ALLOTMENT MODAL */}
      <MultiPanAllotmentModal
        isOpen={isMultiAllotmentOpen}
        onClose={() => {
          setIsMultiAllotmentOpen(false);
          setActiveAllotmentTarget(null);
        }}
        initialIpoName={activeAllotmentTarget?.ipoName}
        initialPan={activeAllotmentTarget?.pan}
        onApplicationSaved={() => loadData(true)}
        onPanUpdated={() => loadData(true)}
      />

      {/* 8. MOBILE QUICK FLOATING ACTION BAR (PWA / Mobile Native Feel) */}
      <div className="sm:hidden fixed bottom-3 left-3 right-3 z-40 flex items-center gap-2 p-1.5 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md border border-default rounded-2xl shadow-xl">
        <button
          onClick={() => openAllotmentPage()}
          className="flex-1 py-2.5 px-3 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-md shadow-blue-600/20"
        >
          <i className="las la-poll-h text-base"></i>
          <span>Check Allotment</span>
        </button>

        <button
          onClick={() => handleOpenAddModal()}
          className="py-2.5 px-4 bg-elevated text-primary font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 border border-default hover:bg-white dark:hover:bg-zinc-900"
        >
          <i className="las la-plus text-base"></i>
          <span>Log Bid</span>
        </button>
      </div>
    </div>
  );
}
