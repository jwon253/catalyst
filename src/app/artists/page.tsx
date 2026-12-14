import type { Metadata } from "next";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { isOwner } from "@/lib/auth";
import { hasSupabaseEnv } from "@/lib/supabase/env";
import { HIDE_HIDDEN_COOKIE } from "@/lib/hide-hidden";
import { loadArtists } from "@/lib/pins/load";
import { ArtistList } from "@/components/artist-list";

export const metadata: Metadata = { title: "Artists · Catalyst" };

async function Artists() {
  if (!hasSupabaseEnv) return <p className="p-8 text-center text-sm text-muted">Supabase isn&apos;t connected yet.</p>;
  const supabase = await createClient();
  const excludeHidden = (await isOwner()) && (await cookies()).get(HIDE_HIDDEN_COOKIE)?.value === "1";
  const res = await loadArtists(supabase, { excludeHidden });
  if ("error" in res) {
    return <p className="p-8 text-center text-sm text-muted">Couldn&apos;t load artists: {res.error}</p>;
  }
  return <ArtistList artists={res.artists} uncredited={res.uncredited} />;
}

function ArtistsSkeleton() {
  return (
    <ul className="mt-12 grid grid-cols-[repeat(auto-fill,minmax(min(100%,220px),1fr))] gap-1.25">
      {Array.from({ length: 12 }, (_, i) => (
        <li key={i} className="aspect-[3/2] animate-pulse rounded-md bg-surface" />
      ))}
    </ul>
  );
}

/** Every credited artist, most artworks first; each links to their artworks. */
export default function ArtistsPage() {
  return (
    <main className="w-full flex-1 px-1 py-2">
      <Suspense fallback={<ArtistsSkeleton />}>
        <Artists />
      </Suspense>
    </main>
  );
}
