import { TradeDoc, AccountDoc } from "@/lib/firebase/schema";
import { getTradeTimeInSeconds } from "@/lib/brokerTimeUtils";

export interface ConversationTurn {
  sender: "user" | "ai";
  content: string;
  timestamp?: string;
}

export interface InstrumentStats {
  trades: number;
  pnl: number;
  wins: number;
  losses: number;
  winRate: number;
}

export interface MarketStats {
  totalTrades: number;
  wins: number;
  losses: number;
  winRate: number;
  totalPnl: number;
  grossPnl: number;
  totalTaxes: number;
  avgWin: number;
  avgLoss: number;
  profitFactor: number;
  winLossRatio: number;
  expectancy: number;
  largestWin: number;
  largestLoss: number;
  instruments: Record<string, InstrumentStats>;
  sessions: Record<string, { count: number; pnl: number; wins: number }>;
  avgWinHoldSec: number;
  avgLossHoldSec: number;
  earlyExitCount: number;
}

export interface UnifiedPortfolioStats {
  totalTrades: number;
  totalWins: number;
  totalLosses: number;
  overallWinRate: number;
  global: MarketStats;
  domestic: MarketStats;
  emotions: Record<string, { trades: number; pnl: number; wins: number }>;
  mistakes: Record<string, { count: number; totalLoss: number }>;
  recentTrades: TradeDoc[];
}

/**
 * Clean currency formatter
 */
export function formatCurrency(val: number, currency: "USD" | "INR" = "USD"): string {
  const sign = val >= 0 ? "+" : "-";
  const abs = Math.abs(val);
  const symbol = currency === "INR" ? "₹" : "$";
  const formatted = abs.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${sign}${symbol}${formatted}`;
}

/**
 * Checks whether a trade belongs to the domestic Indian market (NSE/BSE)
 */
export function isDomesticTrade(trade: TradeDoc, accounts: AccountDoc[] = []): boolean {
  if (trade.domestic_segment || trade.option_type || trade.tax_breakdown || (trade as any).net_pnl !== undefined) {
    return true;
  }
  const acc = accounts.find((a) => a.id === trade.account_id);
  if (acc) {
    return acc.market_type === "DOMESTIC" || acc.currency === "INR";
  }
  const sym = (trade.symbol || "").toUpperCase();
  const domesticSymbols = [
    "NIFTY", "BANKNIFTY", "FINNIFTY", "SENSEX", "MIDCPNIFTY",
    "RELIANCE", "HDFCBANK", "INFY", "TCS", "ICICIBANK", "SBIN"
  ];
  return domesticSymbols.some((ds) => sym.includes(ds));
}

/**
 * Computes deep unified portfolio statistics across both Global and Domestic markets
 */
export function computeUnifiedPortfolioStats(
  trades: TradeDoc[],
  accounts: AccountDoc[] = []
): UnifiedPortfolioStats {
  const initMarketStats = (): MarketStats => ({
    totalTrades: 0,
    wins: 0,
    losses: 0,
    winRate: 0,
    totalPnl: 0,
    grossPnl: 0,
    totalTaxes: 0,
    avgWin: 0,
    avgLoss: 0,
    profitFactor: 0,
    winLossRatio: 0,
    expectancy: 0,
    largestWin: 0,
    largestLoss: 0,
    instruments: {},
    sessions: {},
    avgWinHoldSec: 0,
    avgLossHoldSec: 0,
    earlyExitCount: 0,
  });

  const global = initMarketStats();
  const domestic = initMarketStats();

  let globalWinSum = 0;
  let globalLossSum = 0;
  let globalWinHoldSec = 0;
  let globalLossHoldSec = 0;

  let domesticWinSum = 0;
  let domesticLossSum = 0;
  let domesticWinHoldSec = 0;
  let domesticLossHoldSec = 0;

  const emotionsMap: Record<string, { trades: number; pnl: number; wins: number }> = {};
  const mistakesMap: Record<string, { count: number; totalLoss: number }> = {};

  trades.forEach((t) => {
    const isDom = isDomesticTrade(t, accounts);
    const target = isDom ? domestic : global;

    const net = isDom
      ? (t.net_pnl !== undefined ? t.net_pnl : (t.profit_loss - (t.commission || 0) - (t.total_taxes || 0)))
      : (t.profit_loss - (t.commission || 0));

    const gross = t.profit_loss || 0;
    const taxes = isDom ? (t.total_taxes || 0) : 0;

    target.totalTrades++;
    target.totalPnl += net;
    target.grossPnl += gross;
    target.totalTaxes += taxes;

    const sym = (t.symbol || "UNKNOWN").toUpperCase();
    if (!target.instruments[sym]) {
      target.instruments[sym] = { trades: 0, pnl: 0, wins: 0, losses: 0, winRate: 0 };
    }
    target.instruments[sym].trades++;
    target.instruments[sym].pnl += net;

    if (net > 0) {
      target.wins++;
      target.instruments[sym].wins++;
      if (net > target.largestWin) target.largestWin = net;

      if (isDom) domesticWinSum += net;
      else globalWinSum += net;
    } else if (net < 0) {
      target.losses++;
      target.instruments[sym].losses++;
      const absLoss = Math.abs(net);
      if (absLoss > target.largestLoss) target.largestLoss = absLoss;

      if (isDom) domesticLossSum += absLoss;
      else globalLossSum += absLoss;
    }

    const openMs = new Date(t.open_time).getTime();
    const closeMs = new Date(t.close_time).getTime();
    const durationSec = Math.max(0, Math.floor((closeMs - openMs) / 1000));
    if (net > 0) {
      if (isDom) domesticWinHoldSec += durationSec;
      else globalWinHoldSec += durationSec;
    } else {
      if (isDom) domesticLossHoldSec += durationSec;
      else globalLossHoldSec += durationSec;
    }

    if (t.take_profit_price && t.close_price && net > 0) {
      if (t.direction === "BUY" && t.close_price < t.take_profit_price) {
        target.earlyExitCount++;
      } else if (t.direction === "SELL" && t.close_price > t.take_profit_price) {
        target.earlyExitCount++;
      }
    }

    const { formattedISTTime } = getTradeTimeInSeconds(t.open_time);
    const hourIST = parseInt(formattedISTTime.split(":")[0], 10) || 12;

    if (isDom) {
      let domSession = "Mid-Day (10:30-13:30)";
      if (hourIST === 9 || (hourIST === 10 && parseInt(formattedISTTime.split(":")[1], 10) <= 30)) {
        domSession = "Opening Volatility (09:15-10:30)";
      } else if (hourIST >= 14 || (hourIST === 13 && parseInt(formattedISTTime.split(":")[1], 10) >= 30)) {
        domSession = "Closing / Expiry Move (13:30-15:30)";
      }

      if (!domestic.sessions[domSession]) {
        domestic.sessions[domSession] = { count: 0, pnl: 0, wins: 0 };
      }
      domestic.sessions[domSession].count++;
      domestic.sessions[domSession].pnl += net;
      if (net > 0) domestic.sessions[domSession].wins++;
    } else {
      let globalSession = "Asian (05:30-13:30)";
      if (hourIST >= 13 && hourIST < 18) {
        globalSession = "London (13:30-18:30)";
      } else if (hourIST >= 18 || hourIST < 3) {
        globalSession = "New York (18:30-02:30)";
      }

      if (!global.sessions[globalSession]) {
        global.sessions[globalSession] = { count: 0, pnl: 0, wins: 0 };
      }
      global.sessions[globalSession].count++;
      global.sessions[globalSession].pnl += net;
      if (net > 0) global.sessions[globalSession].wins++;
    }

    if (t.emotion) {
      if (!emotionsMap[t.emotion]) {
        emotionsMap[t.emotion] = { trades: 0, pnl: 0, wins: 0 };
      }
      emotionsMap[t.emotion].trades++;
      emotionsMap[t.emotion].pnl += net;
      if (net > 0) emotionsMap[t.emotion].wins++;
    }

    if (t.mistake_tags && Array.isArray(t.mistake_tags)) {
      t.mistake_tags.forEach((tag) => {
        if (!mistakesMap[tag]) {
          mistakesMap[tag] = { count: 0, totalLoss: 0 };
        }
        mistakesMap[tag].count++;
        if (net < 0) {
          mistakesMap[tag].totalLoss += Math.abs(net);
        }
      });
    }
  });

  const finalizeStats = (
    s: MarketStats,
    winSum: number,
    lossSum: number,
    winHoldSec: number,
    lossHoldSec: number
  ) => {
    s.winRate = s.totalTrades > 0 ? (s.wins / s.totalTrades) * 100 : 0;
    s.profitFactor = lossSum > 0 ? winSum / lossSum : (winSum > 0 ? 99 : 0);
    s.avgWin = s.wins > 0 ? winSum / s.wins : 0;
    s.avgLoss = s.losses > 0 ? lossSum / s.losses : 0;
    s.winLossRatio = s.avgLoss > 0 ? s.avgWin / s.avgLoss : 0;
    s.expectancy = s.totalTrades > 0 ? s.totalPnl / s.totalTrades : 0;
    s.avgWinHoldSec = s.wins > 0 ? Math.floor(winHoldSec / s.wins) : 0;
    s.avgLossHoldSec = s.losses > 0 ? Math.floor(lossHoldSec / s.losses) : 0;

    Object.keys(s.instruments).forEach((sym) => {
      const inst = s.instruments[sym];
      inst.winRate = inst.trades > 0 ? (inst.wins / inst.trades) * 100 : 0;
    });
  };

  finalizeStats(global, globalWinSum, globalLossSum, globalWinHoldSec, globalLossHoldSec);
  finalizeStats(domestic, domesticWinSum, domesticLossSum, domesticWinHoldSec, domesticLossHoldSec);

  const totalTrades = global.totalTrades + domestic.totalTrades;
  const totalWins = global.wins + domestic.wins;
  const totalLosses = global.losses + domestic.losses;
  const overallWinRate = totalTrades > 0 ? (totalWins / totalTrades) * 100 : 0;

  const sortedTrades = [...trades].sort((a, b) => {
    const timeA = new Date(a.close_time || a.open_time).getTime();
    const timeB = new Date(b.close_time || b.open_time).getTime();
    return timeB - timeA;
  });

  return {
    totalTrades,
    totalWins,
    totalLosses,
    overallWinRate,
    global,
    domestic,
    emotions: emotionsMap,
    mistakes: mistakesMap,
    recentTrades: sortedTrades.slice(0, 15),
  };
}

export interface ConversationalResponse {
  reply: string;
  followUpSuggestions: string[];
}

/**
 * Natural Conversational AI Trading Mentor & Copilot Engine.
 * Gives crisp, direct answers to what is asked, supports normal human conversations,
 * and avoids dumping unrequested walls of data.
 */
export function generateConversationalAiReply(
  userQuery: string,
  history: ConversationTurn[] = [],
  trades: TradeDoc[] = [],
  accounts: AccountDoc[] = [],
  scope: string = "UNIFIED"
): ConversationalResponse {
  const query = userQuery.toLowerCase().trim();
  const stats = computeUnifiedPortfolioStats(trades, accounts);

  const isGlobalOnly = scope === "GLOBAL";
  const isDomesticOnly = scope === "DOMESTIC";
  const isUnified = !isGlobalOnly && !isDomesticOnly;

  const previousTurns = history.slice(-6);
  const lastAiTurn = [...previousTurns].reverse().find((t) => t.sender === "ai");
  const lastAiText = (lastAiTurn?.content || "").toLowerCase();

  const globalPnlStr = formatCurrency(stats.global.totalPnl, "USD");
  const domesticPnlStr = formatCurrency(stats.domestic.totalPnl, "INR");

  // -------------------------------------------------------------
  // 1. Polite Chat, Small Talk & Normal Human Conversations
  // (Zero unrequested stat dumps!)
  // -------------------------------------------------------------

  // Gratitude / Thank you
  if (/^(thanks|thank you|thx|appreciate it|thank u|many thanks|tysm)/i.test(query)) {
    return {
      reply: `You're very welcome! Stay disciplined on your next session. Let me know whenever you want to check anything else.`,
      followUpSuggestions: [
        "What is my current win rate?",
        "What is my biggest trading leak?",
        "How are session timings calculated in IST?",
        "How to connect my broker account?",
      ],
    };
  }

  // Acknowledgement / Affirmation
  if (/^(ok|okay|got it|cool|nice|understood|makes sense|will do|sure|sounds good|alright|fine|perfect|great)/i.test(query)) {
    return {
      reply: `Sounds good. Whenever you're ready to review a trade, test a lot size, or check your stats, I'm right here.`,
      followUpSuggestions: [
        "What is my win rate across accounts?",
        "Show my recent trades",
        "How does the floating chart work?",
        "What's my biggest leak?",
      ],
    };
  }

  // How are you / Status inquiry
  if (query.includes("how are you") || query.includes("how's it going") || query.includes("how do you do") || query === "how are u") {
    return {
      reply: `Doing great, thank you! Ready to dive into your charts or review your executions. How did trading treat you today?`,
      followUpSuggestions: [
        "I had a good trading day",
        "I lost money today",
        "What's my win rate this week?",
        "Show my recent trades",
      ],
    };
  }

  // Casual Greeting (Short, welcoming, NO unsolicited data dump!)
  const isGreeting = ["hi", "hello", "hey", "yo", "good morning", "good evening", "what's up", "sup"].some(
    (g) => query === g || query.startsWith(g + " ") || query === g + "!"
  );
  if (isGreeting) {
    return {
      reply: `Hey! Good to see you. How can I help you today? We can inspect your win rates, check for execution leaks, or explore any platform tools.`,
      followUpSuggestions: [
        "What is my current win rate?",
        "What is my biggest trading mistake?",
        "How do I connect my broker?",
        "Compare my Global vs Domestic performance",
      ],
    };
  }

  // Emotional Check-ins: Bad Day / Lost Money / Stress
  if (
    query.includes("lost money") ||
    query.includes("bad day") ||
    query.includes("red day") ||
    query.includes("feeling down") ||
    query.includes("frustrated") ||
    query.includes("terrible day") ||
    query.includes("blew my") ||
    query.includes("big loss")
  ) {
    return {
      reply: `Take a deep breath and step back from the screens. Every professional trader experiences red days—it is simply a cost of doing business.

The single most important rule right now is to **stop trading for the rest of the day**. When you are frustrated, your brain enters fight-or-flight mode and will invent fake setups to try to "win back" the money, turning a normal loss into an account drawdown.

When you're ready, we can look at the trade objectively. Did the setup just fail normally, or did you break your entry and stop loss rules?`,
      followUpSuggestions: [
        "I broke my stop loss rule",
        "The market just went against me",
        "How do I enforce the 2-loss daily limit?",
        "Review my largest loss",
      ],
    };
  }

  // Emotional Check-ins: Good Day / Made Profit
  if (
    query.includes("made profit") ||
    query.includes("good day") ||
    query.includes("green day") ||
    query.includes("won today") ||
    query.includes("great trade") ||
    query.includes("made money")
  ) {
    return {
      reply: `Great execution on the green day! Celebrate sticking to your plan.

Keep this in mind: the most dangerous time for a trader is right after a big win. Overconfidence often leads to relaxing risk rules or trading larger size on the very next setup. Protect what you earned today and come back fresh tomorrow.

Did you exit at your planned target, or was it a runner?`,
      followUpSuggestions: [
        "I exited right at Take Profit",
        "I closed it early because I was nervous",
        "What is my average win size?",
        "Show my recent trades",
      ],
    };
  }

  // Bot Identity & Capabilities
  if (query.includes("who are you") || query.includes("what can you do") || query.includes("what is your name")) {
    return {
      reply: `I'm your **AI Trading Mentor and Platform Copilot**.

I have real-time access to your journal telemetry and platform tools. Here is what you can ask me:
- **Performance:** Win rates, net PnL, profit factor, session timings in IST.
- **Execution Discipline:** Early exits, holding durations (winners vs losers), outlier losses.
- **Risk Management:** Position sizing formulas for USD lots and Indian option contracts.
- **Platform Features:** Connecting brokers (MT5, Zerodha, Dhan), floating TradingView charts, prop firm drawdown rules, and multi-PAN IPO checks.

What would you like to explore?`,
      followUpSuggestions: [
        "What is my win rate?",
        "Identify my execution leaks",
        "How do I connect my MT5 broker?",
        "How does the floating chart work?",
      ],
    };
  }

  // Goodbye
  if (/^(bye|good night|cya|see you|talk to you later|signing off)/i.test(query)) {
    return {
      reply: `Take care! Rest up and come back with a clear mind and disciplined execution for your next trading session.`,
      followUpSuggestions: [
        "What's my win rate?",
        "Review my trades",
      ],
    };
  }

  // -------------------------------------------------------------
  // 2. Specific Questions About Cold-Start Accounts
  // -------------------------------------------------------------
  if (stats.totalTrades === 0) {
    if (query.includes("lot") || query.includes("size") || query.includes("risk")) {
      return {
        reply: `Since you don't have closed trades logged yet, here is the baseline position sizing formula:

**Global (USD):**
\`Lot Size = (Equity × Risk %) / (Stop Loss in Pips × Pip Value)\`

**Domestic (INR):**
\`Contracts = (Capital × 2%) / (Entry Premium - Stop Loss Premium)\`

What is your account balance? I can calculate your exact size right now.`,
        followUpSuggestions: [
          "How much should I risk on a $5,000 account?",
          "How to calculate stop loss on Gold?",
          "What are the best trading sessions in IST?",
        ],
      };
    }

    return {
      reply: `You don't have any closed trades logged yet in this active scope.

You can connect your broker at **Accounts** (\`/dashboard/accounts\`) or click **"Log Trade"** to record your first setup. Once logged, I will calculate your real-time win rate, execution quality, and IST session performance.`,
      followUpSuggestions: [
        "How do I connect my broker?",
        "What is the recommended lot size formula?",
        "What are the best trading sessions in IST?",
      ],
    };
  }

  // -------------------------------------------------------------
  // 3. User Confessions / Follow-ups (Mental Stops & FOMO)
  // -------------------------------------------------------------
  const mentionsMentalStop =
    query.includes("mental") ||
    (query.includes("stop") && (query.includes("no") || query.includes("head") || query.includes("didn't have") || query.includes("never")));

  if (
    mentionsMentalStop ||
    (lastAiText.includes("stop loss") && (query === "no" || query.includes("didn't have") || query.includes("never")))
  ) {
    const maxLoss = isDomesticOnly ? -stats.domestic.largestLoss : -(stats.global.largestLoss || stats.domestic.largestLoss);
    return {
      reply: `Mental stops are the #1 account killer in volatile markets.

When price touches your mental level, hope takes over and your brain rationalizes holding for a bounce. A planned -1% loss turns into an uncontrolled drawdown.

**Rule to live by:** Always place a hard Stop Loss order the exact second you enter the trade. In your journal, your largest loss was **${formatCurrency(maxLoss, isDomesticOnly ? "INR" : "USD")}**—a hard stop would have eliminated that outlier completely.`,
      followUpSuggestions: [
        "How do I set stop loss for option buying?",
        "Analyze my largest losses",
        "What is my average holding time on losing trades?",
      ],
    };
  }

  const mentionsFomo =
    query.includes("fomo") || query.includes("greed") || query.includes("chase") || query.includes("hurry") || query.includes("missed");

  if (mentionsFomo || (lastAiText.includes("thought process") && query.includes("fomo"))) {
    return {
      reply: `Chasing price after an expansion candle makes you exit liquidity for institutions.

**Anchor rule:** If a move has already traveled more than 50% of the session's average range, let it go. Wait for a 5-minute or 15-minute pullback to retest broken structure. If it doesn't pull back, there will be another setup tomorrow.`,
      followUpSuggestions: [
        "Show me my trades where I chased price",
        "How do I practice patience while waiting for pullbacks?",
        "What session has my highest win rate?",
      ],
    };
  }

  // -------------------------------------------------------------
  // 4. Targeted Query: Win Rate ONLY
  // -------------------------------------------------------------
  if (
    (query.includes("win rate") || query === "what is my win rate" || query === "winrate") &&
    !query.includes("pnl") &&
    !query.includes("review") &&
    !query.includes("all")
  ) {
    return {
      reply: `Across your active journal (${stats.totalTrades} closed trades), your realized win rate is **${stats.overallWinRate.toFixed(1)}%** (${stats.totalWins} Wins / ${stats.totalLosses} Losses).

- **Domestic Indian Market:** **${stats.domestic.winRate.toFixed(1)}%** (${stats.domestic.wins}W / ${stats.domestic.losses}L)
- **Global Market:** **${stats.global.winRate.toFixed(1)}%** (${stats.global.wins}W / ${stats.global.losses}L)

Would you like to see which specific instrument (like Nifty or Gold) has your highest win rate?`,
      followUpSuggestions: [
        "Which symbol has my highest win rate?",
        "Which session in IST has my best win rate?",
        "What is my total PnL?",
        "What is my biggest trading leak?",
      ],
    };
  }

  // -------------------------------------------------------------
  // 5. Targeted Query: PnL ONLY
  // -------------------------------------------------------------
  if (
    (query.includes("pnl") || query.includes("profit") || query.includes("how much did i make") || query.includes("how much money")) &&
    !query.includes("review") &&
    !query.includes("all")
  ) {
    return {
      reply: `Here is your cumulative realized Net P&L:
- **Domestic Accounts (INR):** **${domesticPnlStr}** across ${stats.domestic.totalTrades} closed trades.
- **Global Accounts (USD):** **${globalPnlStr}** across ${stats.global.totalTrades} closed trades.

Would you like a breakdown of your biggest winners or your net taxes?`,
      followUpSuggestions: [
        "Show my biggest winning trades",
        "What are my total domestic taxes and STT?",
        "What is my current win rate?",
        "What is my biggest trading leak?",
      ],
    };
  }

  // -------------------------------------------------------------
  // 6. Targeted Query: Biggest Leak ONLY
  // -------------------------------------------------------------
  if (
    query.includes("leak") ||
    query.includes("biggest mistake") ||
    query.includes("what am i doing wrong") ||
    query.includes("problem")
  ) {
    const active = isDomesticOnly ? stats.domestic : stats.global;
    const isDom = isDomesticOnly;
    const winHoldMin = Math.round(active.avgWinHoldSec / 60);
    const lossHoldMin = Math.round(active.avgLossHoldSec / 60);

    return {
      reply: `Your primary execution leak is **holding losers longer than winners**.

You hold losing positions for an average of **${lossHoldMin} minutes**, while taking profit on winners after only **${winHoldMin} minutes**. You are giving losing trades too much hope instead of cutting them immediately at your stop level.

Additionally, you have **${active.earlyExitCount} early exits** where winning trades were closed before reaching your designated Take Profit.

Would you like advice on fixing holding discipline?`,
      followUpSuggestions: [
        "How do I stop closing winning trades early?",
        "What is my largest recorded loss?",
        "What is my win rate across trading sessions in IST?",
      ],
    };
  }

  // -------------------------------------------------------------
  // 7. Platform Copilot: Broker Connection & Trade Sync
  // -------------------------------------------------------------
  if (
    (query.includes("connect") || query.includes("sync") || query.includes("import") || query.includes("link")) &&
    (query.includes("broker") || query.includes("mt5") || query.includes("account") || query.includes("zerodha") || query.includes("dhan") || query.includes("fyers") || query.includes("csv") || query.includes("webhook"))
  ) {
    return {
      reply: `Here is how to connect your broker and sync trades:

**1. MetaTrader 5 (MT5):**
Go to **Accounts** (\`/dashboard/accounts\`) → **Add Account** → select **Global Market**. Enter your MT5 Login ID, Investor Password (read-only), and Server. You can also use our **MT5 Webhook** (\`/api/mt5-webhook\`) for instant order sync.

**2. Indian Domestic Brokers (Zerodha, Dhan, Fyers, Groww):**
Go to **Accounts** (\`/dashboard/accounts\`) → select **Domestic Market** → upload your CSV/Excel TradeBook export. Strike prices, option types, and STT taxes are parsed automatically.

**3. Manual Logging:**
Click **"Log Trade"** from anywhere on the platform to manually enter entries, exits, chart screenshots, and emotional tags.

Which broker would you like to set up?`,
      followUpSuggestions: [
        "How to set up the MT5 webhook?",
        "How are domestic taxes and STT calculated?",
        "How does the floating TradingView chart work?",
      ],
    };
  }

  // -------------------------------------------------------------
  // 8. Platform Copilot: TradingView & Movable Floating Window
  // -------------------------------------------------------------
  if (
    (query.includes("chart") || query.includes("tradingview") || query.includes("window")) &&
    (query.includes("move") || query.includes("movable") || query.includes("floating") || query.includes("drag") || query.includes("dock") || query.includes("how"))
  ) {
    return {
      reply: `The platform includes a **Movable Floating TradingView Window**:

- Go to **Charts** (\`/dashboard/charts\`) and click the **"Pop Out / Float Window"** icon in the top right.
- You can **drag** the window anywhere, **resize** it from corners, **minimize** it to a dock bar, or **maximize** it to full screen.
- This allows you to chart active instruments while simultaneously reviewing your trade journal or reading AI feedback without losing your drawings.
- All candles are configured with \`Asia/Kolkata\` timezone to match **Indian Standard Time (IST, UTC+5:30)**.`,
      followUpSuggestions: [
        "How does the Trade Execution Chart plot entry/exit?",
        "What are the best trading sessions in IST?",
        "How do I log chart screenshots to my journal?",
      ],
    };
  }

  // -------------------------------------------------------------
  // 9. Platform Copilot: Prop Firm Tracker & Drawdown
  // -------------------------------------------------------------
  if (
    query.includes("prop firm") ||
    query.includes("funded") ||
    (query.includes("drawdown") && (query.includes("trailing") || query.includes("static") || query.includes("eod") || query.includes("rule")))
  ) {
    return {
      reply: `The **Prop Firm Tracker** (\`/dashboard/prop-firms\`) tracks your challenge and funded account rules:

- **Drawdown Types:** Supports **Static** (fixed floor from initial balance), **Trailing** (trails highest balance/equity), and **End-of-Day (EOD)** (recalculated at daily market close).
- **Daily Loss Limit:** Monitored against starting day equity at 05:30 IST (00:00 UTC) with visual warnings at 70% threshold.
- **Profit Target:** Displays live progress bars and consistency score requirements.

Which prop firm challenge are you currently trading?`,
      followUpSuggestions: [
        "What lot size prevents hitting a 5% daily drawdown?",
        "How is trailing drawdown calculated on FTMO?",
        "Show my current drawdown across active accounts",
      ],
    };
  }

  // -------------------------------------------------------------
  // 10. Platform Copilot: IPO Hub & Multi-PAN Allotment
  // -------------------------------------------------------------
  if (
    query.includes("ipo") ||
    query.includes("gmp") ||
    query.includes("allotment") ||
    query.includes("multi-pan") ||
    (query.includes("pan") && query.includes("check"))
  ) {
    return {
      reply: `The **IPO Hub** (\`/dashboard/ipos\`) tracks Indian mainline and SME initial public offerings:

- **Live GMP Trends:** Real-time Grey Market Premium estimates and expected listing gains.
- **Subscription Telemetry:** Live day-by-day subscription data for QIB, NII, and Retail investors.
- **Multi-PAN Allotment Checker:** Click **"Multi-PAN Allotment"** on the IPO page to check allotment status across multiple family or client PAN numbers in a single click instead of checking registrar sites individually.`,
      followUpSuggestions: [
        "How to add family PAN cards for IPO checks?",
        "What is the average GMP trend this week?",
        "How are domestic taxes calculated on equity?",
      ],
    };
  }

  // -------------------------------------------------------------
  // 11. Platform Copilot: Domestic Taxes & Net PnL Formula
  // -------------------------------------------------------------
  if (
    query.includes("stt") ||
    query.includes("brokerage") ||
    query.includes("tax") ||
    query.includes("gst") ||
    (query.includes("net pnl") && query.includes("formula"))
  ) {
    return {
      reply: `On the Indian Domestic workspace, Net P&L is calculated automatically:

\`Net P&L = Gross P&L - (Brokerage + STT + Exchange Turnover + GST + SEBI Fee + Stamp Duty)\`

- **Brokerage:** ₹20/order (₹40 round-trip).
- **STT:** 0.1% on option sell premium (or 0.125% on exercised ITM value).
- **GST:** 18% on (Brokerage + Turnover charges + SEBI).
- **Exchange & SEBI Charges:** Standard NSE turnover fees.

This ensures you always see your true take-home profit rather than an inflated gross number.`,
      followUpSuggestions: [
        "Show my total taxes vs gross PnL on domestic trades",
        "What is the minimum points to target on Nifty to cover taxes?",
        "Explain option theta decay on expiry day",
      ],
    };
  }

  // -------------------------------------------------------------
  // 12. Sessions & Timing in IST (UTC+5:30)
  // -------------------------------------------------------------
  if (
    query.includes("session") ||
    query.includes("timing") ||
    query.includes("when should i trade") ||
    (query.includes("time") && (query.includes("trade") || query.includes("best") || query.includes("ist")))
  ) {
    return {
      reply: `Here are the optimal trading windows in **Indian Standard Time (IST, UTC+5:30)**:

**Domestic Indian Market (09:15 - 15:30 IST):**
- **09:15 - 10:15 IST (Opening Surge):** Peak institutional volatility and breakout momentum.
- **10:30 - 13:30 IST (Mid-Day Chop):** Range-bound consolidation; option buyers often bleed theta here.
- **13:30 - 15:30 IST (Closing Move):** European open overlap and expiry rallies.

**Global Markets (Forex, Gold, US30):**
- **London Session:** 13:30 - 18:30 IST.
- **London/NY Overlap (Peak Volume):** **18:30 - 21:30 IST** (cleanest Gold and Index momentum).

Would you like to see which session has your highest win rate?`,
      followUpSuggestions: [
        "Which session has my highest win rate?",
        "Should I avoid trading mid-day chop?",
        "What is my current win rate on Gold?",
      ],
    };
  }

  // -------------------------------------------------------------
  // 13. Lot Sizing & Position Risk
  // -------------------------------------------------------------
  if (
    query.includes("lot") ||
    query.includes("position size") ||
    query.includes("sizing") ||
    (query.includes("risk") && (query.includes("calculate") || query.includes("formula") || query.includes("how much")))
  ) {
    return {
      reply: `Here are the institutional position sizing formulas:

**Global (USD - Forex & Metals):**
\`Lot Size = (Equity × Risk %) / (Stop Loss in Pips × Pip Value)\`
*Example:* On a $10,000 account risking 1% ($100) with a 20-pip stop on EURUSD:
\`$100 / (20 × $10) = 0.50 Lots\`

**Domestic (INR - Options):**
\`Contracts = (Capital × 2%) / (Entry Premium - Stop Loss Premium)\`
*Example:* On ₹1,00,000 capital risking 2% (₹2,000) with a ₹20 stop on Nifty:
\`₹2,000 / ₹20 = 100 shares (4 lots)\`

What is your account equity? I can calculate your exact size.`,
      followUpSuggestions: [
        "Calculate size for $25,000 account with 25-pip stop",
        "Calculate size for ₹50,000 account on Nifty",
        "What is my biggest trading leak?",
      ],
    };
  }

  // -------------------------------------------------------------
  // 14. Full Performance Review (ONLY when explicitly requested!)
  // -------------------------------------------------------------
  if (
    query.includes("review my trades") ||
    query.includes("full review") ||
    query.includes("complete summary") ||
    query.includes("overview of my") ||
    query.includes("how am i doing overall")
  ) {
    const primary = isDomesticOnly ? stats.domestic : stats.global;
    return {
      reply: `Here is your full portfolio debrief across ${stats.totalTrades} closed trades:

- **Win Rate:** **${stats.overallWinRate.toFixed(1)}%** (${stats.totalWins} Wins / ${stats.totalLosses} Losses)
- **Net P&L:** ${isUnified ? `Domestic: **${domesticPnlStr}** | Global: **${globalPnlStr}**` : formatCurrency(primary.totalPnl, isDomesticOnly ? "INR" : "USD")}
- **Profit Factor:** **${primary.profitFactor.toFixed(2)}**
- **Payoff Ratio:** Average win of ${formatCurrency(primary.avgWin, isDomesticOnly ? "INR" : "USD")} vs average loss of ${formatCurrency(-primary.avgLoss, isDomesticOnly ? "INR" : "USD")} (${primary.winLossRatio.toFixed(2)}:1).
- **Holding Disparity:** Wins held ~${Math.round(primary.avgWinHoldSec / 60)}m vs losses held ~${Math.round(primary.avgLossHoldSec / 60)}m.

What specific area would you like to drill down into?`,
      followUpSuggestions: [
        "What are my top 3 execution leaks?",
        "Which session in IST provides my best win rate?",
        "Compare my Global vs Domestic performance",
        "How do I connect my broker?",
      ],
    };
  }

  // -------------------------------------------------------------
  // 15. Default Fallback: Conversational & Inquiring
  // (NEVER dumps unrequested portfolio stats!)
  // -------------------------------------------------------------
  return {
    reply: `I'm here to help with your trading analysis or any platform tools.

You can ask me to:
- Check your **win rate** or **Net P&L** across accounts
- Diagnose your **execution leaks** and holding times
- Calculate optimal **lot sizing** based on your stop loss
- Guide you through **connecting brokers**, **floating charts**, or **multi-PAN IPO checks**

What would you like to look into?`,
    followUpSuggestions: [
      "What is my current win rate?",
      "What is my biggest trading leak?",
      "How do I connect my MT5 broker?",
      "Which session in IST makes me the most money?",
    ],
  };
}

/**
 * Legacy adapter function
 */
export function analyzeTraderQuery(
  rawQuery: string,
  trades: TradeDoc[],
  isDomestic: boolean = false
): any {
  const result = generateConversationalAiReply(
    rawQuery,
    [],
    trades,
    [],
    isDomestic ? "DOMESTIC" : "GLOBAL"
  );

  return {
    title: "AI Trading Mentor Analysis",
    summary: result.reply,
    bulletPoints: [],
    metrics: [],
    actionableRules: [],
    followUpPrompts: result.followUpSuggestions,
  };
}
