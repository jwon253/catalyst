"use client";

import Link from "next/link";
import { Suspense } from "react";
import { usePathname } from "next/navigation";
import { CATEGORIES, categoryHref } from "@/lib/categories";

const LINKS = [
  ...CATEGORIES.map((c) => ({ href: categoryHref(c.slug), name: c.name })),
  { href: "/unsorted", name: "Unsorted" },
  { href: "/all", name: "All" },
  { href: "/artists", name: "Artists" },
];

/** Category links; `children` adds more at the end (e.g. the owner-only Hidden link). */
export function CategoryNav({ children }: { children?: React.ReactNode }) {
  // Phones: one row that scrolls sideways. Desktop: wraps to a second line
  // rather than cutting tabs off.
  return (
    <nav
      aria-label="Categories"
      className="-mx-1 flex gap-1 overflow-x-auto [scrollbar-width:none] lg:flex-wrap lg:overflow-visible"
    >
      {LINKS.map((link) => (
        <NavLink key={link.href} href={link.href}>
          {link.name}
        </NavLink>
      ))}
      {children}
    </nav>
  );
}

/**
 * A tab. Which tab is highlighted depends on the URL, which isn't known while
 * the page is prerendered, so it streams in; until then the tab shows plain.
 */
export function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Suspense fallback={<Tab href={href} active={false}>{children}</Tab>}>
      <ActiveTab href={href}>{children}</ActiveTab>
    </Suspense>
  );
}

function ActiveTab({ href, children }: { href: string; children: React.ReactNode }) {
  const path = usePathname();
  // Sub-pages count too, e.g. an artist's page keeps Artists highlighted.
  const active = path === href || (href !== "/" && path.startsWith(`${href}/`));
  return (
    <Tab href={href} active={active}>
      {children}
    </Tab>
  );
}

function Tab({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-sm transition ${
        active ? "bg-foreground text-background" : "text-muted hover:bg-surface hover:text-foreground"
      }`}
    >
      {children}
    </Link>
  );
}
