"use client";

import { useState } from "react";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import toast from "react-hot-toast";
import * as xlsx from 'xlsx';
import { syncCsvTradesAction } from "../app/actions/csvActions";
import { syncDhanApiAction } from "@/app/actions/importActions";
import {
  CheckedImportItem,
  checkImportDuplicatesClient,
  GlobalTradeImportInput,
  importBulkGlobalTradesClient,
  updateExistingTradesClient,
} from "@/lib/importClientTrades";
import { useUiStore } from "@/store/useUiStore";
import Portal from "@/components/ui/Portal";
import { DateRangePicker, DateRangePreset, DateRange } from "@/components/ui/DateRangePicker";
import DatePicker from "@/components/ui/DatePicker";
import { format } from "date-fns";

interface ImportTradesModalProps {
  isOpen: boolean;
  onClose: () => void;
  accountId: string;
  onSuccess: () => void;
}

export default function ImportTradesModal({ isOpen, onClose, accountId, onSuccess }: ImportTradesModalProps) {
  const { activeWorkspace } = useUiStore();
  const [activeTab, setActiveTab] = useState<"paste" | "csv" | "api">(
    activeWorkspace === "GLOBAL" ? "paste" : "api"
  );
  const [loading, setLoading] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [reviewItems, setReviewItems] = useState<CheckedImportItem[] | null>(null);
  const [selectedReviewIdx, setSelectedReviewIdx] = useState<Set<number>>(new Set());
  const [updateReviewIdx, setUpdateReviewIdx] = useState<Set<number>>(new Set());

  // API Sync State
  const [clientId, setClientId] = useState("");
  const [accessToken, setAccessToken] = useState("");
  
  // Date Range State
  const [dateRangeType, setDateRangeType] = useState<"today" | "single" | "custom">("today");
  const [datePreset, setDatePreset] = useState<DateRangePreset>("custom");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const handleApiSync = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientId || !accessToken) {
      toast.error("Please provide both Client ID and Access Token.");
      return;
    }
    if (dateRangeType !== "today" && !fromDate) {
      toast.error("Please select a date.");
      return;
    }
    if (dateRangeType === "custom" && !toDate) {
      toast.error("Please select an end date.");
      return;
    }

    let finalFrom = fromDate;
    let finalTo = toDate;
    
    if (dateRangeType === "single") {
        finalTo = fromDate;
    }

    try {
      setLoading(true);
      const res = await syncDhanApiAction(
        clientId, 
        accessToken, 
        accountId, 
        dateRangeType !== "today" ? finalFrom : undefined, 
        dateRangeType !== "today" ? finalTo : undefined
      );
      if (res.success) {
        toast.success(`Successfully imported ${res.count} trades!`);
        onSuccess();
        onClose();
      } else {
        toast.error("Sync failed: " + res.error);
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to sync trades.");
    } finally {
      setLoading(false);
    }
  };

  const startImportWithDuplicateCheck = async (trades: GlobalTradeImportInput[]) => {
    if (!trades || trades.length === 0) {
      toast.error("No valid trades found to import.");
      return;
    }
    setLoading(true);
    try {
      const checked = await checkImportDuplicatesClient(accountId, trades);
      const hasDuplicates = checked.some((c) => c.isDuplicate);

      if (hasDuplicates) {
        setReviewItems(checked);
        setSelectedReviewIdx(
          new Set(checked.filter((c) => !c.isDuplicate).map((c) => c.index))
        );
        // Auto-select "Update Existing" for any duplicate that currently has 0 P/L
        setUpdateReviewIdx(
          new Set(
            checked
              .filter(
                (c) =>
                  c.isDuplicate &&
                  Boolean(c.existingTradeId) &&
                  Math.abs(c.existingPnl || 0) < 0.001 &&
                  Math.abs(c.trade.profit_loss || 0) > 0.001
              )
              .map((c) => c.index)
          )
        );
        toast("Duplicate entries detected — review or update existing trades");
        setLoading(false);
        return;
      }

      const res = await importBulkGlobalTradesClient(accountId, trades);
      if (res.success) {
        toast.success(
          res.count === 0
            ? res.message || "All trades are already imported."
            : `Imported ${res.count} trade${res.count > 1 ? "s" : ""}!`
        );
        setPasteText("");
        setReviewItems(null);
        onSuccess();
        onClose();
      } else {
        toast.error(res.error || "Import failed");
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to check/import trades");
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmReviewedImport = async () => {
    if (!reviewItems) return;
    const toUpdate = reviewItems
      .filter((item) => updateReviewIdx.has(item.index) && item.existingTradeId)
      .map((item) => ({ id: item.existingTradeId!, trade: item.trade }));

    const toImport = reviewItems
      .filter((item) => selectedReviewIdx.has(item.index) && !updateReviewIdx.has(item.index))
      .map((item) => item.trade);

    if (toImport.length === 0 && toUpdate.length === 0) {
      toast.error("Select at least 1 trade to import or update (or click Back).");
      return;
    }

    setLoading(true);
    try {
      let importedCount = 0;
      let updatedCount = 0;

      if (toUpdate.length > 0) {
        const upRes = await updateExistingTradesClient(accountId, toUpdate);
        if (!upRes.success) throw new Error(upRes.error || "Update failed");
        updatedCount = upRes.count;
      }

      if (toImport.length > 0) {
        const res = await importBulkGlobalTradesClient(accountId, toImport, {
          skipDedup: true,
        });
        if (!res.success) throw new Error(res.error || "Import failed");
        importedCount = res.count;
      }

      const msgs: string[] = [];
      if (importedCount > 0) msgs.push(`Imported ${importedCount} new`);
      if (updatedCount > 0) msgs.push(`Updated ${updatedCount} existing`);
      toast.success(msgs.join(" • ") || "Done!");

      setPasteText("");
      setReviewItems(null);
      setUpdateReviewIdx(new Set());
      onSuccess();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Failed to import/update selected trades");
    } finally {
      setLoading(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setLoading(true);
    try {
      // Handle Broker PDF Statements (Exness / Vanvest / MT4 / MT5)
      if (file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf") {
        const fd = new FormData();
        fd.append("file", file);
        const parseRes = await fetch("/api/import/pdf", {
          method: "POST",
          body: fd,
        });
        const parsed = await parseRes.json();
        if (!parseRes.ok || !parsed?.trades?.length) {
          toast.error(parsed?.error || "Could not extract trades from this PDF.");
          setLoading(false);
          return;
        }
        setLoading(false);
        await startImportWithDuplicateCheck(parsed.trades);
        return;
      }

      const reader = new FileReader();
      reader.onload = async (evt) => {
        try {
          const bstr = evt.target?.result;
          const wb = xlsx.read(bstr, { type: 'binary' });
          const wsname = wb.SheetNames[0];
          const ws = wb.Sheets[wsname];
          const data: any[] = xlsx.utils.sheet_to_json(ws, { raw: false });
          
          // Check if it's a Global / standard trade CSV (has Symbol, Entry, Exit, Lots, P/L)
          if (data.length > 0 && data[0]["Symbol"] !== undefined && data[0]["Entry"] !== undefined && data[0]["Exit"] !== undefined) {
            const globalRows: Array<{
              symbol: string;
              direction: "BUY" | "SELL";
              open_price: number;
              close_price: number;
              lot_size: number;
              profit_loss: number;
              open_time: string;
              close_time: string;
            }> = [];

            for (const row of data) {
              const sym = String(row["Symbol"] || "").trim().toUpperCase();
              if (!sym) continue;
              const dirRaw = String(row["Type"] || row["Direction"] || "SELL").toLowerCase();
              const direction: "BUY" | "SELL" = dirRaw.includes("buy") || dirRaw.includes("long") ? "BUY" : "SELL";
              const openPrice = parseFloat(String(row["Entry"] || "0").replace(/,/g, ""));
              const closePrice = parseFloat(String(row["Exit"] || "0").replace(/,/g, ""));
              const lotSize = parseFloat(String(row["Lots"] || row["Lot Size"] || "0.01").replace(/,/g, ""));
              const pnlRaw = String(row["P/L (USD)"] ?? row["P/L"] ?? row["Profit"] ?? "0").replace(/[$,\s]/g, "");
              const profitLoss = parseFloat(pnlRaw);
              const dateRaw = String(row["Date / Time"] || row["Open Time"] || "").trim();
              const openDate = dateRaw ? new Date(dateRaw.replace(/(\d{4})(\d{1,2}:\d{2})/, "$1 $2")) : new Date();
              if (isNaN(openDate.getTime()) || [openPrice, closePrice, lotSize, profitLoss].some((n) => isNaN(n))) continue;

              let durationMs = 0;
              const durStr = String(row["Duration"] || "").trim();
              const hM = durStr.match(/(\d+)h/i);
              const mM = durStr.match(/(\d+)m/i);
              if (hM) durationMs += parseInt(hM[1], 10) * 3600 * 1000;
              if (mM) durationMs += parseInt(mM[1], 10) * 60 * 1000;
              const closeDate = new Date(openDate.getTime() + durationMs);

              globalRows.push({
                symbol: sym,
                direction,
                open_price: openPrice,
                close_price: closePrice,
                lot_size: lotSize,
                profit_loss: profitLoss,
                open_time: openDate.toISOString(),
                close_time: closeDate.toISOString(),
              });
            }

            if (globalRows.length === 0) {
              toast.error("No valid trades found in CSV.");
              setLoading(false);
              return;
            }

            setLoading(false);
            await startImportWithDuplicateCheck(globalRows);
            return;
          }

          const parsedTrades = [];
          
          let tradeDateStr = new Date().toISOString().split("T")[0]; // default today
          // Try to extract date from the sheet header (e.g. "Executed Orders on 18-09-2026")
          for (const row of data) {
            for (const key in row) {
              if (typeof row[key] === 'string' && row[key].includes("Executed Orders on")) {
                const datePart = row[key].replace("Executed Orders on", "").trim();
                if (datePart) {
                  const parts = datePart.split("-");
                  if (parts.length === 3) {
                    tradeDateStr = `${parts[2]}-${parts[1]}-${parts[0]}`; // YYYY-MM-DD
                  }
                }
              }
            }
          }
          
          // Dynamically find column keys
          let symbolKey = '__EMPTY_2';
          let typeKey = '__EMPTY_1';
          let qtyKey = '__EMPTY_4';
          let priceKey = '__EMPTY_6';
          let statusKey = '__EMPTY_8';
          let timeKey = '__EMPTY';

          for (const row of data) {
            for (const key in row) {
              const val = String(row[key]).trim();
              if (val === "Trading Symbol") symbolKey = key;
              else if (val === "Buy/Sell" || val === "B/S") typeKey = key;
              else if (val.includes("Qty")) qtyKey = key;
              else if (val === "Traded Price") priceKey = key;
              else if (val === "Status") statusKey = key;
              else if (val === "Order Time") timeKey = key;
            }
          }
          
          for (let i = 0; i < data.length; i++) {
            const row = data[i];
            if (!row[typeKey] || !['B', 'S'].includes(row[typeKey])) continue; // skip non-trade rows
            
            const symbol = row[symbolKey];
            if (!symbol) continue;

            const status = row[statusKey];
            if (status !== 'Success') continue; // only successful trades
            
            let qty = 0;
            const qtyStr = String(row[qtyKey] || "");
            if (qtyStr) {
               qty = Number(qtyStr.split('/')[0]) || Number(qtyStr.split('/')[1]);
            }
            if (qty === 0) continue; // safety check
            
            let exchSegment = "EQUITY";
            if (symbol.includes("CRUDEOIL") || symbol.includes("NATURALGAS") || symbol.includes("GOLD") || symbol.includes("SILVER")) {
               exchSegment = "COMMODITY";
            } else if (symbol.includes("CE") || symbol.includes("PE") || symbol.includes("CALL") || symbol.includes("PUT")) {
               exchSegment = "FNO_OPTIONS";
            }
            
            parsedTrades.push({
               tradingSymbol: symbol,
               transactionType: row[typeKey] === 'B' ? 'BUY' : 'SELL',
               quantity: qty,
               tradedQuantity: qty,
               tradedPrice: Number(row[priceKey]),
               price: Number(row[priceKey]),
               tradeTime: `${tradeDateStr}T${row[timeKey] || row['__EMPTY']}`,
               exchangeSegment: exchSegment
            });
          }
          
          if (parsedTrades.length === 0) {
            toast.error("No successful trades found in file.");
            setLoading(false);
            return;
          }
          
          const res = await syncCsvTradesAction(accountId, parsedTrades);
          if (res.success) {
             toast.success(`Successfully uploaded ${res.count} trades from file!`);
             onSuccess();
             onClose();
          } else {
             toast.error("Import failed: " + res.error);
          }
        } catch (err: any) {
           toast.error(err.message || "Failed to process Excel file");
        } finally {
           setLoading(false);
        }
      };
      reader.readAsBinaryString(file);
    } catch (error: any) {
      toast.error(error.message);
      setLoading(false);
    }
  };

  const parsePastedTrades = (raw: string) => {
    const cleaned = raw.trim();
    if (!cleaned) return [];

    const results: GlobalTradeImportInput[] = [];

    // Format 0: Exness Web History multi-line copy-paste
    const rawLines = cleaned.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const exnessDateRe = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2},(?:\s+\d{4})?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?$/i;
    const parseExnessDate = (str: string): Date | null => {
      const hasYear = /\b\d{4}\b/.test(str);
      const yr = new Date().getFullYear();
      const candidate = hasYear ? str : str.replace(/^([A-Za-z]+\s+\d{1,2}),\s*/, `$1, ${yr} `);
      const d = new Date(candidate);
      if (Number.isNaN(d.getTime())) return null;
      if (!hasYear && d.getTime() - Date.now() > 48 * 3600 * 1000) {
        d.setFullYear(yr - 1);
      }
      return d;
    };
    const parseLeadingNum = (str?: string): number => {
      if (!str) return NaN;
      const m = str.replace(/\u2212/g, "-").replace(/[$₹,]/g, "").trim().match(/^([+-]?\d+(?:\.\d+)?)/);
      return m ? parseFloat(m[1]) : NaN;
    };

    for (let i = 0; i < rawLines.length - 1; i++) {
      if (exnessDateRe.test(rawLines[i]) && exnessDateRe.test(rawLines[i + 1]) && i >= 8) {
        const openDate = parseExnessDate(rawLines[i]);
        const closeDate = parseExnessDate(rawLines[i + 1]);
        if (!openDate || !closeDate) continue;

        const posId = /^\d{5,}$/.test(rawLines[i - 1]) ? rawLines[i - 1] : "";
        const closePrice = parseFloat(rawLines[i - 4].replace(/,/g, ""));
        const openPrice = parseFloat(rawLines[i - 5].replace(/,/g, ""));
        const lotSize = parseFloat(rawLines[i - 6].replace(/,/g, ""));
        const dirRaw = rawLines[i - 7].toLowerCase();
        const rawSym = rawLines[i - 8];

        if (!/^(buy|sell|long|short)$/i.test(dirRaw)) continue;
        const symbol = rawSym.replace(/\//g, "").replace(/[^A-Za-z0-9._-]/g, "").toUpperCase();
        if (!symbol || [openPrice, closePrice, lotSize].some(Number.isNaN)) continue;

        const swap = parseLeadingNum(rawLines[i + 2]);
        const swapVal = Number.isNaN(swap) ? 0 : swap;
        const lineAfterSwap = rawLines[i + 3] || "";
        let pnlVal = parseLeadingNum(lineAfterSwap);
        let reason = "";
        if (Number.isNaN(pnlVal)) {
          reason = lineAfterSwap;
          pnlVal = parseLeadingNum(rawLines[i + 4]);
        }
        if (Number.isNaN(pnlVal)) continue;

        const direction: "BUY" | "SELL" = dirRaw.includes("buy") || dirRaw.includes("long") ? "BUY" : "SELL";
        results.push({
          symbol,
          direction,
          open_price: openPrice,
          close_price: closePrice,
          lot_size: lotSize,
          profit_loss: pnlVal,
          swap: swapVal,
          open_time: openDate.toISOString(),
          close_time: closeDate.toISOString(),
          notes: [posId ? `#${posId}` : "", reason].filter(Boolean).join(" • ") || "Imported via Exness Paste",
        });
        i += 2;
      }
    }
    if (results.length > 0) return results;

    // Format A: Blocks starting with "Dec 3, 202619:31" or "Dec 3, 2026 19:31"
    const dateRegex = /"?(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2},\s*\d{4}\s*\d{1,2}:\d{2}"?/gi;
    const matches = Array.from(cleaned.matchAll(dateRegex));

    if (matches.length > 0) {
      for (let i = 0; i < matches.length; i++) {
        const start = matches[i].index!;
        const end = i + 1 < matches.length ? matches[i + 1].index! : cleaned.length;
        const block = cleaned.slice(start, end).trim();
        const dateRaw = matches[i][0].replace(/"/g, "");

        const normalizedDate = dateRaw.replace(/(\d{4})(\d{1,2}:\d{2})/, "$1 $2");
        const openDate = new Date(normalizedDate);
        if (isNaN(openDate.getTime())) continue;

        const rest = block.slice(matches[i][0].length).replace(/^[\s,]+/, "").trim();
        const tokens = rest
          .split(/[\n\t,]+|\s{2,}|\s+(?=(?:buy|sell|long|short|\d|[+-]\$))/i)
          .map((t) => t.replace(/^"|"$/g, "").trim())
          .filter(Boolean);

        if (tokens.length < 6) continue;

        const symMatch = tokens[0].match(/^\[([^\]]+)\]\([^)]+\)$/);
        const symbol = (symMatch ? symMatch[1] : tokens[0]).replace(/[^A-Za-z0-9._-]/g, "").toUpperCase();
        if (!symbol) continue;

        const dirToken = tokens[1].toLowerCase();
        const direction: "BUY" | "SELL" = dirToken.includes("buy") || dirToken.includes("long") ? "BUY" : "SELL";

        const openPrice = parseFloat(tokens[2].replace(/,/g, ""));
        const closePrice = parseFloat(tokens[3].replace(/,/g, ""));
        const lotSize = parseFloat(tokens[4].replace(/,/g, ""));
        const pnlStr = tokens[5].replace(/\u2212/g, "-").replace(/[$₹,\s]/g, "");
        const profitLoss = parseFloat(pnlStr);

        if ([openPrice, closePrice, lotSize, profitLoss].some((n) => isNaN(n))) continue;

        let durationMs = 0;
        const durToken = tokens.find((t) => /^\d+m$/i.test(t) || /^\d+h(\s*\d+m)?$/i.test(t));
        if (durToken) {
          const hMatch = durToken.match(/(\d+)h/i);
          const mMatch = durToken.match(/(\d+)m/i);
          if (hMatch) durationMs += parseInt(hMatch[1], 10) * 3600 * 1000;
          if (mMatch) durationMs += parseInt(mMatch[1], 10) * 60 * 1000;
        }

        const closeDate = new Date(openDate.getTime() + durationMs);
        results.push({
          symbol,
          direction,
          open_price: openPrice,
          close_price: closePrice,
          lot_size: lotSize,
          profit_loss: profitLoss,
          open_time: openDate.toISOString(),
          close_time: closeDate.toISOString(),
        });
      }
      return results;
    }

    // Format B: MT5 / Broker Mobile copy-paste ("SYMBOL / Ticket / SELL / Lots / Entry / Exit / DD/MM/YY, HH:mm / +$14.96")
    const lines = cleaned.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    for (let i = 0; i < lines.length; i++) {
      const dm = lines[i].match(/^(\d{2})\/(\d{2})\/(\d{2,4}),?\s*(\d{1,2}:\d{2})(?::\d{2})?$/);
      if (dm && i >= 5) {
        const [, dd, mm, yyRaw, hhmm] = dm;
        const yyyy = yyRaw.length === 2 ? `20${yyRaw}` : yyRaw;
        const openDate = new Date(`${yyyy}-${mm}-${dd}T${hhmm.padStart(5, "0")}:00`);
        if (isNaN(openDate.getTime())) continue;

        const pnlLine = lines[i + 1] || "";
        const profitLoss = parseFloat(pnlLine.replace(/\u2212/g, "-").replace(/[$₹,\s]/g, ""));
        const closePrice = parseFloat((lines[i - 1] || "").replace(/,/g, ""));
        const openPrice = parseFloat((lines[i - 2] || "").replace(/,/g, ""));
        const lotSize = parseFloat((lines[i - 3] || "").replace(/,/g, ""));
        const dirRaw = (lines[i - 4] || "").toLowerCase();
        const maybeTicket = lines[i - 5] || "";
        const symLine = /^\d+$/.test(maybeTicket) ? (lines[i - 6] || "") : maybeTicket;
        const symbol = symLine.replace(/[^A-Za-z0-9._-]/g, "").toUpperCase();

        if (!symbol || [openPrice, closePrice, lotSize, profitLoss].some((n) => isNaN(n))) continue;
        const direction: "BUY" | "SELL" = dirRaw.includes("buy") || dirRaw.includes("long") ? "BUY" : "SELL";

        results.push({
          symbol,
          direction,
          open_price: openPrice,
          close_price: closePrice,
          lot_size: lotSize,
          profit_loss: profitLoss,
          open_time: openDate.toISOString(),
          close_time: openDate.toISOString(),
        });
      }
    }

    // Format C: Tab/comma-separated single-line rows (e.g. MT5 History copy-paste)
    if (results.length === 0) {
      for (const line of lines) {
        const cols = line.split(/[\t,]+/).map((c) => c.trim()).filter(Boolean);
        if (cols.length < 5) continue;
        const dirIdx = cols.findIndex((c) => /^(buy|sell|long|short)$/i.test(c));
        if (dirIdx < 1) continue;

        const symbol = cols[dirIdx - 1].replace(/[^A-Za-z0-9._-]/g, "").toUpperCase();
        if (!symbol || /^(symbol|pair|instrument)$/i.test(symbol)) continue;
        const direction: "BUY" | "SELL" = /buy|long/i.test(cols[dirIdx]) ? "BUY" : "SELL";

        const nums = cols
          .slice(dirIdx + 1)
          .map((c) => parseFloat(c.replace(/\u2212/g, "-").replace(/[$₹,\s]/g, "")))
          .filter((n) => !isNaN(n));
        if (nums.length < 4) continue;

        const lotSize = nums[0];
        const openPrice = nums[1];
        const closePrice = nums[2];
        const profitLoss = nums[nums.length - 1];

        const timeCols = cols.filter((c) => /\d{4}[-./]\d{2}[-./]\d{2}/.test(c) || /\d{1,2}:\d{2}/.test(c));
        const d1 = timeCols[0] ? new Date(timeCols[0].replace(/\./g, "-")) : new Date();
        const d2 = timeCols[1] ? new Date(timeCols[1].replace(/\./g, "-")) : d1;
        const openTime = !isNaN(d1.getTime()) ? d1.toISOString() : new Date().toISOString();
        const closeTime = !isNaN(d2.getTime()) ? d2.toISOString() : openTime;

        results.push({
          symbol,
          direction,
          open_price: openPrice,
          close_price: closePrice,
          lot_size: lotSize,
          profit_loss: profitLoss,
          open_time: openTime,
          close_time: closeTime,
        });
      }
    }

    return results;
  };

  const parsedPreview = parsePastedTrades(pasteText);

  const handleBulkPasteImport = async () => {
    if (parsedPreview.length === 0) {
      toast.error("No valid trades detected in pasted text.");
      return;
    }
    await startImportWithDuplicateCheck(parsedPreview);
  };

  if (!isOpen) return null;

  return (
    <Portal>
      <div className="fixed inset-0 z-[9999] overflow-y-auto bg-black/80 backdrop-blur-sm">
        <div className="min-h-full flex items-center justify-center p-4 py-10">
          <div className="premium-card w-full max-w-2xl p-6 shadow-2xl relative">
        <button onClick={onClose} className="absolute top-4 right-4 text-secondary hover:text-primary transition-colors">
          <i className="las la-times text-2xl"></i>
        </button>
        <h2 className="text-xl font-bold text-primary mb-6">
          Import Trades
        </h2>

        {reviewItems ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <p className="text-xs sm:text-sm font-bold text-primary">
                  Duplicate Check: {reviewItems.filter((i) => !i.isDuplicate).length} New •{" "}
                  <span className="text-amber-600 dark:text-amber-400">
                    {reviewItems.filter((i) => i.isDuplicate).length} Duplicate
                  </span>
                </p>
                <p className="text-[11px] text-secondary">
                  Duplicates are unchecked by default. Check any trade to add it anyway, or leave unchecked to remove/skip.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {reviewItems.some((i) => i.isDuplicate && i.existingTradeId) && (
                  <button
                    type="button"
                    onClick={() => {
                      setUpdateReviewIdx(
                        new Set(
                          reviewItems
                            .filter((i) => i.isDuplicate && i.existingTradeId)
                            .map((i) => i.index)
                        )
                      );
                      setSelectedReviewIdx(
                        new Set(reviewItems.filter((i) => !i.isDuplicate).map((i) => i.index))
                      );
                    }}
                    className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold cursor-pointer"
                  >
                    Update All Matched
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setUpdateReviewIdx(new Set());
                    setSelectedReviewIdx(
                      new Set(reviewItems.filter((i) => !i.isDuplicate).map((i) => i.index))
                    );
                  }}
                  className="px-2.5 py-1 rounded-lg bg-surface border border-default text-[11px] font-bold text-secondary hover:text-primary cursor-pointer"
                >
                  Skip Duplicates
                </button>
              </div>
            </div>

            <div className="max-h-72 overflow-y-auto divide-y divide-subtle rounded-xl border border-default bg-base">
              {reviewItems.map((item) => {
                const isAdd = selectedReviewIdx.has(item.index);
                const isUpdate = updateReviewIdx.has(item.index);
                const t = item.trade;
                return (
                  <div
                    key={item.index}
                    className={`p-3 flex items-center justify-between gap-3 transition-colors ${
                      item.isDuplicate ? "bg-amber-500/5" : "hover:bg-elevated/40"
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={isAdd || isUpdate}
                        onChange={() => {
                          if (isUpdate) {
                            setUpdateReviewIdx((prev) => {
                              const next = new Set(prev);
                              next.delete(item.index);
                              return next;
                            });
                          } else {
                            setSelectedReviewIdx((prev) => {
                              const next = new Set(prev);
                              if (next.has(item.index)) next.delete(item.index);
                              else next.add(item.index);
                              return next;
                            });
                          }
                        }}
                        className="mt-1 rounded border-default text-blue-600 focus:ring-blue-500"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-xs text-primary">{t.symbol}</span>
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                              t.direction === "BUY"
                                ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25"
                                : "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/25"
                            }`}
                          >
                            {t.direction}
                          </span>
                          {item.isDuplicate ? (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                              Duplicate
                            </span>
                          ) : (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                              New
                            </span>
                          )}
                          {item.isDuplicate && item.existingTradeId && (
                            <button
                              type="button"
                              onClick={() => {
                                setUpdateReviewIdx((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(item.index)) next.delete(item.index);
                                  else next.add(item.index);
                                  return next;
                                });
                                setSelectedReviewIdx((prev) => {
                                  const next = new Set(prev);
                                  next.delete(item.index);
                                  return next;
                                });
                              }}
                              className={`text-[10px] font-bold px-2 py-0.5 rounded border cursor-pointer transition-colors ${
                                isUpdate
                                  ? "bg-blue-600 text-white border-blue-600"
                                  : "bg-surface text-blue-600 dark:text-blue-400 border-blue-500/30 hover:bg-blue-500/10"
                              }`}
                            >
                              {isUpdate ? "Will Update ✓" : "Update Existing"}
                            </button>
                          )}
                        </div>
                        <p className="text-[11px] font-mono text-secondary truncate mt-0.5">
                          {new Date(t.open_time).toLocaleString()} • {t.lot_size} lots • {t.open_price} → {t.close_price}
                        </p>
                        {item.matchReason && (
                          <p className="text-[10px] text-amber-600 dark:text-amber-400 font-medium">
                            {item.matchReason}
                          </p>
                        )}
                      </div>
                    </div>
                    <span
                      className={`font-mono font-extrabold text-xs shrink-0 ${
                        t.profit_loss >= 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      }`}
                    >
                      {t.profit_loss >= 0 ? "+" : ""}
                      {t.profit_loss.toFixed(2)}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-col-reverse sm:flex-row items-center justify-between gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setReviewItems(null);
                  setUpdateReviewIdx(new Set());
                }}
                className="w-full sm:w-auto px-4 py-2 rounded-xl border border-default bg-elevated text-xs font-bold text-secondary hover:text-primary cursor-pointer"
              >
                ← Back
              </button>
              <button
                type="button"
                disabled={loading || (selectedReviewIdx.size === 0 && updateReviewIdx.size === 0)}
                onClick={handleConfirmReviewedImport}
                className="btn-primary w-full sm:w-auto flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {loading ? (
                  <LoadingSpinner className="w-4 h-4 border-white" />
                ) : (
                  <i className="las la-check-circle text-base" />
                )}
                <span>
                  Apply ({selectedReviewIdx.size} Add, {updateReviewIdx.size} Update)
                </span>
              </button>
            </div>
          </div>
        ) : (
        <>
        <div className="flex gap-4 border-b border-default mb-6 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setActiveTab("paste")}
            className={`pb-3 text-xs sm:text-sm font-bold uppercase tracking-wider transition-colors border-b-2 whitespace-nowrap ${
              activeTab === "paste" ? "border-blue-500 text-blue-600 dark:text-blue-400" : "border-transparent text-muted hover:text-secondary"
            }`}
          >
            Paste Table / Text
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("csv")}
            className={`pb-3 text-xs sm:text-sm font-bold uppercase tracking-wider transition-colors border-b-2 whitespace-nowrap ${
              activeTab === "csv" ? "border-blue-500 text-blue-600 dark:text-blue-400" : "border-transparent text-muted hover:text-secondary"
            }`}
          >
            PDF / Excel / CSV
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("api")}
            className={`pb-3 text-xs sm:text-sm font-bold uppercase tracking-wider transition-colors border-b-2 whitespace-nowrap ${
              activeTab === "api" ? "border-blue-500 text-blue-600 dark:text-blue-400" : "border-transparent text-muted hover:text-secondary"
            }`}
          >
            Dhan API Sync
          </button>
        </div>

        {activeTab === "paste" && (
          <div className="space-y-4">
            <div className="bg-blue-500/10 border border-blue-500/20 p-3.5 rounded-xl text-xs text-blue-700 dark:text-blue-300 leading-relaxed">
              Copy &amp; paste your trade table directly from TradeVault / MT5 / spreadsheets (e.g. Date/Time, Symbol, Buy/Sell, Entry, Exit, Lots, P/L, Win/Loss, Duration).
            </div>

            <textarea
              rows={7}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={"Dec 3, 2026 19:31\nBTCUSD\nsell\n53395.62\n53291.60\n0.03\n+$3.12\nWin\n6m"}
              className="w-full bg-base border border-default rounded-xl p-3 text-xs font-mono text-primary outline-none focus:border-blue-500 transition-colors"
            />

            {parsedPreview.length > 0 && (
              <div className="rounded-xl border border-default bg-elevated/50 p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-primary">
                    Detected {parsedPreview.length} trade{parsedPreview.length !== 1 ? "s" : ""}
                  </span>
                  <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                    Net P/L: {parsedPreview.reduce((s, t) => s + t.profit_loss, 0).toFixed(2)}
                  </span>
                </div>
                <div className="max-h-36 overflow-y-auto divide-y divide-subtle text-[11px] font-mono">
                  {parsedPreview.slice(0, 8).map((t, idx) => (
                    <div key={idx} className="py-1.5 flex items-center justify-between gap-2">
                      <span className="font-bold text-primary">{t.symbol}</span>
                      <span className={t.direction === "BUY" ? "text-emerald-500" : "text-rose-500"}>{t.direction}</span>
                      <span className="text-secondary">{t.open_price} -&gt; {t.close_price}</span>
                      <span className="text-secondary">{t.lot_size}</span>
                      <span className={t.profit_loss >= 0 ? "text-emerald-500 font-bold" : "text-rose-500 font-bold"}>
                        {t.profit_loss >= 0 ? "+" : ""}{t.profit_loss.toFixed(2)}
                      </span>
                    </div>
                  ))}
                  {parsedPreview.length > 8 && (
                    <div className="py-1 text-center text-muted">
                      + {parsedPreview.length - 8} more trades...
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="flex justify-end pt-2">
              <button
                type="button"
                disabled={loading || !pasteText.trim()}
                onClick={handleBulkPasteImport}
                className="btn-primary w-full sm:w-auto flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {loading ? (
                  <LoadingSpinner className="w-5 h-5 border-white" />
                ) : (
                  <>
                    <i className="las la-file-import text-lg"></i>
                    Import {parsedPreview.length > 0 ? parsedPreview.length : ""} Trades
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {activeTab === "api" && (
          <form onSubmit={handleApiSync} className="space-y-4">
            <div className="bg-blue-500/10 border border-blue-500/20 p-4 rounded-lg mb-6">
              <h4 className="text-blue-400 font-bold text-sm mb-2 flex items-center gap-2">
                <i className="las la-info-circle text-lg"></i> How to get credentials
              </h4>
              <p className="text-xs text-secondary leading-relaxed">
                1. Go to Dhan Web &gt; My Profile &gt; DhanHQ APIs.<br/>
                2. Switch the toggle to <strong>Access Token</strong> (not API Key).<br/>
                3. Your Client ID is your 10-digit Dhan Login ID.<br/>
                4. Access Tokens are valid for 24 hours. You must generate a new one daily to sync.
              </p>
            </div>

            <div>
              <label className="label-premium block mb-2">Dhan Client ID</label>
              <input 
                type="text" 
                className="input-premium w-full"
                placeholder="e.g. 1100001234"
                value={clientId}
                onChange={e => setClientId(e.target.value)}
                required
              />
            </div>
            
            <div>
              <label className="label-premium block mb-2">Access Token (24h validity)</label>
              <input 
                type="password"
                className="input-premium w-full"
                placeholder="eyJ0eXAiOi..."
                value={accessToken}
                onChange={e => setAccessToken(e.target.value)}
                required
              />
            </div>

            <div className="pt-2">
              <label className="block text-xs font-bold text-muted uppercase tracking-wider mb-3">Sync Date</label>
              
              {/* Sleek Toggle Buttons */}
              <div className="flex bg-elevated/50 p-1 rounded-xl border border-default mb-5">
                <button
                  type="button"
                  onClick={() => setDateRangeType("today")}
                  className={`flex-1 flex items-center justify-center gap-2 py-2 text-sm font-bold rounded-lg transition-all ${
                    dateRangeType === "today" ? "bg-primary/10 text-primary shadow-sm" : "text-muted hover:text-secondary"
                  }`}
                >
                  <i className="las la-clock text-lg"></i> Today
                </button>
                <button
                  type="button"
                  onClick={() => setDateRangeType("single")}
                  className={`flex-1 flex items-center justify-center gap-2 py-2 text-sm font-bold rounded-lg transition-all ${
                    dateRangeType === "single" ? "bg-primary/10 text-primary shadow-sm" : "text-muted hover:text-secondary"
                  }`}
                >
                  <i className="las la-calendar-day text-lg"></i> Single Date
                </button>
                <button
                  type="button"
                  onClick={() => setDateRangeType("custom")}
                  className={`flex-1 flex items-center justify-center gap-2 py-2 text-sm font-bold rounded-lg transition-all ${
                    dateRangeType === "custom" ? "bg-primary/10 text-primary shadow-sm" : "text-muted hover:text-secondary"
                  }`}
                >
                  <i className="las la-calendar-week text-lg"></i> Date Range
                </button>
              </div>

              {dateRangeType === "single" && (
                <div className="relative group mb-5">
                  <label className="label-premium block mb-2">Select Date</label>
                  <DatePicker 
                    value={fromDate}
                    onChange={setFromDate}
                    maxDate={new Date().toISOString().split("T")[0]}
                  />
                </div>
              )}

              {dateRangeType === "custom" && (
                <div className="mb-5 z-50">
                  <label className="label-premium block mb-2">Select Range</label>
                  <DateRangePicker 
                    value={datePreset}
                    onChange={(range: DateRange) => {
                      setDatePreset(range.preset);
                      setFromDate(range.start ? format(range.start, "yyyy-MM-dd") : "");
                      setToDate(range.end ? format(range.end, "yyyy-MM-dd") : "");
                    }}
                    className="w-full"
                  />
                </div>
              )}
            </div>

            <div className="flex justify-end pt-4">
              <button 
                type="submit" 
                disabled={loading}
                className="btn-primary w-full sm:w-auto flex items-center justify-center gap-2"
              >
                {loading ? <LoadingSpinner className="w-5 h-5 border-white" /> : (
                  <><i className="las la-sync"></i> Sync Trades</>
                )}
              </button>
            </div>
          </form>
        )}

        {activeTab === "csv" && (
          <div className="text-center py-8">
            <div className="w-16 h-16 bg-elevated rounded-full flex items-center justify-center mx-auto mb-4 border border-default">
              <i className="las la-file-pdf text-3xl text-secondary"></i>
            </div>
            <h3 className="text-primary font-bold mb-2">Upload PDF Statement, CSV, or Excel</h3>
            <p className="text-secondary text-sm mb-6">
              Supports Exness / MT4 / MT5 PDF account statements (any file name) as well as CSV &amp; Excel files.
            </p>
            
            {loading ? (
               <div className="flex justify-center p-4"><LoadingSpinner className="w-8 h-8 border-blue-500" /></div>
            ) : (
              <label className="btn-primary inline-flex items-center justify-center gap-2 cursor-pointer">
                <i className="las la-upload"></i> Browse PDF / CSV / Excel
                <input 
                  type="file" 
                  accept=".pdf,.csv,.xlsx,.xls" 
                  className="hidden"
                  onChange={handleFileUpload} 
                />
              </label>
            )}
          </div>
        )}
        </>
        )}
      </div>
      </div>
      </div>
    </Portal>
  );
}
