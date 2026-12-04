import Link from "next/link";
import { Suspense } from "react";
import { getUser, isOwner } from "@/lib/auth";
import { signOut } from "@/app/login/actions";
import { CategoryNav } from "./category-nav";
import { SizeControl } from "./size-control";

async function AuthControls() {
  const user = await getUser();
  if (!user) {
    return (
      <Link href="/login" className="text-sm text-muted hover:text-foreground">
        Sign in
      </Link>
    );
  }
  const owner = await isOwner();
  return (
    <div className="flex items-center gap-4">
      {owner && (
        <Link
          href="/add"
          className="rounded-lg bg-foreground px-3 py-1.5 text-sm font-medium text-background hover:opacity-90"
        >
          + Add
        </Link>
      )}
      <form action={signOut}>
        <button className="text-sm text-muted hover:text-foreground">Sign out</button>
      </form>
    </div>
  );
}

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-10 border-b border-line bg-background/85 backdrop-blur">
      {/* Desktop: logo · categories · account on one row. Mobile: categories wrap to a second row. */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2.5 lg:h-14 lg:flex-nowrap lg:py-0">
        <Link href="/" className="flex shrink-0 items-baseline gap-2">
          <span className="text-lg font-semibold tracking-tight">Catalyst</span>
          <span className="hidden text-sm text-muted xl:inline">artists are credited</span>
        </Link>
        <div className="order-last w-full min-w-0 lg:order-none lg:w-auto lg:flex-1">
          <CategoryNav />
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-4">
          <SizeControl />
          <Suspense fallback={<span className="text-sm text-muted">…</span>}>
            <AuthControls />
          </Suspense>
        </div>
      </div>
    </header>
  );
}
