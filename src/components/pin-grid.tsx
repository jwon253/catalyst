import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { HIDE_HIDDEN_COOKIE } from "@/lib/hide-hidden";
import { isOwner } from "@/lib/auth";
import { hasSupabaseEnv, supabaseEnvError } from "@/lib/supabase/env";
import { loadBoards, loadPins, type PinFilter } from "@/lib/pins/load";
import { categoryName } from "@/lib/categories";
import { PinBoard } from "./pin-board";

/**
 * The board grid. With `category`, only pins in that category; with `filter`,
 * only hidden or unsorted pins; otherwise every pin (All).
 */
export async function PinGrid({
  category,
  filter,
  artistId,
}: {
  category?: string;
  filter?: PinFilter;
  /** Only this artist's artworks (the artist's page). */
  artistId?: string;
}) {
  if (!hasSupabaseEnv) {
    return (
      <Notice title="Supabase isn't connected yet">
        {supabaseEnvError} Locally, set it in <code>.env.local</code>; on Vercel, under Settings →
        Environment Variables, then redeploy. Steps are in the README.
      </Notice>
    );
  }

  const supabase = await createClient();
  const canEdit = await isOwner();

  // Category rows: board id <-> slug.
  const b = await loadBoards(supabase);
  if ("error" in b) {
    return <Notice title="Couldn't load categories">{b.error}</Notice>;
  }
  const slugById = new Map(b.boards.map((x) => [x.id, x.slug]));
  const boardId = category ? b.boards.find((x) => x.slug === category)?.id : undefined;
  if (category && !boardId) {
    return (
      <Notice title={`${categoryName(category)} isn't set up yet`}>
        Run the categories SQL from the README in Supabase to create it.
      </Notice>
    );
  }

  // First page only; the board fetches the rest as you scroll.
  // Only matters to the owner: visitors never receive hidden pins anyway.
  const excludeHidden = canEdit && (await cookies()).get(HIDE_HIDDEN_COOKIE)?.value === "1";
  const page = await loadPins(supabase, { boardId, artistId, filter, slugById, withTotal: true, excludeHidden });
  if ("error" in page) {
    return <Notice title="Couldn't load pins">{page.error}. Did you run supabase/schema.sql?</Notice>;
  }
  if (!page.pins.length) {
    if (filter === "unsorted") {
      return <Notice title="Nothing to sort">Every artwork is in a category.</Notice>;
    }
    if (filter === "uncredited") {
      return <Notice title="Every artwork is credited">Artworks with no artist will show up here.</Notice>;
    }
    if (filter === "parked") {
      return (
        <Notice title="Nothing parked">
          Park artworks you&apos;re not sure about from their details panel. They&apos;ll wait here, hidden from the
          public, until you put them back or remove them.
        </Notice>
      );
    }
    if (filter === "hidden") {
      return <Notice title="No hidden artworks">Artworks you hide from the public will show up here.</Notice>;
    }
    if (artistId) {
      return <Notice title="No artworks to show">This artist&apos;s artworks are all parked or hidden.</Notice>;
    }
    return category ? (
      <Notice title={`Nothing in ${categoryName(category)} yet`}>
        {canEdit ? "Add pins here from the Add page, or open any pin and tick this category." : "Check back soon."}
      </Notice>
    ) : (
      <Notice title="No pins yet">Pins you save will show up here.</Notice>
    );
  }

  return (
    <PinBoard
      // Remount when the category or hidden setting changes so loaded pages don't carry over.
      key={`${artistId ?? filter ?? category ?? "all"}:${excludeHidden}`}
      pins={page.pins}
      total={page.total}
      next={page.next}
      category={category ?? null}
      filter={filter}
      artistId={artistId}
      canEdit={canEdit}
    />
  );
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto mt-16 max-w-md rounded-xl border border-line bg-surface p-6 text-center">
      <h2 className="font-medium">{title}</h2>
      <p className="mt-2 text-sm text-muted [&_code]:rounded [&_code]:bg-background [&_code]:px-1">{children}</p>
    </div>
  );
}

export function PinGridSkeleton() {
  const heights = [220, 320, 260, 180, 300, 240, 200, 280];
  return (
    <div className="pin-columns">
      {heights.map((h, i) => (
        <div key={i} className="mb-1.25 animate-pulse bg-surface" style={{ height: h }} />
      ))}
    </div>
  );
}
