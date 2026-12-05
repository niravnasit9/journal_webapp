"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import Logo from "@/components/ui/Logo";
import ThemeToggle from "@/components/ThemeToggle";

export default function LandingNavbar() {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <nav className="sticky top-0 left-0 right-0 z-50 backdrop-blur-xl bg-surface/90 border-b border-default transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <Link href="/" className="shrink-0">
          <Logo />
        </Link>

        {/* Desktop Nav Links */}
        <div className="hidden md:flex items-center gap-7">
          <a href="#features" className="text-sm font-medium text-secondary hover:text-primary transition-colors">
            Features
          </a>
          <a href="#workflow" className="text-sm font-medium text-secondary hover:text-primary transition-colors">
            How It Works
          </a>
          <a href="#markets" className="text-sm font-medium text-secondary hover:text-primary transition-colors">
            Markets
          </a>
          <Link href="/pricing" className="text-sm font-medium text-secondary hover:text-primary transition-colors">
            Pricing
          </Link>
          <a href="#faq" className="text-sm font-medium text-secondary hover:text-primary transition-colors">
            FAQ
          </a>
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-2.5 sm:gap-3">
          <ThemeToggle variant="icon" />

          <Link
            href="/login"
            className="hidden sm:inline-flex items-center px-3 py-2 text-sm font-semibold text-secondary hover:text-primary transition-colors"
          >
            Sign In
          </Link>

          <Link href="/register" className="hidden sm:inline-flex">
            <Button className="bg-blue-600 hover:bg-blue-700 text-white border border-blue-600 rounded-lg px-4 py-2 text-sm font-semibold transition-colors">
              Get Started
            </Button>
          </Link>

          {/* Mobile Menu Button */}
          <button
            type="button"
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label="Toggle navigation menu"
            className="md:hidden w-10 h-10 rounded-lg border border-default bg-elevated text-primary flex items-center justify-center"
          >
            <i className={`las ${mobileOpen ? "la-times" : "la-bars"} text-xl`}></i>
          </button>
        </div>
      </div>

      {/* Mobile Dropdown */}
      {mobileOpen && (
        <div className="md:hidden border-t border-default bg-surface px-4 py-4 space-y-3">
          <div className="flex flex-col space-y-2">
            <a
              href="#features"
              onClick={() => setMobileOpen(false)}
              className="py-2 px-3 rounded-lg text-sm font-medium text-primary hover:bg-elevated"
            >
              Features
            </a>
            <a
              href="#workflow"
              onClick={() => setMobileOpen(false)}
              className="py-2 px-3 rounded-lg text-sm font-medium text-primary hover:bg-elevated"
            >
              How It Works
            </a>
            <a
              href="#markets"
              onClick={() => setMobileOpen(false)}
              className="py-2 px-3 rounded-lg text-sm font-medium text-primary hover:bg-elevated"
            >
              Markets
            </a>
            <Link
              href="/pricing"
              onClick={() => setMobileOpen(false)}
              className="py-2 px-3 rounded-lg text-sm font-medium text-primary hover:bg-elevated"
            >
              Pricing
            </Link>
            <a
              href="#faq"
              onClick={() => setMobileOpen(false)}
              className="py-2 px-3 rounded-lg text-sm font-medium text-primary hover:bg-elevated"
            >
              FAQ
            </a>
          </div>

          <div className="pt-3 border-t border-default grid grid-cols-2 gap-2.5">
            <Link href="/login" onClick={() => setMobileOpen(false)}>
              <Button variant="outline" className="w-full justify-center rounded-lg text-sm">
                Sign In
              </Button>
            </Link>
            <Link href="/register" onClick={() => setMobileOpen(false)}>
              <Button className="w-full justify-center bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm">
                Get Started
              </Button>
            </Link>
          </div>
        </div>
      )}
    </nav>
  );
}
