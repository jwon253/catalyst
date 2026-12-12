"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { CATEGORIES, categoryHref } from "@/lib/categories";
import type { ExtractResult } from "@/lib/extract/types";
import {
  IMAGE_EXT,
  normaliseTag,
  type SavePinsRequest,
  type SavePinsResponse,
  type TagOrigin,
} from "@/lib/pins/types";

const MAX_FILE_MB = 30;

type DraftImage = {
  key: string;
  preview: string;      // what we show in the browser
  remoteUrl?: string;   // server downloads this
  file?: File;          // browser uploads this
  width?: number;
  height?: number;
  index: number;
  selected: boolean;
};

type Draft = {
  via?: string;
  sourceUrl: string;
  sourcePlatform: string;
  sourcePostId?: string;
  postedAt?: string;
  postText: string;
  title: string;
  artist: {
    platform: string;
    platformUserId?: string;
    handle: string;
    displayName: string;
    profileUrl: string;
    avatarUrl?: string;
  };
  images: DraftImage[];
  tags: { name: string; origin: TagOrigin }[];
  categories: string[];
  notes: string;
  hidden: boolean;
};

const emptyDraft = (): Draft => ({
  sourceUrl: "",
  sourcePlatform: "upload",
  postText: "",
  title: "",
  artist: { platform: "x", handle: "", displayName: "", profileUrl: "" },
  images: [],
  tags: [],
  categories: [],
  notes: "",
  hidden: false,
});

/** Smaller twimg variant for previews; the full-size one is what gets saved. */
const previewOf = (url: string) => url.replace("name=orig", "name=small");

function draftFromExtract(r: ExtractResult): Draft {
  const only = r.selectedIndex !== undefined && r.images.length > 1 ? r.selectedIndex : undefined;
  return {
    via: r.via,
    sourceUrl: r.sourceUrl,
    sourcePlatform: r.sourcePlatform,
    sourcePostId: r.sourcePostId,
    postedAt: r.postedAt,
    postText: r.postText ?? "",
    title: r.title ?? "",
    artist: {
      platform: r.artist?.platform ?? (r.sourcePlatform === "x" ? "x" : "other"),
      platformUserId: r.artist?.platformUserId,
      handle: r.artist?.handle ?? "",
      displayName: r.artist?.displayName ?? "",
      profileUrl: r.artist?.profileUrl ?? "",
      avatarUrl: r.artist?.avatarUrl,
    },
    images: r.images.map((img, i) => ({
      key: `remote-${i}`,
      preview: previewOf(img.url),
      remoteUrl: img.url,
      width: img.width,
      height: img.height,
      index: i,
      selected: only === undefined || only === i,
    })),
    tags: r.tags.map((name) => ({ name, origin: "source" as const })),
    categories: [],
    notes: "",
    hidden: false,
  };
}

const isUrl = (s: string) => /^https?:\/\/\S+$/i.test(s.trim());
const isTyping = (el: Element | null) =>
  !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || (el as HTMLElement).isContentEditable);

/** Frees browser memory used by local file previews. */
const revoke = (d: Draft | null) =>
  d?.images.forEach((img) => img.file && URL.revokeObjectURL(img.preview));

export function AddPin() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState<"extracting" | "saving" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const reset = () => {
    revoke(draft);
    setDraft(null);
    setUrl("");
    setError(null);
    setNotice(null);
  };

  const extract = useCallback(async (link: string) => {
    setBusy("extracting");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: link.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Couldn't read that link");
      const next = draftFromExtract(data as ExtractResult);
      setDraft((prev) => {
        revoke(prev);
        return next;
      });
      if (!next.images.length) {
        setNotice("Couldn't fetch the images automatically. The credit is filled in: drop or paste the image file to add it.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't read that link");
    } finally {
      setBusy(null);
    }
  }, []);

  const addFiles = useCallback((files: FileList | File[]) => {
    const list = Array.from(files);
    const ok = list.filter((f) => IMAGE_EXT[f.type] && f.size <= MAX_FILE_MB * 1024 * 1024);
    if (ok.length < list.length) {
      setError(`Some files were skipped: only JPG, PNG, WebP, GIF or AVIF up to ${MAX_FILE_MB} MB.`);
    } else {
      setError(null);
    }
    if (!ok.length) return;

    setDraft((prev) => {
      const base = prev ?? emptyDraft();
      const start = base.images.length;
      const added: DraftImage[] = ok.map((file, i) => ({
        key: `file-${Date.now()}-${i}`,
        preview: URL.createObjectURL(file),
        file,
        index: start + i,
        selected: true,
      }));
      return { ...base, images: [...base.images, ...added] };
    });
    setNotice(null);
  }, []);

  // Ctrl+V anywhere: image -> add it; link -> fetch it.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
      if (files.length) {
        e.preventDefault();
        addFiles(files);
        return;
      }
      const text = e.clipboardData?.getData("text") ?? "";
      if (!isTyping(document.activeElement) && isUrl(text)) {
        e.preventDefault();
        setUrl(text.trim());
        extract(text);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [addFiles, extract]);

  const update = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const updateArtist = (patch: Partial<Draft["artist"]>) =>
    setDraft((d) => (d ? { ...d, artist: { ...d.artist, ...patch } } : d));

  const save = async () => {
    if (!draft) return;
    const chosen = draft.images.filter((i) => i.selected);
    if (!chosen.length) {
      setError("Select at least one image.");
      return;
    }
    setBusy("saving");
    setError(null);
    try {
      // Local files go straight from the browser to Storage (no size limit on our server).
      const supabase = createClient();
      const images: SavePinsRequest["images"] = [];
      for (const img of chosen) {
        if (img.file) {
          const path = `originals/${crypto.randomUUID()}.${IMAGE_EXT[img.file.type]}`;
          const { error: upErr } = await supabase.storage
            .from("pins")
            .upload(path, img.file, { contentType: img.file.type, cacheControl: "31536000" });
          if (upErr) throw new Error(`Upload failed: ${upErr.message}`);
          images.push({ uploadedPath: path, index: img.index });
        } else if (img.remoteUrl) {
          images.push({ remoteUrl: img.remoteUrl, index: img.index });
        }
      }

      const a = draft.artist;
      const handle = a.handle.trim().replace(/^@/, "");
      const body: SavePinsRequest = {
        images,
        artist:
          handle || a.displayName.trim()
            ? {
                platform: a.platform,
                platformUserId: a.platformUserId,
                handle: handle || undefined,
                displayName: a.displayName.trim() || undefined,
                profileUrl:
                  a.profileUrl.trim() || (a.platform === "x" && handle ? `https://x.com/${handle}` : undefined),
                avatarUrl: a.avatarUrl,
              }
            : null,
        sourceUrl: draft.sourceUrl.trim() || undefined,
        sourcePlatform: draft.sourcePlatform,
        sourcePostId: draft.sourcePostId,
        title: draft.title.trim() || undefined,
        postText: draft.postText.trim() || undefined,
        notes: draft.notes.trim() || undefined,
        postedAt: draft.postedAt,
        tags: draft.tags,
        categories: draft.categories,
        hidden: draft.hidden,
      };

      const res = await fetch("/api/pins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Save failed");
      const result = data as SavePinsResponse;

      if (!result.saved.length) {
        throw new Error(result.skipped.map((s) => s.reason).join(" · ") || "Nothing was saved");
      }
      // Next 16 keeps this page's state alive when you navigate away, so clear
      // everything now or the old post reappears the next time you open Add.
      if (result.warning) window.alert(`Saved, but: ${result.warning}`);
      // Land where the new pin is visible: its first category, else Unsorted.
      const destination = draft.categories[0] ? categoryHref(draft.categories[0]) : "/unsorted";
      revoke(draft);
      setDraft(null);
      setUrl("");
      setNotice(null);
      setBusy(null);
      router.push(destination);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
      setBusy(null);
    }
  };

  return (
    <div
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
      }}
      className="relative"
    >
      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-20 flex items-center justify-center bg-background/80 backdrop-blur-sm">
          <p className="rounded-xl border-2 border-dashed border-accent px-8 py-6 text-lg">Drop images to add</p>
        </div>
      )}

      <h1 className="text-2xl font-semibold tracking-tight">Add to Catalyst</h1>
      <p className="mt-1 text-sm text-muted">
        Paste a link (X, or any page with an image), paste an image with Ctrl+V, or drop files anywhere.
      </p>

      {/* Link + file inputs */}
      <form
        className="mt-5 flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (isUrl(url)) extract(url);
          else setError("That doesn't look like a link.");
        }}
      >
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://x.com/artist/status/…"
          className="flex-1 rounded-lg border border-line bg-surface px-3 py-2 outline-none focus:border-accent"
        />
        <div className="flex gap-2">
          <button
            disabled={busy !== null || !url.trim()}
            className="rounded-lg bg-foreground px-4 py-2 font-medium text-background disabled:opacity-50"
          >
            {busy === "extracting" ? "Fetching…" : "Fetch"}
          </button>
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            className="rounded-lg border border-line px-4 py-2 hover:bg-surface"
          >
            Choose files
          </button>
          <input
            ref={fileInput}
            type="file"
            accept={Object.keys(IMAGE_EXT).join(",")}
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files) addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>
      </form>

      {error && <p className="mt-3 text-sm text-red-500">{error}</p>}
      {notice && <p className="mt-3 text-sm text-amber-500">{notice}</p>}

      {!draft && !busy && (
        <div className="mt-8 rounded-xl border-2 border-dashed border-line p-12 text-center text-sm text-muted">
          Nothing to preview yet.
        </div>
      )}

      {draft && (
        <div className="mt-8 grid gap-8 md:grid-cols-[1fr_340px]">
          {/* Images */}
          <section>
            <div className="mb-2 flex items-center justify-between text-sm text-muted">
              <span>
                {draft.images.filter((i) => i.selected).length} of {draft.images.length} selected
              </span>
              {draft.via && <span className="text-xs">via {draft.via}</span>}
            </div>
            {draft.images.length === 0 ? (
              <div className="rounded-xl border-2 border-dashed border-line p-10 text-center text-sm text-muted">
                Drop or paste the image here
              </div>
            ) : (
              <div className="columns-2 gap-3">
                {draft.images.map((img) => (
                  <label key={img.key} className="relative mb-3 block cursor-pointer break-inside-avoid">
                    {/* eslint-disable-next-line @next/next/no-img-element -- remote/blob previews */}
                    <img
                      src={img.preview}
                      alt=""
                      referrerPolicy="no-referrer"
                      className={`w-full rounded-xl transition ${img.selected ? "" : "opacity-35"}`}
                    />
                    <input
                      type="checkbox"
                      checked={img.selected}
                      onChange={(e) =>
                        update({
                          images: draft.images.map((i) =>
                            i.key === img.key ? { ...i, selected: e.target.checked } : i,
                          ),
                        })
                      }
                      className="absolute left-2 top-2 size-5 accent-accent"
                    />
                    {img.width && img.height && (
                      <span className="absolute bottom-2 right-2 rounded bg-black/60 px-1.5 py-0.5 text-xs text-white">
                        {img.width}×{img.height}
                      </span>
                    )}
                  </label>
                ))}
              </div>
            )}
          </section>

          {/* Details */}
          <section className="flex flex-col gap-4">
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">Artist</legend>
              <div className="flex items-center gap-3">
                {draft.artist.avatarUrl && (
                  // eslint-disable-next-line @next/next/no-img-element -- remote avatar
                  <img src={draft.artist.avatarUrl} alt="" referrerPolicy="no-referrer" className="size-10 rounded-full" />
                )}
                <Field
                  label="Name"
                  value={draft.artist.displayName}
                  onChange={(v) => updateArtist({ displayName: v })}
                />
              </div>
              <div className="flex gap-2">
                <select
                  value={draft.artist.platform}
                  onChange={(e) => updateArtist({ platform: e.target.value, platformUserId: undefined })}
                  className="rounded-lg border border-line bg-surface px-2 text-sm"
                  aria-label="Platform"
                >
                  <option value="x">X</option>
                  <option value="web">Web</option>
                  <option value="other">Other</option>
                </select>
                <Field
                  label="Handle"
                  value={draft.artist.handle}
                  placeholder="@handle"
                  // A different handle means a different person: drop the stored id/avatar.
                  onChange={(v) => updateArtist({ handle: v, platformUserId: undefined, avatarUrl: undefined, profileUrl: "" })}
                />
              </div>
            </fieldset>

            <Field
              label="Source link"
              value={draft.sourceUrl}
              placeholder="Where you found it"
              onChange={(v) => update({ sourceUrl: v })}
            />
            {draft.postText && (
              <p className="rounded-lg bg-surface px-3 py-2 text-sm text-muted">“{draft.postText}”</p>
            )}

            <div className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium">Categories</span>
              <div className="flex flex-wrap gap-1.5">
                {CATEGORIES.map((c) => {
                  const on = draft.categories.includes(c.slug);
                  return (
                    <button
                      key={c.slug}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        update({
                          categories: on
                            ? draft.categories.filter((s) => s !== c.slug)
                            : [...draft.categories, c.slug],
                        })
                      }
                      className={`rounded-full border px-2.5 py-1 text-xs transition ${
                        on ? "border-foreground bg-foreground text-background" : "border-line text-muted hover:text-foreground"
                      }`}
                    >
                      {c.name}
                    </button>
                  );
                })}
              </div>
              <span className="text-xs text-muted">Every pin also shows on All. With no category, it goes to Unsorted.</span>
            </div>

            <TagInput tags={draft.tags} onChange={(tags) => update({ tags })} />

            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">Notes</span>
              <textarea
                value={draft.notes}
                onChange={(e) => update({ notes: e.target.value })}
                rows={3}
                placeholder="What do you want to learn from this?"
                className="rounded-lg border border-line bg-surface px-3 py-2 outline-none focus:border-accent"
              />
            </label>

            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={draft.hidden}
                onChange={(e) => update({ hidden: e.target.checked })}
                className="accent-accent"
              />
              Hide from public (only you can see it)
            </label>

            <div className="flex gap-2">
              <button
                onClick={save}
                disabled={busy !== null || !draft.images.some((i) => i.selected)}
                className="flex-1 rounded-lg bg-foreground px-4 py-2 font-medium text-background disabled:opacity-50"
              >
                {busy === "saving" ? "Saving…" : "Save"}
              </button>
              <button
                onClick={reset}
                disabled={busy !== null}
                className="rounded-lg border border-line px-4 py-2 hover:bg-surface disabled:opacity-50"
              >
                Clear
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="flex flex-1 flex-col gap-1 text-sm">
      <span className="sr-only">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder ?? label}
        className="w-full rounded-lg border border-line bg-surface px-3 py-2 outline-none focus:border-accent"
      />
    </label>
  );
}

function TagInput({
  tags,
  onChange,
}: {
  tags: Draft["tags"];
  onChange: (tags: Draft["tags"]) => void;
}) {
  const [text, setText] = useState("");

  const add = (raw: string) => {
    const names = raw.split(",").map(normaliseTag).filter(Boolean);
    const have = new Set(tags.map((t) => t.name));
    const fresh = names.filter((n) => !have.has(n)).map((name) => ({ name, origin: "manual" as const }));
    if (fresh.length) onChange([...tags, ...fresh]);
    setText("");
  };

  return (
    <div className="flex flex-col gap-1 text-sm">
      <span className="font-medium">Tags</span>
      <div className="flex flex-wrap gap-1.5 rounded-lg border border-line bg-surface p-2 focus-within:border-accent">
        {tags.map((t) => (
          <span
            key={t.name}
            title={t.origin === "source" ? "From the source post" : undefined}
            className="flex items-center gap-1 rounded-full bg-background px-2 py-0.5 text-xs"
          >
            {t.origin === "source" && <span className="text-muted">#</span>}
            {t.name}
            <button
              type="button"
              onClick={() => onChange(tags.filter((x) => x.name !== t.name))}
              className="text-muted hover:text-foreground"
              aria-label={`Remove ${t.name}`}
            >
              ×
            </button>
          </span>
        ))}
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              add(text);
            } else if (e.key === "Backspace" && !text && tags.length) {
              onChange(tags.slice(0, -1));
            }
          }}
          onBlur={() => text && add(text)}
          placeholder={tags.length ? "" : "gesture, lineart, lighting…"}
          className="min-w-24 flex-1 bg-transparent px-1 outline-none"
        />
      </div>
    </div>
  );
}
