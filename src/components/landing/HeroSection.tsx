import Link from "next/link";
import { Button } from "@/components/ui/Button";
import TickerTape from "./TickerTape";

export default function HeroSection() {
  return (
    <>
    <div className="pt-20">
      <TickerTape />
    </div>
    <section className="relative pt-10 pb-16 lg:pt-20 lg:pb-32 overflow-hidden min-h-[85vh] flex flex-col items-center">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 relative z-10 w-full mt-6 sm:mt-10">
        <div className="flex flex-col items-center text-center max-w-4xl mx-auto">
          
          <div className="inline-flex items-center gap-3 px-4 py-2 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-sm font-bold mb-8 shadow-sm hover:bg-blue-100 transition-colors cursor-default">
            <span className="relative flex h-3 w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-blue-600"></span>
            </span>
            ProfitPulse Enterprise Edition Available
          </div>

          <h1 className="text-3xl sm:text-5xl md:text-7xl lg:text-[5rem] font-black tracking-tighter mb-6 sm:mb-8 text-slate-900 dark:text-white leading-[1.1]">
            Institutional-Grade Analytics. <br className="hidden md:block"/>
            <span className="text-blue-600 dark:text-blue-400">Retail Accessibility.</span>
          </h1>

          <p className="text-lg md:text-2xl text-slate-600 dark:text-white/60 max-w-3xl mx-auto mb-12 leading-relaxed font-medium dark:font-light">
            Elevate your trading performance with automated journal synchronization, robust MFE/MAE diagnostics, and data-driven strategy playbooks.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 w-full sm:w-auto">
            <Link href="/register" className="w-full sm:w-auto">
              <Button size="lg" className="w-full sm:w-auto rounded-full px-8 py-6 text-base font-bold shadow-sm transition-all">
                Start Journaling Free
              </Button>
            </Link>
            <Link href="/login" className="w-full sm:w-auto">
              <Button variant="outline" size="lg" className="w-full sm:w-auto rounded-full px-8 py-6 text-base font-bold bg-white/80 dark:bg-surface/50 text-slate-800 dark:text-white backdrop-blur-md border-slate-300 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/5 hover:text-blue-600 dark:hover:text-white transition-all shadow-sm">
                <i className="las la-user mr-2"></i> Login to Account
              </Button>
            </Link>
          </div>
          
          {/* High-Fidelity Dashboard Image Mock */}
          <div className="mt-12 md:mt-24 relative w-full max-w-5xl mx-auto rounded-xl md:rounded-2xl border border-slate-200 dark:border-white/10 overflow-hidden shadow-lg dark:shadow-2xl bg-white dark:bg-base group perspective-1000">
            <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-white/80 dark:to-base z-20 pointer-events-none"></div>
            <img src="/images/hero-dashboard.jpg" alt="Trading Dashboard Interface" className="w-full h-auto object-cover transform transition-transform duration-700 group-hover:scale-[1.02]" />
            
            {/* Floating Glass Statistic Cards */}
            <div className="absolute -left-4 md:-left-8 top-1/4 bg-white/90 dark:bg-surface/80 backdrop-blur-xl border border-slate-200 dark:border-white/10 rounded-xl p-3 md:p-4 shadow-xl dark:shadow-2xl animate-[bounce_4s_infinite] hidden sm:flex flex-col z-30">
              <span className="text-[8px] md:text-[10px] text-slate-500 dark:text-white/50 font-bold uppercase tracking-widest mb-1">Win Rate</span>
              <span className="text-xl md:text-2xl font-black text-emerald-600 dark:text-emerald-400">72.4%</span>
            </div>

            <div className="absolute -right-4 md:-right-8 bottom-1/3 bg-white/90 dark:bg-surface/80 backdrop-blur-xl border border-slate-200 dark:border-white/10 rounded-xl p-3 md:p-4 shadow-xl dark:shadow-2xl animate-[bounce_5s_infinite_reverse] hidden sm:flex flex-col z-30">
              <span className="text-[8px] md:text-[10px] text-slate-500 dark:text-white/50 font-bold uppercase tracking-widest mb-1">Profit Factor</span>
              <span className="text-xl md:text-2xl font-black text-blue-600 dark:text-blue-400">2.8x</span>
            </div>
          </div>
        </div>
      </div>
    </section>
    </>
  );
}
