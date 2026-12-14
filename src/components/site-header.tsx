import Link from "next/link";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { getUser, isOwner } from "@/lib/auth";
import { HIDE_HIDDEN_COOKIE } from "@/lib/hide-hidden";
import { HiddenToggle } from "./hidden-toggle";
import { signOut } from "@/app/login/actions";
import { CategoryNav, NavLink } from "./category-nav";
import { LayoutControl, SizeControl } from "./size-control";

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
  const hideHidden = (await cookies()).get(HIDE_HIDDEN_COOKIE)?.value === "1";
  return (
    <div className="flex items-center gap-4">
      {owner && <HiddenToggle initial={hideHidden} />}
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

/** "Hidden" and "Parked" tabs after All: only for the signed-in owner. */
async function HiddenLink() {
  if (!(await isOwner())) return null;
  return (
    <>
      <span className="mx-1 my-1.5 w-px shrink-0 bg-line" aria-hidden />
      <NavLink href="/hidden">Hidden</NavLink>
      <NavLink href="/parked">Parked</NavLink>
    </>
  );
}

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-10 border-b border-line bg-background/85 backdrop-blur">
      {/* Desktop: logo · categories · account on one row. Mobile: categories wrap to a second row. */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2.5 lg:min-h-14 lg:flex-nowrap lg:py-2">
        <Link href="/" className="flex shrink-0 items-baseline gap-2">
          <span className="text-lg font-semibold tracking-tight">Catalyst</span>
          <span className="hidden text-sm text-muted xl:inline">artists are credited</span>
        </Link>
        <div className="order-last w-full min-w-0 lg:order-none lg:w-auto lg:flex-1">
          <CategoryNav>
            <Suspense fallback={null}>
              <HiddenLink />
            </Suspense>
          </CategoryNav>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-4">
          <div className="flex items-center gap-2">
            <LayoutControl />
            <SizeControl />
          </div>
          <Suspense fallback={<span className="text-sm text-muted">…</span>}>
            <AuthControls />
          </Suspense>
        </div>
      </div>
    </header>
  );
}
