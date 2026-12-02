import Link from "next/link";
import { Suspense } from "react";
import { getUser, isOwner } from "@/lib/auth";
import { signOut } from "@/app/login/actions";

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
      <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between px-4">
        <Link href="/" className="flex items-baseline gap-2">
          <span className="text-lg font-semibold tracking-tight">Catalyst</span>
          <span className="hidden text-sm text-muted sm:inline">artists are credited</span>
        </Link>
        <Suspense fallback={<span className="text-sm text-muted">…</span>}>
          <AuthControls />
        </Suspense>
      </div>
    </header>
  );
}
