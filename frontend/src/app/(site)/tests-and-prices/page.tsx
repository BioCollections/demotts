import type { Metadata } from "next";
import Link from "next/link";
import { brand } from "@/brand";
import { ButtonLink } from "@/components/button-link";
import { PageTitle } from "@/components/content-page";

export const metadata: Metadata = { title: "Tests & Prices" };

type Test = { name: string; price: string; per?: string; includes: string[]; note?: string };

// Names and prices as on the classic Tests & Prices page. IKMS prefixes the
// panel with its own name; everything else is the same on both sites.
const gsp = brand.id === "ikms" ? "IKMS Gold Standard Panel (GSP)" : "Gold Standard Panel (GSP)";

const featured: Test[] = [
  {
    name: `${brand.shortName} Unlimited Pass`,
    price: "$460.00",
    per: "per month",
    includes: [
      "Unlimited testing",
      gsp.toUpperCase(),
      "STANDALONE CT/GC throat swab",
      "STANDALONE CT/GC rectal swab",
      "Mycoplasma genitalium",
    ],
  },
  {
    name: gsp,
    price: "$155.00",
    includes: [
      "HIV-1 NAT",
      "HIV Ag/Ab",
      "HBsAg",
      "Anti-HCV",
      "Chlamydia (Urine)",
      "Gonorrhea (Urine)",
      "Trichomonas Vaginalis",
      "Syphilis (RPR)",
      "Treponema pallidum Antibody",
    ],
  },
];

const individual: Test[] = [
  { name: "Chlamydia/Gonorrhea", price: "$50.00", includes: ["Chlamydia", "Gonorrhea"], note: "Urine only" },
  { name: "STANDALONE CT/GC throat swab", price: "$25.00", includes: ["Chlamydia", "Gonorrhea"] },
  { name: "STANDALONE CT/GC rectal swab", price: "$25.00", includes: ["Chlamydia", "Gonorrhea"] },
  { name: "Trichomonas Vaginalis", price: "$25.00", includes: ["Trichomonas Vaginalis"] },
  { name: "Treponema pallidum Antibody", price: "$25.00", includes: ["Treponema pallidum Antibody"] },
  { name: "Mycoplasma genitalium", price: "$25.00", includes: ["Mycoplasma genitalium"] },
];

export default function TestsAndPricesPage() {
  return (
    <>
      <PageTitle title="Tests & Prices" />
      <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 md:py-14">
        <ul className="grid gap-6 md:grid-cols-2">
          {featured.map((test) => (
            <li key={test.name} className="flex flex-col rounded-lg border border-border bg-surface p-6">
              <h2 className="text-xl font-semibold tracking-tight">{test.name}</h2>
              <p className="mt-3">
                <span className="text-4xl font-semibold tracking-tight">{test.price}</span>
                {test.per && <span className="ml-2 text-muted">{test.per}</span>}
              </p>
              <ul className="mt-5 flex-1 columns-1 gap-8 space-y-1.5 text-muted sm:columns-2">
                {test.includes.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <ButtonLink href="/login" className="mt-6 self-start">
                Get Tested
              </ButtonLink>
            </li>
          ))}
        </ul>

        <h2 className="mt-14 text-xl font-semibold tracking-tight">Individual tests</h2>
        <ul className="mt-4 grid gap-x-12 sm:grid-cols-2">
          {individual.map((test) => (
            <li key={test.name} className="flex items-baseline justify-between gap-4 border-t border-border py-4">
              <div>
                <h3 className="font-medium">{test.name}</h3>
                {(test.includes.length > 1 || test.note) && (
                  <p className="mt-0.5 text-sm text-muted">
                    {test.includes.length > 1 && test.includes.join(", ")}
                    {test.includes.length > 1 && test.note && " - "}
                    {test.note}
                  </p>
                )}
              </div>
              <p className="shrink-0 text-lg font-semibold">{test.price}</p>
            </li>
          ))}
        </ul>

        <div className="mt-12 max-w-3xl text-sm text-muted">
          <h2 className="font-semibold text-foreground">Please note:</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>
              Check the{" "}
              <Link href="/locations" className="font-medium text-brand underline underline-offset-2">
                Locations
              </Link>{" "}
              list for possible additional Draw Fee and Shipping Charges.
            </li>
            <li>Prices are subject to change without prior notice.</li>
          </ul>
        </div>
      </div>
    </>
  );
}
