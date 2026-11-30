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
import { useSearchParams } from "next/navigation";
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

type MainTab = "APPLICATIONS" | "UPCOMING" | "LISTED" | "NEWS";
type AppFilter = "ALL" | "APPLIED" | "ALLOTTED" | "SOLD";

export default function IpoDashboard() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<MainTab>("APPLICATIONS");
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

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
        <LoadingSpinner className="w-8 h-8 text-purple-600" />
        <p className="text-xs text-slate-500 dark:text-zinc-400 font-medium">
          Loading IPO Suite & Firebase data...
        </p>
      </div>
    );
  }

  return (
    <div className="p-3.5 sm:p-6 md:p-8 space-y-6 max-w-7xl mx-auto animate-fade-in text-slate-900 dark:text-zinc-100 pb-24 sm:pb-8">
      {/* 1. HERO & ACTION BAR */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-zinc-800">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              IPO Suite & Intelligence
            </h1>
            <span className="hidden xs:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 mr-1.5 animate-pulse"></span>{" "}
              Live Registrar Sync
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-zinc-400 mt-1 max-w-2xl">
            Track multi-PAN applications, check live allotments across Link Intime,
            KFintech & Bigshare, and store P&L records in Firebase.
          </p>
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap sm:flex-nowrap">
          <Button
            onClick={() => {
              setActiveAllotmentTarget(null);
              setIsMultiAllotmentOpen(true);
            }}
            className="flex-1 sm:flex-initial py-2.5 px-4 bg-purple-600 hover:bg-purple-700 active:bg-purple-800 text-white font-bold rounded-xl shadow-md shadow-purple-600/20 text-xs sm:text-sm flex items-center justify-center gap-2 transition-all min-h-[44px]"
          >
            <i className="las la-poll-h text-base"></i>
            <span>Multi-PAN Allotment Checker</span>
          </Button>

          <Button
            onClick={() => handleOpenAddModal()}
            variant="outline"
            className="flex-1 sm:flex-initial py-2.5 px-4 text-xs sm:text-sm flex items-center justify-center gap-2 rounded-xl bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-white hover:bg-slate-50 dark:hover:bg-zinc-800 min-h-[44px]"
          >
            <i className="las la-plus text-base"></i>
            <span>Log Application</span>
          </Button>
        </div>
      </div>

      {/* 2. EXECUTIVE STATS STRIP */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 dark:text-zinc-400 text-xs font-bold mb-2">
            <span>Realized P&L</span>
            <i className="las la-wallet text-base text-purple-600 dark:text-purple-400"></i>
          </div>
          <div>
            <p
              className={`text-xl sm:text-2xl font-mono font-extrabold ${stats.realizedPnL >= 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-rose-600 dark:text-rose-400"
                }`}
            >
              {stats.realizedPnL >= 0 ? "+" : ""}₹
              {stats.realizedPnL.toLocaleString()}
            </p>
            <p className="text-[10px] text-slate-400 dark:text-zinc-500 mt-0.5">
              From sold allotments
            </p>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 dark:text-zinc-400 text-xs font-bold mb-2">
            <span>Capital Applied</span>
            <i className="las la-coins text-base text-blue-600 dark:text-blue-400"></i>
          </div>
          <div>
            <p className="text-xl sm:text-2xl font-mono font-extrabold text-slate-900 dark:text-white">
              ₹{stats.totalCapital.toLocaleString()}
            </p>
            <p className="text-[10px] text-slate-400 dark:text-zinc-500 mt-0.5">
              Across {stats.totalApplied} application
              {stats.totalApplied !== 1 ? "s" : ""}
            </p>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 dark:text-zinc-400 text-xs font-bold mb-2">
            <span>Allotment Rate</span>
            <i className="las la-bullseye text-base text-emerald-600 dark:text-emerald-400"></i>
          </div>
          <div>
            <div className="flex items-baseline gap-2">
              <p className="text-xl sm:text-2xl font-mono font-extrabold text-emerald-600 dark:text-emerald-400">
                {stats.hitRate}%
              </p>
              <span className="text-xs text-slate-400 dark:text-zinc-500 font-medium">
                ({stats.allotted}/{stats.totalApplied})
              </span>
            </div>
            <p className="text-[10px] text-slate-400 dark:text-zinc-500 mt-0.5">
              Success ratio
            </p>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 dark:text-zinc-400 text-xs font-bold mb-2">
            <span>Saved PAN Accounts</span>
            <i className="las la-id-card text-base text-amber-600 dark:text-amber-400"></i>
          </div>
          <div>
            <div className="flex items-baseline gap-2">
              <p className="text-xl sm:text-2xl font-mono font-extrabold text-slate-900 dark:text-white">
                {savedPans.length}
              </p>
              <span className="text-xs text-slate-400 dark:text-zinc-500 font-medium">
                in Firebase
              </span>
            </div>
            <p className="text-[10px] text-slate-400 dark:text-zinc-500 mt-0.5">
              Family & personal accounts
            </p>
          </div>
        </div>
      </div>

      {/* 3. TABS & SEARCH BAR */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-1">
        {/* Navigation Tabs - Horizontally Scrollable on Mobile */}
        <div className="flex items-center gap-1 bg-slate-100 dark:bg-zinc-800/80 p-1 rounded-xl border border-slate-200 dark:border-zinc-700/80 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setActiveTab("APPLICATIONS")}
            className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap ${activeTab === "APPLICATIONS"
                ? "bg-white dark:bg-zinc-900 text-purple-600 dark:text-purple-400 shadow-xs"
                : "text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white"
              }`}
          >
            <i className="las la-file-alt text-sm"></i>
            <span>My Applications</span>
            <span className="text-[10px] px-1.5 rounded-full bg-purple-500/10 text-purple-600 dark:text-purple-400 font-bold border border-purple-500/20">
              {myApplications.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("UPCOMING")}
            className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap ${activeTab === "UPCOMING"
                ? "bg-white dark:bg-zinc-900 text-purple-600 dark:text-purple-400 shadow-xs"
                : "text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white"
              }`}
          >
            <i className="las la-fire text-sm text-orange-500"></i>
            <span>Live & Upcoming</span>
            {upcomingIpos.length > 0 && (
              <span className="text-[10px] px-1.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-bold border border-emerald-500/20">
                {upcomingIpos.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("LISTED")}
            className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap ${activeTab === "LISTED"
                ? "bg-white dark:bg-zinc-900 text-purple-600 dark:text-purple-400 shadow-xs"
                : "text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white"
              }`}
          >
            <i className="las la-chart-bar text-sm text-blue-500"></i>
            <span>Listed Tracker</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("NEWS")}
            className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap ${activeTab === "NEWS"
                ? "bg-white dark:bg-zinc-900 text-purple-600 dark:text-purple-400 shadow-xs"
                : "text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white"
              }`}
          >
            <i className="las la-newspaper text-sm text-purple-500"></i>
            <span>News</span>
            {ipoNews.length > 0 && (
              <span className="text-[10px] px-1.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 font-bold border border-blue-500/20">
                {ipoNews.length}
              </span>
            )}
          </button>
        </div>

        {/* Search Bar & Market Filter */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1 md:w-64">
            <i className="las la-search absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm"></i>
            <input
              type="text"
              placeholder="Search company or PAN..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl pl-9 pr-3 py-1.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-purple-500 transition-colors"
            />
          </div>

          {(activeTab === "UPCOMING" || activeTab === "LISTED") && (
            <div className="flex bg-slate-100 dark:bg-zinc-800/80 p-0.5 rounded-lg border border-slate-200 dark:border-zinc-700/80 text-xs font-semibold shrink-0">
              <button
                type="button"
                onClick={() => setIpoCategory("MAINBOARD")}
                className={`px-2.5 py-1 rounded-md transition-all ${ipoCategory === "MAINBOARD"
                    ? "bg-white dark:bg-zinc-900 text-purple-600 dark:text-purple-400 shadow-xs"
                    : "text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white"
                  }`}
              >
                Mainboard
              </button>
              <button
                type="button"
                onClick={() => setIpoCategory("SME")}
                className={`px-2.5 py-1 rounded-md transition-all ${ipoCategory === "SME"
                    ? "bg-white dark:bg-zinc-900 text-purple-600 dark:text-purple-400 shadow-xs"
                    : "text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white"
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
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-1.5 text-xs">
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
                  className={`px-3 py-1 rounded-lg font-semibold transition-all border ${appFilter === f.key
                      ? "bg-purple-600 text-white border-purple-600 shadow-xs"
                      : "bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 border-slate-200 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700"
                    }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <span className="text-xs text-slate-500 dark:text-zinc-400">
              Showing {filteredApplications.length} of {myApplications.length}
            </span>
          </div>

          {filteredApplications.length === 0 ? (
            <div className="p-8 sm:p-12 text-center rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 border-dashed space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-purple-500/10 text-purple-600 dark:text-purple-400 flex items-center justify-center text-2xl mx-auto border border-purple-500/20">
                <i className="las la-rocket"></i>
              </div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                No Applications Found
              </h3>
              <p className="text-xs text-slate-500 dark:text-zinc-400 max-w-sm mx-auto">
                {myApplications.length === 0
                  ? "You haven't logged any IPO applications yet. Use the Live Allotment Checker to scan and sync your applications with 1 click."
                  : "No applications match your active filter."}
              </p>
              <div className="flex items-center justify-center gap-2 pt-1">
                <Button
                  onClick={() => {
                    setActiveAllotmentTarget(null);
                    setIsMultiAllotmentOpen(true);
                  }}
                  className="text-xs py-2 px-4 bg-purple-600 hover:bg-purple-700 text-white rounded-xl font-bold"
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
                    className={`p-4 rounded-2xl bg-white dark:bg-zinc-900 border transition-all flex flex-col justify-between shadow-xs hover:shadow-md ${isAllotted
                        ? "border-emerald-500/50 dark:border-emerald-500/40"
                        : "border-slate-200 dark:border-zinc-800 hover:border-purple-500/50"
                      }`}
                  >
                    <div>
                      {/* Card Header */}
                      <div className="flex items-start justify-between gap-3 mb-3">
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-sm shrink-0 border ${isAllotted
                                ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
                                : "bg-slate-100 dark:bg-zinc-800 border-slate-200 dark:border-zinc-700 text-purple-600 dark:text-purple-400"
                              }`}
                          >
                            {app.ipo_name.charAt(0).toUpperCase()}
                          </div>
                          <div>
                            {/* Company Name with 100% Guaranteed High-Contrast Colors */}
                            <Link
                              href={`/dashboard/ipos/${encodeURIComponent(app.symbol || app.ipo_name)}`}
                              className="font-bold text-sm sm:text-base leading-tight text-slate-900 dark:text-white hover:text-purple-600 dark:hover:text-purple-400 transition-colors line-clamp-1"
                            >
                              {app.ipo_name}
                            </Link>
                            <p className="text-[11px] font-mono text-slate-600 dark:text-zinc-400 mt-0.5 flex items-center gap-1.5 flex-wrap">
                              <span className="font-medium text-slate-800 dark:text-zinc-200">
                                {app.applied_account_name || "Self"}
                              </span>
                              {app.pan_number && (
                                <span className="text-[10px] bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 px-1.5 py-0.2 rounded border border-slate-200 dark:border-zinc-700 font-bold">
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
                      <div className="grid grid-cols-3 gap-2 py-2.5 px-3 rounded-xl bg-slate-100 dark:bg-zinc-800/80 border border-slate-200 dark:border-zinc-700/80 text-xs mb-3">
                        <div>
                          <span className="text-[10px] text-slate-500 dark:text-zinc-400 uppercase font-bold block">
                            Applied Date
                          </span>
                          <span className="font-semibold text-slate-900 dark:text-zinc-100">
                            {new Date(app.application_date).toLocaleDateString(
                              "en-US",
                              { month: "short", day: "numeric" }
                            )}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-500 dark:text-zinc-400 uppercase font-bold block">
                            Lots Applied
                          </span>
                          <span className="font-semibold text-slate-900 dark:text-zinc-100">
                            {app.lots_applied || 1} Lot
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-500 dark:text-zinc-400 uppercase font-bold block">
                            Investment
                          </span>
                          <span className="font-mono font-bold text-slate-900 dark:text-zinc-100">
                            ₹{app.total_amount?.toLocaleString() || "--"}
                          </span>
                        </div>
                      </div>

                      {/* Allotment & P&L Info (If Allotted) */}
                      {isAllotted && (
                        <div className="p-3 rounded-xl bg-emerald-500/5 dark:bg-emerald-950/20 border border-emerald-500/20 text-xs space-y-2 mb-3">
                          <div className="flex justify-between items-center">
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
                                <span className="text-[10px] uppercase font-bold text-slate-400 dark:text-zinc-500 block">
                                  Realized P&L
                                </span>
                                <span className="text-[11px] text-slate-600 dark:text-zinc-400">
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
                    <div className="pt-3 border-t border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-2 text-xs">
                      <button
                        onClick={() => {
                          setActiveAllotmentTarget({
                            ipoName: app.ipo_name,
                            pan: app.pan_number,
                          });
                          setIsMultiAllotmentOpen(true);
                        }}
                        className="text-purple-600 dark:text-purple-400 hover:text-purple-700 dark:hover:text-purple-300 font-bold flex items-center gap-1 transition-colors min-h-[36px]"
                      >
                        <i className="las la-poll-h text-sm"></i> Check Registrar
                      </button>

                      <div className="flex items-center gap-3 text-slate-500 dark:text-zinc-400">
                        <button
                          onClick={() => handleOpenEditModal(app)}
                          className="hover:text-slate-900 dark:hover:text-white transition-colors flex items-center gap-1 p-1 font-semibold"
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

      {/* === TAB 2 & 3: MARKET OVERVIEW (LIVE / UPCOMING & LISTED) === */}
      {(activeTab === "UPCOMING" || activeTab === "LISTED") && (
        <div className="space-y-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400 px-1">
            <span>
              Showing {marketIpos.length} {ipoCategory}{" "}
              {activeTab === "UPCOMING" ? "Live & Upcoming" : "Listed"} issues
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4">
            {marketIpos.map((ipo, idx) => {
              const isLive = ipo.status === "Live";
              const isClosing = ipo.status === "Closing Today";
              const isAllotmentOut = ipo.status === "Allotment Out";
              const hasGmp =
                ipo.gmp && !ipo.gmp.startsWith("₹0") && !ipo.gmp.includes("--");

              return (
                <div
                  key={idx}
                  className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 hover:border-purple-500/50 shadow-xs hover:shadow-md transition-all flex flex-col justify-between group"
                >
                  <div>
                    {/* Header */}
                    <div className="flex items-start justify-between gap-2.5 mb-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 flex items-center justify-center font-bold text-sm text-purple-600 dark:text-purple-400 shrink-0">
                          {ipo.name.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <Link
                            href={`/dashboard/ipos/${encodeURIComponent(ipo.symbol || ipo.name)}`}
                            className="font-bold text-sm sm:text-base leading-tight text-slate-900 dark:text-white group-hover:text-purple-600 dark:group-hover:text-purple-400 transition-colors line-clamp-1"
                          >
                            {ipo.name}
                          </Link>
                          <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 flex items-center gap-1.5">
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
                                ? "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20"
                                : "bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-zinc-700"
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
                    <div className="grid grid-cols-3 gap-2 py-2.5 px-3 rounded-xl bg-slate-100 dark:bg-zinc-800/80 border border-slate-200 dark:border-zinc-700/80 text-xs mb-3">
                      <div>
                        <span className="text-[10px] text-slate-500 dark:text-zinc-400 uppercase font-bold block">
                          {activeTab === "LISTED" ? "Issue Price" : "Price Band"}
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-zinc-100 truncate block">
                          {ipo.priceRange || ipo.issuePrice || "TBA"}
                        </span>
                      </div>

                      <div>
                        <span className="text-[10px] text-slate-500 dark:text-zinc-400 uppercase font-bold block">
                          {activeTab === "LISTED" ? "Listing Gain" : "GMP (Est.)"}
                        </span>
                        <span
                          className={`font-bold font-mono truncate block ${hasGmp
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-slate-500 dark:text-zinc-400"
                            }`}
                        >
                          {ipo.gmp || ipo.listingGain || "--"}
                        </span>
                      </div>

                      <div>
                        <span className="text-[10px] text-slate-500 dark:text-zinc-400 uppercase font-bold block">
                          {activeTab === "LISTED" ? "Current LTP" : "Total Subs"}
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-zinc-100 truncate block">
                          {ipo.subscription || ipo.subs || ipo.currentLtp || "--"}
                        </span>
                      </div>
                    </div>

                    {/* Secondary Details */}
                    {activeTab === "UPCOMING" && ipo.minAmount && (
                      <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-zinc-400 mb-3 px-1">
                        <span>
                          Min Invest:{" "}
                          <strong className="text-slate-900 dark:text-white font-mono">
                            ₹{ipo.minAmount.toLocaleString()}
                          </strong>
                        </span>
                        <span>
                          Lot:{" "}
                          <strong className="text-slate-900 dark:text-white">
                            {ipo.minLot || 1} shares
                          </strong>
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Card Action Controls */}
                  <div className="pt-3 border-t border-slate-200 dark:border-zinc-800 flex items-center gap-2">
                    <Button
                      variant="outline"
                      onClick={() => {
                        setActiveAllotmentTarget({ ipoName: ipo.name });
                        setIsMultiAllotmentOpen(true);
                      }}
                      className="flex-1 py-1.5 text-xs rounded-xl flex items-center justify-center gap-1 bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-white hover:border-purple-500 min-h-[38px]"
                    >
                      <i className="las la-poll-h text-sm"></i>
                      <span>Check Allotment</span>
                    </Button>

                    <Button
                      onClick={() => handleOpenAddModal(ipo)}
                      className="flex-1 py-1.5 text-xs bg-purple-600 hover:bg-purple-700 text-white font-semibold rounded-xl flex items-center justify-center gap-1 min-h-[38px]"
                    >
                      <i className="las la-plus text-sm"></i>
                      <span>Log Bid</span>
                    </Button>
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
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400 px-1">
            <span>Latest IPO News & Market Updates ({ipoNews.length})</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
            {ipoNews.map((news, idx) => (
              <a
                key={idx}
                href={news.link}
                target="_blank"
                rel="noreferrer"
                className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 hover:border-purple-500/50 shadow-xs hover:shadow-md transition-all flex flex-col justify-between group"
              >
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-purple-600 dark:group-hover:text-purple-400 transition-colors line-clamp-2 leading-snug">
                    {news.title}
                  </h4>
                  {news.snippet && (
                    <p className="text-xs text-slate-600 dark:text-zinc-400 mt-1.5 line-clamp-2 leading-relaxed">
                      {news.snippet}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between mt-4 pt-3 border-t border-slate-200 dark:border-zinc-800 text-[11px] text-slate-400 dark:text-zinc-500">
                  <span className="font-semibold text-purple-600 dark:text-purple-400 bg-purple-500/10 px-2 py-0.5 rounded-md border border-purple-500/20">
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
            <div className="w-full max-w-lg bg-white dark:bg-zinc-900 border-t sm:border border-slate-200 dark:border-zinc-800 shadow-2xl rounded-t-3xl sm:rounded-2xl flex flex-col max-h-[92vh] sm:max-h-[88vh] overflow-hidden text-slate-900 dark:text-zinc-100">
              {/* Mobile Swipe Handle */}
              <div className="w-12 h-1 bg-slate-300 dark:bg-zinc-700 rounded-full mx-auto sm:hidden mt-2 mb-1 shrink-0"></div>

              <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between bg-slate-50 dark:bg-zinc-900/90 shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center text-purple-600 dark:text-purple-400 text-lg">
                    <i className={editId ? "las la-edit" : "las la-plus-circle"}></i>
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">
                      {editId ? "Edit Application" : "Log IPO Application"}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-zinc-400">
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
                className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1 text-slate-900 dark:text-zinc-100"
              >
                {/* 1. Quick Select From Live IPOs (when Adding new) */}
                {!editId && upcomingIpos.length > 0 && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-zinc-400 uppercase tracking-wider mb-1.5 flex items-center gap-1">
                      <i className="las la-fire text-orange-500"></i>
                      <span>Quick Select Active IPO:</span>
                    </label>
                    <select
                      className="w-full bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-purple-500 cursor-pointer"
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
                    className="w-full bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-purple-500 transition-colors"
                    value={formData.ipo_name}
                    onChange={(e) =>
                      setFormData({ ...formData, ipo_name: e.target.value })
                    }
                  />
                </div>

                {/* 2. Quick Select from Saved Family PANs */}
                {savedPans.length > 0 && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-zinc-400 uppercase tracking-wider mb-1.5 flex items-center gap-1">
                      <i className="las la-id-card text-purple-600"></i>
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
                              ? "bg-purple-600 text-white border-purple-600 shadow-xs"
                              : "bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:border-slate-300"
                            }`}
                        >
                          {p.name} ({p.pan})
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* PAN Number & Holder / Broker Account */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 uppercase tracking-wider mb-1">
                      PAN Number <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      maxLength={10}
                      required
                      placeholder="e.g. ABCDE1234F"
                      className="w-full bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-xs sm:text-sm font-mono uppercase text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-purple-500 transition-colors"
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
                      className="w-full bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-purple-500 transition-colors"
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
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 uppercase tracking-wider mb-1">
                      Application Date
                    </label>
                    <input
                      type="date"
                      required
                      className="w-full bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-purple-500 transition-colors"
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
                      className="w-full bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-purple-500 transition-colors cursor-pointer"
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
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 uppercase tracking-wider mb-1">
                      Lots Applied
                    </label>
                    <input
                      type="number"
                      required
                      min="1"
                      className="w-full bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-purple-500 transition-colors"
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
                      className="w-full bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-xs sm:text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-purple-500 transition-colors"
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

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 uppercase tracking-wider mb-1">
                          Lots Allotted
                        </label>
                        <input
                          type="number"
                          min="1"
                          className="w-full bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-purple-500"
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
                          className="w-full bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-purple-500"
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
                        className="w-4 h-4 rounded text-purple-600 focus:ring-purple-500 border-slate-300 dark:border-zinc-700"
                        checked={formData.is_sold}
                        onChange={(e) =>
                          setFormData({ ...formData, is_sold: e.target.checked })
                        }
                      />
                      <label
                        htmlFor="is_sold_app"
                        className="text-xs font-bold text-slate-900 dark:text-white cursor-pointer"
                      >
                        I have already sold this IPO on exchange
                      </label>
                    </div>

                    {formData.is_sold && (
                      <div className="space-y-3 pt-2 border-t border-emerald-500/20">
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[11px] font-bold text-slate-600 dark:text-zinc-400 uppercase mb-1">
                              Sell Price (₹)
                            </label>
                            <input
                              type="number"
                              step="any"
                              className="w-full bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-white font-mono"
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
                            <label className="block text-[11px] font-bold text-slate-600 dark:text-zinc-400 uppercase mb-1">
                              Sell Date
                            </label>
                            <input
                              type="date"
                              className="w-full bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-white"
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

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[11px] font-bold text-slate-600 dark:text-zinc-400 uppercase mb-1">
                              Taxes & Charges (₹)
                            </label>
                            <input
                              type="number"
                              step="any"
                              className="w-full bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-white font-mono"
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
                            <label className="block text-[11px] font-bold text-slate-600 dark:text-zinc-400 uppercase mb-1">
                              Credit To Account
                            </label>
                            <select
                              className="w-full bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-white"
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
                              <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-zinc-400 block">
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
                    className="w-full py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs sm:text-sm font-bold min-h-[44px]"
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
            <div className="w-full max-w-md bg-white dark:bg-zinc-900 border-t sm:border border-slate-200 dark:border-zinc-800 shadow-2xl rounded-t-3xl sm:rounded-2xl flex flex-col max-h-[92vh] sm:max-h-[88vh] overflow-hidden text-slate-900 dark:text-zinc-100">
              {/* Mobile Swipe Handle */}
              <div className="w-12 h-1 bg-slate-300 dark:bg-zinc-700 rounded-full mx-auto sm:hidden mt-2 mb-1 shrink-0"></div>

              <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between bg-slate-50 dark:bg-zinc-900/90 shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-600 dark:text-emerald-400 text-lg">
                    <i className="las la-hand-holding-usd"></i>
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">
                      Record Exit & P&L
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-zinc-400">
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
                    <div className="p-3.5 rounded-xl bg-slate-100 dark:bg-zinc-800/80 border border-slate-200 dark:border-zinc-700/80 text-center space-y-1">
                      <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-zinc-400">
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
                      <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                        {shares} shares &bull; Issue Price ₹{offerPrice} &rarr; Sell Price ₹{sellPrice}
                      </p>
                    </div>
                  );
                })()}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 uppercase tracking-wider mb-1">
                      Sell Price per Share (₹)
                    </label>
                    <input
                      type="number"
                      step="any"
                      required
                      className="w-full bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-xs sm:text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-purple-500"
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
                      className="w-full bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-purple-500"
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

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 uppercase tracking-wider mb-1">
                      Brokerage & Taxes (₹)
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      className="w-full bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-xs sm:text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-purple-500"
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
                      className="w-full bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-purple-500 cursor-pointer"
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
      <div className="sm:hidden fixed bottom-3 left-3 right-3 z-40 flex items-center gap-2 p-1.5 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-xl">
        <button
          onClick={() => {
            setActiveAllotmentTarget(null);
            setIsMultiAllotmentOpen(true);
          }}
          className="flex-1 py-2.5 px-3 bg-purple-600 hover:bg-purple-700 active:bg-purple-800 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-md shadow-purple-600/20"
        >
          <i className="las la-poll-h text-base"></i>
          <span>Check Allotment</span>
        </button>

        <button
          onClick={() => handleOpenAddModal()}
          className="py-2.5 px-4 bg-slate-100 dark:bg-zinc-800 text-slate-900 dark:text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 border border-slate-200 dark:border-zinc-700 hover:bg-white dark:hover:bg-zinc-900"
        >
          <i className="las la-plus text-base"></i>
          <span>Log Bid</span>
        </button>
      </div>
    </div>
  );
}
