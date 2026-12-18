import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { brand } from "@/brand";
import { SiteNav } from "./site-nav";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-surface">
      <div className="relative mx-auto flex h-[72px] max-w-6xl items-center justify-between gap-6 px-4 sm:px-6">
        <Link href="/" className="shrink-0" aria-label={`${brand.name} home`}>
          <Image
            src={brand.logo.src}
            width={brand.logo.width}
            height={brand.logo.height}
            alt={brand.name}
            preload
            className="h-11 w-auto"
          />
        </Link>
        {/* The nav reads the current path to mark the active link. On a page with
            an id in its address (an order), the path is only known per request,
            so the nav streams in while the rest of the shell stays prerendered. */}
        <Suspense fallback={null}>
          <SiteNav items={brand.nav} social={brand.social} />
        </Suspense>
      </div>
    </header>
  );
}
