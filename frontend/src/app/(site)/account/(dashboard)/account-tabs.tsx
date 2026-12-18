"use client";

import { WarningCircleIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

const PERSONAL_INFORMATION = "/account/personal-information";
const TABS = [
  { href: "/account", label: "Overview" },
  { href: PERSONAL_INFORMATION, label: "Personal Information" },
  { href: "/account/orders", label: "Your Orders" },
];
const BILLING = { href: "/account/billing", label: "Billing" };

/**
 * The dashboard's submenu. It sits on the bottom edge of the profile band.
 * `billing` is false where memberships are not sold: the classic dashboard
 * shows "Manage Billing" in the US and Canada only. `incomplete` marks
 * Personal Information, where the account is completed (activation,
 * questionnaire, photo ID), while one of those is missing.
 */
export function AccountTabs({ billing, incomplete }: { billing: boolean; incomplete: boolean }) {
  const pathname = usePathname();
  const tabs = billing ? [...TABS, BILLING] : TABS;
  const strip = useRef<HTMLElement>(null);

  // On a phone the tabs are wider than the screen: bring the open one into
  // view. Only the strip moves sideways, never the page.
  useEffect(() => {
    const nav = strip.current;
    const open = nav?.querySelector('[aria-current="page"]');
    if (!nav || !open) return;
    const edge = nav.getBoundingClientRect();
    const tab = open.getBoundingClientRect();
    if (tab.right > edge.right) nav.scrollLeft += tab.right - edge.right + 16;
    else if (tab.left < edge.left) nav.scrollLeft -= edge.left - tab.left + 16;
  }, [pathname]);

  return (
    // On a phone the strip scrolls sideways (without a scrollbar across the
    // band's edge) instead of wrapping.
    <nav
      ref={strip}
      aria-label="Dashboard"
      className="-mx-4 -mb-px mt-8 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden"
    >
      <ul className="flex gap-6 sm:gap-7">
        {tabs.map((tab) => (
          <li key={tab.href}>
            <Link
              href={tab.href}
              aria-current={pathname === tab.href ? "page" : undefined}
              className="flex items-center gap-1.5 whitespace-nowrap border-b-2 border-transparent pb-3 pt-1 text-sm font-medium text-muted hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand aria-[current=page]:border-brand aria-[current=page]:text-foreground"
            >
              {tab.label}
              {incomplete && tab.href === PERSONAL_INFORMATION ? (
                <>
                  <WarningCircleIcon
                    size={16}
                    weight="fill"
                    aria-hidden
                    className="shrink-0 text-warning"
                  />
                  <span className="sr-only">(needs your attention)</span>
                </>
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
