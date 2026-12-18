import type { Metadata } from "next";
import { ButtonLink } from "@/components/button-link";
import { SiteShell } from "@/components/site-shell";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <SiteShell>
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col items-start justify-center px-4 py-20 sm:px-6">
        <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">
          Page not found
        </h1>
        <p className="mt-3 max-w-prose text-muted">
          The page you are looking for does not exist or has moved.
        </p>
        <ButtonLink href="/" className="mt-8">
          Back to home
        </ButtonLink>
      </div>
    </SiteShell>
  );
}
