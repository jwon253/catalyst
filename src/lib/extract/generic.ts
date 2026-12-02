import "server-only";
import * as cheerio from "cheerio";
import { safeFetchText } from "./safe-fetch";
import type { ExtractResult } from "./types";

/* eslint-disable @typescript-eslint/no-explicit-any -- JSON-LD is untyped */

function flattenLd(node: any): any[] {
  if (!node) return [];
  if (Array.isArray(node)) return node.flatMap(flattenLd);
  if (node["@graph"]) return flattenLd(node["@graph"]);
  return [node];
}

function ldImage(img: any): string | undefined {
  if (!img) return undefined;
  if (typeof img === "string") return img;
  if (Array.isArray(img)) return ldImage(img[0]);
  return img.contentUrl ?? img.url;
}

function ldAuthor(author: any): { name?: string; url?: string } | undefined {
  if (!author) return undefined;
  if (typeof author === "string") return { name: author };
  if (Array.isArray(author)) return ldAuthor(author[0]);
  return { name: author.name, url: author.url };
}

/** Generic extraction from JSON-LD and Open Graph / Twitter Card meta tags. */
export async function extractGeneric(input: string): Promise<ExtractResult> {
  const { url, text } = await safeFetchText(input);
  const $ = cheerio.load(text);
  const meta = (k: string) =>
    $(`meta[property="${k}"], meta[name="${k}"]`).first().attr("content")?.trim() || undefined;

  let ld: any = {};
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const items = flattenLd(JSON.parse($(el).text()));
      const hit = items.find((i) => i.image || i.author);
      if (hit && !ld.image) ld = hit;
    } catch {
      // ignore malformed JSON-LD
    }
  });

  const author = ldAuthor(ld.author);
  const twitterCreator = meta("twitter:creator")?.replace(/^@/, "");
  const imageUrl = ldImage(ld.image) ?? meta("og:image:secure_url") ?? meta("og:image") ?? meta("twitter:image");

  const keywords = ld.keywords ?? meta("keywords") ?? "";
  const tags = (Array.isArray(keywords) ? keywords : String(keywords).split(","))
    .map((t: string) => t.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 20);

  const displayName = author?.name ?? meta("article:author") ?? meta("author") ?? twitterCreator;

  return {
    sourceUrl: meta("og:url") ?? url,
    sourcePlatform: "web",
    artist: displayName
      ? { platform: "web", displayName, handle: twitterCreator, profileUrl: author?.url }
      : undefined,
    title: ld.name ?? ld.headline ?? meta("og:title") ?? ($("title").first().text().trim() || undefined),
    postText: ld.description ?? meta("og:description"),
    postedAt: ld.datePublished ?? meta("article:published_time"),
    images: imageUrl ? [{ url: new URL(imageUrl, url).href }] : [],
    tags,
    via: ld.image || ld.author ? "json-ld" : "open-graph",
  };
}

/* eslint-enable @typescript-eslint/no-explicit-any */
