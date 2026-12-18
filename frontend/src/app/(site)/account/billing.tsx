import {
  CheckCircleIcon,
  ClockIcon,
  CreditCardIcon,
  StarIcon,
  WarningCircleIcon,
  XCircleIcon,
} from "@phosphor-icons/react/ssr";
import Link from "next/link";
import type { ReactNode } from "react";
import { brand } from "@/brand";
import {
  cardBrand,
  dayBefore,
  type BillingMembershipStatus,
  type BillingPayment,
  type BillingPlan,
  type BillingView,
} from "@/lib/billing-types";
import { shortDate } from "@/lib/dashboard-types";
import { money } from "@/lib/order-types";
import {
  AddCardButton,
  BillingActions,
  CancelButton,
  CardButtons,
  JoinButton,
  RetryButton,
} from "./billing-actions";

/*
 * The "Billing" page of the dashboard: classic membership.asp ("Manage
 * Billing"). It shows the membership, the plans, the cards on file and the
 * payments. What can be done there (join a plan, cards, pay a failed renewal
 * again, cancel) is in billing-actions.tsx; the server says which of them
 * this person may do now (view.can).
 */

const usd = (cents: number) => money(cents, "USD");

const STATUS: Record<
  BillingMembershipStatus,
  { label: string; icon: typeof CheckCircleIcon; tone: string }
> = {
  active: { label: "Active", icon: CheckCircleIcon, tone: "text-brand-strong" },
  "payment-failed": {
    label: "Payment failed",
    icon: WarningCircleIcon,
    tone: "text-foreground",
  },
  "first-payment-review": {
    label: "Payment under review",
    icon: ClockIcon,
    tone: "text-foreground",
  },
  "renewal-payment-review": {
    label: "Payment under review",
    icon: ClockIcon,
    tone: "text-foreground",
  },
  canceled: { label: "Canceled", icon: XCircleIcon, tone: "text-muted" },
};

const PAYMENT_STATUS: Record<BillingPayment["status"], string> = {
  paid: "Paid",
  pending: "Not paid yet",
  failed: "Payment failed",
  refunded: "Refunded",
  review: "Under review",
};

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="text-lg font-semibold tracking-tight">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="mt-4 rounded-lg border border-dashed border-border p-5 text-sm text-muted">
      {children}
    </p>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-6 gap-y-1 px-5 py-4 sm:grid-cols-[11rem_minmax(0,1fr)]">
      <dt className="text-sm text-muted sm:pt-0.5">{label}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}

const planTerms = (plan: Pick<BillingPlan, "ordersPerPeriod" | "shippingIncluded">) =>
  [
    plan.ordersPerPeriod === null
      ? "Unlimited tests"
      : `${plan.ordersPerPeriod} ${plan.ordersPerPeriod === 1 ? "test" : "tests"} per month`,
    plan.shippingIncluded ? "Shipping included" : null,
  ]
    .filter(Boolean)
    .join(" · ");

/** Why an active membership does not cover the next order (classic request.asp 1855-1860). */
function notCoveredNote(membership: NonNullable<BillingView["membership"]>): string {
  if (membership.previousOrderOpen) {
    return "Your previous test order under this membership is still in progress. It must be completed (or refunded) before a new order can be covered.";
  }
  if (membership.allowanceUsed && membership.orders?.limit) {
    const { limit } = membership.orders;
    return `You have used all ${limit} covered test${limit === 1 ? "" : "s"} included in your plan for this billing period${
      membership.renewsOn ? `. Your allowance resets on ${shortDate(membership.renewsOn)}` : ""
    }.`;
  }
  return "Your membership does not cover another order right now.";
}

/** What the classic page says under each of its banners (membership.asp 1438-1480). */
function statusNote(membership: NonNullable<BillingView["membership"]>): string | null {
  switch (membership.status) {
    case "active":
      return membership.periodPaid
        ? null
        : "Please note: the payment for your current period is not complete.";
    case "first-payment-review":
      return "Your first payment is being reviewed by our payment processor. Membership benefits begin after the payment is approved.";
    case "renewal-payment-review":
      return "Your renewal payment is being reviewed by our payment processor. Your membership reactivates after the payment is approved.";
    case "payment-failed":
      return `We were unable to process your renewal payment${
        membership.amountDueCents === null ? "" : ` of ${usd(membership.amountDueCents)}`
      }. Until it is paid, your membership does not cover an order.`;
    case "canceled":
      return membership.endsOn
        ? `You keep your membership benefits through ${shortDate(dayBefore(membership.endsOn))}. After that date you can join a new plan.`
        : null;
  }
}

function Membership({ view }: { view: BillingView & { membership: object } }) {
  const { membership, can } = view;
  const status = STATUS[membership.status];
  const StatusIcon = status.icon;
  const note = statusNote(membership);
  const { orders } = membership;
  return (
    <div className="mt-4 rounded-lg border border-border bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-border px-5 py-4">
        <p className="flex items-center gap-2 text-lg font-semibold tracking-tight">
          <StarIcon size={18} weight="fill" className="shrink-0 text-brand" aria-hidden />
          {membership.planName}
        </p>
        <p className={`flex items-center gap-1.5 text-sm font-medium ${status.tone}`}>
          <StatusIcon size={18} weight="fill" className="shrink-0" aria-hidden />
          {status.label}
        </p>
      </div>
      <dl className="divide-y divide-border">
        <Row label="Price">
          <span className="tabular-nums">{usd(membership.priceCents)}</span> per month
          {membership.shippingIncluded ? " · Shipping included" : ""}
        </Row>
        <Row label="Member since">{shortDate(membership.memberSince)}</Row>
        {membership.renewsOn ? <Row label="Renews on">{shortDate(membership.renewsOn)}</Row> : null}
        {membership.status === "canceled" && membership.cancelReason ? (
          <Row label="Reason">{membership.cancelReason}</Row>
        ) : null}
        {orders ? (
          <Row label="Tests this period">
            {orders.limit === null
              ? `${orders.used} used · Unlimited`
              : `${orders.used} of ${orders.limit} used`}
            {membership.covers === false && membership.status === "active" ? (
              <span className="block text-sm text-muted">{notCoveredNote(membership)}</span>
            ) : null}
          </Row>
        ) : null}
      </dl>
      {note ? <p className="border-t border-border px-5 py-4 text-sm">{note}</p> : null}
      {can.retry || can.cancel ? (
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-border px-5 py-4">
          {can.retry ? <RetryButton amountCents={membership.amountDueCents} /> : <span />}
          {can.cancel ? <CancelButton reasons={view.cancelReasons} /> : null}
        </div>
      ) : null}
    </div>
  );
}

function Plans({ plans, canJoin }: { plans: BillingPlan[]; canJoin: boolean }) {
  return (
    <>
      <p className="mt-2 max-w-[65ch] text-sm text-muted">
        Join one of our membership plans and get your testing covered every month. Your default card
        is charged when you join and then monthly, until you cancel.
      </p>
      <ul className="mt-4 divide-y divide-border rounded-lg border border-border bg-surface">
        {plans.map((plan) => (
          <li
            key={plan.id}
            className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-4"
          >
            <div>
              <p className="font-medium">{plan.name}</p>
              <p className="text-sm text-muted">{planTerms(plan)}</p>
            </div>
            <div className="flex items-center gap-4">
              <p className="tabular-nums">
                {usd(plan.priceCents)} <span className="text-sm text-muted">per month</span>
              </p>
              {canJoin ? <JoinButton plan={plan} /> : null}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

export function Billing({ view }: { view: BillingView }) {
  const { membership, plans, cards, payments, can } = view;
  // Nothing can be changed here (a read-only database, or no payment provider).
  const readOnly = !can.addCard && !can.changeCards && !can.cancel;
  return (
    <BillingActions view={{ cards, payment: view.payment, terms: view.terms }}>
      <div className="grid gap-10">
        <div className="grid gap-10 lg:grid-cols-2 lg:items-start">
          <Section id="membership-title" title={membership ? "Your Membership" : "Membership"}>
            {membership ? (
              <Membership view={{ ...view, membership }} />
            ) : plans.length > 0 ? (
              <Plans plans={plans} canJoin={can.join} />
            ) : (
              <Empty>
                {view.offered
                  ? "You have no membership."
                  : `${brand.shortName} memberships are available in the United States and Canada.`}
              </Empty>
            )}
          </Section>
          <Section id="cards-title" title="Payment Methods">
            {cards.length === 0 ? (
              <Empty>You have no cards on file.</Empty>
            ) : (
              <ul className="mt-4 divide-y divide-border rounded-lg border border-border bg-surface">
                {cards.map((card) => (
                  <li
                    key={card.id}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-4"
                  >
                    <CreditCardIcon size={20} className="shrink-0 text-muted" aria-hidden />
                    <span className="font-medium">
                      {cardBrand(card.brand)} <span aria-hidden>••••</span>
                      <span className="sr-only">ending in</span> {card.last4}
                    </span>
                    {card.isDefault ? (
                      <span className="rounded-full border border-border px-2 py-0.5 text-xs font-medium">
                        Default
                      </span>
                    ) : null}
                    {card.addedOn ? (
                      <span className="text-sm text-muted">Added {shortDate(card.addedOn)}</span>
                    ) : null}
                    {can.changeCards ? (
                      <span className="ml-auto">
                        <CardButtons card={card} />
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {can.addCard ? (
              <div className="mt-4">
                <AddCardButton first={cards.length === 0} />
              </div>
            ) : null}
          </Section>
        </div>
        {readOnly ? (
          <p className="max-w-[65ch] rounded-lg border border-border bg-surface p-5 text-sm">
            Billing cannot be changed online right now. To join a plan, add or remove a card, retry
            a payment or cancel your membership, please{" "}
            <Link href="/contact" className="underline hover:text-brand">
              contact us
            </Link>
            .
          </p>
        ) : null}
        {payments.length > 0 ? (
          <Section id="payments-title" title="Payments">
            <ul className="mt-4 divide-y divide-border rounded-lg border border-border bg-surface">
              {payments.map((payment) => (
                <li
                  key={payment.periodStart}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-6 gap-y-1 px-5 py-4 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.2fr)_6rem]"
                >
                  <span className="font-medium">
                    {shortDate(payment.periodStart)} to {shortDate(dayBefore(payment.periodEnd))}
                  </span>
                  <span className="text-right tabular-nums md:order-last">
                    {usd(payment.amountCents)}
                  </span>
                  <span className="col-span-2 text-sm text-muted md:col-span-1">
                    {payment.planName}
                  </span>
                  <span className="col-span-2 text-sm md:col-span-1">
                    {PAYMENT_STATUS[payment.status]}
                    {payment.status === "paid" && payment.card
                      ? `, ${cardBrand(payment.card.brand)} ending in ${payment.card.last4}`
                      : ""}
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
      </div>
    </BillingActions>
  );
}

export function BillingUnavailable() {
  return (
    <p className="max-w-[65ch] rounded-lg border border-border bg-surface p-5">
      Billing is not available right now. Please try again in a few minutes.
    </p>
  );
}
