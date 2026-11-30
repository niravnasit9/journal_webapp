"use client";

import React, { useState, useRef, useEffect, useMemo } from "react";
import { useAuth } from "@/lib/firebase/authContext";
import { useUiStore } from "@/store/useUiStore";
import { useDemo } from "@/lib/demoContext";
import { db } from "@/lib/firebase/config";
import { collection, query, where, getDocs, doc, getDoc, setDoc, deleteDoc } from "firebase/firestore";
import { TradeDoc, AccountDoc } from "@/lib/firebase/schema";
import { DEMO_ACCOUNTS, generateTradesForAccount } from "@/lib/adminDemoData";
import {
  generateConversationalAiReply,
  isDomesticTrade,
  ConversationTurn,
} from "@/lib/tradingAiEngine";
import { Button } from "@/components/ui/Button";

interface ChatMessage {
  id: string;
  sender: "user" | "ai";
  timestamp: string;
  content: string;
  followUpSuggestions?: string[];
}

const STARTER_PROMPTS = [
  {
    category: "Performance",
    title: "Win Rate Check",
    prompt: "What is my current win rate across my accounts?",
    icon: "las la-chart-pie",
  },
  {
    category: "Discipline",
    title: "Execution Leaks",
    prompt: "What is my biggest trading mistake right now?",
    icon: "las la-exclamation-triangle",
  },
  {
    category: "Connectivity",
    title: "Broker Setup",
    prompt: "How do I connect my MT5 broker or import Zerodha trades?",
    icon: "las la-plug",
  },
  {
    category: "Market Timing",
    title: "Session Hours",
    prompt: "Which trading session in IST is most profitable for me?",
    icon: "las la-clock",
  },
];

const LOCAL_STORAGE_KEY = "trading_ai_conversational_session";

/**
 * Format markdown text with bold, inline tickers, lists, and clean paragraphs.
 * Dual-theme compatible (Light and Dark).
 */
function FormattedMessageText({ text }: { text: string }) {
  const paragraphs = text.split(/\n\n+/);

  return (
    <div className="space-y-2.5 text-xs sm:text-[13px] leading-relaxed select-text">
      {paragraphs.map((para, pIdx) => {
        // Bullet list check
        if (para.includes("\n• ") || para.startsWith("• ") || para.includes("\n- ") || para.startsWith("- ")) {
          const lines = para.split("\n");
          return (
            <div key={pIdx} className="space-y-1.5 my-1.5">
              {lines.map((line, lIdx) => {
                const cleanLine = line.replace(/^[•\-]\s*/, "");
                return (
                  <div key={lIdx} className="flex items-start gap-2 pl-0.5">
                    <span className="text-slate-400 dark:text-slate-500 shrink-0 select-none mt-0.5">•</span>
                    <div className="leading-relaxed">{renderInlineMarkdown(cleanLine)}</div>
                  </div>
                );
              })}
            </div>
          );
        }

        // Ordered list check (e.g. "1. ", "2. ")
        if (/^\d+\.\s/.test(para) || para.includes("\n1. ")) {
          const lines = para.split("\n");
          return (
            <div key={pIdx} className="space-y-1.5 my-1.5">
              {lines.map((line, lIdx) => {
                const match = line.match(/^(\d+)\.\s*(.*)/);
                if (match) {
                  return (
                    <div key={lIdx} className="flex items-start gap-2 pl-0.5">
                      <span className="text-slate-500 dark:text-slate-400 font-mono text-[11px] font-bold shrink-0 select-none mt-0.5">
                        {match[1]}.
                      </span>
                      <div className="leading-relaxed">{renderInlineMarkdown(match[2])}</div>
                    </div>
                  );
                }
                return <div key={lIdx} className="leading-relaxed">{renderInlineMarkdown(line)}</div>;
              })}
            </div>
          );
        }

        // Standard paragraph
        return <p key={pIdx} className="leading-relaxed">{renderInlineMarkdown(para)}</p>;
      })}
    </div>
  );
}

/**
 * Parses bold (**text**), inline code (`code`), and key tickers for Light and Dark themes
 */
function renderInlineMarkdown(str: string): React.ReactNode[] {
  const parts = str.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);

  return parts.map((part, idx) => {
    if (part.startsWith("`") && part.endsWith("`")) {
      const code = part.slice(1, -1);
      return (
        <code
          key={idx}
          className="font-mono text-[11px] bg-slate-100 text-amber-800 dark:bg-[#070b12] dark:text-amber-300 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-800 font-medium mx-0.5 select-all"
        >
          {code}
        </code>
      );
    }
    if (part.startsWith("**") && part.endsWith("**")) {
      const boldText = part.slice(2, -2);
      return (
        <strong key={idx} className="font-semibold text-slate-900 dark:text-slate-100">
          {boldText}
        </strong>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export default function AskAiPage() {
  const { user, role } = useAuth();
  const { activeWorkspace } = useUiStore();
  const { isDemoMode } = useDemo();

  const [trades, setTrades] = useState<TradeDoc[]>([]);
  const [accounts, setAccounts] = useState<AccountDoc[]>([]);
  const [loadingData, setLoadingData] = useState<boolean>(true);

  // Scope: "UNIFIED" | "GLOBAL" | "DOMESTIC" | accountId
  const [selectedScope, setSelectedScope] = useState<string>("UNIFIED");

  // Clean empty state by default
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputValue, setInputValue] = useState<string>("");
  const [isTyping, setIsTyping] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const chatEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // 1. Fetch real user accounts & trades across BOTH Global and Domestic
  useEffect(() => {
    const initData = async () => {
      try {
        setLoadingData(true);
        let loadedTrades: TradeDoc[] = [];
        let loadedAccounts: AccountDoc[] = [];

        if (role === "admin" || isDemoMode) {
          loadedAccounts = DEMO_ACCOUNTS;
          for (const acc of DEMO_ACCOUNTS) {
            loadedTrades.push(...generateTradesForAccount(acc.id, 0, 30, 0.55, 1.0));
          }
        } else if (user) {
          const accQ = query(collection(db, "accounts"), where("owner_uid", "==", user.uid));
          const accSnap = await getDocs(accQ);
          loadedAccounts = accSnap.docs.map((d) => ({ id: d.id, ...d.data() } as AccountDoc));

          for (const acc of loadedAccounts) {
            const tQ = query(collection(db, "trades"), where("account_id", "==", acc.id));
            const tSnap = await getDocs(tQ);
            tSnap.docs.forEach((d) => {
              loadedTrades.push({ id: d.id, ...d.data() } as TradeDoc);
            });
          }
        }

        setAccounts(loadedAccounts);
        setTrades(loadedTrades);

        // 2. Restore genuine saved chat history
        let restored: ChatMessage[] = [];

        if (user) {
          try {
            const chatDocRef = doc(db, "users", user.uid, "ai_chat", "session");
            const chatSnap = await getDoc(chatDocRef);
            if (chatSnap.exists()) {
              const data = chatSnap.data();
              if (Array.isArray(data.messages) && data.messages.length > 0) {
                restored = data.messages;
              }
            }
          } catch {
            // fallback to local storage
          }
        }

        if (restored.length === 0 && typeof window !== "undefined") {
          const cached = localStorage.getItem(LOCAL_STORAGE_KEY);
          if (cached) {
            try {
              const parsed = JSON.parse(cached);
              if (Array.isArray(parsed)) {
                restored = parsed;
              }
            } catch {}
          }
        }

        setMessages(restored);
      } catch (err) {
        console.error("Failed to load journal telemetry for AI", err);
      } finally {
        setLoadingData(false);
      }
    };

    initData();
  }, [user, role, isDemoMode]);

  // Save messages to Firestore and LocalStorage
  const saveMessages = async (updated: ChatMessage[]) => {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(updated));
    } catch {}

    if (user) {
      try {
        const chatDocRef = doc(db, "users", user.uid, "ai_chat", "session");
        if (updated.length === 0) {
          await deleteDoc(chatDocRef);
        } else {
          await setDoc(
            chatDocRef,
            {
              messages: updated,
              updated_at: new Date().toISOString(),
              scope: selectedScope,
            },
            { merge: true }
          );
        }
      } catch (e) {
        console.error("Error saving chat to Firestore:", e);
      }
    }
  };

  // Filter trades based on selected scope
  const activeTrades = useMemo(() => {
    if (selectedScope === "UNIFIED") {
      return trades;
    }
    if (selectedScope === "GLOBAL") {
      return trades.filter((t) => !isDomesticTrade(t, accounts));
    }
    if (selectedScope === "DOMESTIC") {
      return trades.filter((t) => isDomesticTrade(t, accounts));
    }
    return trades.filter((t) => t.account_id === selectedScope);
  }, [trades, accounts, selectedScope]);

  const telemetrySummary = useMemo(() => {
    let globalCount = 0;
    let domesticCount = 0;

    trades.forEach((t) => {
      if (isDomesticTrade(t, accounts)) domesticCount++;
      else globalCount++;
    });

    return {
      total: trades.length,
      global: globalCount,
      domestic: domesticCount,
    };
  }, [trades, accounts]);

  const scrollToBottom = () => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    if (messages.length > 0) {
      scrollToBottom();
    }
  }, [messages, isTyping]);

  const handleSendMessage = async (textToSend?: string) => {
    const text = (textToSend || inputValue).trim();
    if (!text) return;

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      sender: "user",
      timestamp: new Date().toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour12: false, hour: "2-digit", minute: "2-digit" }),
      content: text,
    };

    const updatedWithUser = [...messages, userMsg];
    setMessages(updatedWithUser);
    setInputValue("");
    setIsTyping(true);

    if (inputRef.current) {
      inputRef.current.style.height = "auto";
    }

    const conversationHistory: ConversationTurn[] = updatedWithUser.map((m) => ({
      sender: m.sender,
      content: m.content,
      timestamp: m.timestamp,
    }));

    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          messages: conversationHistory,
          trades: activeTrades,
          accounts,
          scope: selectedScope,
          isDomestic: selectedScope === "DOMESTIC",
        }),
      });

      let aiReply: ChatMessage;

      if (res.ok) {
        const data = await res.json();
        aiReply = {
          id: `ai-${Date.now()}`,
          sender: "ai",
          timestamp: new Date().toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour12: false, hour: "2-digit", minute: "2-digit" }),
          content: data.reply,
          followUpSuggestions: data.followUpSuggestions,
        };
      } else {
        const fallback = generateConversationalAiReply(
          text,
          conversationHistory,
          activeTrades,
          accounts,
          selectedScope
        );
        aiReply = {
          id: `ai-${Date.now()}`,
          sender: "ai",
          timestamp: new Date().toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour12: false, hour: "2-digit", minute: "2-digit" }),
          content: fallback.reply,
          followUpSuggestions: fallback.followUpSuggestions,
        };
      }

      const next = [...updatedWithUser, aiReply];
      setMessages(next);
      saveMessages(next);
    } catch {
      const fallback = generateConversationalAiReply(
        text,
        conversationHistory,
        activeTrades,
        accounts,
        selectedScope
      );
      const aiReply: ChatMessage = {
        id: `ai-${Date.now()}`,
        sender: "ai",
        timestamp: new Date().toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour12: false, hour: "2-digit", minute: "2-digit" }),
        content: fallback.reply,
        followUpSuggestions: fallback.followUpSuggestions,
      };
      const next = [...updatedWithUser, aiReply];
      setMessages(next);
      saveMessages(next);
    } finally {
      setIsTyping(false);
    }
  };

  const handleClearChat = async () => {
    setMessages([]);
    saveMessages([]);
  };

  const handleCopyMessage = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleExportTranscript = () => {
    if (messages.length === 0) return;

    let transcript = `# Trading AI Mentor - Conversation Transcript\n`;
    transcript += `Generated: ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} (IST)\n`;
    transcript += `Scope: ${selectedScope}\n`;
    transcript += `Trades Evaluated: ${activeTrades.length} (${telemetrySummary.global} Global USD, ${telemetrySummary.domestic} Domestic INR)\n\n---\n\n`;

    messages.forEach((m) => {
      transcript += `### [${m.timestamp} IST] ${m.sender === "user" ? "Trader" : "AI Mentor"}\n\n`;
      transcript += `${m.content}\n\n`;
      transcript += `---\n\n`;
    });

    const blob = new Blob([transcript], { type: "text/markdown;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `trading_ai_mentor_${new Date().toISOString().split("T")[0]}.md`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const activeFollowUps = useMemo(() => {
    const lastAiMsg = [...messages].reverse().find((m) => m.sender === "ai" && m.followUpSuggestions?.length);
    if (lastAiMsg?.followUpSuggestions && lastAiMsg.followUpSuggestions.length > 0) {
      return lastAiMsg.followUpSuggestions;
    }
    return STARTER_PROMPTS.map((p) => p.prompt);
  }, [messages]);

  return (
    <div className="w-full max-w-5xl mx-auto flex flex-col h-[calc(100dvh-5.2rem)] md:h-[calc(100vh-6.8rem)] font-sans space-y-2">
      
      {/* Top Header Bar: Clean, Institutional, Responsive */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 bg-white dark:bg-[#0c121e] border border-slate-200 dark:border-slate-800/90 p-2.5 sm:p-3 rounded-xl shadow-sm transition-colors">
        
        {/* Left: Avatar & Identity */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="relative w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700/80 flex items-center justify-center text-slate-700 dark:text-slate-200 shrink-0 shadow-xs">
            <i className="las la-robot text-xl text-blue-600 dark:text-blue-400"></i>
            {/* Active pulse status */}
            <span className="absolute -bottom-0.5 -right-0.5 flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500 border border-white dark:border-[#0c121e]"></span>
            </span>
          </div>
          
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 font-mono tracking-tight truncate">
                AI Trading Mentor
              </h1>
              <span className="text-[10px] font-mono text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-500/20 whitespace-nowrap">
                IST (UTC+5:30)
              </span>
            </div>
            <p className="text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
              {selectedScope === "UNIFIED"
                ? `Active: ${activeTrades.length} trades (${telemetrySummary.global} Global $ • ${telemetrySummary.domestic} Domestic ₹)`
                : selectedScope === "GLOBAL"
                ? `Global Scope: ${activeTrades.length} trades (USD • Forex/Metals)`
                : selectedScope === "DOMESTIC"
                ? `Domestic Scope: ${activeTrades.length} trades (INR • NSE/BSE)`
                : `Account Scope: ${activeTrades.length} trades`}
            </p>
          </div>
        </div>

        {/* Right: Controls & Scope Dropdown */}
        <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-end text-xs font-mono">
          <select
            value={selectedScope}
            onChange={(e) => setSelectedScope(e.target.value)}
            className="h-8 px-2.5 bg-slate-50 dark:bg-[#090d16] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:border-slate-400 dark:focus:border-slate-700 text-[11px] font-mono max-w-[210px] truncate shadow-xs"
            title="Switch Active Trading Scope"
          >
            <option value="UNIFIED">
              Unified (${telemetrySummary.global} + ₹{telemetrySummary.domestic})
            </option>
            <option value="GLOBAL">
              Global Accounts ({telemetrySummary.global} trades • USD)
            </option>
            <option value="DOMESTIC">
              Domestic Accounts ({telemetrySummary.domestic} trades • INR)
            </option>
            {accounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.label} ({acc.currency})
              </option>
            ))}
          </select>

          {messages.length > 0 && (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleExportTranscript}
                className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 bg-slate-50 dark:bg-[#090d16] hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap text-[11px] font-mono shadow-xs"
                title="Export Transcript (Markdown)"
              >
                <i className="las la-download mr-1 hidden sm:inline"></i>
                <span>Export</span>
              </button>

              <button
                type="button"
                onClick={handleClearChat}
                className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 bg-slate-50 dark:bg-[#090d16] hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap text-[11px] font-mono shadow-xs"
                title="Clear Conversation"
              >
                <i className="las la-trash-alt mr-1 hidden sm:inline"></i>
                <span>Clear</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Main Conversation Stream */}
      <div className="flex-1 min-h-0 bg-slate-50/70 dark:bg-[#090d16] border border-slate-200 dark:border-slate-800/90 rounded-xl p-3 sm:p-4 overflow-y-auto space-y-4 no-scrollbar flex flex-col transition-colors">
        
        {/* Welcome Empty State */}
        {messages.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-3 sm:p-6 my-auto">
            <div className="w-13 h-13 rounded-2xl bg-blue-500/10 border border-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center mb-3 shadow-xs">
              <i className="las la-robot text-2xl"></i>
            </div>
            
            <h2 className="text-sm sm:text-base font-bold font-mono text-slate-900 dark:text-slate-100">
              Your Trading Mentor & Copilot
            </h2>
            <p className="text-xs font-mono text-slate-600 dark:text-slate-400 max-w-md mt-1 mb-6 leading-relaxed">
              Ask questions naturally like texting an experienced trader. Direct answers on your win rates, holding leaks, position sizing, or platform tools.
            </p>

            {/* Categorized Starter Prompts */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full max-w-lg text-left">
              {STARTER_PROMPTS.map((item, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleSendMessage(item.prompt)}
                  className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c121e] hover:bg-slate-100/90 dark:hover:bg-slate-800/80 hover:border-slate-300 dark:hover:border-slate-700 text-left transition-all shadow-xs group"
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                      {item.category}
                    </span>
                    <i className={`${item.icon} text-sm text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors`}></i>
                  </div>
                  <p className="text-xs font-mono text-slate-700 dark:text-slate-300 group-hover:text-slate-900 dark:group-hover:text-slate-100 font-medium leading-snug">
                    {item.prompt}
                  </p>
                </button>
              ))}
            </div>
          </div>
        ) : (
          /* Interactive Chat Conversation Thread */
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex items-start gap-2.5 ${msg.sender === "user" ? "justify-end" : "justify-start"}`}
            >
              {/* AI Avatar */}
              {msg.sender === "ai" && (
                <div className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700/80 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0 mt-0.5 shadow-xs">
                  <i className="las la-robot text-sm"></i>
                </div>
              )}

              <div className={`flex flex-col ${msg.sender === "user" ? "items-end" : "items-start"} max-w-[88%] sm:max-w-2xl`}>
                
                {/* Bubble Container */}
                <div
                  className={`relative group rounded-2xl p-3 sm:p-3.5 text-xs sm:text-[13px] font-mono leading-relaxed border shadow-xs ${
                    msg.sender === "user"
                      ? "bg-slate-900 text-white dark:bg-slate-800 dark:text-slate-100 border-slate-800 dark:border-slate-700 rounded-tr-xs"
                      : "bg-white text-slate-800 dark:bg-[#0c121e] dark:text-slate-200 border-slate-200 dark:border-slate-800/90 rounded-tl-xs"
                  }`}
                >
                  <FormattedMessageText text={msg.content} />

                  {/* Copy Button on AI messages */}
                  {msg.sender === "ai" && (
                    <button
                      type="button"
                      onClick={() => handleCopyMessage(msg.id, msg.content)}
                      className="absolute top-2.5 right-2.5 opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      title="Copy text"
                    >
                      {copiedId === msg.id ? (
                        <span className="text-[9px] text-emerald-600 dark:text-emerald-400 font-mono font-bold">Copied</span>
                      ) : (
                        <i className="las la-copy text-sm"></i>
                      )}
                    </button>
                  )}
                </div>

                {/* Timestamp */}
                <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500 mt-1 px-1">
                  {msg.timestamp} IST
                </span>
              </div>
            </div>
          ))
        )}

        {/* Typing indicator */}
        {isTyping && (
          <div className="flex items-start gap-2.5 justify-start">
            <div className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700/80 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0 mt-0.5 shadow-xs">
              <i className="las la-robot text-sm"></i>
            </div>
            <div className="bg-white dark:bg-[#0c121e] border border-slate-200 dark:border-slate-800/90 rounded-2xl rounded-tl-xs px-3.5 py-2.5 flex items-center gap-1.5 shadow-xs">
              <span className="w-1.5 h-1.5 rounded-full bg-slate-400 dark:bg-slate-500 animate-pulse"></span>
              <span className="w-1.5 h-1.5 rounded-full bg-slate-400 dark:bg-slate-500 animate-pulse delay-75"></span>
              <span className="w-1.5 h-1.5 rounded-full bg-slate-400 dark:bg-slate-500 animate-pulse delay-150"></span>
            </div>
          </div>
        )}

        <div ref={chatEndRef} />
      </div>

      {/* Suggested Follow-Ups (Contextual Quick Chips) */}
      {messages.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 px-0.5">
          {activeFollowUps.map((prompt, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => handleSendMessage(prompt)}
              className="px-2.5 py-1 text-[10px] sm:text-[11px] font-mono rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c121e] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 whitespace-nowrap transition-colors shrink-0 shadow-2xs"
            >
              {prompt}
            </button>
          ))}
        </div>
      )}

      {/* Modern Texting Input Dock */}
      <div className="bg-white dark:bg-[#0c121e] border border-slate-200 dark:border-slate-800/90 rounded-xl p-2 sm:p-2.5 shadow-xs transition-colors flex flex-col gap-1">
        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            rows={1}
            value={inputValue}
            onChange={(e) => {
              setInputValue(e.target.value);
              e.target.style.height = "auto";
              e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSendMessage();
              }
            }}
            placeholder="Ask your mentor (e.g. 'what is my win rate?', 'how to connect MT5', 'I had a red day')..."
            className="flex-1 bg-slate-50 dark:bg-[#090d16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-slate-400 dark:focus:border-slate-700 min-w-0 resize-none max-h-28 overflow-y-auto leading-relaxed"
          />

          <Button
            type="button"
            onClick={() => handleSendMessage()}
            disabled={!inputValue.trim() || isTyping}
            size="sm"
            className="h-9 px-3.5 sm:px-4 bg-slate-900 hover:bg-slate-800 text-white dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-100 disabled:opacity-40 font-mono text-xs border border-slate-800 dark:border-slate-700 shrink-0 rounded-lg shadow-xs"
          >
            <span className="hidden sm:inline mr-1">Send</span>
            <i className="las la-paper-plane text-sm"></i>
          </Button>
        </div>

        <div className="hidden sm:flex items-center justify-between px-1 text-[10px] font-mono text-slate-400 dark:text-slate-500">
          <span>Enter to send, Shift + Enter for new line</span>
          <span>IST (UTC+5:30)</span>
        </div>
      </div>

    </div>
  );
}
