import type { Metadata } from "next";
import { Suspense } from "react";
import { PinGrid, PinGridSkeleton } from "@/components/pin-grid";

export const metadata: Metadata = { title: "All · Catalyst" };

/** Every pin, whatever its categories. */
export default function AllPage() {
  return (
    <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-6">
      <Suspense fallback={<PinGridSkeleton />}>
        <PinGrid />
      </Suspense>
    </main>
  );
}
