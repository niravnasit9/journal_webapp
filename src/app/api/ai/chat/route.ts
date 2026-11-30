import { NextRequest, NextResponse } from "next/server";
import { generateConversationalAiReply, ConversationTurn } from "@/lib/tradingAiEngine";
import { TradeDoc, AccountDoc } from "@/lib/firebase/schema";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      message,
      messages = [],
      trades = [],
      accounts = [],
      scope = "UNIFIED",
      isDomestic = false,
    } = body;

    if (!message || typeof message !== "string") {
      return NextResponse.json(
        { error: "Message query is required" },
        { status: 400 }
      );
    }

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
1. Speak directly like an experienced, disciplined trading mentor and quantitative copilot texting back naturally in chat.
2. NEVER refer to the system as "our app", "this app", "this web", or "our website". Refer to it naturally as "the platform", "your trading journal", "your dashboard", "the workspace", or "your console".
3. Address both Global markets and Domestic Indian markets seamlessly based on what the trader asks.
4. Keep it conversational, thoughtful, and actionable (2-4 paragraphs). Use bolding for key numbers or rules, tickers in backticks (e.g. \`XAUUSD\` or \`NIFTY 24500 CE\`).
5. NEVER output rigid card templates, robotic bullet summaries, purple gradients, glows, emojis, or marketing hype.
6. End with a thoughtful follow-up question or practical next step to keep the texting conversation flowing.`;

        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${geminiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
            }),
            signal: AbortSignal.timeout(6000),
          }
        );

        if (res.ok) {
          const geminiData = await res.json();
          const replyText = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text;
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
        // Fall back seamlessly to local quantitative conversational engine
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
