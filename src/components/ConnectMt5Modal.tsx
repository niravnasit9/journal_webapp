"use client";

import { useState } from "react";
import toast from "react-hot-toast";
import { AccountDoc } from "@/lib/firebase/schema";
import Portal from "@/components/ui/Portal";

interface ConnectMt5ModalProps {
  isOpen: boolean;
  onClose: () => void;
  account: AccountDoc;
  onConnected?: () => void;
}

export default function ConnectMt5Modal({
  isOpen,
  onClose,
  account,
  onConnected,
}: ConnectMt5ModalProps) {
  const [tab, setTab] = useState<"cloud" | "python" | "ea">("cloud");
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [investorPasswordInput, setInvestorPasswordInput] = useState("");
  const [cloudLogin, setCloudLogin] = useState(account.mt5_login || "");
  const [cloudServer, setCloudServer] = useState(account.mt5_server || account.broker || "");
  const [cloudPassword, setCloudPassword] = useState("");
  const [syncingCloud, setSyncingCloud] = useState(false);

  if (!isOpen) return null;

  const webhookUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/api/mt5-webhook`
      : "/api/mt5-webhook";
  const apiKey = "TRADIN_JOURNAL_SECRET_123";
  const mt5Login = account.mt5_login || "";
  const mt5Server = account.mt5_server || account.broker || "";

  const handleCopy = (label: string, value: string) => {
    navigator.clipboard.writeText(value);
    setCopiedField(label);
    toast.success(`${label} copied`);
    setTimeout(() => setCopiedField(null), 1800);
  };

  const handleDownloadPython = () => {
    const escapedPass = investorPasswordInput.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    const loginNum = /^\d+$/.test(mt5Login.trim()) ? mt5Login.trim() : "0";

    const pyContent = `"""
ProfitPulse - Free Windows MT5 Auto-Sync Bridge
Connects directly to your installed MT5 terminal (no MetaEditor or EA required).
Requirements: pip install MetaTrader5 requests
"""

import time
from datetime import datetime, timezone
import getpass
import MetaTrader5 as mt5
import requests

WEBHOOK_URL = "${webhookUrl}"
ACCOUNT_ID = "${account.id}"
API_KEY = "${apiKey}"

MT5_LOGIN = ${loginNum}
MT5_SERVER = "${mt5Server.replace(/"/g, '\\"')}"
MT5_PASSWORD = "${escapedPass}"
SYNC_INTERVAL_SECONDS = 15


def to_iso(ts: int) -> str:
    return datetime.fromtimestamp(ts, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def sync_once():
    info = mt5.account_info()
    if info is None:
        print("Failed to read MT5 account_info:", mt5.last_error())
        return

    deals = mt5.history_deals_get(0, int(time.time()) + 86400)
    if deals is None:
        deals = []

    initial_deposit = 0.0
    entries_by_pos = {}
    closed_trades = []

    for d in deals:
        if d.type == mt5.DEAL_TYPE_BALANCE:
            if d.profit > 0 and initial_deposit == 0.0:
                initial_deposit = float(d.profit)
            continue

        if d.entry == mt5.DEAL_ENTRY_IN:
            entries_by_pos[d.position_id] = d

    for d in deals:
        if d.entry not in (mt5.DEAL_ENTRY_OUT, mt5.DEAL_ENTRY_INOUT):
            continue
        if d.type not in (mt5.DEAL_TYPE_BUY, mt5.DEAL_TYPE_SELL):
            continue

        in_deal = entries_by_pos.get(d.position_id)
        price_open = float(in_deal.price) if in_deal else float(d.price)
        time_open = to_iso(int(in_deal.time)) if in_deal else to_iso(int(d.time))
        open_type = (
            (0 if in_deal.type == mt5.DEAL_TYPE_BUY else 1)
            if in_deal
            else (1 if d.type == mt5.DEAL_TYPE_BUY else 0)
        )
        total_commission = float(d.commission) + (float(in_deal.commission) if in_deal else 0.0)

        closed_trades.append({
            "ticket": str(d.ticket),
            "symbol": d.symbol,
            "type": open_type,
            "volume": float(d.volume),
            "price_open": price_open,
            "price_close": float(d.price),
            "time_open": time_open,
            "time_close": to_iso(int(d.time)),
            "profit": float(d.profit),
            "commission": total_commission,
            "swap": float(d.swap),
        })

    payload = {
        "account_id": ACCOUNT_ID,
        "balance": float(info.balance),
        "equity": float(info.equity),
        "initial_balance": initial_deposit,
        "currency": info.currency or "USD",
        "trades": closed_trades,
    }

    res = requests.post(
        WEBHOOK_URL,
        json=payload,
        headers={"Content-Type": "application/json", "X-API-KEY": API_KEY},
        timeout=15,
    )
    if res.status_code == 200:
        print(f"[{datetime.now().strftime('%H:%M:%S')}] Synced {len(closed_trades)} trades | Balance: {info.balance:.2f} {info.currency}")
    else:
        print(f"Sync failed ({res.status_code}): {res.text}")


def main():
    password = MT5_PASSWORD or getpass.getpass("Enter MT5 Investor Password: ")

    init_ok = mt5.initialize()
    if not init_ok:
        print("MT5 initialize() failed. Make sure MetaTrader 5 is installed on this Windows PC:", mt5.last_error())
        return

    if MT5_LOGIN and MT5_SERVER and password:
        logged_in = mt5.login(login=MT5_LOGIN, password=password, server=MT5_SERVER)
        if not logged_in:
            print("MT5 login failed:", mt5.last_error())
            mt5.shutdown()
            return

    print(f"Connected to MT5 ({MT5_SERVER} / {MT5_LOGIN}). Auto-syncing every {SYNC_INTERVAL_SECONDS}s...")
    try:
        while True:
            sync_once()
            time.sleep(SYNC_INTERVAL_SECONDS)
    except KeyboardInterrupt:
        print("Stopped.")
    finally:
        mt5.shutdown()


if __name__ == "__main__":
    main()
`;

    const blob = new Blob([pyContent], { type: "text/x-python;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mt5_auto_sync_${mt5Login || account.id.slice(0, 6)}.py`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Downloaded Python Auto-Sync script");
  };

  const handleDownloadBat = () => {
    const fileName = `mt5_auto_sync_${mt5Login || account.id.slice(0, 6)}.py`;
    const batContent = `@echo off
echo Installing dependencies (if needed)...
pip install -q MetaTrader5 requests
echo Starting ProfitPulse MT5 Auto-Sync...
python "${fileName}"
pause
`;
    const blob = new Blob([batContent], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "start_mt5_sync.bat";
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Downloaded start_mt5_sync.bat");
  };

  const handleDownloadEa = () => {
    const mq5Content = `//+------------------------------------------------------------------+
//|                                              ProfitPulseSync.mq5 |
//|                        Direct MT5 Trade Sync via Webhook         |
//+------------------------------------------------------------------+
#property copyright "ProfitPulse"
#property version   "1.10"
#property strict

input string WebhookURL = "${webhookUrl}";
input string AccountID  = "${account.id}";
input string ApiKey     = "${apiKey}";
input int    SyncSeconds = 30;

int OnInit()
{
   EventSetTimer(SyncSeconds);
   Print("ProfitPulseSync initialized for account: ", AccountID);
   SyncClosedTrades();
   return(INIT_SUCCEEDED);
}

void OnDeinit(const int reason)
{
   EventKillTimer();
}

void OnTimer()
{
   SyncClosedTrades();
}

void OnTradeTransaction(const MqlTradeTransaction& trans,
                        const MqlTradeRequest& request,
                        const MqlTradeResult& result)
{
   if(trans.type == TRADE_TRANSACTION_DEAL_ADD)
   {
      SyncClosedTrades();
   }
}

void SyncClosedTrades()
{
   HistorySelect(0, TimeCurrent());
   int totalDeals = HistoryDealsTotal();

   string tradesJson = "[";
   int count = 0;
   double initialDeposit = 0;

   for(int i = 0; i < totalDeals; i++)
   {
      ulong ticket = HistoryDealGetTicket(i);
      if(ticket == 0) continue;

      long dealType = HistoryDealGetInteger(ticket, DEAL_TYPE);
      if(dealType == DEAL_TYPE_BALANCE)
      {
         double dep = HistoryDealGetDouble(ticket, DEAL_PROFIT);
         if(dep > 0 && initialDeposit == 0) initialDeposit = dep;
         continue;
      }

      long entry = HistoryDealGetInteger(ticket, DEAL_ENTRY);
      if(entry != DEAL_ENTRY_OUT && entry != DEAL_ENTRY_INOUT) continue;

      if(dealType != DEAL_TYPE_BUY && dealType != DEAL_TYPE_SELL) continue;

      string symbol = HistoryDealGetString(ticket, DEAL_SYMBOL);
      double volume = HistoryDealGetDouble(ticket, DEAL_VOLUME);
      double priceClose = HistoryDealGetDouble(ticket, DEAL_PRICE);
      double profit = HistoryDealGetDouble(ticket, DEAL_PROFIT);
      double commission = HistoryDealGetDouble(ticket, DEAL_COMMISSION);
      double swap = HistoryDealGetDouble(ticket, DEAL_SWAP);
      datetime closeTime = (datetime)HistoryDealGetInteger(ticket, DEAL_TIME);
      long posId = HistoryDealGetInteger(ticket, DEAL_POSITION_ID);

      double priceOpen = priceClose;
      datetime openTime = closeTime;
      long openType = (dealType == DEAL_TYPE_BUY ? 1 : 0);
      for(int j = 0; j < totalDeals; j++)
      {
         ulong inTicket = HistoryDealGetTicket(j);
         if(inTicket == 0) continue;
         if(HistoryDealGetInteger(inTicket, DEAL_POSITION_ID) == posId &&
            HistoryDealGetInteger(inTicket, DEAL_ENTRY) == DEAL_ENTRY_IN)
         {
            priceOpen = HistoryDealGetDouble(inTicket, DEAL_PRICE);
            openTime = (datetime)HistoryDealGetInteger(inTicket, DEAL_TIME);
            long inType = HistoryDealGetInteger(inTicket, DEAL_TYPE);
            openType = (inType == DEAL_TYPE_BUY ? 0 : 1);
            commission += HistoryDealGetDouble(inTicket, DEAL_COMMISSION);
            break;
         }
      }

      string openIso = TimeToString(openTime, TIME_DATE|TIME_MINUTES|TIME_SECONDS);
      StringReplace(openIso, ".", "-");
      StringReplace(openIso, " ", "T");
      openIso += "Z";

      string closeIso = TimeToString(closeTime, TIME_DATE|TIME_MINUTES|TIME_SECONDS);
      StringReplace(closeIso, ".", "-");
      StringReplace(closeIso, " ", "T");
      closeIso += "Z";

      if(count > 0) tradesJson += ",";
      tradesJson += StringFormat(
         "{\\"ticket\\":\\"%I64u\\",\\"symbol\\":\\"%s\\",\\"type\\":%d,\\"volume\\":%.2f,\\"price_open\\":%.5f,\\"price_close\\":%.5f,\\"time_open\\":\\"%s\\",\\"time_close\\":\\"%s\\",\\"profit\\":%.2f,\\"commission\\":%.2f,\\"swap\\":%.2f}",
         ticket, symbol, openType, volume, priceOpen, priceClose, openIso, closeIso, profit, commission, swap
      );
      count++;
   }
   tradesJson += "]";

   double balance = AccountInfoDouble(ACCOUNT_BALANCE);
   double equity  = AccountInfoDouble(ACCOUNT_EQUITY);
   string curr    = AccountInfoString(ACCOUNT_CURRENCY);

   string payload = StringFormat(
      "{\\"account_id\\":\\"%s\\",\\"balance\\":%.2f,\\"equity\\":%.2f,\\"initial_balance\\":%.2f,\\"currency\\":\\"%s\\",\\"trades\\":%s}",
      AccountID, balance, equity, initialDeposit, curr, tradesJson
   );

   char post[];
   char result[];
   string headers = "Content-Type: application/json\\r\\nX-API-KEY: " + ApiKey + "\\r\\n";
   StringToCharArray(payload, post, 0, WHOLE_ARRAY, CP_UTF8);
   ArrayResize(post, ArraySize(post) - 1);

   string resultHeaders;
   int res = WebRequest("POST", WebhookURL, headers, 10000, post, result, resultHeaders);
   if(res == 200)
   {
      Print("ProfitPulseSync: Synced ", count, " closed trades. Balance=", balance);
   }
   else if(res == -1)
   {
      Print("ProfitPulseSync Error: Add ", WebhookURL, " to Tools -> Options -> Expert Advisors -> Allow WebRequest.");
   }
   else
   {
      Print("ProfitPulseSync HTTP ", res, ": ", CharArrayToString(result));
   }
}
`;

    const blob = new Blob([mq5Content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "ProfitPulseSync.mq5";
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Downloaded ProfitPulseSync.mq5");
  };

  return (
    <Portal>
      <div className="fixed inset-0 z-[9999] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
        <div className="w-full max-w-xl bg-surface border border-default rounded-2xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-4 border-b border-default bg-elevated/50">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-600 dark:text-blue-400">
                <i className="las la-plug text-xl"></i>
              </div>
              <div>
                <h3 className="text-base font-bold text-primary">Connect MT5 Auto-Sync</h3>
                <p className="text-xs text-secondary">
                  {account.label} {mt5Login ? `• Login: ${mt5Login}` : ""}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-muted hover:text-primary rounded-lg hover:bg-elevated transition-colors"
            >
              <i className="las la-times text-xl"></i>
            </button>
          </div>

          {/* Method Tabs */}
          <div className="flex border-b border-default bg-base px-4 pt-2 gap-2 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setTab("cloud")}
              className={`px-3 py-2 text-xs font-bold border-b-2 transition-colors whitespace-nowrap ${
                tab === "cloud"
                  ? "border-blue-500 text-blue-600 dark:text-blue-400"
                  : "border-transparent text-secondary hover:text-primary"
              }`}
            >
              Cloud Sync (No PC Needed)
            </button>
            <button
              type="button"
              onClick={() => setTab("python")}
              className={`px-3 py-2 text-xs font-bold border-b-2 transition-colors whitespace-nowrap ${
                tab === "python"
                  ? "border-blue-500 text-blue-600 dark:text-blue-400"
                  : "border-transparent text-secondary hover:text-primary"
              }`}
            >
              Windows Auto-Sync (No EA)
            </button>
            <button
              type="button"
              onClick={() => setTab("ea")}
              className={`px-3 py-2 text-xs font-bold border-b-2 transition-colors whitespace-nowrap ${
                tab === "ea"
                  ? "border-blue-500 text-blue-600 dark:text-blue-400"
                  : "border-transparent text-secondary hover:text-primary"
              }`}
            >
              MT5 EA (.mq5)
            </button>
          </div>

          {/* Body */}
          <div className="p-5 overflow-y-auto space-y-5">
            {tab === "cloud" ? (
              <div className="space-y-4">
                <div className="rounded-xl bg-blue-500/10 border border-blue-500/20 p-3.5 text-xs text-blue-700 dark:text-blue-300 leading-relaxed">
                  <strong>Cloud Auto-Sync (MetaAPI):</strong> Works 24/7 with no MT5 Desktop needed on your PC. Requires an active MetaAPI billing balance.
                </div>

                {account.metaapi_account_id ? (
                  <div className="space-y-3">
                    <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-700 dark:text-emerald-300">
                      Linked to MetaAPI ID: <span className="font-mono font-bold">{account.metaapi_account_id}</span>
                    </div>
                    <button
                      type="button"
                      disabled={syncingCloud}
                      onClick={async () => {
                        setSyncingCloud(true);
                        try {
                          const { syncAccountData } = await import("@/app/actions/syncActions");
                          const res = await syncAccountData(account.id);
                          if (res.success) {
                            toast.success(`Synced ${res.syncedTrades || 0} trades`);
                            if (onConnected) onConnected();
                            onClose();
                          } else {
                            toast.error(res.error || "Sync failed");
                          }
                        } catch (err: any) {
                          toast.error(err.message || "Sync failed");
                        } finally {
                          setSyncingCloud(false);
                        }
                      }}
                      className="btn-primary w-full py-2.5 text-sm flex items-center justify-center gap-2 disabled:opacity-60"
                    >
                      {syncingCloud ? (
                        <>
                          <i className="las la-spinner la-spin text-lg"></i> Syncing Trades...
                        </>
                      ) : (
                        <>
                          <i className="las la-sync text-lg"></i> Sync Trades Now
                        </>
                      )}
                    </button>
                  </div>
                ) : (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!cloudLogin.trim() || !cloudPassword.trim() || !cloudServer.trim()) {
                        toast.error("Enter Broker/Server, Login ID, and Investor Password");
                        return;
                      }
                      setSyncingCloud(true);
                      try {
                        const { provisionMetaApiAccount } = await import("@/app/actions/mt5Actions");
                        const prov = await provisionMetaApiAccount({
                          login: cloudLogin.trim(),
                          password: cloudPassword.trim(),
                          server: cloudServer.trim(),
                          name: account.label || `${cloudServer.trim()} (${cloudLogin.trim()})`,
                        });
                        if (!prov.success || !prov.metaapiAccountId) {
                          toast.error(prov.error || "Failed to link MT5");
                          return;
                        }
                        const { doc, updateDoc } = await import("firebase/firestore");
                        const { db } = await import("@/lib/firebase/config");
                        await updateDoc(doc(db, "accounts", account.id), {
                          metaapi_account_id: prov.metaapiAccountId,
                          mt5_login: cloudLogin.trim(),
                          mt5_server: cloudServer.trim(),
                        });
                        const { syncAccountData } = await import("@/app/actions/syncActions");
                        const syncRes = await syncAccountData(account.id);
                        toast.success(
                          syncRes.success
                            ? `Connected & synced ${syncRes.syncedTrades || 0} trades!`
                            : "MT5 account linked!"
                        );
                        if (onConnected) onConnected();
                        onClose();
                      } catch (err: any) {
                        toast.error(err.message || "Connection failed");
                      } finally {
                        setSyncingCloud(false);
                      }
                    }}
                    className="space-y-3"
                  >
                    <div>
                      <label className="block text-[11px] font-bold text-secondary uppercase tracking-wider mb-1">
                        Broker / Server
                      </label>
                      <input
                        required
                        type="text"
                        placeholder="e.g. Elefin-Live"
                        value={cloudServer}
                        onChange={(e) => setCloudServer(e.target.value)}
                        className="w-full bg-base border border-default rounded-xl px-3.5 py-2.5 text-sm text-primary outline-none focus:border-blue-500"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-secondary uppercase tracking-wider mb-1">
                          Account ID / Login
                        </label>
                        <input
                          required
                          type="text"
                          placeholder="e.g. 50123456"
                          value={cloudLogin}
                          onChange={(e) => setCloudLogin(e.target.value)}
                          className="w-full bg-base border border-default rounded-xl px-3.5 py-2.5 text-sm text-primary outline-none focus:border-blue-500 font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-secondary uppercase tracking-wider mb-1">
                          Investor Password
                        </label>
                        <input
                          required
                          type="password"
                          placeholder="Read-only password"
                          value={cloudPassword}
                          onChange={(e) => setCloudPassword(e.target.value)}
                          className="w-full bg-base border border-default rounded-xl px-3.5 py-2.5 text-sm text-primary outline-none focus:border-blue-500"
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={syncingCloud}
                      className="btn-primary w-full py-2.5 text-sm flex items-center justify-center gap-2 disabled:opacity-60"
                    >
                      {syncingCloud ? (
                        <>
                          <i className="las la-spinner la-spin text-lg"></i> Connecting &amp; Syncing...
                        </>
                      ) : (
                        <>
                          <i className="las la-link text-lg"></i> Connect &amp; Sync Trades
                        </>
                      )}
                    </button>
                  </form>
                )}
              </div>
            ) : tab === "python" ? (
              <>
                <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 p-3.5 text-xs text-emerald-700 dark:text-emerald-300 leading-relaxed">
                  <strong>100% Free — No MetaEditor or EA Pasting:</strong> Connects directly to your Windows MT5 terminal using your Login, Investor Password, and Server, then syncs Starting Balance, Balance, Equity, and all trades every 15 seconds.
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-secondary uppercase tracking-wider mb-1.5">
                    Investor Password (optional to pre-fill script)
                  </label>
                  <input
                    type="password"
                    placeholder="Leave blank to type in terminal when starting"
                    value={investorPasswordInput}
                    onChange={(e) => setInvestorPasswordInput(e.target.value)}
                    className="w-full bg-base border border-default rounded-xl px-3.5 py-2.5 text-sm text-primary outline-none focus:border-blue-500 transition-colors"
                  />
                </div>

                <div className="bg-elevated/60 border border-default rounded-xl p-4 space-y-2 text-xs text-secondary">
                  <p className="font-bold text-primary">How to run (2 steps):</p>
                  <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
                    <li>Download both files below into the same folder on your Windows PC (where MT5 is installed).</li>
                    <li>Double-click <code className="text-primary font-mono">start_mt5_sync.bat</code> — it installs <code className="text-primary font-mono">MetaTrader5</code> and starts auto-syncing all your trades live.</li>
                  </ol>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={handleDownloadPython}
                    className="btn-primary py-2.5 px-4 text-sm flex items-center justify-center gap-2"
                  >
                    <i className="las la-file-code text-lg"></i>
                    Download Sync Script (.py)
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadBat}
                    className="py-2.5 px-4 rounded-xl border border-default bg-elevated hover:bg-base text-primary font-bold text-sm flex items-center justify-center gap-2 transition-colors"
                  >
                    <i className="las la-play-circle text-lg text-emerald-500"></i>
                    Download Launcher (.bat)
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 p-3.5 text-xs text-emerald-700 dark:text-emerald-300 leading-relaxed">
                  <strong>EA Webhook Sync (100% Free):</strong> Runs inside MT5 (ideal for VPS) and pushes closed trades, balance, and equity automatically.
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="block text-[11px] font-bold text-secondary uppercase tracking-wider mb-1">
                      Webhook URL
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        readOnly
                        value={webhookUrl}
                        className="flex-1 bg-base border border-default rounded-lg px-3 py-2 text-xs font-mono text-primary outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleCopy("Webhook URL", webhookUrl)}
                        className="px-3 py-2 rounded-lg border border-default bg-elevated hover:bg-base text-xs font-bold text-primary transition-colors shrink-0"
                      >
                        {copiedField === "Webhook URL" ? "Copied" : "Copy"}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-secondary uppercase tracking-wider mb-1">
                        Account ID
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          readOnly
                          value={account.id}
                          className="flex-1 min-w-0 bg-base border border-default rounded-lg px-3 py-2 text-xs font-mono text-primary outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleCopy("Account ID", account.id)}
                          className="px-3 py-2 rounded-lg border border-default bg-elevated hover:bg-base text-xs font-bold text-primary transition-colors shrink-0"
                        >
                          {copiedField === "Account ID" ? "Copied" : "Copy"}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-secondary uppercase tracking-wider mb-1">
                        Header (X-API-KEY)
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          readOnly
                          value={apiKey}
                          className="flex-1 min-w-0 bg-base border border-default rounded-lg px-3 py-2 text-xs font-mono text-primary outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleCopy("API Key", apiKey)}
                          className="px-3 py-2 rounded-lg border border-default bg-elevated hover:bg-base text-xs font-bold text-primary transition-colors shrink-0"
                        >
                          {copiedField === "API Key" ? "Copied" : "Copy"}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleDownloadEa}
                  className="btn-primary w-full py-2.5 text-sm flex items-center justify-center gap-2"
                >
                  <i className="las la-download text-lg"></i>
                  Download ProfitPulseSync.mq5
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </Portal>
  );
}
