import "server-only";
import { extractGeneric } from "./generic";
import { extractTweet } from "./twitter";
import type { ExtractResult } from "./types";

export type { ExtractResult } from "./types";

/** Picks the best extractor for a URL. Site-specific first, generic last. */
export async function extract(url: string): Promise<ExtractResult> {
  const tweet = await extractTweet(url);
  if (tweet) return tweet;
  // Add more site-specific extractors here (ArtStation, Pixiv, ...).
  return extractGeneric(url);
}
