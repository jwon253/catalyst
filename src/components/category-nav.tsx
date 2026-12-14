"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CATEGORIES, categoryHref } from "@/lib/categories";

const LINKS = [
  ...CATEGORIES.map((c) => ({ href: categoryHref(c.slug), name: c.name })),
  { href: "/unsorted", name: "Unsorted" },
  { href: "/all", name: "All" },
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

export function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  const active = usePathname() === href;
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
