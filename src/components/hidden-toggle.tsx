"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { HIDE_HIDDEN_COOKIE } from "@/lib/hide-hidden";

/** Owner-only: show hidden artworks on every tab, or only on the Hidden tab. */
export function HiddenToggle({ initial }: { initial: boolean }) {
  const [hide, setHide] = useState(initial);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  const toggle = () => {
    const next = !hide;
    document.cookie = next
      ? `${HIDE_HIDDEN_COOKIE}=1; path=/; max-age=31536000; samesite=lax`
      : `${HIDE_HIDDEN_COOKIE}=; path=/; max-age=0; samesite=lax`;
    setHide(next);
    startTransition(() => router.refresh());
  };

  const label = hide
    ? "Hidden artworks: only on the Hidden tab. Click to show them on every tab"
    : "Hidden artworks: shown on every tab. Click to show them only on the Hidden tab";
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={hide}
      aria-label={label}
      title={label}
      className={`flex size-7 items-center justify-center rounded-md border border-line transition hover:bg-surface hover:text-foreground ${
        hide ? "bg-surface text-foreground" : "text-muted"
      } ${pending ? "opacity-50" : ""}`}
    >
      <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {hide ? (
          <>
            <path d="M10.7 5.1A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-2.2 3.2" />
            <path d="M6.6 6.6C3.6 8.6 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6" />
            <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
            <path d="m2 2 20 20" />
          </>
        ) : (
          <>
            <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
            <circle cx="12" cy="12" r="3" />
          </>
        )}
      </svg>
    </button>
  );
}
