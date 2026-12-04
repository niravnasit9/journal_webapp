"use client";

import React, { useEffect, useRef, memo } from "react";
import { useTheme } from "@/components/ThemeProvider";
import { resolveGlobalTradingViewSymbol } from "@/lib/tradingViewUtils";

declare global {
  interface Window {
    TradingView?: {
      widget: new (config: Record<string, any>) => any;
    };
  }
}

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
  studies?: string[];
  className?: string;
}

function TradingViewWidgetComponent({
  symbol = "OANDA:XAUUSD",
  theme: propTheme,
  interval = "15",
  autosize = true,
  timezone = "Asia/Kolkata",
  allowSymbolChange = true,
  hideSideToolbar = false,
  hideTopToolbar = false,
  details = true,
  calendar = false,
  studies = [],
  className = "",
}: TradingViewWidgetProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const containerIdRef = useRef(`tv_chart_${Math.random().toString(36).slice(2, 10)}`);
  const { theme: appTheme } = useTheme();

  const activeTheme = propTheme || (appTheme === "dark" ? "dark" : "light");
  const formattedSymbol = resolveGlobalTradingViewSymbol(symbol);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const initWidget = () => {
      if (!window.TradingView?.widget || !containerRef.current) return;
      containerRef.current.innerHTML = "";
      new window.TradingView.widget({
        container_id: containerIdRef.current,
        autosize,
        symbol: formattedSymbol,
        interval,
        timezone,
        theme: activeTheme,
        style: "1",
        locale: "en",
        enable_publishing: false,
        allow_symbol_change: allowSymbolChange,
        hide_side_toolbar: hideSideToolbar,
        hide_top_toolbar: hideTopToolbar,
        withdateranges: true,
        save_image: true,
        details,
        calendar,
        studies,
        overrides: {
          "mainSeriesProperties.showCountdown": true,
        },
      });
    };

    if (window.TradingView?.widget) {
      initWidget();
    } else {
      let script = document.querySelector<HTMLScriptElement>('script[src="https://s3.tradingview.com/tv.js"]');
      if (!script) {
        script = document.createElement("script");
        script.src = "https://s3.tradingview.com/tv.js";
        script.async = true;
        script.onload = initWidget;
        document.head.appendChild(script);
      } else {
        script.addEventListener("load", initWidget);
        return () => script?.removeEventListener("load", initWidget);
      }
    }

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
    studies,
  ]);

  return (
    <div
      className={`w-full h-full relative overflow-hidden rounded-xl border border-default bg-surface ${className}`}
      style={{ minHeight: "540px", height: "100%" }}
    >
      <div id={containerIdRef.current} ref={containerRef} className="w-full h-full" />
    </div>
  );
}

export const TradingViewWidget = memo(TradingViewWidgetComponent);
