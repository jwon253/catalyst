import { createClient } from "@/lib/supabase/server";
import { isOwner } from "@/lib/auth";
import { hasSupabaseEnv, pinImageUrl, supabaseEnvError } from "@/lib/supabase/env";
import { categoryName } from "@/lib/categories";
import { PinBoard, type BoardPin } from "./pin-board";

type PinRow = {
  id: string;
  storage_path: string;
  thumb_path: string | null;
  width: number | null;
  height: number | null;
  title: string | null;
  post_text: string | null;
  notes: string | null;
  posted_at: string | null;
  hidden: boolean;
  source_url: string | null;
  artist: { handle: string | null; display_name: string | null; profile_url: string | null } | null;
  pin_tags: { tag: { name: string } | null }[];
  cats: { board_id: string }[];
};

/** The board grid. With `category`, only pins in that category; without it, every pin (All). */
export async function PinGrid({ category }: { category?: string }) {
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
  const { data: boards, error: boardsError } = await supabase.from("boards").select("id, slug");
  if (boardsError) {
    return <Notice title="Couldn't load categories">{boardsError.message}</Notice>;
  }
  const slugById = new Map(boards.map((b) => [b.id as string, b.slug as string]));
  const boardId = category ? boards.find((b) => b.slug === category)?.id : undefined;
  if (category && !boardId) {
    return (
      <Notice title={`${categoryName(category)} isn't set up yet`}>
        Run the categories SQL from the README in Supabase to create it.
      </Notice>
    );
  }

  const columns = `id, storage_path, thumb_path, width, height, title, post_text, notes, posted_at, hidden, source_url,
       artist:artists(handle, display_name, profile_url),
       pin_tags(tag:tags(name)),
       cats:board_pins(board_id)`;
  // For a category page, an inner join keeps only pins in that board.
  let query = supabase
    .from("pins")
    .select(boardId ? `${columns}, only:board_pins!inner(board_id)` : columns);
  if (boardId) query = query.eq("only.board_id", boardId);

  const { data, error } = await query
    .order("created_at", { ascending: false })
    .limit(200)
    .overrideTypes<PinRow[], { merge: false }>();

  if (error) {
    return <Notice title="Couldn't load pins">{error.message}. Did you run supabase/schema.sql?</Notice>;
  }
  if (!data?.length) {
    return category ? (
      <Notice title={`Nothing in ${categoryName(category)} yet`}>
        {canEdit ? "Add pins here from the Add page, or open any pin and tick this category." : "Check back soon."}
      </Notice>
    ) : (
      <Notice title="No pins yet">Pins you save will show up here.</Notice>
    );
  }

  const pins: BoardPin[] = data.map((p) => ({
    id: p.id,
    thumbUrl: pinImageUrl(p.thumb_path ?? p.storage_path),
    fullUrl: pinImageUrl(p.storage_path),
    width: p.width,
    height: p.height,
    title: p.title,
    postText: p.post_text,
    notes: p.notes,
    postedAt: p.posted_at,
    hidden: p.hidden,
    sourceUrl: p.source_url,
    artistName: p.artist?.display_name || (p.artist?.handle ? `@${p.artist.handle}` : null),
    artistHandle: p.artist?.handle ?? null,
    artistUrl: p.artist?.profile_url ?? null,
    tags: p.pin_tags.map((t) => t.tag?.name).filter((n): n is string => !!n),
    categories: p.cats.map((c) => slugById.get(c.board_id)).filter((s): s is string => !!s),
  }));

  return <PinBoard pins={pins} canEdit={canEdit} />;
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
    <div className="columns-2 gap-1.25 sm:columns-3 lg:columns-4 2xl:columns-6">
      {heights.map((h, i) => (
        <div key={i} className="mb-1.25 animate-pulse bg-surface" style={{ height: h }} />
      ))}
    </div>
  );
}
