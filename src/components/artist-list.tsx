"use client";

import Link from "next/link";
import { useDeferredValue, useEffect, useRef, useState } from "react";
import type { ArtistSummary } from "@/lib/pins/load";

/* eslint-disable @next/next/no-img-element -- thumbnails are served from R2 */

const CHUNK = 60; // cards added at a time while scrolling

// Where you were when you opened an artist, so coming back lands in the same
// spot instead of the top. Kept for this tab only, and used once.
const RETURN_KEY = "catalyst:artists-return";
const RETURN_MAX_AGE = 30 * 60 * 1000; // ignore it after 30 minutes
type ReturnSpot = { query: string; limit: number; y: number; at: number };

/** Artist cards with a name/handle search. Cards are added as you scroll. */
export function ArtistList({
  artists,
  uncredited,
}: {
  artists: ArtistSummary[];
  /** Artworks with no artist credited; shown as a last card. */
  uncredited: { count: number; previews: string[] };
}) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(CHUNK);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [scrollTo, setScrollTo] = useState<number | null>(null);
  const q = useDeferredValue(query.trim().toLowerCase().replace(/^@/, ""));
  const shown = q
    ? artists.filter((a) => a.name.toLowerCase().includes(q) || a.handle?.toLowerCase().includes(q))
    : artists;
  const artworks = artists.reduce((n, a) => n + a.count, 0) + uncredited.count;
  const visible = shown.slice(0, limit);
  // The Uncredited card goes last: after every artist, or in a search for it.
  const showUncredited =
    uncredited.count > 0 && (q ? "uncredited".includes(q) || "unknown".includes(q) : visible.length === shown.length);

  // Coming back from an artist: show the same cards and search as before...
  useEffect(() => {
    let spot: ReturnSpot | null = null;
    try {
      spot = JSON.parse(sessionStorage.getItem(RETURN_KEY) ?? "null");
      sessionStorage.removeItem(RETURN_KEY);
    } catch {}
    if (!spot || Date.now() - spot.at > RETURN_MAX_AGE) return;
    // Restoring state saved outside React, once on mount.
    /* eslint-disable react-hooks/set-state-in-effect */
    setQuery(spot.query);
    setLimit(spot.limit);
    setScrollTo(spot.y);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  // ...then scroll back once those cards are on the page. Cards have a fixed
  // shape, so their positions are right before the thumbnails load. Waits two
  // frames so it runs after the router's own scroll on navigation.
  useEffect(() => {
    if (scrollTo === null) return;
    const id = requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        window.scrollTo(0, scrollTo);
        setScrollTo(null);
      }),
    );
    return () => cancelAnimationFrame(id);
  }, [scrollTo]);

  const remember = (e: React.MouseEvent) => {
    try {
      // The click's own timestamp, as wall-clock time.
      const at = performance.timeOrigin + e.timeStamp;
      const spot: ReturnSpot = { query, limit: visible.length, y: window.scrollY, at };
      sessionStorage.setItem(RETURN_KEY, JSON.stringify(spot));
    } catch {}
  };

  // Show more cards when the end of the list comes near.
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && setLimit((n) => n + CHUNK), {
      rootMargin: "800px",
    });
    io.observe(el);
    return () => io.disconnect();
    // Re-observe after each batch, so a tall screen keeps filling up.
  }, [visible.length]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3 px-1">
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setLimit(CHUNK);
          }}
          placeholder="Search artists"
          aria-label="Search artists"
          className="w-64 max-w-full rounded-md border border-line bg-surface px-3 py-1.5 text-sm placeholder:text-muted focus:border-foreground/40 focus:outline-none"
        />
        <p className="text-sm text-muted">
          {q ? `${shown.length} of ${artists.length} artists` : `${artists.length} artists · ${artworks} artworks`}
        </p>
      </div>

      {shown.length === 0 && !showUncredited ? (
        <p className="px-1 py-8 text-center text-sm text-muted">No artists match “{query}”.</p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,220px),1fr))] gap-1.25">
          {visible.map((a) => (
            <li key={a.id}>
              <Card href={`/artists/${a.id}`} previews={a.previews} count={a.count} onOpen={remember}>
                <span className="block truncate text-sm font-medium">{a.name}</span>
                {a.handle && a.name !== `@${a.handle}` && (
                  <span className="block truncate text-xs text-muted">@{a.handle}</span>
                )}
              </Card>
            </li>
          ))}
          {showUncredited && (
            <li>
              <Card
                href="/artists/uncredited"
                previews={uncredited.previews}
                count={uncredited.count}
                muted
                onOpen={remember}
              >
                <span className="block truncate text-sm font-medium italic text-muted">Uncredited</span>
                <span className="block truncate text-xs text-muted">Original artist unknown</span>
              </Card>
            </li>
          )}
        </ul>
      )}
      <div ref={sentinelRef} aria-hidden />
    </div>
  );
}

function Card({
  href,
  previews,
  count,
  muted = false,
  onOpen,
  children,
}: {
  href: string;
  previews: string[];
  count: number;
  /** Dashed outline: for the Uncredited card, so it doesn't read as an artist. */
  muted?: boolean;
  onOpen: (e: React.MouseEvent) => void;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      onClick={onOpen}
      className={`group block overflow-hidden rounded-md bg-surface focus-visible:outline-2 focus-visible:outline-accent ${
        muted ? "border border-dashed border-line" : ""
      }`}
    >
      <div className="grid aspect-[3/2] grid-cols-3 gap-px bg-background">
        {Array.from({ length: 3 }, (_, i) => {
          const url = previews[i];
          return url ? (
            <img
              key={i}
              src={url}
              alt=""
              loading="lazy"
              className="size-full object-cover transition duration-200 group-hover:brightness-110"
            />
          ) : (
            <div key={i} className="bg-surface" />
          );
        })}
      </div>
      <div className="flex items-baseline justify-between gap-2 px-2.5 py-2">
        <span className="min-w-0">{children}</span>
        <span className="shrink-0 text-xs text-muted">
          {count} {count === 1 ? "artwork" : "artworks"}
        </span>
      </div>
    </Link>
  );
}
