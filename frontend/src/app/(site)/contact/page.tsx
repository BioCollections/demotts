import type { Metadata } from "next";
import Link from "next/link";
import { brand } from "@/brand";
import { PageTitle } from "@/components/content-page";
import { OfficeCard } from "@/components/office-card";
import { offices } from "@/data/offices";

export const metadata: Metadata = { title: "Contact Us" };

// The classic page also linked to three request forms (dashboard request,
// draw-facility request, suggestion box). They are not rebuilt yet, so for now
// those requests go to the site's email address.
export default function ContactPage() {
  const email = (
    <a href={`mailto:${brand.email}`} className="font-medium text-brand underline underline-offset-2">
      {brand.email}
    </a>
  );
  return (
    <>
      <PageTitle title="Contact Us" />
      <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 md:py-14">
        <ul className="max-w-3xl space-y-2">
          {brand.id === "tts" && (
            <li>Are you a Producer/Agent looking for a Dashboard? Request one at {email}.</li>
          )}
          <li>
            {brand.id === "tts" ? "Are you a Talent and can't" : "Can't"} find a Drawing Facility
            near you? Request one at {email}.
          </li>
          <li>Have a suggestion or an idea for improving our service? Let us know at {email}.</li>
        </ul>

        <ul className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {offices.map((office) => (
            <OfficeCard key={office.id} office={office} />
          ))}
        </ul>

        <p className="mt-8 text-sm text-muted">
          Sample collection times vary by location. See{" "}
          <Link href="/locations" className="font-medium text-brand underline underline-offset-2">
            Locations
          </Link>{" "}
          for hours.
        </p>
      </div>
    </>
  );
}
