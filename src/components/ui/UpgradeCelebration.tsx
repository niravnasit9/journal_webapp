"use client";

import { useEffect, useState, useRef } from "react";
import confetti from "canvas-confetti";

interface UpgradeCelebrationProps {
  tier: string | null;
  children: React.ReactNode;
}

const TIER_LEVELS: Record<string, number> = {
  free: 0,
  starter: 1,
  pro: 2,
  elite: 3,
};

export default function UpgradeCelebration({ tier, children }: UpgradeCelebrationProps) {
  const [isAnimating, setIsAnimating] = useState(false);
  const previousTierRef = useRef<string | null>(tier);

  useEffect(() => {
    // Do nothing until the initial tier is loaded from Firebase
    if (tier === null) return;

    const prev = previousTierRef.current;

    // Only animate if there was a previously loaded tier, it changed, and it's an upgrade
    if (prev !== null && prev !== tier && (TIER_LEVELS[tier] || 0) > (TIER_LEVELS[prev] || 0)) {
      setIsAnimating(true);
      
      // Fire Confetti Sequence
      const duration = 3000;
      const end = Date.now() + duration;

      const frame = () => {
        confetti({
          particleCount: 5,
          angle: 60,
          spread: 55,
          origin: { x: 0 },
          colors: ['#2563eb', '#10b981', '#f59e0b', '#0d9488']
        });
        confetti({
          particleCount: 5,
          angle: 120,
          spread: 55,
          origin: { x: 1 },
          colors: ['#2563eb', '#10b981', '#f59e0b', '#0d9488']
        });

        if (Date.now() < end) {
          requestAnimationFrame(frame);
        }
      };
      frame();

      // Reset animation state
      setTimeout(() => setIsAnimating(false), 4000);
    }
    
    previousTierRef.current = tier;
  }, [tier]);

  return (
    <div className={`relative inline-block transition-all duration-700 ease-out ${isAnimating ? 'scale-110 z-50' : 'scale-100 z-auto'}`}>
      {/* The actual Tier Badge Text */}
      <div className="relative transition-all duration-700 ease-out">
        {children}
      </div>

    </div>
  );
}
