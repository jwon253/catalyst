import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { isOwner } from "@/lib/auth";
import { PinGrid, PinGridSkeleton } from "@/components/pin-grid";

export const metadata: Metadata = { title: "Parked · Catalyst", robots: { index: false } };

/** Parked pins are owner-only; anyone else is sent to sign in. */
async function OwnerOnly() {
  if (!(await isOwner())) redirect("/login");
  return <PinGrid filter="parked" />;
}

/** Pins set aside to decide on later; only the signed-in owner sees them, and only here. */
export default function ParkedPage() {
  return (
    <main className="w-full flex-1 px-1 py-1.5">
      <Suspense fallback={<PinGridSkeleton />}>
        <OwnerOnly />
      </Suspense>
    </main>
  );
}
