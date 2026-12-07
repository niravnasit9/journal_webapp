import { NextRequest, NextResponse } from "next/server";
import { generateConversationalAiReply, ConversationTurn } from "@/lib/tradingAiEngine";
import { TradeDoc, AccountDoc } from "@/lib/firebase/schema";
import { verifyRequestAuth } from "@/lib/firebase/serverAuth";
import { checkRateLimit } from "@/lib/security/rateLimit";

export async function POST(req: NextRequest) {
  try {
    const authUser = await verifyRequestAuth(req);
    if (!authUser) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const rl = checkRateLimit(`ai-chat:${authUser.uid}`, 30, 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Rate limit exceeded. Please wait a moment before sending another message." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const body = await req.json();
    const {
      message,
      messages = [],
      trades = [],
      accounts = [],
      scope = "UNIFIED",
      isDomestic = false,
    } = body || {};

    if (!message || typeof message !== "string") {
      return NextResponse.json(
        { error: "Message query is required" },
        { status: 400 }
      );
    }

    if (message.length > 4000) {
      return NextResponse.json(
        { error: "Message too long (max 4000 characters)." },
        { status: 400 }
      );
    }

    const safeMessages = Array.isArray(messages) ? messages.slice(-12) : [];
    const safeTrades = Array.isArray(trades) ? trades.slice(0, 500) : [];
    const safeAccounts = Array.isArray(accounts) ? accounts.slice(0, 100) : [];

    // Determine normalized scope
    const activeScope = scope || (isDomestic ? "DOMESTIC" : "UNIFIED");

    // Check if an external LLM key is configured in environment
    const geminiKey = process.env.GEMINI_API_KEY;
    const openAiKey = process.env.OPENAI_API_KEY;

    if (geminiKey) {
      try {
        const historyText = (messages as ConversationTurn[])
          .slice(-6)
          .map((m) => `${m.sender === "user" ? "Trader" : "AI Mentor"}: ${m.content}`)
          .join("\n");

        const prompt = `You are an elite institutional quantitative trading performance mentor and platform copilot.
Context:
- Active Scope: ${activeScope} (Global Accounts in USD & Domestic Indian Accounts in INR)
- Total Trades Evaluated: ${trades.length}
- Timezone: Indian Standard Time (IST, UTC+5:30)

Platform Architecture & Tools (You have complete domain knowledge of this trading platform):
- Workspaces: "Global" (USD, Forex, Gold/XAUUSD, Crypto, US30) vs "Domestic" (INR, NSE/BSE, NIFTY/BANKNIFTY F&O Options, Cash Equity).
- Charting: Native 1:1 TradingView widget aligned to IST (Asia/Kolkata) + Movable Floating Draggable Desktop-style Chart Window (/dashboard/charts) + Trade Execution Replay with SL/TP lines.
- Accounts & Sync: MT5 cloud sync & high-speed Webhook (/api/mt5-webhook), CSV/Excel imports for Zerodha, Dhan, Fyers, Groww, AngelOne (/dashboard/accounts).
- Prop Firm Tracker (/dashboard/prop-firms): Live monitoring of daily loss limits (balance vs equity), max drawdown (trailing, static, EOD), consistency score, and profit targets.
- Domestic IPO Hub (/dashboard/ipos): Live GMP trends, subscription rates, and Multi-PAN allotment checker across multiple family/client PAN numbers in one click.
- Option Mechanics & Taxes: Gross vs Net PnL calculation automatically deducting Brokerage (₹20/order), STT (0.1%), GST (18%), exchange turnover, SEBI fee, and stamp duty.
- Psychological Journaling: Emotional state logging (FOMO, Revenge, Confident, Bored, Tilted) and setup grading (A+, A, B, C) correlated directly to win rate.

Recent Conversation History:
${historyText || "No prior messages."}

Latest Trader Message: "${message}"

Instructions:
1. MULTILINGUAL DIRECTIVE: You MUST detect and respond naturally in whatever language or dialect the user is texting in (e.g. English, Hindi, Hinglish, Gujarati, Marathi, Spanish, Arabic, etc.). If the trader asks in Hindi or Hinglish (e.g. "aaj kitna profit hua", "nifty trade kyu loss me gaya", "lot size kaise nikale"), reply fluently in Hindi or Hinglish while keeping technical market terms (like NIFTY, Stop Loss, Lot Size, CE/PE) natural and crisp.
2. Speak directly like an experienced, disciplined trading mentor and quantitative copilot texting back naturally in chat.
3. NEVER refer to the system as "our app", "this app", "this web", or "our website". Refer to it naturally as "the platform", "your trading journal", "your dashboard", "the workspace", or "your console".
4. Answer ONLY what the user asks directly. Do NOT dump unsolicited walls of numbers, stats, or features unless the user specifically asks for a full review or summary. Keep answers concise, thoughtful, and actionable (1-3 short paragraphs).
5. Address both Global markets and Domestic Indian markets seamlessly based on what the trader asks.
6. Use bolding for key numbers or rules, tickers in backticks (e.g. \`XAUUSD\` or \`NIFTY 24500 CE\`). NEVER output rigid card templates, robotic bullet summaries, purple gradients, glows, emojis, or marketing hype.
7. End with a thoughtful follow-up question or practical next step to keep the texting conversation flowing.`;

        const candidateModels = ["gemini-3.1-flash-lite", "gemini-3.8-flash", "gemini-flash-latest"];
        let replyText = "";

        for (const model of candidateModels) {
          try {
            const res = await fetch(
              `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiKey}`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  contents: [{ parts: [{ text: prompt }] }],
                }),
                signal: AbortSignal.timeout(7000),
              }
            );

            if (res.ok) {
              const geminiData = await res.json();
              const text = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text;
              if (text) {
                replyText = text;
                break;
              }
            }
          } catch {
            // Try next model
          }
        }

        if (replyText) {
          const fallback = generateConversationalAiReply(
            message,
            messages,
            trades as TradeDoc[],
            accounts as AccountDoc[],
            activeScope
          );

          return NextResponse.json({
            success: true,
            reply: replyText,
            followUpSuggestions: fallback.followUpSuggestions,
          });
        }
      } catch {
        // Fall back seamlessly to next provider or local engine
      }
    }

    // Check OpenAI API if configured
    if (openAiKey) {
      try {
        const historyMessages = (messages as ConversationTurn[])
          .slice(-6)
          .map((m) => ({
            role: m.sender === "user" ? "user" : "assistant",
            content: m.content,
          }));

        const prompt = `You are an elite institutional quantitative trading performance mentor and platform copilot.
Active Scope: ${activeScope} (Global Accounts in USD & Domestic Indian Accounts in INR)
Trades Count: ${trades.length}
Timezone: Indian Standard Time (IST, UTC+5:30)

Platform Architecture:
- Workspaces: "Global" (USD, Forex, Gold, Crypto, US30) vs "Domestic" (INR, NSE/BSE, NIFTY/BANKNIFTY F&O Options, Equity).
- Charting: Native 1:1 TradingView widget (IST) + Movable Floating Draggable Window (/dashboard/charts) + Trade Execution Replay.
- Accounts & Sync: MT5 cloud sync & Webhook (/api/mt5-webhook), CSV imports for Zerodha, Dhan, Fyers, Groww (/dashboard/accounts).
- Prop Firm Tracker (/dashboard/prop-firms): Static & trailing drawdown, daily loss limit, profit targets.
- Domestic IPO Hub (/dashboard/ipos): Live GMP, subscription rates, Multi-PAN allotment checker.
- Option Taxes: Brokerage (₹20/order), STT (0.1%), GST (18%), Turnover charges, SEBI.

Instructions:
1. MULTILINGUAL DIRECTIVE: Answer fluently in whatever language the user is speaking (English, Hindi, Hinglish, Gujarati, Spanish, etc.). If asked in Hindi or Hinglish, reply in that exact dialect naturally.
2. Never say "our app" or "this website". Use "the platform", "your trading journal", "your dashboard", or "your workspace".
3. Answer ONLY what the user asks directly. Do not dump unsolicited data walls. Keep it natural, human, and concise (1-3 paragraphs).
4. No purple gradients, glows, emojis, or marketing hype.`;

        const res = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${openAiKey}`,
          },
          body: JSON.stringify({
            model: "gpt-4o-mini",
            messages: [
              { role: "system", content: prompt },
              ...historyMessages,
              { role: "user", content: message },
            ],
            temperature: 0.7,
          }),
          signal: AbortSignal.timeout(7000),
        });

        if (res.ok) {
          const openAiData = await res.json();
          const replyText = openAiData?.choices?.[0]?.message?.content;
          if (replyText) {
            const fallback = generateConversationalAiReply(
              message,
              messages,
              trades as TradeDoc[],
              accounts as AccountDoc[],
              activeScope
            );

            return NextResponse.json({
              success: true,
              reply: replyText,
              followUpSuggestions: fallback.followUpSuggestions,
            });
          }
        }
      } catch {
        // Fall back seamlessly to local quantitative engine
      }
    }

    // High-performance institutional conversational engine (zero external dependencies, 100% deterministic & fast)
    const result = generateConversationalAiReply(
      message,
      messages,
      trades as TradeDoc[],
      accounts as AccountDoc[],
      activeScope
    );

    return NextResponse.json({
      success: true,
      reply: result.reply,
      followUpSuggestions: result.followUpSuggestions,
    });
  } catch (err: any) {
    console.error("AI Chat API error:", err);
    return NextResponse.json(
      { error: err.message || "Failed to process trading analysis" },
      { status: 500 }
    );
  }
}
