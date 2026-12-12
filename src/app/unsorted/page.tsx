import type { Metadata } from "next";
import { Suspense } from "react";
import { PinGrid, PinGridSkeleton } from "@/components/pin-grid";

export const metadata: Metadata = { title: "Unsorted · Catalyst" };

/** Pins that aren't in any category. Giving one a category takes it off this page. */
export default function UnsortedPage() {
  return (
    <main className="w-full flex-1 px-1 py-1.5">
      <Suspense fallback={<PinGridSkeleton />}>
        <PinGrid filter="unsorted" />
      </Suspense>
    </main>
  );
}
