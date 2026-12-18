"use client";

import {
  CaretDownIcon,
  FacebookLogoIcon,
  ListIcon,
  XIcon,
  XLogoIcon,
} from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Brand, NavGroup, NavItem } from "@/brand/types";

const linkClass =
  "rounded-md px-3 py-2 text-sm font-medium text-foreground hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

function isGroup(item: NavItem): item is NavGroup {
  return "children" in item;
}

function isCurrent(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

type Props = { items: NavItem[]; social: Brand["social"] };

export function SiteNav({ items, social }: Props) {
  const pathname = usePathname();
  // Which desktop dropdown is open (by label), and whether the mobile panel is.
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const navRef = useRef<HTMLElement>(null);

  // Close everything after navigating.
  const [lastPathname, setLastPathname] = useState(pathname);
  if (pathname !== lastPathname) {
    setLastPathname(pathname);
    setOpenGroup(null);
    setMobileOpen(false);
  }

  useEffect(() => {
    if (!openGroup && !mobileOpen) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpenGroup(null);
        setMobileOpen(false);
      }
    }
    function onPointerDown(event: PointerEvent) {
      if (!navRef.current?.contains(event.target as Node)) {
        setOpenGroup(null);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [openGroup, mobileOpen]);

  const socialLinks = (
    <>
      <a
        href={social.twitter}
        target="_blank"
        rel="noreferrer"
        aria-label="X (Twitter)"
        className={linkClass}
      >
        <XLogoIcon size={18} aria-hidden />
      </a>
      <a
        href={social.facebook}
        target="_blank"
        rel="noreferrer"
        aria-label="Facebook"
        className={linkClass}
      >
        <FacebookLogoIcon size={18} aria-hidden />
      </a>
    </>
  );

  return (
    <nav ref={navRef} aria-label="Main">
      {/* Desktop */}
      <ul className="hidden items-center gap-1 lg:flex">
        {items.map((item) =>
          isGroup(item) ? (
            <li key={item.label} className="relative">
              <button
                type="button"
                aria-expanded={openGroup === item.label}
                onClick={() =>
                  setOpenGroup(openGroup === item.label ? null : item.label)
                }
                className={`${linkClass} inline-flex items-center gap-1`}
              >
                {item.label}
                <CaretDownIcon size={14} weight="bold" aria-hidden />
              </button>
              {openGroup === item.label && (
                <ul className="absolute right-0 top-full mt-2 w-72 rounded-lg border border-border bg-surface p-2 shadow-lg shadow-zinc-900/10">
                  {item.children.map((child) => (
                    <li key={child.href}>
                      <Link
                        href={child.href}
                        aria-current={
                          isCurrent(pathname, child.href) ? "page" : undefined
                        }
                        className="block rounded-md px-3 py-2 text-sm hover:bg-background hover:text-brand aria-[current=page]:font-semibold aria-[current=page]:text-brand"
                      >
                        {child.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ) : (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={isCurrent(pathname, item.href) ? "page" : undefined}
                className={`${linkClass} aria-[current=page]:text-brand`}
              >
                {item.label}
              </Link>
            </li>
          ),
        )}
        <li className="ml-2 flex items-center border-l border-border pl-2">
          {socialLinks}
        </li>
      </ul>

      {/* Mobile */}
      <button
        type="button"
        aria-expanded={mobileOpen}
        aria-controls="mobile-nav"
        aria-label={mobileOpen ? "Close menu" : "Open menu"}
        onClick={() => setMobileOpen(!mobileOpen)}
        className={`${linkClass} lg:hidden`}
      >
        {mobileOpen ? (
          <XIcon size={24} aria-hidden />
        ) : (
          <ListIcon size={24} aria-hidden />
        )}
      </button>
      {mobileOpen && (
        <div
          id="mobile-nav"
          className="absolute inset-x-0 top-full max-h-[calc(100dvh-72px)] overflow-y-auto border-b border-border bg-surface px-4 pb-6 pt-2 shadow-lg shadow-zinc-900/10 lg:hidden"
        >
          <ul className="divide-y divide-border">
            {items.map((item) =>
              isGroup(item) ? (
                <li key={item.label} className="py-3">
                  <p className="px-3 text-sm font-semibold text-muted">
                    {item.label}
                  </p>
                  <ul className="mt-1">
                    {item.children.map((child) => (
                      <li key={child.href}>
                        <Link href={child.href} className={`${linkClass} block`}>
                          {child.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </li>
              ) : (
                <li key={item.href} className="py-1">
                  <Link href={item.href} className={`${linkClass} block py-3`}>
                    {item.label}
                  </Link>
                </li>
              ),
            )}
          </ul>
          <div className="mt-2 flex">{socialLinks}</div>
        </div>
      )}
    </nav>
  );
}
