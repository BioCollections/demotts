import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { brand } from "@/brand";
import { ButtonLink } from "@/components/button-link";
import { PageTitle } from "@/components/content-page";
import { addressLine, longDate, money, type Order } from "@/lib/order-types";
import { backendGet } from "@/lib/server-api";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = { title: "Your Order", robots: { index: false } };

// Replaces the classic requestend.asp. Unlike it, this page can be reloaded
// and reopened later: it reads the order, not one-time session values.
async function Confirmation({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=/account/orders/${encodeURIComponent(id)}`);
  const order = /^\d{1,12}$/.test(id) ? await backendGet<Order>(`/order/${id}`) : null;
  if (!order) notFound();

  const { facility } = order;
  const held = order.status === "held";
  const paid =
    order.settlement === "producer-code"
      ? `Producer code ending ${order.producerCodeLast4}`
      : order.totalCents === 0
        ? order.settlement === "membership"
          ? "Covered by your membership"
          : "Nothing to pay"
        : [
            order.card?.method === "apple-pay"
              ? "Apple Pay,"
              : order.card?.method === "google-pay"
                ? "Google Pay,"
                : "",
            order.card?.brand,
            order.card?.last4 ? `ending ${order.card.last4}` : "",
          ]
            .filter(Boolean)
            .join(" ")
            .replace(/,$/, "");

  return (
    <div className="max-w-3xl">
      <h2 className="text-xl font-semibold tracking-tight">
        {held ? "Order held for payment review" : "Order accepted"}
      </h2>
      <p className="mt-2 max-w-[65ch]">
        {held
          ? `Your payment is being reviewed. Please do not submit another payment. We will email you at ${user.email} once it clears, and your visit is not confirmed until then.`
          : `Thank you. A confirmation was sent to ${user.email}.`}
      </p>

      <dl className="mt-8 grid gap-x-10 gap-y-6 sm:grid-cols-2">
        <div>
          <dt className="text-sm text-muted">Order number</dt>
          <dd className="font-medium">{order.reference}</dd>
        </div>
        <div>
          <dt className="text-sm text-muted">Date of visit</dt>
          <dd className="font-medium">{longDate(order.visitDate)}</dd>
        </div>
        {order.referralCode ? (
          <div>
            <dt className="text-sm text-muted">Referral code</dt>
            <dd className="font-medium">{order.referralCode}</dd>
          </div>
        ) : null}
        <div className="sm:col-span-2">
          <dt className="text-sm text-muted">Drawing facility</dt>
          <dd>
            <span className="font-medium">{facility.name}</span>
            <br />
            {[...facility.addressLines, addressLine(facility)].join(", ")}
            {facility.phone ? (
              <>
                <br />
                {facility.phone}
              </>
            ) : null}
            {facility.hours ? (
              <>
                <br />
                <span className="text-muted">{facility.hours}</span>
              </>
            ) : null}
          </dd>
        </div>
      </dl>

      {facility.appointment ? (
        <p className="mt-6 rounded-md border border-border bg-surface px-4 py-3">
          <span className="font-medium">Appointment required.</span> {facility.appointment.note}
        </p>
      ) : null}
      {facility.drawFeeCents > 0 ? (
        <p className="mt-6 rounded-md border border-border bg-surface px-4 py-3">
          A collection fee of {money(facility.drawFeeCents, order.currency)} is payable at the
          facility on the day of your visit. It is not part of this order.
        </p>
      ) : null}

      <div className="mt-8 rounded-lg border border-border bg-surface p-5">
        <ul className="space-y-2 text-sm">
          {order.lines.map((line, index) => (
            <li key={index} className="flex justify-between gap-4">
              <span>{line.label}</span>
              <span className="shrink-0 tabular-nums">{money(line.amountCents, order.currency)}</span>
            </li>
          ))}
        </ul>
        <p className="mt-4 flex items-baseline justify-between border-t border-border pt-4">
          <span className="font-semibold">Total</span>
          <span className="text-lg font-semibold tabular-nums">
            {money(order.totalCents, order.currency)}
          </span>
        </p>
        {paid ? <p className="mt-1 text-right text-sm text-muted">{paid}</p> : null}
      </div>

      <div className="mt-8 flex flex-wrap gap-3">
        <ButtonLink href="/account">Back to My Account</ButtonLink>
        <ButtonLink href="/contact" variant="secondary">
          Contact {brand.shortName}
        </ButtonLink>
      </div>
    </div>
  );
}

function ConfirmationSkeleton() {
  return (
    <div className="max-w-3xl space-y-4" aria-hidden>
      <div className="h-7 w-56 rounded bg-border/60" />
      <div className="h-5 w-80 rounded bg-border/40" />
      <div className="h-40 rounded-lg bg-border/40" />
    </div>
  );
}

export default function OrderConfirmationPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <>
      <PageTitle title="Your Order" />
      <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 md:py-14">
        <Suspense fallback={<ConfirmationSkeleton />}>
          <Confirmation params={params} />
        </Suspense>
      </div>
    </>
  );
}
