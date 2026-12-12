import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { isOwner } from "@/lib/auth";
import { PinGrid, PinGridSkeleton } from "@/components/pin-grid";

export const metadata: Metadata = { title: "Hidden · Catalyst", robots: { index: false } };

/** Hidden pins are owner-only; anyone else is sent to sign in. */
async function OwnerOnly() {
  if (!(await isOwner())) redirect("/login");
  return <PinGrid filter="hidden" />;
}

/** Every pin hidden from the public, visible only to the signed-in owner. */
export default function HiddenPage() {
  return (
    <main className="w-full flex-1 px-1 py-1.5">
      <Suspense fallback={<PinGridSkeleton />}>
        <OwnerOnly />
      </Suspense>
    </main>
  );
}
