export default function Logo({ className = "" }: { className?: string }) {
  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <img
        src="/icon.svg"
        alt="ProfitPulse"
        className="w-8 h-8 rounded-lg shadow-sm shrink-0"
      />
      <span className="text-xl font-bold tracking-tight text-primary">ProfitPulse</span>
    </div>
  );
}
