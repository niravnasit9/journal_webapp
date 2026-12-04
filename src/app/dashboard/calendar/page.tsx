"use client";

import { useUiStore } from "@/store/useUiStore";

import React, { useState, useEffect } from "react";


const CustomEconomicNews = () => {
  const [news, setNews] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  
  const [dateFilter, setDateFilter] = useState("Today");
  const [showFilters, setShowFilters] = useState(false);
  const [timeMode, setTimeMode] = useState<"absolute"|"remaining">("remaining");
  const [impacts, setImpacts] = useState<string[]>(["High"]);

  const { activeWorkspace } = useUiStore();

  useEffect(() => {
    const fetchNews = async () => {
      try {
        setLoading(true);
        setError("");
        const res = await fetch(`/api/news?market=${activeWorkspace}`);
        const data = await res.json();
        
        if (!res.ok) {
          throw new Error(data.error || "Failed to load news");
        }
        
        setNews(data);
      } catch (err: any) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };
    
    fetchNews();
  }, [activeWorkspace]);

  const getImpactIcon = (impact: string) => {
    const imp = String(impact || "").toLowerCase().trim();
    if (imp.includes("high") || imp === "3") {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">
          High
        </span>
      );
    }
    if (imp.includes("medium") || imp === "2") {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
          Medium
        </span>
      );
    }
    if (imp.includes("low") || imp === "1") {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
          Low
        </span>
      );
    }
    return <span className="text-muted text-xs">-</span>;
  };

  const getCurrencyCode = (country: string, currency?: string) => {
    const code = (currency || country || "GLB").toUpperCase();
    return code === "IN" ? "INR" : code;
  };

  const formatTime = (dateString: string) => {
    const d = new Date(dateString);
    const now = new Date();
    
    if (timeMode === "remaining" && d > now && d.toDateString() === now.toDateString()) {
      const diffMins = Math.floor((d.getTime() - now.getTime()) / 60000);
      if (diffMins < 60) return `${diffMins}m`;
      const hrs = Math.floor(diffMins / 60);
      const mins = diffMins % 60;
      return `${hrs}h ${mins}m`;
    }
    
    // If it's today, return HH:mm
    if (d.toDateString() === now.toDateString()) {
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    }
    // Else return Short Month + Date
    return d.toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
  };

  const filteredNews = news.filter((n) => {
    if (!impacts.includes(n.impact)) return false;

    const d = new Date(n.date);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const yesterday = new Date(today); yesterday.setDate(yesterday.getDate() - 1);
    const tomorrow = new Date(today); tomorrow.setDate(tomorrow.getDate() + 1);
    const startOfWeek = new Date(today); startOfWeek.setDate(today.getDate() - today.getDay());
    const endOfWeek = new Date(startOfWeek); endOfWeek.setDate(startOfWeek.getDate() + 6);
    
    const eventDate = new Date(d.getFullYear(), d.getMonth(), d.getDate());

    switch (dateFilter) {
      case "Yesterday": return eventDate.getTime() === yesterday.getTime();
      case "Today": return eventDate.getTime() === today.getTime();
      case "Tomorrow": return eventDate.getTime() === tomorrow.getTime();
      case "This Week": return eventDate >= startOfWeek && eventDate <= endOfWeek;
      case "Next Week": 
        const startNextWeek = new Date(endOfWeek); startNextWeek.setDate(endOfWeek.getDate() + 1);
        const endNextWeek = new Date(startNextWeek); endNextWeek.setDate(startNextWeek.getDate() + 6);
        return eventDate >= startNextWeek && eventDate <= endNextWeek;
      default: return true;
    }
  });

  // Calculate where the current time line should be inserted (only for views containing today)
  let markerIndex = -1;
  if (dateFilter === "Today" || dateFilter === "This Week") {
    const now = new Date();
    markerIndex = filteredNews.findIndex((n) => new Date(n.date) > now);
    if (markerIndex === -1 && filteredNews.length > 0 && new Date(filteredNews[filteredNews.length-1].date) < now) {
      markerIndex = filteredNews.length; // all events are in the past
    }
  }

  if (loading) {
    return <div className="w-full h-[300px] rounded-2xl border border-default bg-surface flex items-center justify-center mt-4">
      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500"></div>
    </div>;
  }

  if (error) {
    return <div className="w-full rounded-2xl border border-rose-500/20 bg-rose-500/5 mt-4 p-6 text-center">
      <p className="text-rose-600 dark:text-rose-400 font-bold mb-2">Could not load economic calendar</p>
      <p className="text-sm text-secondary">{error}</p>
      <p className="text-xs text-muted mt-4">Please try refreshing the page in a few minutes if rate limits apply.</p>
    </div>;
  }


  return (
    <div className="w-full space-y-4">
      {/* Top Header Controls */}
      <div className="flex flex-col gap-4">
        <div className="flex justify-between items-center flex-wrap gap-3">
          <div className="flex flex-wrap gap-2">
            {["Yesterday", "Today", "Tomorrow", "This Week", "Next Week"].map(filter => (
              <button 
                key={filter}
                onClick={() => setDateFilter(filter)}
                className={`px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-medium transition-colors ${
                  dateFilter === filter 
                    ? "bg-blue-500/10 border border-blue-500 text-blue-600 dark:text-blue-400" 
                    : "bg-surface border border-default text-secondary hover:text-primary hover:bg-elevated"
                }`}
              >
                {filter}
              </button>
            ))}
          </div>
          <button 
            onClick={() => setShowFilters(!showFilters)}
            className="px-3.5 py-1.5 rounded-lg border border-default bg-surface text-blue-600 dark:text-blue-400 text-xs sm:text-sm font-bold flex items-center gap-1.5 hover:bg-elevated transition-colors"
          >
            Filters <i className={`las la-angle-down transition-transform ${showFilters ? 'rotate-180' : ''}`}></i>
          </button>
        </div>
        
        {/* Filters Dropdown Panel */}
        {showFilters && (
          <div className="w-full bg-surface border border-default rounded-xl p-4 flex flex-wrap gap-4 sm:gap-6 shadow-sm animate-in fade-in slide-in-from-top-2">
            <div className="flex flex-col gap-2 w-full sm:w-auto">
              <label className="text-xs font-bold text-secondary flex items-center gap-1">Category <i className="las la-info-circle text-muted"></i></label>
              <select disabled className="px-3 py-2 rounded-lg border border-default bg-base text-sm text-muted w-full sm:w-[200px] cursor-not-allowed">
                <option>All Categories</option>
              </select>
            </div>
            
            <div className="flex flex-col gap-2 w-full sm:w-auto">
              <label className="text-xs font-bold text-secondary">Importance</label>
              <div className="flex flex-wrap items-center gap-3 sm:gap-4 bg-base px-4 py-2 rounded-lg border border-default">
                {["High", "Medium", "Low"].map(imp => (
                  <label key={imp} className="flex items-center gap-2 cursor-pointer group">
                    <input 
                      type="checkbox" 
                      className="rounded border-default text-blue-500 focus:ring-blue-500" 
                      checked={impacts.includes(imp)}
                      onChange={(e) => {
                        if (e.target.checked) setImpacts([...impacts, imp]);
                        else setImpacts(impacts.filter(i => i !== imp));
                      }}
                    />
                    <span className="text-sm font-medium text-primary group-hover:text-blue-500 transition-colors">{imp}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Empty State */}
      {filteredNews.length === 0 ? (
        <div className="w-full rounded-2xl bg-surface border border-default p-8 sm:p-14 flex flex-col items-center justify-center text-center shadow-sm">
          <div className="w-14 h-14 bg-blue-500/10 border border-blue-500/20 rounded-full flex items-center justify-center mb-4">
            <i className="las la-globe-asia text-2xl text-blue-500"></i>
          </div>
          <p className="text-lg font-bold text-primary mb-2">No Events Found</p>
          <p className="text-sm text-secondary max-w-sm">
            {activeWorkspace === "DOMESTIC" 
              ? "There are currently no major macroeconomic events scheduled for the Indian market in this period." 
              : "There are no major global macroeconomic events that match your filters."}
          </p>
          {dateFilter !== "This Week" && news.length > 0 && (
            <button
              type="button"
              onClick={() => setDateFilter("This Week")}
              className="mt-4 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-colors"
            >
              View This Week&apos;s Events
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Mobile Card Layout */}
          <div className="sm:hidden space-y-3">
            {filteredNews.map((n, i) => (
              <React.Fragment key={`m-${i}`}>
                {i === markerIndex && (
                  <div className="flex items-center gap-2 py-1">
                    <div className="h-px flex-1 bg-blue-500/50"></div>
                    <span className="px-2 py-0.5 text-[10px] font-bold text-blue-600 dark:text-blue-400 bg-surface border border-blue-500 rounded">
                      Now • {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}
                    </span>
                    <div className="h-px flex-1 bg-blue-500/50"></div>
                  </div>
                )}
                <div className="bg-surface border border-default rounded-xl p-4 space-y-3 shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-elevated border border-default text-[11px] font-mono font-bold text-primary">
                        {getCurrencyCode(n.country, n.currency)}
                      </span>
                      <span className="text-xs font-mono text-secondary">{formatTime(n.date)}</span>
                    </div>
                    {getImpactIcon(n.impact)}
                  </div>
                  <p className="text-sm font-semibold text-primary leading-snug">{n.event}</p>
                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-subtle text-xs">
                    <div>
                      <span className="block text-[10px] text-muted uppercase font-bold">Actual</span>
                      <span className="font-mono font-bold text-primary">{n.actual || "-"}</span>
                    </div>
                    <div>
                      <span className="block text-[10px] text-muted uppercase font-bold">Forecast</span>
                      <span className="font-mono text-secondary">{n.estimate || "-"}</span>
                    </div>
                    <div>
                      <span className="block text-[10px] text-muted uppercase font-bold">Previous</span>
                      <span className="font-mono text-secondary">{n.previous || "-"}</span>
                    </div>
                  </div>
                </div>
              </React.Fragment>
            ))}
          </div>

          {/* Desktop & Tablet Table Layout */}
          <div className="hidden sm:block w-full rounded-2xl bg-surface border border-default overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm whitespace-nowrap">
                <thead>
                  <tr className="text-primary font-bold text-xs uppercase tracking-wider border-b border-default bg-elevated/50">
                    <th className="px-4 py-3.5 w-28">Time</th>
                    <th className="px-4 py-3.5 w-24">Currency</th>
                    <th className="px-4 py-3.5">Event</th>
                    <th className="px-4 py-3.5 w-28">Impact</th>
                    <th className="px-4 py-3.5 w-28">Actual</th>
                    <th className="px-4 py-3.5 w-28">Forecast</th>
                    <th className="px-4 py-3.5 w-28">Previous</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-subtle">
                  {filteredNews.map((n, i) => (
                    <React.Fragment key={`d-${i}`}>
                      {i === markerIndex && (
                        <tr>
                          <td colSpan={7} className="p-0 relative">
                            <div className="absolute top-1/2 left-0 w-full h-[1px] bg-blue-500 -translate-y-1/2 z-0"></div>
                            <div className="relative z-10 w-max px-2 py-0.5 ml-4 text-[10px] font-bold text-blue-600 dark:text-blue-400 bg-surface border border-blue-500 rounded">
                              {new Date().toLocaleTimeString([], {hour: '2-digit', minute:'2-digit', hour12: false})}
                            </div>
                          </td>
                        </tr>
                      )}
                      <tr className="hover:bg-elevated/40 transition-colors group">
                        <td className="px-4 py-3 font-mono text-xs font-medium text-secondary w-28">
                          {formatTime(n.date)}
                        </td>
                        <td className="px-4 py-3 w-24">
                          <span className="px-2 py-0.5 rounded bg-elevated border border-default text-xs font-mono font-bold text-primary">
                            {getCurrencyCode(n.country, n.currency)}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-primary font-medium max-w-[320px] truncate" title={n.event}>
                          {n.event}
                        </td>
                        <td className="px-4 py-3 w-28">
                          {getImpactIcon(n.impact)}
                        </td>
                        <td className="px-4 py-3 font-mono font-bold text-primary w-28">
                          {n.actual || "-"}
                        </td>
                        <td className="px-4 py-3 font-mono text-secondary w-28">
                          {n.estimate || "-"}
                        </td>
                        <td className="px-4 py-3 font-mono text-secondary w-28">
                          {n.previous || "-"}
                        </td>
                      </tr>
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default function CalendarPage() {
  const { activeWorkspace } = useUiStore();
  const isDomestic = activeWorkspace === "DOMESTIC";

  return (
    <div className="w-full space-y-6 animate-in fade-in duration-500 max-w-7xl mx-auto font-sans">
      
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-primary tracking-tight flex items-center gap-2">
            <i className="las la-globe text-3xl text-blue-500"></i>
            {isDomestic ? 'Indian' : 'Global'} Economic Calendar
          </h1>
          <div className="flex flex-wrap items-center gap-3 mt-2">
            <p className="text-secondary text-sm">Live macroeconomic data, filtered by impact and currency.</p>
            <span className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 px-2 py-0.5 rounded text-xs font-bold border border-emerald-500/20 flex items-center gap-1">
              <i className="las la-unlock"></i> Free for everyone
            </span>
          </div>
        </div>
      </div>
      
      {/* Custom Economic News API Component */}
      <CustomEconomicNews />
    </div>
  );
}
