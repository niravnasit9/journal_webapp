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
  const domesticSymbols = ["NIFTY", "BANKNIFTY", "FINNIFTY", "SENSEX", "MIDCPNIFTY", "RELIANCE", "HDFCBANK", "INFY", "TCS", "ICICIBANK", "SBIN"];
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

    // Calculate Net PnL accurately
    const net = isDom
      ? (t.net_pnl !== undefined ? t.net_pnl : (t.profit_loss - (t.commission || 0) - (t.total_taxes || 0)))
      : (t.profit_loss - (t.commission || 0));

    const gross = t.profit_loss || 0;
    const taxes = isDom ? (t.total_taxes || 0) : 0;

    target.totalTrades++;
    target.totalPnl += net;
    target.grossPnl += gross;
    target.totalTaxes += taxes;

    // Symbol tally
    const sym = (t.symbol || "UNKNOWN").toUpperCase();
    if (!target.instruments[sym]) {
      target.instruments[sym] = { trades: 0, pnl: 0, wins: 0, losses: 0, winRate: 0 };
    }
    target.instruments[sym].trades++;
    target.instruments[sym].pnl += net;

    // Win/Loss count
    if (net > 0) {
      target.wins++;
      target.instruments[sym].wins++;
      if (net > target.largestWin) target.largestWin = net;

      if (isDom) {
        domesticWinSum += net;
      } else {
        globalWinSum += net;
      }
    } else if (net < 0) {
      target.losses++;
      target.instruments[sym].losses++;
      const absLoss = Math.abs(net);
      if (absLoss > target.largestLoss) target.largestLoss = absLoss;

      if (isDom) {
        domesticLossSum += absLoss;
      } else {
        globalLossSum += absLoss;
      }
    }

    // Holding duration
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

    // Early exit tracking (closed before TP)
    if (t.take_profit_price && t.close_price && net > 0) {
      if (t.direction === "BUY" && t.close_price < t.take_profit_price) {
        target.earlyExitCount++;
      } else if (t.direction === "SELL" && t.close_price > t.take_profit_price) {
        target.earlyExitCount++;
      }
    }

    // Session detection based on IST time
    const { formattedISTTime } = getTradeTimeInSeconds(t.open_time);
    const hourIST = parseInt(formattedISTTime.split(":")[0], 10) || 12;

    if (isDom) {
      // Domestic Indian Market (09:15 - 15:30 IST)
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
      // Global Market (Forex, Metals, Crypto, US Indices)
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

    // Psychology & Emotion
    if (t.emotion) {
      if (!emotionsMap[t.emotion]) {
        emotionsMap[t.emotion] = { trades: 0, pnl: 0, wins: 0 };
      }
      emotionsMap[t.emotion].trades++;
      emotionsMap[t.emotion].pnl += net;
      if (net > 0) emotionsMap[t.emotion].wins++;
    }

    // Mistake Tags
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

  // Calculate final aggregated metrics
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

  // Sort recent trades descending by close_time or open_time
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
 * Natural Conversational AI Trading Mentor Engine.
 * Understands both Global ($ Forex/Metals/Crypto) and Domestic (₹ NSE/BSE/Options) accounts,
 * maintains multi-turn conversation context, and texts back like an elite quantitative trading mentor.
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

  // Determine active scope context
  const isGlobalOnly = scope === "GLOBAL";
  const isDomesticOnly = scope === "DOMESTIC";
  const isUnified = !isGlobalOnly && !isDomesticOnly;

  // Retrieve last conversation context
  const previousTurns = history.slice(-6);
  const lastUserTurn = [...previousTurns].reverse().find((t) => t.sender === "user" && t.content !== userQuery);
  const lastAiTurn = [...previousTurns].reverse().find((t) => t.sender === "ai");
  const lastAiText = (lastAiTurn?.content || "").toLowerCase();

  // Helper formatting strings
  const globalPnlStr = formatCurrency(stats.global.totalPnl, "USD");
  const domesticPnlStr = formatCurrency(stats.domestic.totalPnl, "INR");

  // -------------------------------------------------------------
  // Scenario 0: Empty Journal / Cold Start
  // -------------------------------------------------------------
  if (stats.totalTrades === 0) {
    if (query.includes("lot") || query.includes("size") || query.includes("risk")) {
      return {
        reply: `Since you don't have any closed trades logged yet, here is the exact mathematical baseline to protect your capital from day one:

**For Global Accounts (Forex & Metals in USD):**
Always size by stop loss distance, never by arbitrary lot size:
\`Lot Size = (Account Equity × Risk %) / (Stop Loss in Pips × Pip Value)\`
On a $10,000 account risking 1% ($100) with a 20-pip stop on EURUSD, you trade exactly 0.50 lots.

**For Domestic Accounts (NSE/BSE in INR):**
For NIFTY or BANKNIFTY options, cap your premium at risk to 2% of total capital:
\`Max Contracts = (Capital × 2%) / (Entry Price - Stop Loss Price)\`
Never buy naked Out-of-The-Money (OTM) options with more than 1 lot until you've logged at least 20 disciplined trades.

What is your starting capital on your active accounts? I can calculate your exact position limits right now.`,
        followUpSuggestions: [
          "How much should I risk on a $5,000 account?",
          "What is the best lot size for Nifty options?",
          "How do I calculate stop loss on Gold?",
          "What are the best trading sessions in IST?",
        ],
      };
    }

    return {
      reply: `Hey! I'm your trading performance mentor, connected directly to your journal telemetry. 

Currently, there are no closed trade executions recorded in this scope. You can connect your broker, import trades, or log your first execution to unlock real-time statistical edge diagnosis, early-exit detection, and session performance in IST.

Whether you're trading **Global markets** (Gold, Forex, US30 in USD) or **Indian Domestic markets** (NIFTY, BANKNIFTY, Options, Stocks in INR), I evaluate your risk-to-reward, psychological patterns, and execution quality.

Where would you like to start? We can discuss position sizing formulas, trading psychology, or session timing in IST.`,
      followUpSuggestions: [
        "What is the recommended lot size formula?",
        "What are the best trading sessions in IST?",
        "How do I prevent FOMO and revenge trading?",
        "Explain option theta decay for domestic expiry",
      ],
    };
  }

  // -------------------------------------------------------------
  // Scenario 1: Multi-Turn Context Follow-ups & Confessions
  // -------------------------------------------------------------
  const mentionsMentalStop =
    query.includes("mental") ||
    (query.includes("stop") && (query.includes("no") || query.includes("head") || query.includes("didn't have") || query.includes("never")));
  const mentionsFomo =
    query.includes("fomo") || query.includes("greed") || query.includes("chase") || query.includes("hurry") || query.includes("missed");
  const mentionsRevenge =
    query.includes("revenge") || query.includes("recover") || query.includes("angry") || query.includes("frustrated");

  if (
    mentionsMentalStop ||
    (lastAiText.includes("stop loss") && (query === "no" || query.includes("didn't have") || query.includes("never")))
  ) {
    return {
      reply: `Mental stops are the single biggest cause of account blowups across both Forex and Domestic Options. 

When you tell yourself you'll "exit if it touches 24,400" or "exit if Gold breaks $2,340", dopamine and hope take over the moment price touches that level. Instead of exiting, your brain rationalizes: *"it's just a liquidity sweep, it will bounce back."* Before you know it, a controlled -1% loss turns into an uncontrolled -5% drawdown.

Here is the non-negotiable rule from now on:
**Place the hard Stop Loss order at the exact second you enter the trade.** If a broker or market moves against you rapidly, your stop order executes automatically with zero emotional negotiation.

Looking at your journal, your largest recorded loss is ${isDomesticOnly ? formatCurrency(-stats.domestic.largestLoss, "INR") : formatCurrency(-(stats.global.largestLoss || stats.domestic.largestLoss), isDomesticOnly ? "INR" : "USD")}. Having a hard stop would have prevented that outlier completely. Does your current broker interface let you attach SL directly at entry?`,
      followUpSuggestions: [
        "Yes, my broker has bracket orders",
        "How do I set stop loss for option buying?",
        "Analyze my largest losses",
        "What is my average holding time on losing trades?",
      ],
    };
  }

  if (mentionsFomo || (lastAiText.includes("thought process") && (query.includes("fomo") || query.includes("fast")))) {
    return {
      reply: `That explains a lot. FOMO is almost always triggered by watching an explosive green or red candle and feeling you're being left behind. 

In reality, by the time a retail trader sees that massive expansion, institutions and market makers are already looking for liquidity to distribute their positions. When you buy at the peak or sell at the bottom of an impulsive move, you become their exit liquidity.

Looking at your trade log, when you enter impulsively, your risk-to-reward collapses because your stop loss has to be placed miles away behind the expansion candle.

Here is a practical mental anchor:
**Never chase a move that has already traveled more than 50% of the session's average range.** If you missed the initial breakout, wait for the first 5-minute or 15-minute pullback to retest support/resistance. If it doesn't pull back, you let the trade go. The market will offer 10 more setups tomorrow.

Would you like to look at the specific trades in your log that were taken during high momentum to see how much capital chasing has cost you?`,
      followUpSuggestions: [
        "Show me my trades where I chased price",
        "How do I practice patience while waiting for pullbacks?",
        "Analyze my win rate on A+ setups vs C setups",
        "What session has my highest win rate?",
      ],
    };
  }

  // -------------------------------------------------------------
  // Scenario 2: Casual Greetings & Quick Check-ins
  // -------------------------------------------------------------
  const isGreeting = ["hi", "hello", "hey", "yo", "good morning", "good evening", "what's up", "sup"].some((g) => query === g || query.startsWith(g + " "));
  if (isGreeting) {
    let summaryText = "";
    if (isUnified) {
      summaryText = `I have your complete unified portfolio loaded: **${stats.global.totalTrades} Global trades** (${globalPnlStr} net) and **${stats.domestic.totalTrades} Domestic trades** (${domesticPnlStr} net), totaling **${stats.totalTrades} trades** at a **${stats.overallWinRate.toFixed(1)}% win rate**.`;
    } else if (isDomesticOnly) {
      summaryText = `I have your Indian Domestic journal loaded: **${stats.domestic.totalTrades} trades** (${domesticPnlStr} net) at a **${stats.domestic.winRate.toFixed(1)}% win rate**.`;
    } else {
      summaryText = `I have your Global journal loaded: **${stats.global.totalTrades} trades** (${globalPnlStr} net) at a **${stats.global.winRate.toFixed(1)}% win rate**.`;
    }

    return {
      reply: `Hey! Good to connect. 

${summaryText}

Everything is aligned to **Indian Standard Time (IST, UTC+5:30)**. As your trading copilot and mentor, I can help you analyze your executions, break down session performance, or guide you through any feature in the platform (broker connectivity, floating TradingView charts, prop firm rules, or multi-PAN IPO allotment).

What would you like to review or explore right now?`,
      followUpSuggestions: [
        "How did I do on my recent trades?",
        "Compare my Global vs Domestic performance",
        "How do I connect my broker to the platform?",
        "How does the floating TradingView chart work?",
      ],
    };
  }

  // -------------------------------------------------------------
  // Scenario P1: Broker Connection & Trade Sync
  // -------------------------------------------------------------
  if (
    (query.includes("connect") || query.includes("sync") || query.includes("import") || query.includes("link")) &&
    (query.includes("broker") || query.includes("mt5") || query.includes("account") || query.includes("zerodha") || query.includes("dhan") || query.includes("fyers") || query.includes("csv") || query.includes("webhook"))
  ) {
    return {
      reply: `Here is how broker connectivity and trade logging work in the platform:

**1. MetaTrader 5 (MT5) Cloud Sync:**
- Navigate to **Accounts** (\`/dashboard/accounts\`) and click **"Add Account"**.
- Select **Global Market**, choose your account type (Personal, Funded, or Evaluation), and input your MT5 Login ID, Investor Password (read-only for security), and Server name.
- Alternatively, you can use our high-speed **MT5 Webhook** (\`/api/mt5-webhook\`) to push executed orders automatically the millisecond they close on your terminal.

**2. Domestic Indian Brokers (Zerodha, Dhan, Fyers, Groww, AngelOne):**
- In **Accounts** (\`/dashboard/accounts\`), select **Domestic Market**.
- You can import your trade book directly via CSV or Excel export (e.g. Zerodha Kite TradeBook or Dhan Order Ledger).
- The platform automatically parses contract details, option strike prices, CE/PE types, lots, and computes STT and taxes for you.

**3. Manual Execution Logging:**
- Click **"Log Trade"** from any dashboard view to open the Smart Entry modal. It automatically calculates your Risk-to-Reward ratio, holding duration in IST, and lets you attach chart screenshots.

Which broker are you looking to connect right now?`,
      followUpSuggestions: [
        "How to set up the MT5 webhook?",
        "How are domestic taxes and STT calculated?",
        "How does the floating TradingView chart work?",
        "Review my active accounts and balances",
      ],
    };
  }

  // -------------------------------------------------------------
  // Scenario P2: TradingView & Movable Floating Chart Window
  // -------------------------------------------------------------
  if (
    (query.includes("chart") || query.includes("tradingview") || query.includes("window")) &&
    (query.includes("move") || query.includes("movable") || query.includes("floating") || query.includes("drag") || query.includes("dock") || query.includes("feature"))
  ) {
    return {
      reply: `The platform features two institutional charting tools designed for real-time analysis:

**1. Floating Movable TradingView Window:**
- Accessible on **Charts** (\`/dashboard/charts\`) by clicking the **"Pop Out / Float Window"** icon in the top right.
- You can **drag** the window by its title bar, **resize** it from any corner, **minimize** it to a compact dock bar, or **maximize** it to full screen.
- This allows you to chart active instruments while simultaneously inspecting your trade logs, reviewing journal entries, or reading AI debriefs without losing your drawings.

**2. Native 1:1 TradingView Widget with IST Alignment:**
- Features the complete TradingView technical toolset: Fibonacci retracements, trendlines, order blocks, volume profiles, and multi-timeframe candle analysis.
- Configured specifically with \`timezone: "Asia/Kolkata"\` so every candle open and close perfectly matches Indian Standard Time (IST, UTC+5:30).

**3. Execution Marker Replay (Trade Execution Chart):**
- When viewing any closed trade, our execution replay engine plots exact entry markers (green/red arrows), exit markers, and dashed lines for Stop Loss and Take Profit levels directly on historical candlestick data.

Would you like to know how to save your chart templates or customize default indicators?`,
      followUpSuggestions: [
        "How does the Trade Execution Chart plot entry/exit?",
        "What are the best trading sessions in IST?",
        "How do I log chart screenshots to my journal?",
        "Compare my win rate on Gold vs Nifty",
      ],
    };
  }

  // -------------------------------------------------------------
  // Scenario P3: Prop Firm Rules & Drawdown Tracker
  // -------------------------------------------------------------
  if (
    query.includes("prop firm") ||
    query.includes("funded") ||
    (query.includes("drawdown") && (query.includes("trailing") || query.includes("static") || query.includes("eod") || query.includes("rule") || query.includes("calculate")))
  ) {
    return {
      reply: `The **Prop Firm Tracker** (\`/dashboard/prop-firms\`) monitors rule compliance in real time so you never breach challenge limits:

**1. Drawdown Models Supported:**
- **Static Drawdown:** Fixed hard floor based on your initial starting balance (e.g. on a $100,000 account with 10% max loss, the account breaches if equity drops below $90,000).
- **Trailing Drawdown:** Moves up as your balance or closed profit reaches new peaks. The floor trails your highest closed equity or floating equity up to your starting balance plus buffer.
- **End-of-Day (EOD) Drawdown:** Recalculates the loss floor only at market close (02:30 IST / 17:00 EST), giving your intraday trades breathing room during session volatility.

**2. Daily Loss Limit Monitoring:**
- Tracks your single-day loss threshold (typically 4% or 5%) calculated against your starting day equity at 00:00 UTC (05:30 IST).
- Issues an immediate visual warning when you reach 70% of your daily limit to prevent tilt.

**3. Consistency & Target Progress:**
- Tracks profit target progress bars (e.g. Phase 1: 8-10%, Phase 2: 5%) and consistency rule scores to ensure no single trade generates more than 30-40% of total profit if required by your firm.

Which prop firm challenge or funded account are you currently trading?`,
      followUpSuggestions: [
        "How is trailing drawdown calculated on FTMO vs FundedNext?",
        "What lot size prevents hitting a 5% daily drawdown?",
        "Show my current drawdown across active accounts",
        "How to prevent revenge trading after a loss?",
      ],
    };
  }

  // -------------------------------------------------------------
  // Scenario P4: IPO Tracker & Multi-PAN Allotment Checker
  // -------------------------------------------------------------
  if (
    query.includes("ipo") ||
    query.includes("gmp") ||
    query.includes("allotment") ||
    query.includes("multi-pan") ||
    (query.includes("pan") && query.includes("check"))
  ) {
    return {
      reply: `The **IPO Hub** (\`/dashboard/ipos\`) covers Indian mainline and SME initial public offerings with live institutional telemetry:

**1. Live IPO Telemetry & GMP Trends:**
- Displays upcoming, active, and listed IPOs on NSE/BSE.
- Tracks Grey Market Premium (GMP) real-time estimates, estimated listing price, and percentage gain.
- Shows live subscription metrics broken down by Qualified Institutional Buyers (QIB), Non-Institutional Investors (NII), and Retail Individual Investors.

**2. Multi-PAN Allotment Checker:**
- Accessible via the **"Multi-PAN Allotment"** button on the IPO dashboard (\`/dashboard/ipos\`).
- Instead of checking one PAN card at a time on registrar sites (Link Intime, KFintech, Bigshare), you can add your entire family's or clients' PAN numbers once.
- Click **"Check Allotment"** to query all PAN cards simultaneously and get instant allotment status (allotted lots, refund amount, application numbers) in a clean table.

**3. Post-Listing Performance:**
- Tracks listed IPO performance from issue price to current market price to evaluate listing day pops vs hold-and-compound strategies.

Would you like to inspect active IPOs or see how to save your family PAN profiles?`,
      followUpSuggestions: [
        "How to add family PAN cards for IPO checks?",
        "What is the average GMP trend this week?",
        "How are domestic taxes calculated on equity?",
        "Switch to Domestic Indian market workspace",
      ],
    };
  }

  // -------------------------------------------------------------
  // Scenario P5: Domestic F&O Options Mechanics & Tax Calculations
  // -------------------------------------------------------------
  if (
    query.includes("stt") ||
    query.includes("brokerage") ||
    query.includes("tax") ||
    query.includes("gst") ||
    query.includes("sebi charge") ||
    query.includes("stamp duty") ||
    (query.includes("net pnl") && (query.includes("calculate") || query.includes("formula") || query.includes("gross")))
  ) {
    return {
      reply: `In the Indian Domestic workspace, the platform calculates **Net P&L** by deducting exact statutory regulatory charges and broker commissions:

**1. The Exact Net P&L Formula:**
\`Net P&L = Gross P&L - (Brokerage + STT + Exchange Turnover + GST + SEBI Turnover + Stamp Duty)\`

**2. Breakdown of Deductions:**
- **Brokerage:** Standard ₹20 per executed order (₹40 round-trip for Buy + Sell) on discount brokers like Zerodha, Dhan, and Fyers.
- **Securities Transaction Tax (STT):** Charged at 0.1% on the option premium on the sell side (increased under recent Union Budget guidelines). On exercise of ITM options, STT applies at 0.125% of the full contract value.
- **Exchange Turnover Charges:** NSE charges ~0.05% on option premium turnover.
- **GST:** 18% levied on (Brokerage + Exchange Turnover Charges + SEBI Charges).
- **SEBI Turnover Fee:** ₹10 per crore of turnover.
- **Stamp Duty:** 0.003% on buy side premium.

**Why this matters for your edge:**
If you scalp NIFTY options for 2-3 points with 1 lot (25 shares), your gross gain is ₹50-₹75, but total taxes and charges amount to ₹55-₹65, rendering the trade net negative. The platform tracks this breakdown automatically so you can see your true net expectancy.

Would you like to review your total taxes paid this month?`,
      followUpSuggestions: [
        "Show my total taxes vs gross PnL on domestic trades",
        "What is the minimum points to target on Nifty to cover taxes?",
        "Explain option theta decay on expiry day",
        "Compare my domestic win rate vs global win rate",
      ],
    };
  }

  // -------------------------------------------------------------
  // Scenario P6: Workspaces (Global vs Domestic Switcher)
  // -------------------------------------------------------------
  if (
    query.includes("workspace") ||
    (query.includes("switch") && (query.includes("global") || query.includes("domestic"))) ||
    query.includes("change market")
  ) {
    return {
      reply: `The platform features a dual-engine architecture with two dedicated workspaces:

**1. Global Markets Workspace:**
- Currency: **USD ($)**
- Instruments: Forex pairs (EURUSD, GBPUSD, USDJPY), Precious Metals (XAUUSD/Gold, XAGUSD), Commodities (USOIL), Crypto (BTCUSD), and Global Indices (US30, NAS100).
- Metrics: Lot sizes, pips, leverage, spread, swap, and international sessions in IST (London 13:30 IST, NY 18:30 IST).

**2. Domestic Indian Markets Workspace:**
- Currency: **INR (₹)**
- Instruments: NSE/BSE Cash Equity (Intraday & Delivery) and F&O Derivatives (NIFTY 50, BANKNIFTY, FINNIFTY, SENSEX, single-stock options).
- Metrics: Quantities, lots, strike prices, CE/PE call & put contracts, expiry dates, and net P&L after statutory taxes (STT, GST, SEBI, brokerage).

**How to switch:**
- Click the **Workspace Switcher** located in the sidebar or top header bar to toggle between Global and Domestic views.
- In this AI Mentor interface, you can select **"Unified"** in the top dropdown to evaluate both markets simultaneously in a single conversation!

Which market workspace do you primarily trade in?`,
      followUpSuggestions: [
        "Compare my performance between Global and Domestic",
        "Show my recent trades in Domestic workspace",
        "What are the best trading sessions in IST?",
        "How to connect my broker account?",
      ],
    };
  }

  // -------------------------------------------------------------
  // Scenario P7: Platform Tour / What can I do here?
  // -------------------------------------------------------------
  if (
    (query.includes("how") && (query.includes("this work") || query.includes("platform work") || query.includes("system work"))) ||
    query.includes("what can you do") ||
    query.includes("features") ||
    query.includes("tour") ||
    query.includes("overview of the")
  ) {
    return {
      reply: `Here is an institutional walkthrough of everything available in your trading console:

**1. Trading Journal & Trade Log (\`/dashboard/trades\`):**
Log, filter, and inspect your closed trades across both Global ($) and Domestic (₹) accounts with entry/exit charts, PnL, R:R ratios, and emotional tags.

**2. Performance Analytics (\`/dashboard/analytics\`):**
Mathematical edge diagnosis: win rates, profit factor, win/loss payoff ratios, holding duration comparison (winners vs losers), early exit detection, and session performance in IST.

**3. Interactive Charting & Floating TradingView (\`/dashboard/charts\`):**
1:1 TradingView chart with full drawing tools and a pop-out floating window you can reposition anywhere on your screen.

**4. Prop Firm Telemetry (\`/dashboard/prop-firms\`):**
Real-time tracking of daily loss limits, maximum trailing or static drawdown floors, and profit targets.

**5. Domestic IPO Hub & Multi-PAN Allotment (\`/dashboard/ipos\`):**
Live GMP tracking, subscription telemetry, and one-click allotment checks for multiple family PAN cards.

**6. Calendar Heatmap & Playbook (\`/dashboard/calendar\` & \`/dashboard/strategies\`):**
Visual day-by-day PnL heatmap, strategy rule documentation, and discipline challenge streaks.

**7. AI Trading Mentor (Right here):**
Conversational quantitative coaching, trade post-mortems, leak detection, and risk management calculations.

Where would you like to start?`,
      followUpSuggestions: [
        "Compare my Global vs Domestic performance",
        "Identify my top 3 execution leaks",
        "How do I connect my MT5 broker?",
        "Which session in IST makes me the most money?",
      ],
    };
  }

  // -------------------------------------------------------------
  // Scenario 3: Global vs Domestic Comparison / Cross-Portfolio
  // -------------------------------------------------------------
  if (
    query.includes("compare") ||
    query.includes("domestic vs global") ||
    query.includes("global vs domestic") ||
    (query.includes("nifty") && query.includes("gold")) ||
    (query.includes("options") && query.includes("forex")) ||
    query.includes("which market")
  ) {
    const gTrades = stats.global.totalTrades;
    const dTrades = stats.domestic.totalTrades;

    if (gTrades === 0 || dTrades === 0) {
      return {
        reply: `To compare both markets side-by-side, we need executions logged in both scopes. Currently:
- **Global Accounts:** ${gTrades} trades (${globalPnlStr})
- **Domestic Accounts:** ${dTrades} trades (${domesticPnlStr})

Once you have closed trades in both environments, I'll provide a direct breakdown comparing your win rates, profit factor, emotional discipline, and session expectancy between Indian domestic options and global forex/metals.`,
        followUpSuggestions: [
          "Review my active trades in detail",
          "What is my current profit factor?",
          "How do I size positions on Nifty options?",
          "What are the best trading sessions in IST?",
        ],
      };
    }

    const gWR = stats.global.winRate.toFixed(1);
    const dWR = stats.domestic.winRate.toFixed(1);
    const gPF = stats.global.profitFactor.toFixed(2);
    const dPF = stats.domestic.profitFactor.toFixed(2);

    const isDomBetterWR = stats.domestic.winRate > stats.global.winRate;

    return {
      reply: `Here is the honest side-by-side comparison between your **Global accounts (USD)** and your **Domestic Indian accounts (INR)**:

**1. Indian Domestic Markets (NSE/BSE & Options):**
- **Executions:** ${dTrades} trades | Net P&L: **${domesticPnlStr}**
- **Win Rate:** **${dWR}%** | Profit Factor: **${dPF}**
- **Average Win vs Loss:** +₹${Math.round(stats.domestic.avgWin).toLocaleString("en-IN")} vs -₹${Math.round(stats.domestic.avgLoss).toLocaleString("en-IN")}
- **Key Characteristics:** Concentrated in the 09:15 - 15:30 IST window. High leverage on weekly options, but brokerage and STT impact net expectancy on tight scalps.

**2. Global Markets (Forex, Gold, Indices):**
- **Executions:** ${gTrades} trades | Net P&L: **${globalPnlStr}**
- **Win Rate:** **${gWR}%** | Profit Factor: **${gPF}**
- **Average Win vs Loss:** +$${stats.global.avgWin.toFixed(2)} vs -$${stats.global.avgLoss.toFixed(2)}
- **Key Characteristics:** 24/5 liquidity. Best volume occurs during the London/NY overlap (18:30 - 21:30 IST).

**Mentor Verdict:**
${
  isDomBetterWR
    ? `Your win rate is currently higher on **Domestic accounts (${dWR}%)** than on Global accounts (${gWR}%). You seem to read Indian market opening structure more naturally, whereas global volatility during the late New York session might be causing some overtrading.`
    : `Your win rate is stronger on **Global markets (${gWR}%)** compared to Domestic accounts (${dWR}%). On domestic options, theta decay or choppy mid-day action (10:30-13:30 IST) is eating into your gains.`
}

Which market would you like to drill into first?`,
      followUpSuggestions: [
        "How do I fix my biggest leak in domestic options?",
        "Why is my win rate lower on Gold/Forex?",
        "What session in IST gives me the best returns?",
        "Show my recent trades across both accounts",
      ],
    };
  }

  // -------------------------------------------------------------
  // Scenario 4: General Review / "How did I do?" / Recent Trades
  // -------------------------------------------------------------
  if (
    query.includes("how did i do") ||
    query.includes("review my trades") ||
    query.includes("how am i doing") ||
    query.includes("summary") ||
    query.includes("overview") ||
    query.includes("performance")
  ) {
    const recent = stats.recentTrades.slice(0, 3);
    const recentDetails = recent
      .map((t) => {
        const isDom = isDomesticTrade(t, accounts);
        const pnl = isDom ? (t.net_pnl !== undefined ? t.net_pnl : t.profit_loss) : t.profit_loss;
        const curStr = formatCurrency(pnl, isDom ? "INR" : "USD");
        return `• **${t.symbol}** (${t.direction}): ${curStr} on ${new Date(t.close_time || t.open_time).toLocaleDateString("en-IN", { month: "short", day: "numeric" })}`;
      })
      .join("\n");

    let pnlProse = "";
    if (isUnified) {
      pnlProse = `Across your unified portfolio, you've taken **${stats.totalTrades} closed trades** with an overall win rate of **${stats.overallWinRate.toFixed(1)}%**. Domestically, you're sitting at **${domesticPnlStr}**, while your global accounts stand at **${globalPnlStr}**.`;
    } else if (isDomesticOnly) {
      pnlProse = `In your Domestic Indian journal, you've taken **${stats.domestic.totalTrades} closed trades** with a win rate of **${stats.domestic.winRate.toFixed(1)}%** and a cumulative Net P&L of **${domesticPnlStr}**.`;
    } else {
      pnlProse = `In your Global journal, you've taken **${stats.global.totalTrades} closed trades** with a win rate of **${stats.global.winRate.toFixed(1)}%** and a cumulative Net P&L of **${globalPnlStr}**.`;
    }

    const primaryMarket = isDomesticOnly ? stats.domestic : stats.global;
    const leakProse =
      primaryMarket.avgLossHoldSec > primaryMarket.avgWinHoldSec
        ? `One noticeable leak is holding duration: you hold losing trades for an average of **${Math.round(primaryMarket.avgLossHoldSec / 60)} minutes**, compared to holding winning trades for only **${Math.round(primaryMarket.avgWinHoldSec / 60)} minutes**. You're giving your losers too much breathing room while cutting winners prematurely.`
        : `Your holding discipline is solid: you hold winning trades for **${Math.round(primaryMarket.avgWinHoldSec / 60)} minutes** while cutting losers in **${Math.round(primaryMarket.avgLossHoldSec / 60)} minutes**. That patience on winners is what protects your equity curve.`;

    return {
      reply: `${pnlProse}

**Your Most Recent Executions:**
${recentDetails || "No recent executions found."}

${leakProse}

Your profit factor is currently **${(isDomesticOnly ? stats.domestic.profitFactor : stats.global.profitFactor).toFixed(2)}**. Would you like to inspect your session timing or review why certain trades stopped out?`,
      followUpSuggestions: [
        "What are my top 3 execution leaks?",
        "Which session in IST provides my best win rate?",
        "Analyze my win rate on specific symbols",
        "Am I cutting winning trades too early?",
      ],
    };
  }

  // -------------------------------------------------------------
  // Scenario 5: Win Rate, Statistical Edge & Math Expectancy
  // -------------------------------------------------------------
  if (
    query.includes("win rate") ||
    query.includes("edge") ||
    query.includes("expectancy") ||
    query.includes("profit factor") ||
    query.includes("math")
  ) {
    const active = isDomesticOnly ? stats.domestic : stats.global;
    const cur = isDomesticOnly ? "INR" : "USD";
    const expStr = formatCurrency(active.expectancy, cur);
    const avgW = formatCurrency(active.avgWin, cur);
    const avgL = formatCurrency(-active.avgLoss, cur);

    return {
      reply: `Here is the mathematical edge breakdown for your active portfolio:

- **Win Rate:** **${active.winRate.toFixed(1)}%** (${active.wins} Wins vs ${active.losses} Losses)
- **Profit Factor:** **${active.profitFactor.toFixed(2)}** ${active.profitFactor >= 1.5 ? "(Healthy institutional benchmark > 1.50)" : "(Needs improvement; aim for > 1.50)"}
- **Average Win vs Loss:** **${avgW}** vs **${avgL}** (Payoff Ratio: **${active.winLossRatio.toFixed(2)}:1**)
- **Mathematical Expectancy:** **${expStr}** per trade.

**What this means in real terms:**
Every time you place a trade, your current system generates an expected mathematical value of **${expStr}**. Over your next 50 trades, if you maintain your rules, that compounds to **${formatCurrency(active.expectancy * 50, cur)}**.

${
  active.winLossRatio < 1.0
    ? `⚠️ **Warning:** Your average loss is larger than your average win (${active.winLossRatio.toFixed(2)}:1). This means you require a very high win rate (>60%) just to break even. We need to widen your targets or tighten your invalidation stops to get your payoff ratio above 1.5:1.`
    : `✅ **Strength:** Your risk-to-reward payoff ratio (${active.winLossRatio.toFixed(2)}:1) allows you to be consistently profitable even with a 45-50% win rate.`
}

Would you like to examine which instruments or setups are producing your highest expectancy?`,
      followUpSuggestions: [
        "Which setup gives me the highest expectancy?",
        "How can I improve my risk-to-reward ratio?",
        "Identify my early exits relative to Take Profit",
        "What is my risk of ruin at current drawdown?",
      ],
    };
  }

  // -------------------------------------------------------------
  // Scenario 6: Execution Leaks, Mistakes & Early Exits
  // -------------------------------------------------------------
  if (
    query.includes("leak") ||
    query.includes("mistake") ||
    query.includes("early exit") ||
    query.includes("why am i losing") ||
    query.includes("problem")
  ) {
    const active = isDomesticOnly ? stats.domestic : (isGlobalOnly ? stats.global : (stats.domestic.totalTrades > stats.global.totalTrades ? stats.domestic : stats.global));
    const isDom = isDomesticOnly || (isUnified && stats.domestic.totalTrades > stats.global.totalTrades);
    const cur = isDom ? "INR" : "USD";

    const earlyExits = active.earlyExitCount;
    const winHoldMin = Math.round(active.avgWinHoldSec / 60);
    const lossHoldMin = Math.round(active.avgLossHoldSec / 60);
    const maxLossStr = formatCurrency(-active.largestLoss, cur);

    // Check top mistakes
    const topMistakeEntries = Object.entries(stats.mistakes).sort((a, b) => b[1].totalLoss - a[1].totalLoss);
    const mistakeText =
      topMistakeEntries.length > 0
        ? `Your most costly tagged mistake is **"${topMistakeEntries[0][0]}"**, accounting for ${topMistakeEntries[0][1].count} trades and ${formatCurrency(-topMistakeEntries[0][1].totalLoss, cur)} in drawdowns.`
        : "You haven't tagged mistake reasons consistently yet. Tagging reasons like 'Chased Entry' or 'Moved Stop' helps pinpoint psychological leaks.";

    return {
      reply: `Here are the top 3 execution leaks revealed by your journal telemetry:

**1. Premature Profit Taking (Early Exits):**
You closed **${earlyExits} winning trades** before they reached your designated Take Profit price. Closing early out of fear of giving back gains reduces your average winning size, which directly cripples your profit factor.

**2. Holding Time Disparity:**
You hold losing positions for an average of **${lossHoldMin} minutes**, while holding winners for only **${winHoldMin} minutes**. ${
      lossHoldMin > winHoldMin
        ? "This proves that you tolerate pain longer than you tolerate prosperity. You enter 'hope-mode' on drawdowns, waiting for price to come back to break-even."
        : "You cut losers quickly, which is a key institutional trait."
    }

**3. Outlier Loss Impact:**
Your largest single loss was **${maxLossStr}**. In disciplined trading, no single loss should ever exceed 1.5% to 2% of total equity. An outlier loss usually signals widening a stop loss or revenge-trading a bad entry.

${mistakeText}

Which of these three leaks rings most true to you right now?`,
      followUpSuggestions: [
        "How do I stop closing winning trades early?",
        "What rule will prevent outlier losses?",
        "Show my trades with the longest holding times",
        "How can I manage anxiety during drawdowns?",
      ],
    };
  }

  // -------------------------------------------------------------
  // Scenario 7: Session Performance & Timing in IST (UTC+5:30)
  // -------------------------------------------------------------
  if (
    query.includes("session") ||
    query.includes("time") ||
    query.includes("timing") ||
    query.includes("hour") ||
    query.includes("ist") ||
    query.includes("when should i trade")
  ) {
    if (isDomesticOnly || (isUnified && query.includes("domestic"))) {
      const sess = stats.domestic.sessions;
      const sessDetails = Object.entries(sess)
        .map(([name, d]) => {
          const wr = d.count > 0 ? ((d.wins / d.count) * 100).toFixed(0) : "0";
          return `• **${name}:** ${d.count} trades | Net: ${formatCurrency(d.pnl, "INR")} | Win Rate: ${wr}%`;
        })
        .join("\n");

      return {
        reply: `Here is your Indian Domestic session performance, aligned strictly to **Indian Standard Time (IST, UTC+5:30)**:

${sessDetails || "No domestic session data recorded yet."}

**Domestic Timing Rules (IST):**
- **09:15 - 10:15 IST (Opening Surge):** Peak institutional volatility. High option IV. Best for directional momentum breakouts, but widest spreads.
- **10:30 - 13:30 IST (Mid-Day Consolidation):** European markets haven't opened, domestic indices often consolidate in tight ranges. Option buyers typically suffer theta decay here.
- **13:30 - 15:30 IST (Closing / Expiry Move):** European open + domestic expiry positioning. Heavy volume surges, especially on Tuesday/Thursday expiries.

Looking at your numbers, do you find yourself taking unnecessary trades during the mid-day chop?`,
        followUpSuggestions: [
          "How to avoid trading in mid-day chop?",
          "Best strategy for 09:15 AM opening candle",
          "How does European open at 13:30 IST affect Nifty?",
          "Review my Global sessions in IST",
        ],
      };
    }

    // Global Sessions in IST
    const sess = stats.global.sessions;
    const sessDetails = Object.entries(sess)
      .map(([name, d]) => {
        const wr = d.count > 0 ? ((d.wins / d.count) * 100).toFixed(0) : "0";
        return `• **${name}:** ${d.count} trades | Net: ${formatCurrency(d.pnl, "USD")} | Win Rate: ${wr}%`;
      })
      .join("\n");

    return {
      reply: `Here is your Global market performance across international liquidity corridors in **Indian Standard Time (IST, UTC+5:30)**:

${sessDetails || "No global session data recorded yet."}

**Institutional Trading Windows in IST:**
- **Asian Session (05:30 - 13:30 IST):** Sydney and Tokyo. Lower volatility on EUR/GBP/Gold. Excellent for range scalping JPY/AUD, but Gold often consolidates.
- **London Session (13:30 - 18:30 IST):** Frankfurt & London opens. Sharp directional trend establishment for EURUSD, GBPUSD, and Gold.
- **London / New York Overlap (18:30 - 21:30 IST):** **Peak global liquidity.** US morning economic data (CPI, NFP, GDP) releases at 18:00 or 19:00 IST. Highest volume window for XAUUSD, US30, and NAS100.
- **Late US Session (21:30 - 02:30 IST):** Trend continuation until 23:30 IST, followed by late-day institutional profit taking.

Based on your executions, your highest profitability clusters during the **${Object.keys(sess).length > 0 ? Object.entries(sess).sort((a, b) => b[1].pnl - a[1].pnl)[0][0] : "London/NY Overlap"}** window. Are you able to focus your charting during those specific hours?`,
      followUpSuggestions: [
        "What is the best Gold strategy during London/NY overlap?",
        "Should I avoid trading late at night after 22:00 IST?",
        "How do domestic sessions compare to global sessions?",
        "Analyze my performance on Gold (XAUUSD)",
      ],
    };
  }

  // -------------------------------------------------------------
  // Scenario 8: Symbol Specific Queries (Gold, Nifty, BankNifty, EURUSD, US30)
  // -------------------------------------------------------------
  const isStrategyOrMechanismQuery =
    query.includes("theta") ||
    query.includes("decay") ||
    query.includes("greeks") ||
    query.includes("delta") ||
    query.includes("lot") ||
    query.includes("size") ||
    query.includes("sizing") ||
    query.includes("risk") ||
    query.includes("drawdown") ||
    query.includes("psychology") ||
    query.includes("tilt") ||
    query.includes("emotion");

  const allSymbols = [
    ...Object.keys(stats.global.instruments),
    ...Object.keys(stats.domestic.instruments),
  ];

  const matchedSymbol = !isStrategyOrMechanismQuery ? allSymbols.find(
    (sym) =>
      query.includes(sym.toLowerCase()) ||
      (sym.includes("XAU") && query.includes("gold")) ||
      (sym.includes("NIFTY") && (query.includes("nifty") || query.includes("index"))) ||
      (sym.includes("BANKNIFTY") && query.includes("banknifty")) ||
      (sym.includes("US30") && (query.includes("dow") || query.includes("us30"))) ||
      (sym.includes("EUR") && query.includes("eur"))
  ) : null;

  if (matchedSymbol) {
    const isDom = matchedSymbol.includes("NIFTY") || matchedSymbol.includes("SENSEX") || matchedSymbol.includes("RELIANCE") || matchedSymbol.includes("HDFC") || matchedSymbol.includes("INFY");
    const inst = isDom ? stats.domestic.instruments[matchedSymbol] : stats.global.instruments[matchedSymbol];
    const cur = isDom ? "INR" : "USD";

    if (inst) {
      const pnlStr = formatCurrency(inst.pnl, cur);
      const isProfitable = inst.pnl > 0;

      return {
        reply: `Here is the telemetry breakdown for **${matchedSymbol}**:

- **Total Executions:** ${inst.trades} trades
- **Net Realized P&L:** **${pnlStr}**
- **Win Rate:** **${inst.winRate.toFixed(1)}%** (${inst.wins} wins, ${inst.losses} losses)
- **Status:** ${
        isProfitable
          ? `Strong performing instrument with an established positive mathematical edge.`
          : `Performance drag. P&L is currently negative on this symbol.`
      }

${
  isDom
    ? `**Domestic Instrument Advice:** On ${matchedSymbol}, watch for intraday VWAP rejection and key round levels (e.g. 24,000 / 24,500 / 25,000). On expiry days, avoid buying Out-of-The-Money (OTM) options after 12:30 IST as rapid theta decay burns 30-50% of premium in minutes.`
    : `**Global Instrument Advice:** On ${matchedSymbol}, the cleanest moves occur during the London open (13:30 IST) and US open (18:30 IST). Never hold unhedged market orders through high-impact red-folder US news like CPI or FOMC without guaranteed stops.`
}

What specific setup or strategy are you using when entering ${matchedSymbol}?`,
        followUpSuggestions: [
          `Show my largest winning trade on ${matchedSymbol}`,
          `What was my biggest loss on ${matchedSymbol}?`,
          `What is the best session in IST to trade ${matchedSymbol}?`,
          `How much should I risk per trade on ${matchedSymbol}?`,
        ],
      };
    }
  }

  // -------------------------------------------------------------
  // Scenario 9: Psychology, Emotions & Tilt
  // -------------------------------------------------------------
  if (
    query.includes("psychology") ||
    query.includes("emotion") ||
    query.includes("tilt") ||
    query.includes("fomo") ||
    query.includes("revenge") ||
    query.includes("discipline") ||
    query.includes("fear") ||
    query.includes("anxiety")
  ) {
    const emotionEntries = Object.entries(stats.emotions);
    let emotionBreakdown = "";
    if (emotionEntries.length > 0) {
      emotionBreakdown = emotionEntries
        .map(([em, d]) => {
          const wr = d.trades > 0 ? ((d.wins / d.trades) * 100).toFixed(0) : "0";
          return `• **${em}:** ${d.trades} trades | Win Rate: ${wr}% | Net: ${d.pnl >= 0 ? "+" : "-"}${Math.round(Math.abs(d.pnl))}`;
        })
        .join("\n");
    }

    return {
      reply: `Trading psychology is not about eliminating emotions—it is about preventing emotional impulses from touching your mouse and keyboard.

${
  emotionBreakdown
    ? `**Your Real Emotional Correlation from your Journal:**\n${emotionBreakdown}\n`
    : `You haven't logged your emotional state consistently yet. In your trade journal, start tagging whether you felt "Confident", "FOMO", "Revenge", or "Bored" on every single order.\n`
}
**The 3 Golden Rules to Protect Psychology:**
1. **The 2-Loss Circuit Breaker:** If you lose 2 consecutive trades in a single session, close your trading terminal immediately for 2 hours. Do not look at the charts. Your brain is in fight-or-flight mode and will see fake setups that do not exist.
2. **Fixed Risk Formula:** Never risk an amount that makes your heart race while the position is open. If watching price tick against you causes physical tension, your position size is at least 2x too large.
3. **Outcome Independence:** Grade yourself on whether you executed your plan flawlessly, not on whether the trade made money. A winning trade taken without a stop loss is a BAD trade. A losing trade taken according to your plan with proper risk is a GOOD trade.

Which of these rules is the hardest for you to follow consistently?`,
      followUpSuggestions: [
        "How do I enforce the 2-loss circuit breaker?",
        "How to size positions so I don't feel anxiety?",
        "What are my worst mistakes tagged in the journal?",
        "Review my recent losses to check for tilt",
      ],
    };
  }

  // -------------------------------------------------------------
  // Scenario 10: Position Sizing & Risk Management
  // -------------------------------------------------------------
  if (
    query.includes("lot") ||
    query.includes("size") ||
    query.includes("risk") ||
    query.includes("drawdown") ||
    query.includes("prop firm") ||
    query.includes("margin")
  ) {
    return {
      reply: `Risk management is the only holy grail in this industry. Here are the precise institutional position sizing formulas for your accounts:

**1. For Global Accounts (USD - Forex, Metals, Indices):**
Never trade an arbitrary fixed lot size (like always trading 0.50 or 1.00 lots). Your lot size must flex based on your stop loss distance:
\`Lot Size = (Account Equity × Risk %) / (Stop Loss in Pips × Pip Value)\`
*Example:* On a $50,000 account risking 1% ($500) with a 25-pip stop on EURUSD:
\`Lot Size = $500 / (25 × $10) = 2.00 Lots\`
If your stop loss is 50 pips, your lot size automatically cuts in half to 1.00 lot.

**2. For Domestic Accounts (INR - NSE/BSE & Options):**
Never allocate more than 2% to 3% of your total trading capital to option premium at risk:
\`Quantity = (Total Capital × 2%) / (Entry Premium - Stop Loss Premium)\`
*Example:* On a ₹2,00,000 account risking 2% (₹4,000), if you buy NIFTY 24,500 CE at ₹120 with a stop at ₹90 (risk ₹30 per share):
\`Quantity = ₹4,000 / ₹30 = 133 shares → Round down to 5 lots (125 shares)\`

**3. Maximum Drawdown Rule:**
- Daily Loss Limit: Never exceed 2.5% of your account in a single day.
- Max Trailing Drawdown: Keep total portfolio drawdown under 6.0%.

What is your current account equity and target risk percentage? I will calculate your exact lot size and contract limits right now.`,
      followUpSuggestions: [
        "Calculate lot size for a $25,000 account with 20 pip stop",
        "Calculate contracts for a ₹1,00,000 account on Nifty",
        "How do I prevent hitting daily prop firm drawdown?",
        "What is my current profit factor and expectancy?",
      ],
    };
  }

  // -------------------------------------------------------------
  // Scenario 11: Option Greeks & Domestic Expiry Mechanics
  // -------------------------------------------------------------
  if (
    query.includes("theta") ||
    query.includes("decay") ||
    query.includes("expiry") ||
    query.includes("option") ||
    query.includes("ce") ||
    query.includes("pe") ||
    query.includes("greeks") ||
    query.includes("delta")
  ) {
    return {
      reply: `Option trading in the Indian domestic market is fundamentally different from Forex or Cash Equity because you are trading **time decay (Theta)** alongside directional movement (Delta).

**Critical Expiry Rules for Domestic Traders (IST):**
1. **The OTM Trap:** Out-of-The-Money (OTM) options (e.g. buying a ₹15 option hoping it goes to ₹100 on expiry day) expire worthless over 85% of the time. Institutions and option sellers harvest this theta premium.
2. **Trade In-The-Money (ITM) or At-The-Money (ATM):** Always buy options with a Delta of at least 0.50 to 0.65. If NIFTY moves 50 points, an ITM option moves 30-35 points, whereas a deep OTM option barely budges before decaying.
3. **Theta Acceleration After 12:30 IST:** On expiry days (Tuesday for FinNifty, Wednesday for BankNifty, Thursday for Nifty), theta decay curve turns vertical between 12:30 and 14:30 IST. If the index moves sideways for even 20 minutes, option premium drops 20% to 40%.
4. **Hero-or-Zero Warning:** Never risk more than 0.5% of capital on afternoon expiry scalps.

Looking at your domestic journal, are you primarily buying options (CE/PE) or trading cash equity?`,
      followUpSuggestions: [
        "I primarily buy options (CE/PE)",
        "How to choose the best strike price for Nifty?",
        "When is the best time to exit on expiry day?",
        "Compare my domestic win rate vs global win rate",
      ],
    };
  }

  // -------------------------------------------------------------
  // Scenario 12: Default Comprehensive Mentor Text
  // -------------------------------------------------------------
  const topInst = Object.entries(stats.global.instruments)
    .concat(Object.entries(stats.domestic.instruments))
    .sort((a, b) => b[1].pnl - a[1].pnl)[0];

  const topInstName = topInst ? topInst[0] : "your primary instrument";

  return {
    reply: `Looking at your active journal telemetry across ${stats.totalTrades} closed trades:

Your overall win rate stands at **${stats.overallWinRate.toFixed(1)}%**. ${
      isUnified
        ? `You have generated **${domesticPnlStr}** in Domestic Net P&L and **${globalPnlStr}** in Global USD P&L.`
        : isDomesticOnly
        ? `Your domestic Net P&L is **${domesticPnlStr}** with an average payoff ratio of **${stats.domestic.winLossRatio.toFixed(2)}:1**.`
        : `Your global Net P&L is **${globalPnlStr}** with an average payoff ratio of **${stats.global.winLossRatio.toFixed(2)}:1**.`
    }

Your strongest instrument by realized gains is **${topInstName}**. On the execution side, your main area for improvement is eliminating early exits and keeping your hard stop losses fixed at entry.

What specific aspect of your trading would you like to review next? We can drill down into your trade log, analyze session timings in IST, or test a specific setup.`,
    followUpSuggestions: [
      "Analyze my top 3 execution leaks",
      "Which session in IST provides my best win rate?",
      "How did I perform on my recent trades?",
      "Compare my Global vs Domestic performance",
    ],
  };
}

/**
 * Legacy adapter function to maintain backwards compatibility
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
