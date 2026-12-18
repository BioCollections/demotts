import Image from "next/image";
import { ButtonLink } from "@/components/button-link";
import { Features } from "./features";

// What the Bliss Panel covers, as listed on the classic home page.
const blissPanel = [
  {
    sample: "Blood Tests",
    tests: [
      "HIV Ag/Ab (antigen & antibody)",
      "HIV PCR NAT (detects viral RNA)",
      "Hepatitis C Antibody (anti-HCV)",
      "Hepatitis B Surface Antigen (HBsAg)",
      "Syphilis Screening: Treponema Antibody, RPR",
    ],
  },
  {
    sample: "Urine / Vaginal Swab",
    tests: ["Gonorrhea", "Chlamydia", "Trichomonas Vaginalis", "Mycoplasma Genitalium"],
  },
  { sample: "Throat Swab", tests: ["Gonorrhea", "Chlamydia"] },
];

export function IkmsHome() {
  return (
    <>
      {/* TODO: hero photo. The classic background images (images/bg/bg_N.jpg)
          are not in the local copy of the site; add one here when available. */}
      <section className="border-b border-border bg-surface">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 md:py-24">
          <h1 className="max-w-3xl text-4xl font-semibold tracking-tight md:text-5xl md:leading-[1.1]">
            Through innovation and automation we provide testing at your
            convenience
          </h1>
          <p className="mt-5 max-w-[65ch] text-lg text-muted">
            Providing best in class testing for over 10 years.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonLink href="/login">Login</ButtonLink>
            <ButtonLink href="/tests-and-prices" variant="secondary">
              Tests &amp; Prices
            </ButtonLink>
          </div>
        </div>
      </section>

      <section aria-labelledby="bliss-heading" className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 md:py-20">
        <div className="grid gap-10 lg:grid-cols-[1fr_1.4fr] lg:gap-16">
          <div>
            <h2 id="bliss-heading" className="text-3xl font-semibold tracking-tight">
              Introducing the Bliss Panel
            </h2>
            <p className="mt-3 max-w-[65ch] text-lg text-muted">
              Your all-in-one STI screening: fast, discreet, and comprehensive.
            </p>
            <Image
              src="/brands/ikms/bliss-price-discount-banner.gif"
              width={430}
              height={100}
              alt="Full panel $205. 15% off for Bliss Cruisers."
              unoptimized
              className="mt-8 h-auto w-full max-w-[430px] rounded-lg"
            />
          </div>

          <div>
            <h3 className="text-lg font-semibold">What&apos;s Included</h3>
            <dl className="mt-4 grid gap-x-10 gap-y-8 sm:grid-cols-2">
              {blissPanel.map((group, index) => (
                <div key={group.sample} className={index === 0 ? "sm:row-span-2" : ""}>
                  <dt className="border-b border-border pb-2 font-semibold">{group.sample}</dt>
                  <dd className="mt-3">
                    <ul className="space-y-1.5 text-muted">
                      {group.tests.map((test) => (
                        <li key={test}>{test}</li>
                      ))}
                    </ul>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      <div className="border-t border-border">
        <Features />
      </div>
    </>
  );
}
