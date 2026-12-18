import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { brand } from "@/brand";
import { ButtonLink } from "@/components/button-link";
import { PageTitle } from "@/components/content-page";
import type { OrderOptions } from "@/lib/order-types";
import { backendGet } from "@/lib/server-api";
import { getCurrentUser } from "@/lib/session";
import { OrderForm } from "./order-form";

export const metadata: Metadata = { title: "Order a Test", robots: { index: false } };

/** The page that settles each thing ordering waits for. */
const FIXES: Record<string, { href: string; label: string }> = {
  ACCOUNT_NOT_ACTIVATED: { href: "/account/activate", label: "Activate Your Account" },
  MHQ_REQUIRED: { href: "/account/questionnaire", label: "Complete the Questionnaire" },
  GOVERNMENT_ID_REQUIRED: { href: "/account/government-id", label: "Upload Your ID" },
};

// Replaces the classic request.asp and request_eu.asp: one page instead of a
// five-step wizard, with open days and prices shown before anything is chosen.
async function Order() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/account/order");
  // Facilities and producers do not order tests: send them to their dashboard.
  if (user.kind === "facility" || user.kind === "producer") redirect("/account");

  const options = user.kind === "talent" ? await backendGet<OrderOptions>("/order/options") : null;
  if (options?.available && options.blocker) {
    // What has to be on file before a test can be ordered, each with the
    // page that settles it. Nothing else on the account waits for these.
    const blockers = options.blockers?.length ? options.blockers : [options.blocker];
    return (
      <div className="max-w-[65ch]">
        <h2 className="text-lg font-semibold tracking-tight">Before you can order</h2>
        <ul className="mt-4 grid gap-3">
          {blockers.map((blocker) => {
            const fix = FIXES[blocker.code];
            return (
              <li key={blocker.code} className="rounded-lg border border-border bg-surface p-4">
                <p>{blocker.message}</p>
                {fix ? (
                  <div className="mt-3">
                    <ButtonLink href={fix.href}>{fix.label}</ButtonLink>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
        <div className="mt-6">
          <ButtonLink href="/account" variant="secondary">
            Back to My Account
          </ButtonLink>
        </div>
      </div>
    );
  }
  const stopped = !options
    ? "Ordering is not available for this type of account."
    : !options.available
      ? `Online ordering is not available right now. Please contact ${brand.shortName}.`
      : null;
  if (stopped || !options?.available || options.blocker) {
    return (
      <div className="max-w-[65ch]">
        <p>{stopped}</p>
        <div className="mt-6">
          <ButtonLink href="/account" variant="secondary">
            Back to My Account
          </ButtonLink>
        </div>
      </div>
    );
  }
  return <OrderForm options={options} />;
}

function OrderSkeleton() {
  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_22rem]" aria-hidden>
      <div className="space-y-4">
        <div className="h-6 w-48 rounded bg-border/60" />
        <div className="h-10 rounded-md bg-border/40" />
        <div className="h-24 rounded-lg bg-border/40" />
        <div className="h-24 rounded-lg bg-border/40" />
      </div>
      <div className="h-64 rounded-lg bg-border/40" />
    </div>
  );
}

export default function OrderPage() {
  return (
    <>
      <PageTitle title="Order a Test" />
      <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 md:py-14">
        <Suspense fallback={<OrderSkeleton />}>
          <Order />
        </Suspense>
      </div>
    </>
  );
}
