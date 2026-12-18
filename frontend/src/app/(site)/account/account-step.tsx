import type { ReactNode } from "react";
import { ButtonLink } from "@/components/button-link";
import { PageTitle } from "@/components/content-page";

/** The frame the pages under the dashboard share: title band and a readable column. */
export function AccountStep({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <PageTitle title={title} />
      <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 md:py-14">
        <div className="max-w-3xl">{children}</div>
      </div>
    </>
  );
}

/** Shown in place of a page that cannot be read right now, with the way back. */
export function StepUnavailable({ children }: { children: ReactNode }) {
  return (
    <>
      <p className="rounded-lg border border-border bg-surface p-5">{children}</p>
      <div className="mt-6">
        <ButtonLink href="/account" variant="secondary">
          Back to My Account
        </ButtonLink>
      </div>
    </>
  );
}

export function StepSkeleton() {
  return (
    <div className="space-y-5" aria-hidden>
      <div className="h-5 w-2/3 rounded bg-border/60" />
      <div className="h-40 rounded-lg bg-border/40" />
      <div className="h-10 rounded-md bg-border/40" />
      <div className="h-10 w-48 rounded-md bg-border/60" />
    </div>
  );
}

/** The look of a file input, shared by the three upload forms. */
export const fileInputClass =
  "block w-full rounded-md border border-border bg-surface text-sm text-foreground " +
  "file:mr-3 file:cursor-pointer file:border-0 file:border-r file:border-border file:bg-background " +
  "file:px-3 file:py-2 file:text-sm file:font-medium file:text-foreground " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand " +
  "aria-[invalid=true]:border-brand disabled:opacity-60";

export const selectClass =
  "block w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground " +
  "outline-none focus:border-brand focus:ring-2 focus:ring-brand/25 " +
  "aria-[invalid=true]:border-brand disabled:opacity-60";
