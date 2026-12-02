import { Suspense } from "react";
import { PinGrid, PinGridSkeleton } from "@/components/pin-grid";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-6">
      <Suspense fallback={<PinGridSkeleton />}>
        <PinGrid />
      </Suspense>
    </main>
  );
}
