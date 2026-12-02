import type { ExtractResult } from "./types";

const TWEET_RE =
  /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter|fxtwitter|vxtwitter|fixupx)\.com\/([^/?#]+)\/status\/(\d+)(?:\/photo\/(\d))?/i;

export function parseTweetUrl(url: string) {
  const m = url.match(TWEET_RE);
  if (!m) return null;
  return {
    handle: m[1] === "i" ? undefined : m[1],
    id: m[2],
    photoIndex: m[3] ? Number(m[3]) - 1 : undefined,
  };
}

/** pbs.twimg.com/media/ABC.jpg -> pbs.twimg.com/media/ABC?format=jpg&name=orig */
export function toOrigImageUrl(mediaUrl: string) {
  const m = mediaUrl.match(/^(https:\/\/pbs\.twimg\.com\/media\/[^.?]+)\.(\w+)/);
  return m ? `${m[1]}?format=${m[2]}&name=orig` : mediaUrl;
}

// Token formula used by Vercel's react-tweet for the syndication endpoint.
function syndicationToken(id: string) {
  return ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, "");
}

const TIMEOUT = 8000;

/* eslint-disable @typescript-eslint/no-explicit-any -- external, untyped JSON */

async function fromSyndication(id: string): Promise<Omit<ExtractResult, "selectedIndex"> | null> {
  const res = await fetch(
    `https://cdn.syndication.twimg.com/tweet-result?id=${id}&token=${syndicationToken(id)}`,
    { signal: AbortSignal.timeout(TIMEOUT) },
  );
  if (!res.ok) return null;
  const t: any = await res.json();
  if (!t?.user) return null;

  const handle: string = t.user.screen_name;
  return {
    sourceUrl: `https://x.com/${handle}/status/${id}`,
    sourcePlatform: "x",
    sourcePostId: id,
    artist: {
      platform: "x",
      platformUserId: t.user.id_str,
      handle,
      displayName: t.user.name,
      profileUrl: `https://x.com/${handle}`,
      avatarUrl: t.user.profile_image_url_https?.replace("_normal", "_400x400"),
    },
    // Strip the trailing t.co link X appends for attached media.
    postText: (t.text ?? "").replace(/\s*https:\/\/t\.co\/\w+\s*$/, "").trim() || undefined,
    postedAt: t.created_at,
    images: (t.mediaDetails ?? [])
      .filter((d: any) => d.type === "photo")
      .map((d: any) => ({
        url: toOrigImageUrl(d.media_url_https),
        width: d.original_info?.width,
        height: d.original_info?.height,
      })),
    tags: (t.entities?.hashtags ?? []).map((h: any) => String(h.text).toLowerCase()),
    via: "x-syndication",
  };
}

async function fromFxTwitter(handle: string, id: string): Promise<Omit<ExtractResult, "selectedIndex"> | null> {
  const res = await fetch(`https://api.fxtwitter.com/${handle}/status/${id}`, {
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!res.ok) return null;
  const { tweet }: any = await res.json();
  if (!tweet?.author) return null;

  const h: string = tweet.author.screen_name;
  return {
    sourceUrl: `https://x.com/${h}/status/${id}`,
    sourcePlatform: "x",
    sourcePostId: id,
    artist: {
      platform: "x",
      platformUserId: tweet.author.id,
      handle: h,
      displayName: tweet.author.name,
      profileUrl: `https://x.com/${h}`,
      avatarUrl: tweet.author.avatar_url,
    },
    postText: tweet.text || undefined,
    postedAt: tweet.created_timestamp ? new Date(tweet.created_timestamp * 1000).toISOString() : undefined,
    images: (tweet.media?.photos ?? []).map((p: any) => ({
      url: toOrigImageUrl(p.url),
      width: p.width,
      height: p.height,
    })),
    tags: [],
    via: "fxtwitter",
  };
}

/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * Extracts artist + images from an X/Twitter post URL.
 * Tries the syndication endpoint, then FxTwitter, then falls back to what the
 * URL itself tells us (the handle), so credit is never lost entirely.
 */
export async function extractTweet(url: string): Promise<ExtractResult | null> {
  const parsed = parseTweetUrl(url);
  if (!parsed) return null;
  const { handle, id, photoIndex } = parsed;

  const attempts = [
    () => fromSyndication(id),
    () => (handle ? fromFxTwitter(handle, id) : Promise.resolve(null)),
  ];
  for (const attempt of attempts) {
    try {
      const result = await attempt();
      if (result) return { ...result, selectedIndex: photoIndex };
    } catch {
      // try the next method
    }
  }

  return {
    sourceUrl: handle ? `https://x.com/${handle}/status/${id}` : url,
    sourcePlatform: "x",
    sourcePostId: id,
    artist: handle
      ? { platform: "x", handle, displayName: handle, profileUrl: `https://x.com/${handle}` }
      : undefined,
    images: [],
    tags: [],
    selectedIndex: photoIndex,
    via: "url-only",
  };
}
