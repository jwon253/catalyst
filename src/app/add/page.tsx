import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { isOwner } from "@/lib/auth";
import { AddPin } from "./add-pin";

export const metadata: Metadata = { title: "Add · Catalyst" };

async function OwnerOnly() {
  if (!(await isOwner())) redirect("/login");
  return <AddPin />;
}

export default function AddPage() {
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">
      <Suspense fallback={<p className="text-sm text-muted">Loading…</p>}>
        <OwnerOnly />
      </Suspense>
    </main>
  );
}
