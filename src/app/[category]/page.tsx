import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { CATEGORIES, HOME_CATEGORY, categoryName, isCategory } from "@/lib/categories";
import { PinGrid, PinGridSkeleton } from "@/components/pin-grid";

// Only the categories in src/lib/categories.ts exist; anything else is a 404
// (see notFound() below). Main is served at "/" instead of "/main".
const PAGES = CATEGORIES.filter((c) => c.slug !== HOME_CATEGORY);

export function generateStaticParams() {
  return PAGES.map((c) => ({ category: c.slug }));
}

export async function generateMetadata({ params }: PageProps<"/[category]">): Promise<Metadata> {
  const { category } = await params;
  return { title: `${categoryName(category)} · Catalyst` };
}

export default async function CategoryPage({ params }: PageProps<"/[category]">) {
  const { category } = await params;
  if (!isCategory(category) || category === HOME_CATEGORY) notFound();

  return (
    <main className="mx-auto w-full max-w-[1600px] flex-1 px-1 py-1.5">
      <Suspense fallback={<PinGridSkeleton />}>
        <PinGrid category={category} />
      </Suspense>
    </main>
  );
}
