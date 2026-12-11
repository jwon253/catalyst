import { createClient } from "@/lib/supabase/server";
import { isOwner } from "@/lib/auth";
import { hasSupabaseEnv, supabaseEnvError } from "@/lib/supabase/env";
import { loadBoards, loadPins } from "@/lib/pins/load";
import { categoryName } from "@/lib/categories";
import { PinBoard } from "./pin-board";

/**
 * The board grid. With `category`, only pins in that category; with
 * `hiddenOnly`, only hidden pins (owner's Hidden page); otherwise every pin (All).
 */
export async function PinGrid({ category, hiddenOnly = false }: { category?: string; hiddenOnly?: boolean }) {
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
  const page = await loadPins(supabase, { boardId, hiddenOnly, slugById, withTotal: true });
  if ("error" in page) {
    return <Notice title="Couldn't load pins">{page.error}. Did you run supabase/schema.sql?</Notice>;
  }
  if (!page.pins.length) {
    if (hiddenOnly) {
      return <Notice title="No hidden artworks">Artworks you hide from the public will show up here.</Notice>;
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
      // Remount when the category changes so loaded pages don't carry over.
      key={hiddenOnly ? "hidden" : (category ?? "all")}
      pins={page.pins}
      total={page.total}
      next={page.next}
      category={category ?? null}
      hiddenOnly={hiddenOnly}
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
