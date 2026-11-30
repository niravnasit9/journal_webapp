"use client";

import React, { useEffect, useRef, memo } from "react";
import { useTheme } from "@/components/ThemeProvider";
import { resolveGlobalTradingViewSymbol } from "@/lib/tradingViewUtils";

export interface TradingViewWidgetProps {
  symbol?: string;
  theme?: "dark" | "light";
  interval?: "1" | "3" | "5" | "15" | "30" | "60" | "120" | "240" | "D" | "W" | string;
  autosize?: boolean;
  timezone?: string;
  height?: string | number;
  width?: string | number;
  allowSymbolChange?: boolean;
  hideSideToolbar?: boolean;
  hideTopToolbar?: boolean;
  details?: boolean;
  calendar?: boolean;
  showVolume?: boolean;
  className?: string;
}

function TradingViewWidgetComponent({
  symbol = "OANDA:XAUUSD",
  theme: propTheme,
  interval = "D",
  autosize = true,
  timezone = "Europe/Athens", // Default to Broker Server Time (UTC+2 / EET, Exness, Elefin, MT5)
  allowSymbolChange = true,
  hideSideToolbar = false,
  hideTopToolbar = false,
  details = true,
  calendar = false,
  className = "",
}: TradingViewWidgetProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const { theme: appTheme } = useTheme();

  // Use prop theme if explicitly provided, else use the app's current theme
  const activeTheme = propTheme || (appTheme === "dark" ? "dark" : "light");
  const formattedSymbol = resolveGlobalTradingViewSymbol(symbol);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // Reset container contents
    container.innerHTML = "";

    // Create wrapper div required by TradingView
    const widgetContainer = document.createElement("div");
    widgetContainer.className = "tradingview-widget-container__widget";
    widgetContainer.style.height = autosize ? "100%" : "600px";
    widgetContainer.style.width = "100%";
    container.appendChild(widgetContainer);

    // Create embed script
    const script = document.createElement("script");
    script.src = "https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js";
    script.type = "text/javascript";
    script.async = true;
    script.innerHTML = JSON.stringify({
      autosize: autosize,
      symbol: formattedSymbol,
      interval: interval,
      timezone: timezone,
      theme: activeTheme,
      style: "1",
      locale: "en",
      enable_publishing: false,
      allow_symbol_change: allowSymbolChange,
      hide_side_toolbar: hideSideToolbar,
      hide_top_toolbar: hideTopToolbar,
      withdateranges: true,
      save_image: true,
      calendar: calendar,
      details: details,
      studies: [
        "STD;EMA"
      ],
      support_host: "https://www.tradingview.com"
    });

    container.appendChild(script);

    return () => {
      if (container) {
        container.innerHTML = "";
      }
    };
  }, [
    formattedSymbol,
    activeTheme,
    interval,
    timezone,
    autosize,
    allowSymbolChange,
    hideSideToolbar,
    hideTopToolbar,
    details,
    calendar,
  ]);

  return (
    <div 
      className={`tradingview-widget-container w-full h-full relative overflow-hidden rounded-xl border border-default bg-surface ${className}`}
      ref={containerRef}
      style={{ minHeight: "520px", height: "100%" }}
    >
      <div className="absolute inset-0 flex items-center justify-center text-muted text-xs pointer-events-none">
        Loading TradingView Chart...
      </div>
    </div>
  );
}

export const TradingViewWidget = memo(TradingViewWidgetComponent);
export default TradingViewWidget;
