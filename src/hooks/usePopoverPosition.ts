import { useEffect, useState, RefObject } from "react";

export interface PopoverCoords {
  top: number;
  left: number;
  openUp: boolean;
}

export function usePopoverPosition(
  triggerRef: RefObject<HTMLElement | null>,
  isOpen: boolean,
  popoverWidth: number,
  popoverHeight: number
): PopoverCoords | null {
  const [coords, setCoords] = useState<PopoverCoords | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    const update = () => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      const openUp = spaceBelow < popoverHeight && rect.top > popoverHeight;
      const left = Math.min(rect.left, window.innerWidth - popoverWidth - 12);
      setCoords({
        top: openUp ? rect.top - 8 : rect.bottom + 8,
        left: Math.max(12, left),
        openUp,
      });
    };

    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [isOpen, triggerRef, popoverWidth, popoverHeight]);

  return coords;
}
