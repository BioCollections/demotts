import { cacheLife } from "next/cache";
import Image from "next/image";
import Link from "next/link";
import { brand } from "@/brand";
import { mapsUrl, offices, telHref } from "@/data/offices";

const footerLinks = [
  { label: "HIPAA Statement", href: "/hipaa-statement" },
  { label: "Terms of Use", href: "/terms-of-use" },
  { label: "Privacy Policy", href: "/privacy-policy" },
  { label: "Contact Us", href: "/contact" },
];

// Cached and refreshed daily: pages stay fully static, and a long-lived
// build still rolls over to the new year.
async function CurrentYear() {
  "use cache";
  cacheLife("days");
  return new Date().getFullYear();
}

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-border bg-surface">
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="grid gap-10 lg:grid-cols-[220px_1fr]">
          <div>
            <Image
              src={brand.logo.src}
              width={brand.logo.width}
              height={brand.logo.height}
              alt={brand.name}
              className="h-12 w-auto"
            />
            <p className="mt-5 text-sm">
              <a
                href={`mailto:${brand.email}`}
                className="font-medium text-brand hover:text-brand-strong"
              >
                {brand.email}
              </a>
            </p>
          </div>

          <ul className="grid grid-cols-1 gap-x-8 gap-y-7 sm:grid-cols-2 lg:grid-cols-4">
            {offices.map((office) => (
              <li key={office.id} className="text-sm">
                <h2 className="font-semibold">{office.name}</h2>
                <a
                  href={mapsUrl(office)}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 block text-muted hover:text-brand"
                >
                  {office.addressLines.map((line) => (
                    <span key={line} className="block">
                      {line}
                    </span>
                  ))}
                </a>
                <a
                  href={telHref(office.phone)}
                  className="mt-1 block hover:text-brand"
                >
                  {office.phone}
                </a>
                {office.fax && (
                  <span className="block text-muted">Fax: {office.fax}</span>
                )}
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-10 flex flex-col gap-4 border-t border-border pt-6 text-sm text-muted md:flex-row md:items-center md:justify-between">
          <p>
            &copy; 2006 -{" "}
            <CurrentYear />{" "}
            {brand.legalName} - All Rights Reserved
          </p>
          <ul className="flex flex-wrap gap-x-5 gap-y-2">
            {footerLinks.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="hover:text-brand">
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </footer>
  );
}
