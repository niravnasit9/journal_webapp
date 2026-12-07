"use client";

import React from "react";

interface PrivacyGuardWrapperProps {
  hideAmounts?: boolean;
  maskedPlaceholder?: string;
  children: React.ReactNode;
}

export function PrivacyGuardWrapper({
  hideAmounts = false,
  maskedPlaceholder = "••••",
  children,
}: PrivacyGuardWrapperProps) {
  if (hideAmounts) {
    return (
      <span
        className="font-mono tabular-nums text-muted select-none"
        title="Hidden by trader privacy setting"
      >
        {maskedPlaceholder}
      </span>
    );
  }
  return <>{children}</>;
}
