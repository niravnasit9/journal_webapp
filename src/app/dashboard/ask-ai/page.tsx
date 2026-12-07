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
function FormattedMessageText({ text, isUser = false }: { text: string; isUser?: boolean }) {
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
                    <span className={`shrink-0 select-none mt-0.5 ${isUser ? "text-blue-200" : "text-muted"}`}>•</span>
                    <div className="leading-relaxed">{renderInlineMarkdown(cleanLine, isUser)}</div>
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
                      <span className={`font-mono text-[11px] font-bold shrink-0 select-none mt-0.5 ${isUser ? "text-blue-200" : "text-muted"}`}>
                        {match[1]}.
                      </span>
                      <div className="leading-relaxed">{renderInlineMarkdown(match[2], isUser)}</div>
                    </div>
                  );
                }
                return <div key={lIdx} className="leading-relaxed">{renderInlineMarkdown(line, isUser)}</div>;
              })}
            </div>
          );
        }

        // Standard paragraph
        return <p key={pIdx} className="leading-relaxed">{renderInlineMarkdown(para, isUser)}</p>;
      })}
    </div>
  );
}

/**
 * Parses bold (**text**), inline code (`code`), and key tickers for Light and Dark themes
 */
function renderInlineMarkdown(str: string, isUser = false): React.ReactNode[] {
  const parts = str.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);

  return parts.map((part, idx) => {
    if (part.startsWith("`") && part.endsWith("`")) {
      const code = part.slice(1, -1);
      return (
        <code
          key={idx}
          className={`font-mono text-[11px] px-1.5 py-0.5 rounded border font-medium mx-0.5 select-all ${
            isUser
              ? "bg-white/15 text-white border-white/25"
              : "bg-elevated text-amber-700 dark:text-amber-300 border-default"
          }`}
        >
          {code}
        </code>
      );
    }
    if (part.startsWith("**") && part.endsWith("**")) {
      const boldText = part.slice(2, -2);
      return (
        <strong key={idx} className={`font-semibold ${isUser ? "text-white" : "text-primary"}`}>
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
              scope: "UNIFIED",
            },
            { merge: true }
          );
        }
      } catch (e) {
        console.error("Error saving chat to Firestore:", e);
      }
    }
  };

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
      const idToken = user ? await user.getIdToken() : "";
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({
          message: text,
          messages: conversationHistory,
          trades,
          accounts,
          scope: "UNIFIED",
          isDomestic: false,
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
          trades,
          accounts,
          "UNIFIED"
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
        trades,
        accounts,
        "UNIFIED"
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
    transcript += `Trades Evaluated: ${trades.length}\n\n---\n\n`;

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
    <div className="w-full max-w-3xl mx-auto flex flex-col h-[calc(100dvh-6.5rem)] md:h-[calc(100vh-7rem)] min-h-[480px] font-sans">
      
      {/* Minimal Top Bar */}
      <div className="pb-3 border-b border-subtle flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
            <i className="las la-robot text-lg"></i>
          </div>
          <div className="flex items-baseline gap-2 min-w-0">
            <h1 className="text-sm font-bold text-primary tracking-tight truncate">
              Ask AI
            </h1>
            <span className="text-[11px] font-mono tabular-nums text-muted whitespace-nowrap">
              {trades.length} trades
            </span>
          </div>
        </div>

        {messages.length > 0 && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleExportTranscript}
              className="w-8 h-8 rounded-xl border border-default hover:border-strong text-secondary hover:text-primary bg-surface hover:bg-elevated flex items-center justify-center transition-colors cursor-pointer"
              title="Export Transcript"
              aria-label="Export Transcript"
            >
              <i className="las la-download text-sm"></i>
            </button>

            <button
              type="button"
              onClick={handleClearChat}
              className="w-8 h-8 rounded-xl border border-default hover:border-rose-500/40 text-secondary hover:text-rose-600 dark:hover:text-rose-400 bg-surface hover:bg-rose-500/5 flex items-center justify-center transition-colors cursor-pointer"
              title="Clear Chat"
              aria-label="Clear Chat"
            >
              <i className="las la-trash-alt text-sm"></i>
            </button>
          </div>
        )}
      </div>

      {/* Clean Conversation Stream */}
      <div className="flex-1 min-h-0 overflow-y-auto py-4 space-y-4 no-scrollbar flex flex-col">
        {messages.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center px-3 my-auto">
            <div className="w-11 h-11 rounded-2xl bg-blue-500/10 border border-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center mb-3">
              <i className="las la-robot text-xl"></i>
            </div>

            <h2 className="text-base font-bold text-primary tracking-tight">
              Ask anything about your trading
            </h2>
            <p className="text-xs text-secondary max-w-sm mt-1 mb-5">
              Analyzes your live trades, win rate, mistakes, and setups.
            </p>

            <div className="flex flex-wrap justify-center gap-2 max-w-lg">
              {STARTER_PROMPTS.map((item, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleSendMessage(item.prompt)}
                  className="px-3.5 py-2 rounded-full border border-default bg-surface hover:bg-elevated hover:border-blue-500/40 text-xs text-primary font-medium transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <i className={`${item.icon} text-sm text-blue-600 dark:text-blue-400`}></i>
                  <span>{item.title}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex items-start gap-2.5 ${msg.sender === "user" ? "justify-end" : "justify-start"}`}
            >
              {msg.sender === "ai" && (
                <div className="w-7 h-7 rounded-lg bg-surface border border-default flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0 mt-0.5">
                  <i className="las la-robot text-sm"></i>
                </div>
              )}

              <div className={`flex flex-col ${msg.sender === "user" ? "items-end" : "items-start"} max-w-[88%] sm:max-w-2xl`}>
                <div
                  className={`relative group rounded-2xl text-xs sm:text-[13px] leading-relaxed ${
                    msg.sender === "user"
                      ? "bg-blue-600 text-white px-4 py-2.5 rounded-tr-xs shadow-xs"
                      : "bg-surface text-primary border border-default px-4 py-3 rounded-tl-xs"
                  }`}
                >
                  <FormattedMessageText text={msg.content} isUser={msg.sender === "user"} />

                  {msg.sender === "ai" && (
                    <button
                      type="button"
                      onClick={() => handleCopyMessage(msg.id, msg.content)}
                      className="absolute top-2.5 right-2.5 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity p-1 rounded-md hover:bg-elevated text-muted hover:text-primary cursor-pointer"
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
              </div>
            </div>
          ))
        )}

        {isTyping && (
          <div className="flex items-start gap-2.5 justify-start">
            <div className="w-7 h-7 rounded-lg bg-surface border border-default flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0 mt-0.5">
              <i className="las la-robot text-sm"></i>
            </div>
            <div className="bg-surface border border-default rounded-2xl rounded-tl-xs px-3.5 py-2.5 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-muted animate-pulse"></span>
              <span className="w-1.5 h-1.5 rounded-full bg-muted animate-pulse delay-75"></span>
              <span className="w-1.5 h-1.5 rounded-full bg-muted animate-pulse delay-150"></span>
            </div>
          </div>
        )}

        <div ref={chatEndRef} />
      </div>

      {/* Follow-Up Suggestions */}
      {messages.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-2 shrink-0">
          {activeFollowUps.slice(0, 3).map((prompt, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => handleSendMessage(prompt)}
              className="px-3 py-1.5 text-[11px] font-medium rounded-full border border-default bg-surface hover:bg-elevated hover:border-blue-500/40 text-secondary hover:text-primary whitespace-nowrap transition-colors shrink-0 cursor-pointer"
            >
              {prompt}
            </button>
          ))}
        </div>
      )}

      {/* Simple Bottom Input Bar */}
      <div className="bg-surface border border-default rounded-2xl p-2 shadow-sm flex items-end gap-2 shrink-0">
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
          placeholder="Ask AI about your trades..."
          className="flex-1 bg-transparent px-2.5 py-1.5 text-xs sm:text-[13px] text-primary placeholder:text-muted focus:outline-none min-w-0 resize-none max-h-28 overflow-y-auto leading-relaxed"
        />

        <Button
          type="button"
          onClick={() => handleSendMessage()}
          disabled={!inputValue.trim() || isTyping}
          size="sm"
          variant="primary"
          className="h-9 w-9 p-0 shrink-0 rounded-xl flex items-center justify-center"
          aria-label="Send message"
        >
          <i className="las la-paper-plane text-sm"></i>
        </Button>
      </div>

    </div>
  );
}
