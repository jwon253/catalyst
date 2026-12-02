"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CATEGORIES, categoryName } from "@/lib/categories";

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
  sourceUrl: string | null;
  artistName: string | null;
  artistHandle: string | null;
  artistUrl: string | null;
  tags: string[];
  categories: string[];
};

type PinPatch = Partial<Pick<BoardPin, "hidden" | "categories">>;

/* eslint-disable @next/next/no-img-element -- images are served from Supabase Storage */

export function PinBoard({ pins: serverPins, canEdit }: { pins: BoardPin[]; canEdit: boolean }) {
  const router = useRouter();
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  // Local edits (hidden, categories), shown immediately while the server catches up.
  const [overrides, setOverrides] = useState<Record<string, PinPatch>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);

  const pins = serverPins.map((p) => (overrides[p.id] ? { ...p, ...overrides[p.id] } : p));
  // A pin can drop off a category page after an edit; close rather than point past the end.
  const open = openIndex !== null && openIndex < pins.length ? openIndex : null;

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
      router.refresh();
    } catch (err) {
      setOverrides((o) => ({ ...o, [pin.id]: { ...o[pin.id], ...before } })); // undo
      setEditError(err instanceof Error ? err.message : "Couldn't update pin");
    } finally {
      setSavingId(null);
    }
  };

  return (
    <>
      <div className="columns-2 gap-1.25 sm:columns-3 lg:columns-4 2xl:columns-6">
        {pins.map((pin, i) => (
          <figure key={pin.id} className="group relative mb-1.25 break-inside-avoid overflow-hidden">
            <button
              type="button"
              onClick={() => setOpenIndex(i)}
              className="block w-full cursor-zoom-in focus-visible:outline-2 focus-visible:outline-accent"
              aria-label={`Enlarge ${pin.title ?? (pin.artistName ? `artwork by ${pin.artistName}` : "artwork")}`}
            >
              <img
                src={pin.thumbUrl}
                alt={pin.title ?? (pin.artistName ? `Artwork by ${pin.artistName}` : "Artwork")}
                width={pin.width ?? undefined}
                height={pin.height ?? undefined}
                loading="lazy"
                className="h-auto w-full bg-surface transition duration-200 group-hover:scale-[1.02]"
              />
            </button>
            {canEdit && pin.hidden && (
              <span className="pointer-events-none absolute left-2 top-2 rounded bg-black/75 px-1.5 py-0.5 text-[11px] font-medium text-white">
                Hidden
              </span>
            )}
            {pin.artistName && (
              // Thin dark outline (stacked text-shadows) keeps white text readable on
              // light artwork without darkening the image itself.
              <figcaption className="absolute bottom-2 left-2.5 right-2.5 truncate text-xs font-semibold text-white [text-shadow:-1px_-1px_0_rgb(0_0_0/0.85),1px_-1px_0_rgb(0_0_0/0.85),-1px_1px_0_rgb(0_0_0/0.85),1px_1px_0_rgb(0_0_0/0.85),0_0_3px_rgb(0_0_0/0.6)]">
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
        ))}
      </div>

      {open !== null && (
        <Lightbox
          pins={pins}
          index={open}
          onIndex={setOpenIndex}
          onClose={() => setOpenIndex(null)}
          canEdit={canEdit}
          onUpdate={updatePin}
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
}: {
  pins: BoardPin[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  canEdit: boolean;
  onUpdate: (pin: BoardPin, patch: PinPatch) => void;
  saving: boolean;
  editError: string | null;
}) {
  const pin = pins[index];
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const fullLoaded = loadedUrl === pin.fullUrl;

  const prev = useCallback(() => onIndex((index - 1 + pins.length) % pins.length), [index, pins.length, onIndex]);
  const next = useCallback(() => onIndex((index + 1) % pins.length), [index, pins.length, onIndex]);

  // Keyboard: Esc closes, arrows move between pins.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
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
      {/* Image area */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center p-4 lg:p-8">
        <div className="relative max-h-full max-w-full" onClick={(e) => e.stopPropagation()}>
          {/* Thumbnail shows instantly; the full-resolution original fades in over it. */}
          {!fullLoaded && (
            <img
              src={pin.thumbUrl}
              alt=""
              className="max-h-[calc(100dvh-12rem)] max-w-full object-contain blur-[1px] lg:max-h-[calc(100dvh-4rem)]"
            />
          )}
          <img
            key={pin.fullUrl}
            src={pin.fullUrl}
            alt={pin.title ?? (pin.artistName ? `Artwork by ${pin.artistName}` : "Artwork")}
            onLoad={() => setLoadedUrl(pin.fullUrl)}
            className={
              fullLoaded
                ? "max-h-[calc(100dvh-12rem)] max-w-full object-contain lg:max-h-[calc(100dvh-4rem)]"
                : "absolute inset-0 h-full w-full object-contain opacity-0"
            }
          />
        </div>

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
            {pin.artistName && <p className="truncate font-medium">{pin.artistName}</p>}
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

        <p className="mt-auto text-xs text-neutral-500">
          {pin.width && pin.height ? `${pin.width}×${pin.height} · ` : ""}
          {pins.length > 1 ? `${index + 1} / ${pins.length} · ← → to browse` : "Esc to close"}
        </p>
      </aside>
    </div>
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
