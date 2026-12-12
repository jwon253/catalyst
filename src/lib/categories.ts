// Board categories shown in the top bar. Each one is a row in the `boards`
// table with the same slug (seeded by supabase/schema.sql).
// "Main" is a category like the others but lives at "/" (the home page).
// "All" (at /all) isn't a category: it shows every pin. Neither is "Unsorted"
// (at /unsorted): it shows the pins that aren't in any category.
//
// To add a category: add it here AND insert a matching row into `boards`.

export const HOME_CATEGORY = "main";

export const CATEGORIES = [
  { slug: "main", name: "Main" },
  { slug: "art", name: "Art" },
  { slug: "studies", name: "Studies" },
  { slug: "sketches", name: "Sketches" },
  { slug: "colour", name: "Colour" },
  { slug: "background", name: "Background" },
  { slug: "frames", name: "Frames" },
  { slug: "memes", name: "Memes" },
] as const;

export type CategorySlug = (typeof CATEGORIES)[number]["slug"];

export const CATEGORY_SLUGS: readonly string[] = CATEGORIES.map((c) => c.slug);

export function isCategory(slug: string): slug is CategorySlug {
  return CATEGORY_SLUGS.includes(slug);
}

/** URL of a category page: Main is the home page, the rest are /<slug>. */
export function categoryHref(slug: string) {
  return slug === HOME_CATEGORY ? "/" : `/${slug}`;
}

export function categoryName(slug: string) {
  return CATEGORIES.find((c) => c.slug === slug)?.name ?? slug;
}
