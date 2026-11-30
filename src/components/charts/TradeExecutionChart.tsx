"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import { 
  createChart, 
  ColorType, 
  LineStyle, 
  CandlestickSeries, 
  createSeriesMarkers,
  UTCTimestamp,
  IChartApi,
  ISeriesApi,
  SeriesMarker
} from "lightweight-charts";
import { TradeDoc } from "@/lib/firebase/schema";
import { getTradeCandles, CandleBar } from "@/lib/tradeCandleService";
import { getTradeTimeInSeconds } from "@/lib/brokerTimeUtils";

interface TradeExecutionChartProps {
  trade: TradeDoc;
  currency?: "USD" | "INR";
  height?: number;
  className?: string;
}

const TIMEFRAMES = [
  { label: "1m", value: 1 },
  { label: "5m", value: 5 },
  { label: "15m", value: 15 },
  { label: "1h", value: 60 },
];

export function TradeExecutionChart({
  trade,
  currency = "USD",
  height = 420,
  className = "",
}: TradeExecutionChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartInstanceRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);

  const [intervalMinutes, setIntervalMinutes] = useState<number>(5);
  const [loading, setLoading] = useState<boolean>(true);

  const isBuy = trade.direction === "BUY";
  const netPnL = (trade.profit_loss || 0) - (trade.commission || 0);
  const isWin = netPnL >= 0;

  const { formattedBrokerTime: openTimeStr } = getTradeTimeInSeconds(trade.open_time);
  const { formattedBrokerTime: closeTimeStr } = getTradeTimeInSeconds(trade.close_time);

  const formatMoney = (val: number) => {
    return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
      style: "currency",
      currency: currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(val);
  };

  const handleFitTrade = useCallback(() => {
    if (!chartInstanceRef.current) return;
    chartInstanceRef.current.timeScale().fitContent();
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let isSubscribed = true;
    setLoading(true);

    // Clean up any existing chart instance
    if (chartInstanceRef.current) {
      chartInstanceRef.current.remove();
      chartInstanceRef.current = null;
      seriesRef.current = null;
    }

    // Initialize chart with clean institutional dark theme
    const chart = createChart(container, {
      layout: {
        background: { type: ColorType.Solid, color: "#090d16" },
        textColor: "#94a3b8",
        fontSize: 11,
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
      },
      grid: {
        vertLines: { color: "#161f30" },
        horzLines: { color: "#161f30" },
      },
      crosshair: {
        vertLine: { color: "#334155", width: 1, style: LineStyle.Dashed },
        horzLine: { color: "#334155", width: 1, style: LineStyle.Dashed },
      },
      timeScale: {
        borderColor: "#1e293b",
        timeVisible: true,
        secondsVisible: false,
      },
      rightPriceScale: {
        borderColor: "#1e293b",
        scaleMargins: {
          top: 0.15,
          bottom: 0.15,
        },
      },
      width: container.clientWidth || 600,
      height: height,
    });

    chartInstanceRef.current = chart;

    // Create Candlestick Series
    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: "#10b981",
      downColor: "#ef4444",
      borderUpColor: "#10b981",
      borderDownColor: "#ef4444",
      wickUpColor: "#10b981",
      wickDownColor: "#ef4444",
    });
    seriesRef.current = candleSeries;

    // Fetch and apply candle data
    getTradeCandles(trade, intervalMinutes).then((candles: CandleBar[]) => {
      if (!isSubscribed || !candleSeries || !chartInstanceRef.current) return;

      candleSeries.setData(candles);

      const { brokerSec: openSec } = getTradeTimeInSeconds(trade.open_time);
      const { brokerSec: closeSec } = getTradeTimeInSeconds(trade.close_time);

      // Align marker timestamps to closest candle bars
      const findClosestTime = (targetSec: number): UTCTimestamp => {
        if (!candles.length) return targetSec as UTCTimestamp;
        let closest = candles[0].time;
        let minDiff = Math.abs((candles[0].time as number) - targetSec);

        for (const bar of candles) {
          const diff = Math.abs((bar.time as number) - targetSec);
          if (diff < minDiff) {
            minDiff = diff;
            closest = bar.time;
          }
        }
        return closest;
      };

      const entryBarTime = findClosestTime(openSec);
      const exitBarTime = findClosestTime(closeSec);

      // Create execution markers
      const markers: SeriesMarker<UTCTimestamp>[] = [
        {
          time: entryBarTime,
          position: isBuy ? "belowBar" : "aboveBar",
          color: isBuy ? "#10b981" : "#ef4444",
          shape: isBuy ? "arrowUp" : "arrowDown",
          text: `${trade.direction} @ ${trade.open_price}`,
        },
        {
          time: exitBarTime,
          position: isBuy ? "aboveBar" : "belowBar",
          color: isWin ? "#10b981" : "#ef4444",
          shape: isBuy ? "arrowDown" : "arrowUp",
          text: `Exit @ ${trade.close_price} (${isWin ? "+" : ""}${trade.profit_loss})`,
        },
      ];

      createSeriesMarkers(candleSeries, markers);

      // Add Stop Loss line if present
      if (trade.stop_loss_price && Number(trade.stop_loss_price) > 0) {
        candleSeries.createPriceLine({
          price: Number(trade.stop_loss_price),
          color: "#ef4444",
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: "SL",
        });
      }

      // Add Take Profit line if present
      if (trade.take_profit_price && Number(trade.take_profit_price) > 0) {
        candleSeries.createPriceLine({
          price: Number(trade.take_profit_price),
          color: "#10b981",
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: "TP",
        });
      }

      // Fit chart display
      chart.timeScale().fitContent();
      setLoading(false);
    });

    // Resize Observer for clean responsive container
    const resizeObserver = new ResizeObserver((entries) => {
      if (!entries || !entries[0] || !chartInstanceRef.current) return;
      const { width } = entries[0].contentRect;
      if (width > 0) {
        chartInstanceRef.current.applyOptions({ width });
      }
    });

    resizeObserver.observe(container);

    return () => {
      isSubscribed = false;
      resizeObserver.disconnect();
      if (chartInstanceRef.current) {
        chartInstanceRef.current.remove();
        chartInstanceRef.current = null;
        seriesRef.current = null;
      }
    };
  }, [trade, intervalMinutes, height, isBuy, isWin]);

  return (
    <div className={`bg-[#090d16] border border-slate-800 rounded-lg overflow-hidden flex flex-col ${className}`}>
      
      {/* Subdued Institutional Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-slate-800 bg-[#0c121e]">
        {/* Left: Trade Identification */}
        <div className="flex items-center gap-2">
          <span className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold ${
            isBuy 
              ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20" 
              : "bg-rose-500/10 text-rose-400 border border-rose-500/20"
          }`}>
            {trade.direction}
          </span>
          <span className="text-xs font-semibold text-slate-200 font-mono">
            {trade.symbol}
          </span>
          <span className="text-xs text-slate-500 font-mono">
            {trade.lot_size ? `${trade.lot_size} Lots` : trade.quantity ? `${trade.quantity} Units` : ""}
          </span>
        </div>

        {/* Middle: Entry & Exit Data */}
        <div className="hidden sm:flex items-center gap-4 text-xs font-mono">
          <div className="text-slate-400">
            <span className="text-slate-500 mr-1">Entry:</span>
            <span className="text-slate-200">{trade.open_price}</span>
          </div>
          <div className="text-slate-400">
            <span className="text-slate-500 mr-1">Exit:</span>
            <span className="text-slate-200">{trade.close_price}</span>
          </div>
          <div className="text-slate-400">
            <span className="text-slate-500 mr-1">Net:</span>
            <span className={isWin ? "text-emerald-400 font-semibold" : "text-rose-400 font-semibold"}>
              {isWin ? "+" : ""}{formatMoney(netPnL)}
            </span>
          </div>
        </div>

        {/* Right: Controls & Timeframe */}
        <div className="flex items-center gap-2">
          <div className="flex items-center border border-slate-800 rounded bg-[#090d16] p-0.5">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf.value}
                type="button"
                onClick={() => setIntervalMinutes(tf.value)}
                className={`px-2 py-0.5 text-[10px] font-mono font-medium rounded transition-colors ${
                  intervalMinutes === tf.value
                    ? "bg-slate-700 text-slate-100"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {tf.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleFitTrade}
            title="Fit Trade Window"
            className="px-2 py-1 text-[11px] font-mono border border-slate-800 hover:border-slate-700 rounded text-slate-300 hover:text-white bg-[#090d16] transition-colors"
          >
            Fit
          </button>
        </div>
      </div>

      {/* Chart Canvas Area */}
      <div className="relative w-full" style={{ height }}>
        {loading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#090d16]/80 text-xs font-mono text-slate-400">
            Loading execution data...
          </div>
        )}
        <div ref={containerRef} className="w-full h-full" />
      </div>

      {/* Clean Bottom Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-t border-slate-800 text-[11px] font-mono text-slate-400 bg-[#0c121e]">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
            <span>Entry {openTimeStr} (Broker UTC+2)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-slate-400"></span>
            <span>Exit {closeTimeStr} (Broker UTC+2)</span>
          </div>
          {trade.stop_loss_price && (
            <div className="flex items-center gap-1.5 text-rose-400">
              <span className="w-3 border-b border-dashed border-rose-500"></span>
              <span>SL {trade.stop_loss_price}</span>
            </div>
          )}
          {trade.take_profit_price && (
            <div className="flex items-center gap-1.5 text-emerald-400">
              <span className="w-3 border-b border-dashed border-emerald-500"></span>
              <span>TP {trade.take_profit_price}</span>
            </div>
          )}
        </div>
        <div className="flex items-center gap-3">
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">Broker Time (UTC+2)</span>
          {trade.risk_reward_ratio ? (
            <span>R:R 1:{trade.risk_reward_ratio}</span>
          ) : null}
        </div>
      </div>

    </div>
  );
}

export default TradeExecutionChart;
