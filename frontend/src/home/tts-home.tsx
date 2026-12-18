import { ButtonLink } from "@/components/button-link";
import { Features } from "./features";

export function TtsHome() {
  return (
    <>
      {/* TODO: hero photo. The classic slider images (images/banner1new.jpg etc.)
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

      <Features />

      <section className="border-t border-border bg-surface">
        <div className="mx-auto flex max-w-6xl flex-col items-start gap-5 px-4 py-12 sm:px-6 md:flex-row md:items-center md:justify-between">
          <h2 className="text-2xl font-semibold tracking-tight">
            Check out our How to Videos!
          </h2>
          <ButtonLink href="/how-to-videos" variant="secondary">
            Watch the videos
          </ButtonLink>
        </div>
      </section>
    </>
  );
}
