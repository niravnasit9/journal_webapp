import { collection, doc, getDocs, limit, query, setDoc, where } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import { AccountDoc, StrategyDoc, TradeDoc } from "@/lib/firebase/schema";

export interface ScopeStats {
  total_trades: number;
  wins: number;
  losses: number;
  win_rate: number;
  profit_factor: number;
  return_pct: number;
  max_drawdown_pct: number;
  equity_curve_pct: number[];
  top_strategy?: { name: string; win_rate: number; trades: number } | null;
  top_symbols?: string[];
}

export interface AccountScopeStats extends ScopeStats {
  id: string;
  label: string;
  market_type: "GLOBAL" | "DOMESTIC";
}

export function slugifyUsername(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
}

export interface PublicProfilePayload extends ScopeStats {
  uid: string;
  username: string;
  display_name: string;
  photo_url?: string;
  bio?: string;
  is_public: boolean;
  default_scope: "GLOBAL" | "DOMESTIC";
  global_stats: ScopeStats;
  domestic_stats: ScopeStats;
  account_stats: AccountScopeStats[];
  updated_at: string;
}

export async function publishPublicProfileStats(params: {
  uid: string;
  username?: string;
  displayName: string;
  photoUrl?: string;
  bio?: string;
  isPublic: boolean;
  showTopStrategy: boolean;
  showSymbols: boolean;
  defaultScope?: "GLOBAL" | "DOMESTIC";
}): Promise<PublicProfilePayload> {
  const {
    uid,
    username,
    displayName,
    photoUrl = "",
    bio = "",
    isPublic,
    showTopStrategy,
    showSymbols,
    defaultScope = "GLOBAL",
  } = params;

  let resolvedUsername = slugifyUsername(username || displayName || "");
  if (!resolvedUsername || resolvedUsername.length < 3) {
    resolvedUsername = `trader-${uid.slice(0, 6).toLowerCase()}`;
  }

  // Ensure uniqueness among public profiles
  try {
    const existingSnap = await getDocs(
      query(
        collection(db, "public_profiles"),
        where("username", "==", resolvedUsername),
        where("is_public", "==", true),
        limit(2)
      )
    );
    const takenByOther = existingSnap.docs.some((d) => d.id !== uid);
    if (takenByOther) {
      resolvedUsername = `${resolvedUsername}-${uid.slice(0, 4).toLowerCase()}`;
    }
  } catch {
    // ignore if index/rules check fails
  }

  const [accSnap, stratSnap] = await Promise.all([
    getDocs(query(collection(db, "accounts"), where("owner_uid", "==", uid))),
    getDocs(query(collection(db, "strategies"), where("owner_uid", "==", uid))),
  ]);

  const accounts = accSnap.docs.map((d) => ({ id: d.id, ...d.data() } as AccountDoc));
  const strategies = stratSnap.docs.map((d) => ({ id: d.id, ...d.data() } as StrategyDoc));
  const stratMap = new Map<string, string>();
  strategies.forEach((s) => stratMap.set(s.id, s.name));

  const allTrades: TradeDoc[] = [];
  for (const acc of accounts) {
    const tSnap = await getDocs(
      query(collection(db, "trades"), where("account_id", "==", acc.id))
    );
    allTrades.push(...tSnap.docs.map((d) => ({ id: d.id, ...d.data() } as TradeDoc)));
  }

  const closedTrades = allTrades
    .filter((t) => (t as any).domestic_segment !== "IPO")
    .sort((a, b) => {
      const tA = new Date(a.close_time || (a as any).trade_date || 0).getTime() || 0;
      const tB = new Date(b.close_time || (b as any).trade_date || 0).getTime() || 0;
      return tA - tB;
    });

  const accInitMap = new Map<string, number>();
  const accDomesticMap = new Map<string, boolean>();
  accounts.forEach((a) => {
    accInitMap.set(a.id, Number(a.initial_balance || 0));
    accDomesticMap.set(a.id, a.market_type === "DOMESTIC");
  });

  const buildScopeStats = (scopeTrades: TradeDoc[], scopeAccounts: AccountDoc[]): ScopeStats => {
    let scopeInitial = 0;
    scopeAccounts.forEach((a) => {
      scopeInitial += Number(a.initial_balance || 0);
    });
    const baseline = scopeInitial > 0 ? scopeInitial : 10000;

    let wins = 0;
    let losses = 0;
    let grossWin = 0;
    let grossLoss = 0;
    let runningPct = 0;
    let peakPct = 0;
    let maxDrawdownPct = 0;
    const equityCurvePct: number[] = [0];
    const symCounts = new Map<string, number>();
    const stratStats = new Map<string, { name: string; trades: number; wins: number; pnl: number }>();

    scopeTrades.forEach((t) => {
      const isDom = accDomesticMap.get(t.account_id) || Boolean((t as any).domestic_segment);
      const pnl = isDom
        ? (t as any).net_pnl ?? t.profit_loss ?? 0
        : (t.profit_loss || 0) - (t.commission || 0);

      if (pnl > 0) {
        wins++;
        grossWin += pnl;
      } else if (pnl < 0) {
        losses++;
        grossLoss += Math.abs(pnl);
      }

      runningPct += (pnl / baseline) * 100;
      equityCurvePct.push(Number(runningPct.toFixed(2)));
      if (runningPct > peakPct) peakPct = runningPct;
      const dd = peakPct - runningPct;
      if (dd > maxDrawdownPct) maxDrawdownPct = dd;

      if (t.symbol) {
        symCounts.set(t.symbol, (symCounts.get(t.symbol) || 0) + 1);
      }
      if (t.strategy_id && stratMap.has(t.strategy_id)) {
        const sName = stratMap.get(t.strategy_id)!;
        const prev = stratStats.get(t.strategy_id) || { name: sName, trades: 0, wins: 0, pnl: 0 };
        prev.trades++;
        if (pnl > 0) prev.wins++;
        prev.pnl += pnl;
        stratStats.set(t.strategy_id, prev);
      }
    });

    const totalTrades = scopeTrades.length;
    const winRate = totalTrades > 0 ? (wins / totalTrades) * 100 : 0;
    const profitFactor = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? 99 : 0;

    const sampledCurve =
      equityCurvePct.length > 60
        ? equityCurvePct.filter(
            (_, i) =>
              i === 0 ||
              i === equityCurvePct.length - 1 ||
              i % Math.ceil(equityCurvePct.length / 60) === 0
          )
        : equityCurvePct;

    let topStrategy: { name: string; win_rate: number; trades: number } | null = null;
    for (const st of Array.from(stratStats.values())) {
      if (!topStrategy || st.pnl > 0) {
        const wr = st.trades > 0 ? (st.wins / st.trades) * 100 : 0;
        if (!topStrategy || st.trades >= topStrategy.trades) {
          topStrategy = {
            name: st.name,
            win_rate: Number(wr.toFixed(1)),
            trades: st.trades,
          };
        }
      }
    }

    const topSymbols = Array.from(symCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([sym]) => sym);

    return {
      total_trades: totalTrades,
      wins,
      losses,
      win_rate: Number(winRate.toFixed(1)),
      profit_factor: Number(profitFactor.toFixed(2)),
      return_pct: Number(runningPct.toFixed(2)),
      max_drawdown_pct: Number(maxDrawdownPct.toFixed(2)),
      equity_curve_pct: sampledCurve,
      top_strategy: showTopStrategy ? topStrategy : null,
      top_symbols: showSymbols ? topSymbols : [],
    };
  };

  const globalAccounts = accounts.filter((a) => a.market_type !== "DOMESTIC");
  const domesticAccounts = accounts.filter((a) => a.market_type === "DOMESTIC");
  const globalTrades = closedTrades.filter(
    (t) => !(accDomesticMap.get(t.account_id) || Boolean((t as any).domestic_segment))
  );
  const domesticTrades = closedTrades.filter(
    (t) => accDomesticMap.get(t.account_id) || Boolean((t as any).domestic_segment)
  );

  const allStats = buildScopeStats(closedTrades, accounts);
  const globalStats = buildScopeStats(globalTrades, globalAccounts);
  const domesticStats = buildScopeStats(domesticTrades, domesticAccounts);
  const accountStats: AccountScopeStats[] = accounts
    .map((acc) => {
      const accTrades = closedTrades.filter((t) => t.account_id === acc.id);
      return {
        id: acc.id,
        label: acc.label,
        market_type: acc.market_type === "DOMESTIC" ? ("DOMESTIC" as const) : ("GLOBAL" as const),
        ...buildScopeStats(accTrades, [acc]),
      };
    })
    .filter((a) => a.total_trades > 0);

  const now = new Date().toISOString();
  const payload: PublicProfilePayload = {
    uid,
    username: resolvedUsername,
    display_name: displayName || "Verified Trader",
    photo_url: photoUrl || "",
    bio: bio.trim(),
    is_public: isPublic,
    default_scope: defaultScope,
    ...allStats,
    global_stats: globalStats,
    domestic_stats: domesticStats,
    account_stats: accountStats,
    updated_at: now,
  };

  await setDoc(doc(db, "public_profiles", uid), payload, { merge: true });
  return payload;
}
