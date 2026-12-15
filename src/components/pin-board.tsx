"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CATEGORIES, categoryName } from "@/lib/categories";
import { PIN_SIZE_EVENT, readPinLayout, type PinLayout } from "@/lib/pin-size";
import { loadMorePins } from "@/lib/pins/load-more";
import type { PinCursor, PinFilter } from "@/lib/pins/load";
import type { PinDetails, SavedDetails } from "@/lib/pins/edit";

export type BoardPin = {
  id: string;
  thumbUrl: string;
  fullUrl: string;
  width: number | null;
  height: number | null;
  title: string | null;
  postText: string | null;
  notes: string | null;
  postedAt: string | null;
  hidden: boolean;
  /** Set aside on the Parked tab: hidden from the public and from every other tab. */
  parked: boolean;
  /** Shown first on every board it's on. */
  pinned: boolean;
  /** One of its artist's card covers on the Artists tab. */
  cover: boolean;
  sourceUrl: string | null;
  artistId: string | null;
  artistName: string | null;
  artistHandle: string | null;
  artistUrl: string | null;
  tags: string[];
  categories: string[];
};

type PinPatch = Partial<Pick<BoardPin, "hidden" | "parked" | "pinned" | "cover" | "categories">>;
/** Local copy of any field, shown immediately while the server catches up. */
type PinOverride = Partial<Omit<BoardPin, "id">>;

/* eslint-disable @next/next/no-img-element -- images are served from Supabase Storage */

const GAP = 5; // px between tiles, matches gap-1.25

export function PinBoard({
  pins: firstPage,
  total,
  next,
  category,
  filter,
  artistId,
  canEdit,
}: {
  pins: BoardPin[];
  total: number | null;
  next: PinCursor | null;
  category: string | null;
  filter?: PinFilter;
  artistId?: string;
  canEdit: boolean;
}) {
  const router = useRouter();
  // Pages fetched while scrolling, after the first page the server rendered.
  const [more, setMore] = useState<BoardPin[]>([]);
  const [cursor, setCursor] = useState<PinCursor | null>(next);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const loadingRef = useRef(false);
  // Tracked by id, so the lightbox stays on the same artwork if the list changes.
  const [openId, setOpenId] = useState<string | null>(null);
  const openRef = useRef(false);
  // Edits saved while the lightbox is open; the list catches up when it closes.
  const staleRef = useRef(false);
  // Pins edited so they no longer belong on this board (sorted out of Unsorted,
  // parked, unparked on the Parked tab); dropped from loaded pages on refresh.
  const goneRef = useRef(new Set<string>());
  // Pins removed for good; left out at once.
  const [deleted, setDeleted] = useState<Set<string>>(new Set());
  // Local edits (hidden, categories), shown immediately while the server catches up.
  const [overrides, setOverrides] = useState<Record<string, PinOverride>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);

  const serverPins = useMemo(() => {
    const seen = new Set<string>();
    return [...firstPage, ...more].filter((p) => !deleted.has(p.id) && !seen.has(p.id) && seen.add(p.id));
  }, [firstPage, more, deleted]);
  const pins = serverPins.map((p) => (overrides[p.id] ? { ...p, ...overrides[p.id] } : p));
  const hasMore = cursor !== null;
  const openAt = openId === null ? -1 : pins.findIndex((p) => p.id === openId);
  const open = openAt === -1 ? null : openAt;

  // Re-fetch the list after edits. Pins may drop off here (e.g. once sorted), so
  // this waits until the lightbox is closed: you can tick several categories first.
  const syncList = () => {
    if (openRef.current) {
      staleRef.current = true;
      return;
    }
    staleRef.current = false;
    // The refresh only covers the first page; drop pins that left from the rest.
    const gone = new Set(goneRef.current);
    if (gone.size) setMore((m) => m.filter((p) => !gone.has(p.id)));
    router.refresh();
  };

  const closeLightbox = () => {
    openRef.current = false;
    setOpenId(null);
    if (staleRef.current) syncList();
  };

  const updatePin = async (pin: BoardPin, patch: PinPatch) => {
    const before: PinPatch = {};
    for (const k of Object.keys(patch) as (keyof PinPatch)[]) Object.assign(before, { [k]: pin[k] });
    setSavingId(pin.id);
    setEditError(null);
    setOverrides((o) => ({ ...o, [pin.id]: { ...o[pin.id], ...patch } }));
    try {
      const res = await fetch(`/api/pins/${pin.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? "Couldn't update pin");
      const leaves =
        (filter === "unsorted" && !!patch.categories?.length) ||
        (patch.parked !== undefined && patch.parked !== (filter === "parked"));
      const returns =
        (filter === "unsorted" && patch.categories?.length === 0) ||
        (patch.parked !== undefined && patch.parked === (filter === "parked"));
      if (leaves) goneRef.current.add(pin.id);
      else if (returns) goneRef.current.delete(pin.id);
      syncList();
    } catch (err) {
      setOverrides((o) => ({ ...o, [pin.id]: { ...o[pin.id], ...before } })); // undo
      setEditError(err instanceof Error ? err.message : "Couldn't update pin");
    } finally {
      setSavingId(null);
    }
  };

  /** Permanently removes a parked pin. Resolves to an error message, or null on success. */
  const deletePin = async (pin: BoardPin): Promise<string | null> => {
    setSavingId(pin.id);
    try {
      const res = await fetch(`/api/pins/${pin.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? "Couldn't remove the artwork");
      // Stay in the lightbox on the next artwork, or close it if this was the last.
      const i = pins.findIndex((p) => p.id === pin.id);
      const after = pins[i + 1] ?? pins[i - 1];
      setDeleted((d) => new Set(d).add(pin.id));
      goneRef.current.add(pin.id);
      if (after) setOpenId(after.id);
      else closeLightbox();
      staleRef.current = true;
      if (!after) syncList();
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : "Couldn't remove the artwork";
    } finally {
      setSavingId(null);
    }
  };

  /** Saves edited text details. Resolves to an error message, or null on success. */
  const saveDetails = async (pin: BoardPin, details: PinDetails): Promise<string | null> => {
    setSavingId(pin.id);
    try {
      const res = await fetch(`/api/pins/${pin.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ details }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? "Couldn't save details");
      const d: SavedDetails = json.details;
      const artist = { artistId: d.artistId, artistName: d.artistName, artistHandle: d.artistHandle, artistUrl: d.artistUrl };
      setOverrides((o) => {
        const next = { ...o };
        // Fixing an artist everywhere also updates their other loaded pins.
        if (details.artist.scope === "all" && pin.artistId) {
          for (const p of serverPins) if (p.artistId === pin.artistId) next[p.id] = { ...next[p.id], ...artist };
        }
        next[pin.id] = {
          ...next[pin.id],
          ...artist,
          title: details.title || null,
          postText: details.postText || null,
          notes: details.notes || null,
          sourceUrl: details.sourceUrl || null,
          tags: d.tags,
        };
        return next;
      });
      syncList();
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : "Couldn't save details";
    } finally {
      setSavingId(null);
    }
  };

  const loadMore = useCallback(async () => {
    if (!cursor || loadingRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await loadMorePins(category, cursor, filter, artistId);
      if ("error" in res) throw new Error(res.error);
      setMore((m) => [...m, ...res.pins]);
      setCursor(res.next);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Couldn't load more");
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, [cursor, category, filter, artistId]);

  // Fetch the next page when the bottom of the board comes within ~2 screens.
  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore || loadError) return;
    const io = new IntersectionObserver((entries) => entries[0].isIntersecting && loadMore(), {
      rootMargin: "0px 0px 200% 0px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, loadError, loadMore]);

  // Opening or browsing to one of the last few pins also pulls in the next page.
  const openPin = (i: number) => {
    openRef.current = true;
    setOpenId(pins[i].id);
    if (i >= pins.length - 5 && hasMore) loadMore();
  };

  const { gridRef, columns, rows } = useBoardLayout(pins);

  // `box` is the tile's exact size in rows mode; in columns mode it fills the column.
  const tile = (pin: BoardPin, i: number, box?: { width: number; height: number }) => (
          <figure key={pin.id} className="group relative shrink-0 break-inside-avoid overflow-hidden" style={box}>
            <button
              type="button"
              onClick={() => openPin(i)}
              className="block size-full cursor-zoom-in focus-visible:outline-2 focus-visible:outline-accent"
              aria-label={`Enlarge ${pin.title ?? (pin.artistName ? `artwork by ${pin.artistName}` : "artwork")}`}
            >
              <img
                src={pin.thumbUrl}
                alt={pin.title ?? (pin.artistName ? `Artwork by ${pin.artistName}` : "Artwork")}
                width={pin.width ?? undefined}
                height={pin.height ?? undefined}
                loading="lazy"
                className={`${box ? "h-full object-cover" : "h-auto"} w-full bg-surface transition duration-200 group-hover:scale-[1.02]`}
              />
            </button>
            {canEdit && (
              // Owner-only hide/show toggle, top-left. The icon shows the current
              // state: crossed-out eye = hidden (always shown), open eye = public
              // (shown on hover, and always on touch screens).
              <button
                type="button"
                onClick={() => updatePin(pin, { hidden: !pin.hidden })}
                disabled={savingId === pin.id}
                aria-label={pin.hidden ? "Hidden from public. Show to public" : "Public. Hide from public"}
                title={pin.hidden ? "Hidden: click to show to public" : "Public: click to hide"}
                className={`absolute left-1.5 top-1.5 rounded bg-black/75 p-1 text-white transition hover:bg-black disabled:opacity-50 ${
                  pin.hidden
                    ? ""
                    : "opacity-0 focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
                }`}
              >
                {pin.hidden ? <EyeOffIcon /> : <EyeIcon />}
              </button>
            )}
            {canEdit && (pin.pinned || (artistId && pin.cover)) && (
              <span className="pointer-events-none absolute right-1.5 top-1.5 flex gap-1">
                {artistId && pin.cover && (
                  <span title="Artist card cover" className="rounded bg-black/75 p-1 text-white">
                    <CoverIcon />
                  </span>
                )}
                {pin.pinned && (
                  <span title="Pinned to top" className="rounded bg-black/75 p-1 text-white">
                    <PinIcon />
                  </span>
                )}
              </span>
            )}
            {pin.artistName && (
              // Thin dark outline (stacked text-shadows) keeps white text readable on
              // light artwork without darkening the image itself.
              <figcaption className="absolute bottom-1 left-1.5 right-1.5 truncate text-xs font-semibold text-white [text-shadow:-1px_-1px_0_rgb(0_0_0/0.85),1px_-1px_0_rgb(0_0_0/0.85),-1px_1px_0_rgb(0_0_0/0.85),1px_1px_0_rgb(0_0_0/0.85),0_0_3px_rgb(0_0_0/0.6)]">
                {pin.artistUrl ? (
                  <a href={pin.artistUrl} target="_blank" rel="noreferrer" className="hover:underline">
                    {pin.artistName}
                  </a>
                ) : (
                  pin.artistName
                )}
              </figcaption>
            )}
          </figure>
  );

  return (
    <>
      {/* Until the board is measured (server render, first paint) it falls back
          to CSS columns, kept invisible so the switch to masonry isn't seen. */}
      <div
        ref={gridRef}
        className={
          rows ? "flex flex-col gap-1.25" : columns ? "flex items-start gap-1.25" : "pin-columns opacity-0 [&>figure]:mb-1.25"
        }
      >
        {rows
          ? rows.map((row) => (
              <div key={pins[row.items[0]].id} className="flex gap-1.25">
                {row.items.map((i) => tile(pins[i], i, { width: ratioOf(pins[i]) * row.height, height: row.height }))}
              </div>
            ))
          : columns
            ? columns.map((col, c) => (
                <div key={c} className="flex min-w-0 flex-1 flex-col gap-1.25">
                  {col.map((i) => tile(pins[i], i))}
                </div>
              ))
            : pins.map((pin, i) => tile(pin, i))}
      </div>

      <div ref={sentinelRef} className="flex justify-center py-6 text-sm text-muted">
        {loadError ? (
          <span>
            {loadError}.{" "}
            <button type="button" onClick={() => loadMore()} className="underline hover:text-foreground">
              Try again
            </button>
          </span>
        ) : loading ? (
          "Loading more…"
        ) : !hasMore && pins.length > 0 ? (
          `That's all ${pins.length}.`
        ) : null}
      </div>

      {open !== null && (
        <Lightbox
          pins={pins}
          index={open}
          onIndex={openPin}
          onClose={closeLightbox}
          total={Math.max(total ?? 0, pins.length)}
          hasMore={hasMore}
          canEdit={canEdit}
          onUpdate={updatePin}
          onSaveDetails={saveDetails}
          onDelete={filter === "parked" ? deletePin : undefined}
          artistPage={!!artistId}
          saving={savingId === pins[open].id}
          editError={editError}
        />
      )}
    </>
  );
}

function Lightbox({
  pins,
  index,
  onIndex,
  onClose,
  canEdit,
  onUpdate,
  saving,
  editError,
  onSaveDetails,
  onDelete,
  artistPage,
  total,
  hasMore,
}: {
  pins: BoardPin[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  total: number;
  hasMore: boolean;
  canEdit: boolean;
  onUpdate: (pin: BoardPin, patch: PinPatch) => void;
  saving: boolean;
  editError: string | null;
  onSaveDetails: (pin: BoardPin, details: PinDetails) => Promise<string | null>;
  /** Only on the Parked tab: remove the artwork for good. */
  onDelete?: (pin: BoardPin) => Promise<string | null>;
  /** On an artist's page: offers "Use as cover". */
  artistPage: boolean;
}) {
  const [deleteError, setDeleteError] = useState<{ id: string; message: string } | null>(null);
  const pin = pins[index];
  // Id of the pin whose details form is open (closes when you browse to another pin).
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = canEdit && editingId === pin.id;
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const fullLoaded = loadedUrl === pin.fullUrl;
  // Width / height of the artwork; square if unknown.
  const ratio = pin.width && pin.height ? pin.width / pin.height : 1;

  const prev = useCallback(() => onIndex((index - 1 + pins.length) % pins.length), [index, pins.length, onIndex]);
  // At the last loaded pin, wait for the next page instead of wrapping to the first.
  const next = useCallback(() => {
    if (index + 1 < pins.length) onIndex(index + 1);
    else if (!hasMore) onIndex(0);
  }, [index, pins.length, hasMore, onIndex]);

  // Keyboard: Esc closes, arrows move between pins.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Typing in the details form: arrows move the cursor, Esc cancels the form.
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea")) return;
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft") prev();
      else if (e.key === "ArrowRight") next();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, prev, next]);

  // Lock page scroll and move focus into the dialog while open.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  const posted = pin.postedAt
    ? new Date(pin.postedAt).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })
    : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={pin.title ?? "Artwork"}
      className="fixed inset-0 z-50 flex flex-col bg-black/90 backdrop-blur-sm lg:flex-row"
      onClick={onClose}
    >
      {/* Image area. The image is fitted inside this area (never past it), so on
          phones it can't spill over the details panel below. */}
      <div className="relative min-h-0 flex-1">
        <div className="absolute inset-4 flex [container-type:size] items-center justify-center lg:inset-8">
          <div
            className="relative"
            // Largest box with the artwork's proportions that fits the area.
            style={{
              width: `min(100cqw, calc(100cqh * ${ratio}))`,
              height: `min(100cqh, calc(100cqw / ${ratio}))`,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Thumbnail shows instantly; the full-resolution original fades in over it. */}
            {!fullLoaded && (
              <img src={pin.thumbUrl} alt="" className="absolute inset-0 h-full w-full object-contain blur-[1px]" />
            )}
            <img
              key={pin.fullUrl}
              src={pin.fullUrl}
              alt={pin.title ?? (pin.artistName ? `Artwork by ${pin.artistName}` : "Artwork")}
              onLoad={() => setLoadedUrl(pin.fullUrl)}
              className={`absolute inset-0 h-full w-full object-contain ${fullLoaded ? "" : "opacity-0"}`}
            />
          </div>
        </div>

        {/* Phones: a close button on the image itself, always reachable. */}
        <button
          onClick={onClose}
          aria-label="Close"
          className="absolute right-2 top-2 z-10 flex size-9 items-center justify-center rounded-full bg-black/60 text-2xl leading-none text-white hover:bg-black/80 lg:hidden"
        >
          ×
        </button>

        {pins.length > 1 && (
          <>
            <NavButton side="left" onClick={prev} label="Previous" />
            <NavButton side="right" onClick={next} label="Next" />
          </>
        )}
      </div>

      {/* Details panel */}
      <aside
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[40dvh] shrink-0 flex-col gap-4 overflow-y-auto border-t border-white/10 bg-neutral-950 p-5 text-neutral-100 lg:max-h-none lg:w-80 lg:border-l lg:border-t-0"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {pin.artistName ? (
              <p className="truncate font-medium">{pin.artistName}</p>
            ) : (
              <p className="text-neutral-400">Uncredited</p>
            )}
            {pin.artistHandle && pin.artistName !== `@${pin.artistHandle}` && (
              <p className="truncate text-sm text-neutral-400">@{pin.artistHandle}</p>
            )}
            {posted && <p className="mt-0.5 text-xs text-neutral-500">{posted}</p>}
          </div>
          <button
            ref={closeRef}
            onClick={onClose}
            aria-label="Close"
            className="-mr-1 -mt-1 rounded-lg px-2 py-1 text-xl leading-none text-neutral-400 hover:bg-white/10 hover:text-white"
          >
            ×
          </button>
        </div>

        <div className="flex flex-col gap-2">
          {pin.sourceUrl && (
            <a
              href={pin.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="rounded-lg bg-white px-3 py-2 text-center text-sm font-medium text-black hover:bg-neutral-200"
            >
              View original post ↗
            </a>
          )}
          {pin.artistUrl && (
            <a
              href={pin.artistUrl}
              target="_blank"
              rel="noreferrer"
              className="rounded-lg border border-white/15 px-3 py-2 text-center text-sm hover:bg-white/10"
            >
              Artist profile ↗
            </a>
          )}
          {pin.artistId && !artistPage && (
            <Link
              href={`/artists/${pin.artistId}`}
              className="rounded-lg border border-white/15 px-3 py-2 text-center text-sm hover:bg-white/10"
            >
              More by this artist →
            </Link>
          )}
          <a
            href={pin.fullUrl}
            target="_blank"
            rel="noreferrer"
            className="rounded-lg border border-white/15 px-3 py-2 text-center text-sm hover:bg-white/10"
          >
            Open full size ↗
          </a>
        </div>

        {canEdit && (
          <div className="flex flex-col gap-1.5 rounded-lg border border-white/10 p-3">
            <label className="flex cursor-pointer items-center justify-between gap-3 text-sm">
              <span>
                Hide from public
                <span className="block text-xs text-neutral-500">
                  {pin.hidden ? "Only you can see this pin" : "Visible to everyone"}
                </span>
              </span>
              <input
                type="checkbox"
                checked={pin.hidden}
                disabled={saving}
                onChange={() => onUpdate(pin, { hidden: !pin.hidden })}
                className="size-4 accent-white disabled:opacity-50"
              />
            </label>
            {artistPage && pin.artistId && (
              <label className="flex cursor-pointer items-center justify-between gap-3 border-t border-white/10 pt-1.5 text-sm">
                <span>
                  Use as cover
                  <span className="block text-xs text-neutral-500">
                    {pin.cover ? "Shown on this artist's card" : "Show on the artist's card (up to 3)"}
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={pin.cover}
                  disabled={saving}
                  onChange={() => onUpdate(pin, { cover: !pin.cover })}
                  className="size-4 accent-white disabled:opacity-50"
                />
              </label>
            )}
            <label className="flex cursor-pointer items-center justify-between gap-3 border-t border-white/10 pt-1.5 text-sm">
              <span>
                Pin to top
                <span className="block text-xs text-neutral-500">
                  {pin.pinned ? "Shown first on every tab it's on" : "Keep it above newer artworks"}
                </span>
              </span>
              <input
                type="checkbox"
                checked={pin.pinned}
                disabled={saving}
                onChange={() => onUpdate(pin, { pinned: !pin.pinned })}
                className="size-4 accent-white disabled:opacity-50"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between gap-3 border-t border-white/10 pt-1.5 text-sm">
              <span>
                Park
                <span className="block text-xs text-neutral-500">
                  {pin.parked
                    ? "On the Parked tab only, hidden from the public"
                    : "Set aside on the Parked tab to decide on later"}
                </span>
              </span>
              <input
                type="checkbox"
                checked={pin.parked}
                disabled={saving}
                onChange={() => onUpdate(pin, { parked: !pin.parked })}
                className="size-4 accent-white disabled:opacity-50"
              />
            </label>
            {onDelete && pin.parked && (
              <>
                <button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    if (!window.confirm("Remove this artwork permanently? Its images are deleted too. This can't be undone.")) return;
                    setDeleteError(null);
                    const message = await onDelete(pin);
                    if (message) setDeleteError({ id: pin.id, message });
                  }}
                  className="mt-1 rounded-lg border border-red-500/40 px-3 py-1.5 text-sm text-red-300 hover:bg-red-500/10 disabled:opacity-50"
                >
                  Remove permanently
                </button>
                {deleteError?.id === pin.id && <p className="text-xs text-red-400">{deleteError.message}</p>}
              </>
            )}
          </div>
        )}

        {canEdit ? (
          <div className="flex flex-col gap-2">
            <p className="text-xs uppercase tracking-wide text-neutral-500">Categories</p>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORIES.map((c) => {
                const on = pin.categories.includes(c.slug);
                return (
                  <button
                    key={c.slug}
                    type="button"
                    disabled={saving}
                    aria-pressed={on}
                    onClick={() =>
                      onUpdate(pin, {
                        categories: on
                          ? pin.categories.filter((s) => s !== c.slug)
                          : [...pin.categories, c.slug],
                      })
                    }
                    className={`rounded-full border px-2.5 py-1 text-xs transition disabled:opacity-50 ${
                      on
                        ? "border-white bg-white text-black"
                        : "border-white/20 text-neutral-300 hover:border-white/50"
                    }`}
                  >
                    {c.name}
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          pin.categories.length > 0 && (
            <p className="text-xs text-neutral-400">
              In {pin.categories.map(categoryName).join(", ")}
            </p>
          )
        )}
        {canEdit && editError && <p className="text-xs text-red-400">{editError}</p>}

        {editing ? (
          <DetailsForm
            key={pin.id}
            pin={pin}
            saving={saving}
            onCancel={() => setEditingId(null)}
            onSave={async (details) => {
              const error = await onSaveDetails(pin, details);
              if (!error) setEditingId(null);
              return error;
            }}
          />
        ) : (
          canEdit && (
            <button
              type="button"
              onClick={() => setEditingId(pin.id)}
              className="self-start rounded-lg border border-white/15 px-3 py-1.5 text-sm hover:bg-white/10"
            >
              Edit details
            </button>
          )
        )}
        {!editing && (
          <>
            {pin.title && <p className="text-sm font-medium">{pin.title}</p>}
            {pin.postText && <p className="whitespace-pre-line text-sm text-neutral-300">“{pin.postText}”</p>}
            {pin.notes && (
              <div>
                <p className="text-xs uppercase tracking-wide text-neutral-500">Notes</p>
                <p className="mt-1 whitespace-pre-line text-sm text-neutral-300">{pin.notes}</p>
              </div>
            )}
            {pin.tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {pin.tags.map((t) => (
                  <span key={t} className="rounded-full bg-white/10 px-2 py-0.5 text-xs text-neutral-300">
                    {t}
                  </span>
                ))}
              </div>
            )}
          </>
        )}

        <p className="mt-auto text-xs text-neutral-500">
          {pin.width && pin.height ? `${pin.width}×${pin.height} · ` : ""}
          {total > 1 ? `${index + 1} / ${total} · ← → to browse` : "Esc to close"}
        </p>
      </aside>
    </div>
  );
}

const FIELD =
  "w-full rounded-md border border-white/15 bg-black/40 px-2 py-1.5 text-sm text-neutral-100 placeholder:text-neutral-600 focus:border-white/40 focus:outline-none";

/** Owner-only form for a pin's credit and text. */
function DetailsForm({
  pin,
  saving,
  onSave,
  onCancel,
}: {
  pin: BoardPin;
  saving: boolean;
  onSave: (details: PinDetails) => Promise<string | null>;
  onCancel: () => void;
}) {
  // Name as stored: artistName falls back to "@handle" when there's no name.
  const storedName = pin.artistName && pin.artistName !== `@${pin.artistHandle}` ? pin.artistName : "";
  const [f, setF] = useState({
    name: storedName,
    handle: pin.artistHandle ?? "",
    url: pin.artistUrl ?? "",
    scope: (pin.artistId ? "all" : "this") as "all" | "this",
    title: pin.title ?? "",
    postText: pin.postText ?? "",
    notes: pin.notes ?? "",
    sourceUrl: pin.sourceUrl ?? "",
    tags: pin.tags.join(", "),
  });
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setError(
      await onSave({
        title: f.title,
        postText: f.postText,
        notes: f.notes,
        sourceUrl: f.sourceUrl,
        tags: f.tags.split(",").map((t) => t.trim()).filter(Boolean),
        artist: { name: f.name, handle: f.handle, url: f.url, scope: f.scope },
      }),
    );
  };

  const label = "flex flex-col gap-1 text-xs text-neutral-400";
  return (
    <form
      onSubmit={submit}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onCancel();
        }
      }}
      className="flex flex-col gap-3 rounded-lg border border-white/10 p-3"
    >
      <p className="text-xs uppercase tracking-wide text-neutral-500">Artist</p>
      <label className={label}>
        Name
        <input value={f.name} onChange={set("name")} className={FIELD} maxLength={100} autoFocus />
      </label>
      <label className={label}>
        Handle
        <input value={f.handle} onChange={set("handle")} className={FIELD} maxLength={61} placeholder="@handle" />
      </label>
      <label className={label}>
        Profile link
        <input value={f.url} onChange={set("url")} className={FIELD} type="url" placeholder="https://x.com/…" />
      </label>
      <p className="-mt-1 text-xs text-neutral-500">
        Leave all three empty to mark it Uncredited, e.g. a repost whose original artist is unknown.
      </p>
      {pin.artistId && (
        <fieldset className="flex flex-col gap-1.5 text-xs text-neutral-300">
          <label className="flex items-start gap-2">
            <input type="radio" name="scope" checked={f.scope === "all"} onChange={() => setF((x) => ({ ...x, scope: "all" }))} className="mt-0.5 accent-white" />
            <span>Correct this artist on all their artworks</span>
          </label>
          <label className="flex items-start gap-2">
            <input type="radio" name="scope" checked={f.scope === "this"} onChange={() => setF((x) => ({ ...x, scope: "this" }))} className="mt-0.5 accent-white" />
            <span>
              Credit only this artwork to a different artist
              <span className="block text-neutral-500">Uses an existing artist with that handle, or adds a new one</span>
            </span>
          </label>
        </fieldset>
      )}

      <p className="mt-1 text-xs uppercase tracking-wide text-neutral-500">Artwork</p>
      <label className={label}>
        Title
        <input value={f.title} onChange={set("title")} className={FIELD} maxLength={300} />
      </label>
      <label className={label}>
        Description
        <textarea value={f.postText} onChange={set("postText")} className={FIELD} rows={4} maxLength={5000} />
      </label>
      <label className={label}>
        Notes
        <textarea value={f.notes} onChange={set("notes")} className={FIELD} rows={3} maxLength={5000} placeholder="What to learn from it" />
      </label>
      <label className={label}>
        Original post link
        <input value={f.sourceUrl} onChange={set("sourceUrl")} className={FIELD} type="url" placeholder="https://x.com/…/status/…" />
      </label>
      <label className={label}>
        Tags (comma separated)
        <input value={f.tags} onChange={set("tags")} className={FIELD} placeholder="lighting, forest" />
      </label>

      {error && <p className="text-xs text-red-400">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={saving} className="rounded-lg bg-white px-3 py-1.5 text-sm font-medium text-black hover:bg-neutral-200 disabled:opacity-50">
          {saving ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={onCancel} className="rounded-lg border border-white/15 px-3 py-1.5 text-sm hover:bg-white/10">
          Cancel
        </button>
      </div>
    </form>
  );
}

function NavButton({ side, onClick, label }: { side: "left" | "right"; onClick: () => void; label: string }) {
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      aria-label={label}
      className={`absolute top-1/2 -translate-y-1/2 rounded-full bg-white/10 px-3 py-2 text-2xl leading-none text-white hover:bg-white/20 ${
        side === "left" ? "left-3" : "right-3"
      }`}
    >
      {side === "left" ? "‹" : "›"}
    </button>
  );
}

/** Width / height of a pin, kept within 1:5 and 5:1; unknown sizes count as square. */
function ratioOf(pin: BoardPin) {
  const r = pin.width && pin.height ? pin.width / pin.height : 1;
  return Math.min(5, Math.max(0.2, r));
}

/**
 * Lays out the board in one of two ways, picked in the top bar:
 * - columns (masonry): same width; each pin goes into the currently shortest
 *   column, so appending pins never moves the ones already placed.
 * - rows: same height within a row; pins fill a row until it's as wide as the
 *   board, then the row is scaled to fit exactly. The last row keeps its
 *   target height and only reflows when more pins load.
 * Size follows the thumbnail size from the top bar (--pin-size).
 */
function useBoardLayout(pins: BoardPin[]) {
  const gridRef = useRef<HTMLDivElement>(null);
  // width 0 = not measured yet
  const [box, setBox] = useState<{ width: number; size: number; layout: PinLayout }>({ width: 0, size: 0, layout: "columns" });

  useLayoutEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const measure = () => {
      const size = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--pin-size")) || 280;
      setBox({ width: el.clientWidth, size: Math.min(size, window.innerWidth / 2 - 10), layout: readPinLayout() });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener(PIN_SIZE_EVENT, measure);
    return () => {
      ro.disconnect();
      window.removeEventListener(PIN_SIZE_EVENT, measure);
    };
  }, []);

  const { width, size, layout } = box;

  const columns = useMemo(() => {
    if (!width || layout !== "columns") return null;
    const count = Math.max(2, Math.floor((width + GAP) / (size + GAP)));
    const cols: number[][] = Array.from({ length: count }, () => []);
    const heights = new Array<number>(count).fill(0);
    pins.forEach((pin, i) => {
      let c = 0;
      for (let k = 1; k < count; k++) if (heights[k] < heights[c]) c = k;
      cols[c].push(i);
      // Height relative to column width; unknown sizes count as square.
      heights[c] += (pin.width && pin.height ? pin.height / pin.width : 1) + 0.02;
    });
    return cols;
  }, [pins, width, size, layout]);

  const rows = useMemo(() => {
    if (!width || layout !== "rows") return null;
    const target = Math.round(size * 0.75); // row height for this thumbnail size
    const out: { items: number[]; height: number }[] = [];
    let items: number[] = [];
    let sum = 0; // total width / height of the pins in the current row
    pins.forEach((pin, i) => {
      items.push(i);
      sum += ratioOf(pin);
      const free = width - GAP * (items.length - 1);
      if (sum * target >= free) {
        // Floor so rounding never pushes the row past the board's edge.
        out.push({ items, height: Math.floor((free / sum) * 100) / 100 });
        items = [];
        sum = 0;
      }
    });
    if (items.length) out.push({ items, height: target });
    return out;
  }, [pins, width, size, layout]);

  return { gridRef, columns, rows };
}

const ICON = {
  viewBox: "0 0 24 24",
  className: "size-3.5",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

function CoverIcon() {
  return (
    <svg {...ICON} aria-label="Cover">
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <circle cx="9" cy="9" r="2" />
      <path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21" />
    </svg>
  );
}

function PinIcon() {
  return (
    <svg {...ICON} aria-label="Pinned">
      <path d="M12 17v5" />
      <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
    </svg>
  );
}

function EyeIcon() {
  return (
    <svg {...ICON}>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg {...ICON}>
      <path d="M10.7 5.1A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-2.2 3.2" />
      <path d="M6.6 6.6C3.6 8.6 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6" />
      <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
      <path d="m2 2 20 20" />
    </svg>
  );
}
