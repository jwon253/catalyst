import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { hasSupabaseEnv } from "@/lib/supabase/env";
import { loadArtist } from "@/lib/pins/load";
import { PinGrid, PinGridSkeleton } from "@/components/pin-grid";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const metadata: Metadata = { title: "Artist · Catalyst" };

/** Reads the URL inside <Suspense>, so the skeleton shows instantly on navigation. */
async function ArtistBoard({ params }: Pick<PageProps<"/artists/[id]">, "params">) {
  const { id } = await params;
  if (!UUID_RE.test(id) || !hasSupabaseEnv) notFound();
  // RLS hides hidden artists from visitors, so they get a 404 too.
  const res = await loadArtist(await createClient(), id);
  if ("error" in res) throw new Error(res.error);
  if (!res.artist) notFound();
  const { artist } = res;

  return (
    <>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-1 pb-2.5 pt-1">
        <Link href="/artists" className="text-sm text-muted hover:text-foreground">
          ← Artists
        </Link>
        <h1 className="text-lg font-semibold">{artist.name}</h1>
        {artist.handle && artist.name !== `@${artist.handle}` && (
          <span className="text-sm text-muted">@{artist.handle}</span>
        )}
        {artist.url && (
          <a href={artist.url} target="_blank" rel="noreferrer" className="text-sm text-muted underline hover:text-foreground">
            Profile ↗
          </a>
        )}
      </div>
      <PinGrid artistId={artist.id} />
    </>
  );
}

/** One artist's artworks, newest first. */
export default function ArtistPage({ params }: PageProps<"/artists/[id]">) {
  return (
    <main className="w-full flex-1 px-1 py-1.5">
      <Suspense fallback={<PinGridSkeleton />}>
        <ArtistBoard params={params} />
      </Suspense>
    </main>
  );
}
