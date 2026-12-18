import type { Metadata } from "next";
import Link from "next/link";
import { PageTitle } from "@/components/content-page";
import { OfficeCard } from "@/components/office-card";
import { offices } from "@/data/offices";

export const metadata: Metadata = { title: "Locations" };

const linkClass = "font-medium text-brand underline underline-offset-2";

// TODO: the classic page searches 400+ associated draw facilities by ZIP code
// or current position (jsonlocations.asp, from the database). Until that is
// rebuilt this page lists the company's own offices only.
export default function LocationsPage() {
  return (
    <>
      <PageTitle title="Locations" />
      <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 md:py-14">
        <div className="max-w-3xl">
          <h2 className="font-semibold">Please note:</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted">
            <li>
              Our Headquarters as well as any other wholly owned subsidiary does not charge a draw
              or shipping fee.
            </li>
            <li>
              Please check the{" "}
              <Link href="/results-availability-schedule" className={linkClass}>
                Results Availability Schedule
              </Link>{" "}
              to know when your results will be available.
            </li>
            <li>
              Can&apos;t find a drawing facility near you?{" "}
              <Link href="/contact" className={linkClass}>
                Please request one
              </Link>
              .
            </li>
          </ul>
        </div>

        <ul className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {offices.map((office) => (
            <OfficeCard key={office.id} office={office} />
          ))}
        </ul>
      </div>
    </>
  );
}
