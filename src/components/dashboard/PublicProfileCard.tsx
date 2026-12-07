"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { db } from "@/lib/firebase/config";
import { doc, getDoc } from "firebase/firestore";
import { publishPublicProfileStats, slugifyUsername } from "@/lib/publicProfileStats";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import toast from "react-hot-toast";

interface PublicProfileCardProps {
  uid: string;
  displayName: string;
  photoUrl?: string;
}

export default function PublicProfileCard({
  uid,
  displayName,
  photoUrl,
}: PublicProfileCardProps) {
  const [isPublic, setIsPublic] = useState(false);
  const [username, setUsername] = useState("");
  const [publishedUsername, setPublishedUsername] = useState("");
  const [bio, setBio] = useState("");
  const [showTopStrategy, setShowTopStrategy] = useState(true);
  const [showSymbols, setShowSymbols] = useState(true);
  const [defaultScope, setDefaultScope] = useState<"GLOBAL" | "DOMESTIC">("GLOBAL");
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [publishing, setPublishing] = useState(false);

  useEffect(() => {
    if (!uid) return;
    const loadProfile = async () => {
      try {
        const snap = await getDoc(doc(db, "public_profiles", uid));
        if (snap.exists()) {
          const d = snap.data();
          const resolved = d.username || slugifyUsername(d.display_name || displayName || "");
          setIsPublic(Boolean(d.is_public));
          setUsername(resolved);
          setPublishedUsername(d.username || "");
          setBio(d.bio || "");
          setShowTopStrategy(d.top_strategy !== null);
          setShowSymbols(Array.isArray(d.top_symbols) ? d.top_symbols.length > 0 : true);
          if (d.default_scope === "GLOBAL" || d.default_scope === "DOMESTIC") {
            setDefaultScope(d.default_scope);
          }
          setLastUpdated(d.updated_at || null);
          if (d.is_public && (!d.global_stats || !d.username)) {
            // Backfill global_stats / domestic_stats / username automatically
            publishPublicProfileStats({
              uid,
              username: resolved,
              displayName: d.display_name || displayName || "Verified Trader",
              photoUrl: photoUrl || d.photo_url || "",
              bio: d.bio || "",
              isPublic: true,
              showTopStrategy: d.top_strategy !== null,
              showSymbols: Array.isArray(d.top_symbols) ? d.top_symbols.length > 0 : true,
              defaultScope: d.default_scope === "DOMESTIC" ? "DOMESTIC" : "GLOBAL",
            }).then((payload) => {
              setPublishedUsername(payload.username);
              setLastUpdated(payload.updated_at);
            }).catch(() => {});
          }
        }
      } catch {
        // ignore if rules not yet deployed
      } finally {
        setLoading(false);
      }
    };
    loadProfile();
  }, [uid]);

  const computeAndSave = async (nextPublic: boolean) => {
    if (!uid) return;
    setPublishing(true);
    try {
      const payload = await publishPublicProfileStats({
        uid,
        username: username || displayName,
        displayName: displayName || "Verified Trader",
        photoUrl: photoUrl || "",
        bio: bio.trim(),
        isPublic: nextPublic,
        showTopStrategy,
        showSymbols,
        defaultScope,
      });

      setIsPublic(nextPublic);
      setUsername(payload.username);
      setPublishedUsername(payload.username);
      setLastUpdated(payload.updated_at);
      toast.success(
        nextPublic
          ? "Verified Track Record published!"
          : "Public Track Record hidden."
      );
    } catch (err) {
      console.error("Failed to publish track record:", err);
      toast.error("Failed to update public track record.");
    } finally {
      setPublishing(false);
    }
  };

  const profileSlug = publishedUsername || uid;

  const handleCopyLink = async () => {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}/trader/${profileSlug}`;
    await navigator.clipboard.writeText(url);
    toast.success("Public profile link copied!");
  };

  return (
    <Card className="w-full border-default shadow-sm overflow-hidden">
      <div className="p-6 border-b border-subtle flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-primary flex items-center gap-2 tracking-tight">
            <i className="las la-certificate text-xl text-blue-600 dark:text-blue-400" />
            Verified Track Record Profile
          </h2>
          <p className="text-xs text-secondary mt-0.5">
            Share your Win Rate, Profit Factor, and Equity Curve in % only—never exposing ₹/$ balances.
          </p>
        </div>

        <button
          type="button"
          disabled={loading || publishing}
          onClick={() => computeAndSave(!isPublic)}
          className={`px-3.5 py-1.5 rounded-full text-xs font-bold border transition-colors cursor-pointer ${
            isPublic
              ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
              : "bg-base text-secondary border-default hover:text-primary"
          }`}
        >
          {isPublic ? "Public: ON" : "Public: OFF"}
        </button>
      </div>

      <div className="p-6 space-y-4">
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-secondary">
            Public Profile Handle (URL)
          </label>
          <div className="flex items-center bg-base border border-default rounded-xl overflow-hidden focus-within:border-blue-500">
            <span className="px-3 py-2.5 text-xs font-mono text-muted bg-elevated/60 border-r border-subtle shrink-0">
              /trader/
            </span>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(slugifyUsername(e.target.value))}
              placeholder={slugifyUsername(displayName || "your-name")}
              className="w-full bg-transparent px-3 py-2.5 text-sm font-mono text-primary placeholder:text-muted focus:outline-none"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-secondary">
            Trader Bio / Trading Style (Optional)
          </label>
          <input
            type="text"
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="e.g. Intraday XAUUSD & Nifty Options · Rule-based SMC trader"
            className="w-full bg-base border border-default rounded-xl px-3.5 py-2.5 text-sm text-primary placeholder:text-muted focus:outline-none focus:border-blue-500"
          />
        </div>

        <div className="flex flex-wrap gap-4 text-xs font-semibold text-secondary">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={showTopStrategy}
              onChange={(e) => setShowTopStrategy(e.target.checked)}
              className="rounded border-default text-blue-600 focus:ring-blue-500"
            />
            Show Top Strategy
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={showSymbols}
              onChange={(e) => setShowSymbols(e.target.checked)}
              className="rounded border-default text-blue-600 focus:ring-blue-500"
            />
            Show Traded Symbols
          </label>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-secondary">
            Default Public Workspace View
          </label>
          <div className="inline-flex items-center bg-base border border-default rounded-xl p-1 text-xs font-semibold">
            {(
              [
                { id: "GLOBAL", label: "Global (USD)" },
                { id: "DOMESTIC", label: "Domestic (INR)" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDefaultScope(opt.id)}
                className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                  defaultScope === opt.id
                    ? opt.id === "DOMESTIC"
                      ? "bg-emerald-600 text-white"
                      : "bg-blue-600 text-white"
                    : "text-secondary hover:text-primary"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-[11px] text-muted">
            {lastUpdated
              ? `Last published ${new Date(lastUpdated).toLocaleString()}`
              : "Not published yet"}
          </span>

          <div className="flex flex-wrap items-center gap-2">
            {isPublic && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleCopyLink}
                >
                  Copy Link
                </Button>
                <Link
                  href={`/trader/${profileSlug}`}
                  target="_blank"
                  className="px-3 h-8 rounded-lg bg-base border border-default text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-surface-hover inline-flex items-center gap-1"
                >
                  View Profile <i className="las la-external-link-alt" />
                </Link>
              </>
            )}
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={publishing}
              onClick={() => computeAndSave(true)}
            >
              {publishing ? "Publishing..." : "Publish / Refresh Stats"}
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}
