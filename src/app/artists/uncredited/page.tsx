import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { PinGrid, PinGridSkeleton } from "@/components/pin-grid";

export const metadata: Metadata = { title: "Uncredited · Catalyst" };

/** Artworks with no artist credited, e.g. reposts whose original artist is unknown. */
export default function UncreditedPage() {
  return (
    <main className="w-full flex-1 px-1 py-1.5">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-1 pb-2.5 pt-1">
        <Link href="/artists" className="text-sm text-muted hover:text-foreground">
          ← Artists
        </Link>
        <h1 className="text-lg font-semibold">Uncredited</h1>
        <span className="text-sm text-muted">Original artist unknown</span>
      </div>
      <Suspense fallback={<PinGridSkeleton />}>
        <PinGrid filter="uncredited" />
      </Suspense>
    </main>
  );
}
