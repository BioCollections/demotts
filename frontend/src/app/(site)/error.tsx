"use client";

import { brand } from "@/brand";

// Shown inside the site shell when a page throws. Replaces the classic my500.asp.
export default function SiteError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col items-start justify-center px-4 py-20 sm:px-6">
      <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">
        Something went wrong
      </h1>
      <p className="mt-3 max-w-prose text-muted">
        We could not load this page. Please try again. If the problem continues,
        email us at{" "}
        <a href={`mailto:${brand.email}`} className="font-medium text-brand underline">
          {brand.email}
        </a>
        .
      </p>
      <button
        type="button"
        onClick={reset}
        className="mt-8 rounded-md bg-brand px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand active:scale-[0.98]"
      >
        Try again
      </button>
    </div>
  );
}
