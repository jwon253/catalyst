import { Suspense } from "react";
import { PinGrid, PinGridSkeleton } from "@/components/pin-grid";
import { HOME_CATEGORY } from "@/lib/categories";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-[1600px] flex-1 px-1 py-1.5">
      <Suspense fallback={<PinGridSkeleton />}>
        <PinGrid category={HOME_CATEGORY} />
      </Suspense>
    </main>
  );
}
