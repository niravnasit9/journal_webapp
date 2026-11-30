"use client";

import React, { useState, useRef, useEffect } from "react";
import { useAuth } from "@/lib/firebase/authContext";
import { useUiStore } from "@/store/useUiStore";
import { useDemo } from "@/lib/demoContext";
import { Button } from "@/components/ui/Button";

interface ChatMessage {
  id: string;
  sender: "user" | "ai";
  timestamp: string;
  content: string;
  metrics?: {
    label: string;
    value: string;
    status?: "positive" | "negative" | "neutral";
  }[];
}

const SAMPLE_PROMPTS = [
  "Analyze my win rate and loss patterns across trading sessions",
  "Identify my top 3 execution leaks and early exit tendencies",
  "Evaluate my Risk-to-Reward on Gold (XAUUSD) vs Forex pairs",
  "Calculate expected value and drawdown probability from my stats",
];

const INITIAL_MESSAGES: ChatMessage[] = [
  {
    id: "msg-1",
    sender: "ai",
    timestamp: "14:30:00",
    content: "Welcome to the Trading AI Analyst. I evaluate your trade logs, execution discipline, risk-to-reward ratios, and session telemetry to uncover statistical leaks and reinforce your edge.\n\nSelect a prompt below or type your question to inspect your trading data.",
  },
  {
    id: "msg-2",
    sender: "user",
    timestamp: "14:31:15",
    content: "Evaluate my risk-to-reward ratio and execution quality on recent trades.",
  },
  {
    id: "msg-3",
    sender: "ai",
    timestamp: "14:31:18",
    content: "Performance diagnosis based on your active trade journal telemetry:\n\n1. Average Realized R:R: Your planned R:R is 1:2.0, but realized R:R is 1:1.45 due to manual interventions.\n2. Exit Discipline: 32% of winning trades were closed before reaching the Take Profit level.\n3. Stop Loss Execution: 94% of losing trades executed at the designated SL price, showing solid drawdown protection.\n\nRecommendation: Let winning trades reach at least 1:1.8 before moving stop loss to break-even to allow your statistical edge to play out.",
    metrics: [
      { label: "Realized R:R", value: "1 : 1.45", status: "neutral" },
      { label: "Planned R:R", value: "1 : 2.00", status: "positive" },
      { label: "SL Compliance", value: "94.2%", status: "positive" },
      { label: "Early Exits", value: "32.0%", status: "negative" },
    ],
  },
];

export default function AskAiPage() {
  const { user } = useAuth();
  const { activeWorkspace } = useUiStore();
  const { isDemoMode } = useDemo();

  const [messages, setMessages] = useState<ChatMessage[]>(INITIAL_MESSAGES);
  const [inputValue, setInputValue] = useState<string>("");
  const [isTyping, setIsTyping] = useState<boolean>(false);
  const [selectedContext, setSelectedContext] = useState<string>("ALL");

  const chatEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isTyping]);

  const handleSendMessage = (textToSend?: string) => {
    const text = (textToSend || inputValue).trim();
    if (!text) return;

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      sender: "user",
      timestamp: new Date().toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour12: false }),
      content: text,
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputValue("");
    setIsTyping(true);

    // Simulated responsive AI feedback (UI only as requested)
    setTimeout(() => {
      const aiReply: ChatMessage = {
        id: `ai-${Date.now()}`,
        sender: "ai",
        timestamp: new Date().toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour12: false }),
        content: `Telemetry Analysis for: "${text}"\n\n• Market Scope: ${activeWorkspace === "GLOBAL" ? "Global Markets (Forex, Metals, Indices)" : "Domestic Market (NSE / BSE)"}\n• Current Sample Size: Analyzed last 40 execution events.\n• Observation: High trade clustering noted during session transitions. Maintaining uniform lot sizing and strict R:R thresholds remains the highest-leverage optimization for your current curve.`,
        metrics: [
          { label: "Win Probability", value: "62.5%", status: "positive" },
          { label: "Profit Factor", value: "1.78", status: "positive" },
          { label: "Consistency Score", value: "84/100", status: "neutral" },
        ],
      };
      setMessages((prev) => [...prev, aiReply]);
      setIsTyping(false);
    }, 900);
  };

  const handleClearChat = () => {
    setMessages([INITIAL_MESSAGES[0]]);
  };

  return (
    <div className="max-w-5xl mx-auto h-[calc(100vh-120px)] flex flex-col space-y-4 animate-in fade-in font-sans">
      
      {/* Institutional Top Control Bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-[#0c121e] border border-slate-800 p-3.5 rounded-lg">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-200">
            <i className="las la-robot text-lg"></i>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-bold text-slate-100 font-mono tracking-tight">
                Trading AI Analyst
              </h1>
              <span className="flex items-center gap-1 text-[10px] font-mono text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                Online
              </span>
            </div>
            <p className="text-[11px] text-slate-400 font-mono">
              Quantitative performance analysis and execution leak diagnosis
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs font-mono">
          <select
            value={selectedContext}
            onChange={(e) => setSelectedContext(e.target.value)}
            className="h-8 px-2.5 bg-[#090d16] border border-slate-800 rounded text-slate-300 focus:outline-none focus:border-slate-700 text-xs"
          >
            <option value="ALL">Context: All {activeWorkspace} Accounts</option>
            <option value="ACTIVE">Context: Active Week Only</option>
          </select>

          <button
            type="button"
            onClick={handleClearChat}
            className="h-8 px-2.5 rounded border border-slate-800 hover:border-slate-700 text-slate-400 hover:text-slate-200 bg-[#090d16] transition-colors"
            title="Reset Chat"
          >
            <i className="las la-trash-alt mr-1"></i> Clear
          </button>
        </div>
      </div>

      {/* Main Chat Conversation Canvas */}
      <div className="flex-1 bg-[#090d16] border border-slate-800 rounded-lg p-4 overflow-y-auto space-y-4 no-scrollbar">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${msg.sender === "user" ? "items-end" : "items-start"}`}
          >
            <div className="flex items-center gap-2 mb-1 text-[10px] font-mono text-slate-500 px-1">
              <span>{msg.sender === "user" ? "You" : "AI Analyst"}</span>
              <span>•</span>
              <span>{msg.timestamp} IST</span>
            </div>

            <div
              className={`max-w-2xl rounded-lg p-3.5 text-xs font-mono leading-relaxed border ${
                msg.sender === "user"
                  ? "bg-slate-800 text-slate-100 border-slate-700"
                  : "bg-[#0c121e] text-slate-300 border-slate-800 shadow-sm"
              }`}
            >
              <div className="whitespace-pre-wrap">{msg.content}</div>

              {/* Structured Metric Chips for AI Answers */}
              {msg.metrics && msg.metrics.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3 pt-3 border-t border-slate-800">
                  {msg.metrics.map((m, idx) => (
                    <div key={idx} className="bg-[#090d16] border border-slate-800 p-2 rounded">
                      <span className="block text-[10px] text-slate-500 uppercase">{m.label}</span>
                      <span
                        className={`text-xs font-bold font-mono ${
                          m.status === "positive"
                            ? "text-emerald-400"
                            : m.status === "negative"
                            ? "text-rose-400"
                            : "text-slate-200"
                        }`}
                      >
                        {m.value}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}

        {isTyping && (
          <div className="flex flex-col items-start">
            <div className="flex items-center gap-2 mb-1 text-[10px] font-mono text-slate-500 px-1">
              <span>AI Analyst</span>
              <span>•</span>
              <span>Evaluating journal...</span>
            </div>
            <div className="bg-[#0c121e] border border-slate-800 rounded-lg px-4 py-2.5 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-slate-500 animate-pulse"></span>
              <span className="w-1.5 h-1.5 rounded-full bg-slate-500 animate-pulse delay-75"></span>
              <span className="w-1.5 h-1.5 rounded-full bg-slate-500 animate-pulse delay-150"></span>
            </div>
          </div>
        )}

        <div ref={chatEndRef} />
      </div>

      {/* Suggested Prompts Strip */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1">
        {SAMPLE_PROMPTS.map((prompt, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => handleSendMessage(prompt)}
            className="px-2.5 py-1 text-[11px] font-mono rounded border border-slate-800 bg-[#0c121e] hover:bg-slate-800 text-slate-400 hover:text-slate-200 whitespace-nowrap transition-colors"
          >
            {prompt}
          </button>
        ))}
      </div>

      {/* Input Dock */}
      <div className="bg-[#0c121e] border border-slate-800 rounded-lg p-2.5 flex items-center gap-2">
        <input
          type="text"
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleSendMessage();
            }
          }}
          placeholder="Ask AI about your trade executions, win rate, or risk..."
          className="flex-1 bg-[#090d16] border border-slate-800 rounded px-3 py-2 text-xs font-mono text-slate-200 placeholder-slate-500 focus:outline-none focus:border-slate-700"
        />

        <Button
          type="button"
          onClick={() => handleSendMessage()}
          size="sm"
          className="h-9 px-4 bg-slate-800 hover:bg-slate-700 text-slate-100 font-mono text-xs border border-slate-700"
        >
          <span>Send</span>
          <i className="las la-paper-plane ml-1.5 text-sm"></i>
        </Button>
      </div>

    </div>
  );
}
