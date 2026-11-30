"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import { TradingViewWidget } from "@/components/charts/TradingViewWidget";
import { resolveGlobalTradingViewSymbol } from "@/lib/tradingViewUtils";

interface MovableTradingViewWindowProps {
  isOpen: boolean;
  onClose: () => void;
  defaultSymbol?: string;
  onDock?: () => void;
}

export function MovableTradingViewWindow({
  isOpen,
  onClose,
  defaultSymbol = "OANDA:XAUUSD",
  onDock,
}: MovableTradingViewWindowProps) {
  // Window position & size state
  const [position, setPosition] = useState<{ x: number; y: number }>({ x: 80, y: 80 });
  const [size, setSize] = useState<{ width: number; height: number }>({ width: 880, height: 560 });
  const [isMinimized, setIsMinimized] = useState<boolean>(false);
  const [isMaximized, setIsMaximized] = useState<boolean>(false);

  // Symbol state
  const [symbol, setSymbol] = useState<string>(defaultSymbol);
  const [symbolInput, setSymbolInput] = useState<string>("");
  const [isSearching, setIsSearching] = useState<boolean>(false);

  // Dragging and resizing refs
  const isDraggingRef = useRef<boolean>(false);
  const dragStartRef = useRef<{ startX: number; startY: number; initialX: number; initialY: number }>({
    startX: 0,
    startY: 0,
    initialX: 80,
    initialY: 80,
  });

  const isResizingRef = useRef<boolean>(false);
  const resizeStartRef = useRef<{ startX: number; startY: number; initialW: number; initialH: number }>({
    startX: 0,
    startY: 0,
    initialW: 880,
    initialH: 560,
  });

  // Keep symbol in sync if prop changes
  useEffect(() => {
    if (defaultSymbol) {
      setSymbol(resolveGlobalTradingViewSymbol(defaultSymbol));
    }
  }, [defaultSymbol]);

  // Center window on initial open if not already set
  useEffect(() => {
    if (isOpen && typeof window !== "undefined") {
      const initialW = Math.min(window.innerWidth - 80, 920);
      const initialH = Math.min(window.innerHeight - 100, 600);
      const initialX = Math.max(20, Math.floor((window.innerWidth - initialW) / 2));
      const initialY = Math.max(30, Math.floor((window.innerHeight - initialH) / 3));

      setSize({ width: initialW, height: initialH });
      setPosition({ x: initialX, y: initialY });
    }
  }, [isOpen]);

  // Handle Drag Move
  const handleMouseDownDrag = (e: React.MouseEvent<HTMLDivElement>) => {
    // Only drag with left mouse click and not on interactive buttons
    if (e.button !== 0 || isMaximized) return;
    const target = e.target as HTMLElement;
    if (target.closest("button") || target.closest("input") || target.closest("form")) return;

    isDraggingRef.current = true;
    dragStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      initialX: position.x,
      initialY: position.y,
    };

    e.preventDefault();
  };

  // Handle Resize Move
  const handleMouseDownResize = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || isMaximized) return;

    isResizingRef.current = true;
    resizeStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      initialW: size.width,
      initialH: size.height,
    };

    e.preventDefault();
    e.stopPropagation();
  };

  // Global mousemove and mouseup listeners
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isDraggingRef.current) {
        const deltaX = e.clientX - dragStartRef.current.startX;
        const deltaY = e.clientY - dragStartRef.current.startY;

        const maxX = Math.max(0, window.innerWidth - 100);
        const maxY = Math.max(0, window.innerHeight - 60);

        const newX = Math.min(Math.max(10, dragStartRef.current.initialX + deltaX), maxX);
        const newY = Math.min(Math.max(10, dragStartRef.current.initialY + deltaY), maxY);

        setPosition({ x: newX, y: newY });
      } else if (isResizingRef.current) {
        const deltaX = e.clientX - resizeStartRef.current.startX;
        const deltaY = e.clientY - resizeStartRef.current.startY;

        const newW = Math.max(480, Math.min(window.innerWidth - position.x - 20, resizeStartRef.current.initialW + deltaX));
        const newH = Math.max(360, Math.min(window.innerHeight - position.y - 20, resizeStartRef.current.initialH + deltaY));

        setSize({ width: newW, height: newH });
      }
    };

    const handleMouseUp = () => {
      isDraggingRef.current = false;
      isResizingRef.current = false;
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);

    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [position.x, position.y]);

  const handleSymbolSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!symbolInput.trim()) return;
    setSymbol(resolveGlobalTradingViewSymbol(symbolInput.trim()));
    setSymbolInput("");
    setIsSearching(false);
  };

  if (!isOpen) return null;

  // Minimized Floating Pill View (Sits neatly in bottom-right corner)
  if (isMinimized) {
    return (
      <div className="fixed bottom-5 right-5 z-[100] animate-in fade-in slide-in-from-bottom-2">
        <div className="flex items-center gap-2 bg-[#0c121e] border border-slate-800 rounded-lg px-3 py-2 shadow-2xl text-xs font-mono text-slate-200">
          <i className="las la-chart-line text-slate-400"></i>
          <span className="font-semibold">{symbol}</span>
          <span className="text-[10px] text-slate-500">TradingView</span>
          <button
            type="button"
            onClick={() => setIsMinimized(false)}
            className="ml-2 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] transition-colors"
            title="Restore Window"
          >
            Restore
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition-colors"
            title="Close"
          >
            <i className="las la-times text-xs"></i>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      style={
        isMaximized
          ? {
              position: "fixed",
              top: 0,
              left: 0,
              width: "100vw",
              height: "100vh",
              zIndex: 100,
            }
          : {
              position: "fixed",
              top: `${position.y}px`,
              left: `${position.x}px`,
              width: `${size.width}px`,
              height: `${size.height}px`,
              zIndex: 100,
            }
      }
      className="flex flex-col bg-[#090d16] border border-slate-800 rounded-lg shadow-2xl overflow-hidden font-sans select-none"
    >
      {/* Movable Title Header */}
      <div
        onMouseDown={handleMouseDownDrag}
        className={`flex items-center justify-between px-3 py-2 bg-[#0c121e] border-b border-slate-800 text-xs font-mono ${
          isMaximized ? "cursor-default" : "cursor-move"
        }`}
      >
        {/* Left: Move Grip + Symbol + Quick Search */}
        <div className="flex items-center gap-2">
          {!isMaximized && (
            <div className="text-slate-500 hover:text-slate-400 cursor-move" title="Drag to move">
              <i className="las la-grip-vertical text-sm"></i>
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
            <span className="font-semibold text-slate-200">{symbol}</span>
            <span className="text-[10px] text-slate-500 uppercase">TradingView</span>
          </div>

          {/* Quick inline symbol switcher */}
          {isSearching ? (
            <form onSubmit={handleSymbolSubmit} className="flex items-center gap-1 ml-2">
              <input
                type="text"
                autoFocus
                placeholder="Symbol (e.g. XAUUSD)"
                value={symbolInput}
                onChange={(e) => setSymbolInput(e.target.value)}
                onBlur={() => {
                  if (!symbolInput) setIsSearching(false);
                }}
                className="h-6 w-36 px-2 text-[11px] font-mono bg-[#090d16] border border-slate-700 rounded text-slate-200 focus:outline-none"
              />
              <button
                type="submit"
                className="h-6 px-1.5 bg-slate-800 hover:bg-slate-700 text-[10px] rounded text-slate-300"
              >
                Go
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setIsSearching(true)}
              className="px-1.5 py-0.5 rounded border border-slate-800 hover:border-slate-700 text-slate-400 hover:text-slate-200 text-[10px] ml-1 transition-colors"
              title="Change Symbol"
            >
              Change
            </button>
          )}
        </div>

        {/* Right: Window Controls */}
        <div className="flex items-center gap-1 text-slate-400">
          {/* Dock Button (if callback provided) */}
          {onDock && (
            <button
              type="button"
              onClick={onDock}
              className="p-1.5 rounded hover:bg-slate-800 hover:text-slate-200 transition-colors"
              title="Dock into Page"
            >
              <i className="las la-window-restore text-xs"></i>
            </button>
          )}

          {/* Minimize Button */}
          <button
            type="button"
            onClick={() => setIsMinimized(true)}
            className="p-1.5 rounded hover:bg-slate-800 hover:text-slate-200 transition-colors"
            title="Minimize"
          >
            <i className="las la-minus text-xs"></i>
          </button>

          {/* Maximize / Restore Button */}
          <button
            type="button"
            onClick={() => setIsMaximized(!isMaximized)}
            className="p-1.5 rounded hover:bg-slate-800 hover:text-slate-200 transition-colors"
            title={isMaximized ? "Restore Size" : "Maximize"}
          >
            <i className={`las ${isMaximized ? "la-compress" : "la-expand"} text-xs`}></i>
          </button>

          {/* Close Button */}
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded hover:bg-rose-950/40 hover:text-rose-400 transition-colors"
            title="Close"
          >
            <i className="las la-times text-xs"></i>
          </button>
        </div>
      </div>

      {/* TradingView Chart Embed Body (Takes 100% of the movable window) */}
      <div className="flex-1 w-full h-full relative overflow-hidden bg-[#090d16]">
        <TradingViewWidget
          key={`${symbol}-${isMaximized ? "max" : "win"}`}
          symbol={symbol}
          interval="D"
          autosize={true}
          allowSymbolChange={true}
          hideSideToolbar={false}
          hideTopToolbar={false}
          details={true}
          calendar={false}
          className="border-0 rounded-none h-full"
        />
      </div>

      {/* Resize Handle (Bottom-Right corner) */}
      {!isMaximized && (
        <div
          onMouseDown={handleMouseDownResize}
          className="absolute bottom-0 right-0 w-4 h-4 cursor-nwse-resize z-20 flex items-center justify-center text-slate-600 hover:text-slate-400"
          title="Drag to resize"
        >
          <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
            <path d="M7 1L1 7M7 4L4 7M7 7H7.01" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          </svg>
        </div>
      )}
    </div>
  );
}

export default MovableTradingViewWindow;
