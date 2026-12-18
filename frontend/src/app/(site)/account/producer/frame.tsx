import { ArrowLeftIcon } from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { ButtonLink } from "@/components/button-link";
import { PageTitle } from "@/components/content-page";
import { getCurrentUser, type SessionUser } from "@/lib/session";

/*
 * What the pages of the Producer/Agent dashboard share (classic pdash.asp and
 * the pages it links to). They all live under /account/producer.
 */

export const PRODUCER_HOME = "/account/producer";

/**
 * The signed-in producer. Anyone else is sent where they belong: nobody to
 * the login page, other account types to their own dashboard. Reads cookies,
 * so call it inside <Suspense>.
 */
export async function requireProducer(path: string): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`/login?as=producer&next=${encodeURIComponent(path)}`);
  if (user.kind !== "producer") redirect("/account");
  return user;
}

/** Title band, then the page. Tables get the full width; text stays readable. */
export function ProducerPage({
  title,
  back = true,
  children,
}: {
  title: string;
  /** The way back to the dashboard, on every page but the dashboard itself. */
  back?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <PageTitle title={title} />
      <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 md:py-14">
        {back ? (
          <Link
            href={PRODUCER_HOME}
            className="mb-8 inline-flex items-center gap-2 text-sm font-medium text-muted hover:text-brand"
          >
            <ArrowLeftIcon size={16} aria-hidden />
            Producer/Agent Dashboard
          </Link>
        ) : null}
        {children}
      </div>
    </>
  );
}

/** Shown in place of a page that cannot be read right now, with the way back. */
export function Unavailable({ children }: { children: ReactNode }) {
  return (
    <>
      <p className="max-w-[65ch] rounded-lg border border-border bg-surface p-5">{children}</p>
      <div className="mt-6">
        <ButtonLink href="/account" variant="secondary">
          Back to My Account
        </ButtonLink>
      </div>
    </>
  );
}

/** For companies that are not an agency (the server answers "not found"). */
export function NotAnAgency() {
  return (
    <Unavailable>
      This page is for agencies that talents choose as their agent when they order a test. Your
      account is not set up as one.
    </Unavailable>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-lg border border-dashed border-border p-5 text-sm text-muted">
      {children}
    </p>
  );
}

export function PageSkeleton() {
  return (
    <div className="space-y-5" aria-hidden>
      <div className="h-5 w-64 rounded bg-border/60" />
      <div className="h-12 rounded-md bg-border/40" />
      <div className="h-48 rounded-lg bg-border/40" />
    </div>
  );
}

/**
 * A table that scrolls sideways on a narrow screen instead of squeezing its
 * columns. The first column stays readable as the row's name.
 */
export function DataTable({
  caption,
  head,
  children,
}: {
  caption: string;
  head: string[];
  children: ReactNode;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-surface">
      <table className="w-full min-w-[44rem] border-collapse text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-border text-muted">
            {head.map((label) => (
              <th key={label} scope="col" className="whitespace-nowrap px-4 py-3 font-medium">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">{children}</tbody>
      </table>
    </div>
  );
}

export const cell = "px-4 py-3 align-top";
export const textLink = "font-medium underline hover:text-brand";
