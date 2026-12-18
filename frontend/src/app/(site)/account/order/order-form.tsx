"use client";

import { CheckCircleIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { brand } from "@/brand";
import { FormMessage } from "@/components/form";
import { CONSENT_FORM, CONSENT_SUBTITLE, CONSENT_TITLE } from "@/content/consent-data";
import { ApiError, errorMessage, post } from "@/lib/api";
import { dayBefore } from "@/lib/billing-types";
import {
  longDate,
  money,
  type Facility,
  type Order,
  type Quote,
  type ReadyOptions,
  type Selection,
  type ShippingMethod,
} from "@/lib/order-types";
import {
  applePayReady,
  cardErrors,
  EMPTY_CARD,
  googleAllowedMethods,
  googlePayReady,
  PaymentError,
  payWithApplePay,
  payWithGooglePay,
  prepareCard,
  tokenizeCard,
  type Billing,
  type BrowserPayment,
  type CardEntry,
  type CardErrors,
  type GooglePayClient,
  type PaymentDetails,
  type PaymentMethod,
} from "@/lib/payments";
import { FacilityPicker } from "./facility-picker";
import { CardFields, MethodPicker } from "./payment-fields";
import { TestPicker } from "./test-picker";
import { VisitCalendar } from "./visit-calendar";

const inputClass =
  "block w-full rounded-md border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/25 disabled:opacity-60";
const quietButton =
  "rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium hover:border-brand hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-60";

/** The fake payment provider's tokens (backend/src/orders/payment.ts). Development only. */
const TEST_PAYMENTS = [
  { token: "fake-approve", label: "Approve the payment" },
  { token: "fake-decline", label: "Decline the card" },
  { token: "fake-hold", label: "Hold the payment for review" },
];

const WALLET_NAMES = { "apple-pay": "Apple Pay", "google-pay": "Google Pay" } as const;

/** Leaves out what the wallet did not give, so empty text is never sent as a value. */
const tidyBilling = (billing: Billing) =>
  Object.fromEntries(
    Object.entries(billing).filter(
      ([field, value]) => field === "firstName" || field === "lastName" || !!value?.trim(),
    ),
  );

/** Google draws its own button; this keeps it on the page and wired to the newest handler. */
function GooglePayButton({
  client,
  config,
  onClick,
}: {
  client: GooglePayClient;
  config: NonNullable<BrowserPayment["googlePay"]>;
  onClick: () => void;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const handler = useRef(onClick);
  useEffect(() => {
    handler.current = onClick;
  });
  useEffect(() => {
    const node = holder.current;
    if (!node) return;
    node.replaceChildren(
      client.createButton({
        onClick: () => handler.current(),
        buttonType: "pay",
        buttonSizeMode: "fill",
        buttonRadius: 6,
        allowedPaymentMethods: googleAllowedMethods(config),
      }),
    );
    return () => node.replaceChildren();
  }, [client, config]);
  return <div ref={holder} className="h-11" />;
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="border-t border-border pt-8 first:border-t-0 first:pt-0">
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      {hint ? <p className="mt-1 text-sm text-muted">{hint}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** One code input: type, apply, see what it did, remove. */
function CodeField({
  id,
  label,
  hint,
  applied,
  error,
  pending,
  onApply,
  onRemove,
}: {
  id: string;
  label: string;
  hint?: string;
  applied?: string;
  error?: string;
  pending: boolean;
  onApply: (code: string) => void;
  onRemove: () => void;
}) {
  const [text, setText] = useState("");
  if (applied) {
    return (
      <div>
        <p className="mb-1.5 text-sm font-medium">{label}</p>
        <p className="flex items-center gap-2 rounded-md border border-border bg-surface px-3 py-2 text-sm">
          <CheckCircleIcon size={18} weight="fill" aria-hidden />
          <span className="flex-1">{applied}</span>
          <button
            type="button"
            onClick={() => {
              setText("");
              onRemove();
            }}
            className="font-medium text-brand underline-offset-2 hover:underline"
          >
            Remove
          </button>
        </p>
      </div>
    );
  }
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        {label}
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              if (text.trim()) onApply(text.trim());
            }
          }}
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
          className={inputClass}
        />
        <button
          type="button"
          disabled={pending || !text.trim()}
          onClick={() => onApply(text.trim())}
          className={quietButton}
        >
          Apply
        </button>
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-sm text-brand-strong">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-sm text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function ConsentForm() {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        className="font-medium text-brand underline underline-offset-2"
      >
        View Consent Form
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="consent-title"
        className="m-auto max-h-[85dvh] w-[min(42rem,calc(100vw-2rem))] rounded-lg border border-border bg-surface p-0 text-foreground backdrop:bg-foreground/40"
      >
        <div className="max-h-[85dvh] overflow-y-auto p-6">
          <h2 id="consent-title" className="text-lg font-semibold">
            {CONSENT_TITLE}
          </h2>
          <p className="mt-1 text-sm text-muted">{CONSENT_SUBTITLE}</p>
          <div className="mt-4 space-y-4 text-sm leading-relaxed">
            {CONSENT_FORM[brand.id].map((paragraph, index) => (
              <p key={index}>
                {paragraph.map((part, i) =>
                  part.br ? (
                    <br key={i} />
                  ) : (
                    <span
                      key={i}
                      className={
                        (part.strong ? "font-semibold " : "") + (part.underline ? "underline" : "")
                      }
                    >
                      {part.text}
                    </span>
                  ),
                )}
              </p>
            ))}
          </div>
          <div className="mt-6 text-right">
            <button type="button" onClick={() => dialog.current?.close()} className={quietButton}>
              Close
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}

/**
 * What the classic order page says under its membership banner
 * (request.asp 1831-1880): the orders used this period, an end date after a
 * cancellation, and the way to the Billing page.
 */
function MembershipDetail({
  membership,
}: {
  membership: NonNullable<ReadyOptions["membership"]>;
}) {
  const { orders, periodEnd, endsOn } = membership;
  return (
    <span className="mt-1 block text-muted">
      {!membership.covered && membership.previousOrderOpen ? (
        <>
          Your previous test order under this membership is still in progress. It must be completed
          (or refunded) before a new order can be covered.{" "}
        </>
      ) : null}
      {orders && orders.limit !== null ? (
        <>
          Covered orders used this billing period: {orders.used} of {orders.limit}
          {periodEnd ? `. The allowance resets on ${longDate(periodEnd)}` : ""}.{" "}
        </>
      ) : null}
      {/* The stored end date is the first day without benefits. */}
      {endsOn ? (
        <>Your membership was canceled. Its benefits last through {longDate(dayBefore(endsOn))}. </>
      ) : null}
      <Link href="/account/billing" className="underline hover:text-brand">
        Manage billing
      </Link>
    </span>
  );
}

export function OrderForm({ options }: { options: ReadyOptions }) {
  const router = useRouter();
  const [facility, setFacility] = useState<Facility | null>(null);
  const [visitDate, setVisitDate] = useState<string>();
  const [items, setItems] = useState<string[]>([]);
  const [shippingMethod, setShippingMethod] = useState<ShippingMethod>();
  const [couponCode, setCouponCode] = useState<string>();
  const [producerCode, setProducerCode] = useState<string>();
  const [codeErrors, setCodeErrors] = useState<{ coupon?: string; producerCode?: string }>({});
  const [reminderDays, setReminderDays] = useState(options.preferences.reminderDays);
  const [agentId, setAgentId] = useState<number | null>(options.preferences.agentId);
  const [consent, setConsent] = useState(false);
  const [paymentToken, setPaymentToken] = useState(TEST_PAYMENTS[0].token);
  const [method, setMethod] = useState<PaymentMethod>("card");
  const [card, setCard] = useState<CardEntry>(EMPTY_CARD);
  const [cardProblems, setCardProblems] = useState<CardErrors>({});
  const [appleReady, setAppleReady] = useState(false);
  const [googleClient, setGoogleClient] = useState<GooglePayClient | null>(null);
  const [priced, setPriced] = useState<{ key: string; quote: Quote } | null>(null);
  const [quoteError, setQuoteError] = useState<{ key: string; message: string } | null>(null);
  const [retry, setRetry] = useState(0);
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState("");
  // One key for this page's order, so a repeated submit cannot make two.
  const idempotencyKey = useRef<string | null>(null);

  const catalogue = facility
    ? options.catalogues.find((each) => each.region === facility.region)
    : undefined;

  // Ways to pay at facilities in this region, and which of them this browser can use.
  const pay = catalogue?.payment;
  const cardConfig = pay?.card;
  const applePay = pay?.applePay;
  const googlePay = pay?.googlePay;
  useEffect(() => {
    if (!applePay) return;
    let current = true;
    applePayReady().then((ready) => current && setAppleReady(ready));
    return () => {
      current = false;
    };
  }, [applePay]);
  useEffect(() => {
    if (!googlePay) return;
    let current = true;
    googlePayReady(googlePay).then((client) => current && setGoogleClient(client));
    return () => {
      current = false;
    };
  }, [googlePay]);
  const methods: PaymentMethod[] = [
    ...(cardConfig ? (["card"] as const) : []),
    ...(applePay && appleReady ? (["apple-pay"] as const) : []),
    ...(googlePay && googleClient ? (["google-pay"] as const) : []),
  ];
  const activeMethod = methods.includes(method) ? method : (methods[0] ?? "card");

  const selection: Selection = useMemo(
    () => ({ facilityId: facility?.id, visitDate, items, shippingMethod, couponCode, producerCode }),
    [facility, visitDate, items, shippingMethod, couponCode, producerCode],
  );
  const key = JSON.stringify(selection) + retry;

  // The server prices every change. Nothing is added up in the browser.
  useEffect(() => {
    if (selection.facilityId === undefined) return;
    let current = true;
    post<Quote>("/order/quote", selection).then(
      (quote) => {
        if (!current) return;
        // A code that cannot be used is taken off the order, with the reason
        // left under its field, so it never blocks the order silently.
        const refused = (field: "coupon" | "producerCode") =>
          quote.problems.find((problem) => problem.field === field)?.message;
        const coupon = selection.couponCode ? refused("coupon") : undefined;
        const producer = selection.producerCode ? refused("producerCode") : undefined;
        if (coupon || producer) {
          setCodeErrors((errors) => ({
            coupon: coupon ?? errors.coupon,
            producerCode: producer ?? errors.producerCode,
          }));
          if (coupon) setCouponCode(undefined);
          if (producer) setProducerCode(undefined);
          return;
        }
        setPriced({ key, quote });
      },
      (failure) => current && setQuoteError({ key, message: errorMessage(failure) }),
    );
    return () => {
      current = false;
    };
  }, [key, selection]);

  const quote = facility ? (priced?.quote ?? null) : null;
  const updating = !!facility && priced?.key !== key && quoteError?.key !== key;
  const failed = quoteError?.key === key ? quoteError.message : "";
  const problems = quote?.problems ?? [];
  const problemIn = (field: string, skip: string[] = []) =>
    problems.find((problem) => problem.field === field && !skip.includes(problem.code))?.message;
  const usingCode = !!quote?.applied.producerCode;
  const currency = quote?.currency ?? catalogue?.currency ?? "USD";
  const needsPayment = !!quote && quote.totalCents > 0;
  const canPlace = !!quote && !updating && !failed && problems.length === 0;
  // Have the card processor's script on the page before "Place order" is pressed.
  useEffect(() => {
    if (cardConfig && needsPayment) prepareCard(cardConfig).catch(() => undefined);
  }, [cardConfig, needsPayment]);

  // A wallet's own button stands in for "Place order" once the order can be placed.
  const walletButton =
    needsPayment && canPlace && !placing && pay?.provider !== "fake" && activeMethod !== "card"
      ? activeMethod
      : null;

  function chooseFacility(next: Facility | null) {
    setFacility(next);
    setVisitDate(undefined);
    setShippingMethod(undefined);
    setError("");
    if (!next) return;
    // Keep the tests that this facility can still do.
    const nextCatalogue = options.catalogues.find((each) => each.region === next.region);
    setItems((current) =>
      current.filter((id) => {
        const item = nextCatalogue?.items.find((each) => each.id === id);
        return !!item && (!item.requiresSwabs || next.collectsSwabs);
      }),
    );
  }

  /** The quote to place, or null (with the reason shown) when the order is not ready. */
  function readyQuote(): Quote | null {
    if (!quote || !canPlace || placing) return null;
    if (!consent) {
      setError("Please accept the Consent for Testing to place your order.");
      return null;
    }
    setError("");
    return quote;
  }

  /** Places the order. The server prices it again and takes the payment. */
  async function place(current: Quote, payment?: PaymentDetails) {
    idempotencyKey.current ??= crypto.randomUUID();
    try {
      const order = await post<Order>("/order", {
        ...selection,
        items: current.itemIds,
        expectedTotalCents: current.totalCents,
        consent: true,
        idempotencyKey: idempotencyKey.current,
        ...(payment
          ? {
              paymentMethod: payment.method,
              paymentToken: payment.token,
              ...(payment.billing ? { billing: tidyBilling(payment.billing) } : {}),
            }
          : {}),
        reminderDays,
        agentId,
      });
      router.push(`/account/orders/${order.id}`);
    } catch (failure) {
      // A changed price or a new problem comes back with the fresh quote.
      const fresh =
        failure instanceof ApiError ? (failure.body as { quote?: Quote } | null)?.quote : undefined;
      if (fresh) setPriced({ key, quote: fresh });
      throw failure;
    }
  }

  function showFailure(failure: unknown) {
    if (failure instanceof PaymentError) {
      if (failure.field) setCardProblems({ [failure.field]: failure.message });
      setError(failure.message);
    } else {
      setError(errorMessage(failure));
    }
    setPlacing(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const current = readyQuote();
    if (!current) return;
    let payment: PaymentDetails | undefined;
    if (needsPayment) {
      if (pay?.provider === "fake") {
        payment = { method: "card", token: paymentToken };
      } else if (cardConfig && activeMethod === "card") {
        const found = cardErrors(card);
        setCardProblems(found);
        if (Object.keys(found).length > 0) return setError("Check your card details.");
        setPlacing(true);
        try {
          payment = await tokenizeCard(cardConfig, card);
        } catch (failure) {
          return showFailure(failure);
        }
      } else {
        // Apple Pay and Google Pay start from their own buttons.
        return;
      }
    }
    setPlacing(true);
    try {
      await place(current, payment);
    } catch (failure) {
      showFailure(failure);
    }
  }

  // The wallet sheets only open straight from a click, so nothing is awaited first.
  function handleApplePay() {
    const current = readyQuote();
    if (!current || !applePay) return;
    setPlacing(true);
    payWithApplePay(
      applePay,
      current.totalCents,
      current.currency,
      (validationUrl) => post("/order/apple-pay/session", { validationUrl }),
      (payment) => place(current, payment),
    ).then((paid) => {
      if (!paid) setPlacing(false);
    }, showFailure);
  }

  function handleGooglePay() {
    const current = readyQuote();
    if (!current || !googlePay || !googleClient) return;
    setPlacing(true);
    payWithGooglePay(googleClient, googlePay, current.totalCents, current.currency)
      .then((payment) => (payment ? place(current, payment) : setPlacing(false)))
      .catch(showFailure);
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="space-y-8">
        <Section title="Drawing facility">
          <FacilityPicker
            facilities={options.facilities}
            catalogues={options.catalogues}
            lastFacilityId={options.preferences.lastFacilityId}
            selected={facility}
            onSelect={chooseFacility}
          />
        </Section>

        <Section
          title="Date of visit"
          hint={facility ? undefined : "Choose a drawing facility to see the days it is open."}
        >
          {facility ? (
            <>
              <VisitCalendar
                key={facility.id}
                facilityId={facility.id}
                today={options.today}
                lastDate={options.lastDate}
                producerCode={!!producerCode}
                value={visitDate}
                onChange={(date) => {
                  setVisitDate(date);
                  setShippingMethod(undefined);
                }}
              />
              {visitDate ? (
                <p className="mt-1 font-medium">{longDate(visitDate)}</p>
              ) : null}
              {visitDate && problemIn("date") ? (
                <p role="alert" className="mt-1.5 text-sm text-brand-strong">
                  {problemIn("date")}
                </p>
              ) : null}
            </>
          ) : null}
        </Section>

        <Section
          title="Tests"
          hint={facility ? undefined : "Prices are shown once you choose a drawing facility."}
        >
          {facility && catalogue ? (
            <>
              <TestPicker
                catalogue={catalogue}
                facility={facility}
                value={usingCode && quote ? quote.itemIds : items}
                onChange={setItems}
                lockedBy={usingCode ? "Your producer code sets the tests on this order." : undefined}
              />
              {problemIn("items", ["NO_ITEMS"]) ? (
                <p role="alert" className="mt-2 text-sm text-brand-strong">
                  {problemIn("items", ["NO_ITEMS"])}
                </p>
              ) : null}
            </>
          ) : null}
        </Section>

        {quote && quote.shippingOptions.length > 0 ? (
          <Section
            title="Shipping"
            hint="Samples from an associated facility are shipped to our lab."
          >
            {quote.shippingOptions.length === 1 || usingCode ? (
              <p className="text-sm">
                {quote.shippingOptions.find((option) => option.method === quote.shippingMethod)?.label}
                {usingCode
                  ? ", paid by your producer code."
                  : `, ${money(quote.shippingOptions[0].priceCents, currency)}. It is the only method for this date.`}
              </p>
            ) : (
              <fieldset className="space-y-2">
                <legend className="sr-only">Shipping method</legend>
                {quote.shippingOptions.map((option) => (
                  <label
                    key={option.method}
                    className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-surface p-4 has-checked:border-brand"
                  >
                    <input
                      type="radio"
                      name="shipping"
                      className="mt-1 size-4 accent-(--brand)"
                      checked={quote.shippingMethod === option.method}
                      onChange={() => setShippingMethod(option.method)}
                    />
                    <span className="flex-1">
                      <span className="block font-medium">{option.label}</span>
                      {option.note ? <span className="block text-sm text-muted">{option.note}</span> : null}
                    </span>
                    <span className="font-medium tabular-nums">{money(option.priceCents, currency)}</span>
                  </label>
                ))}
              </fieldset>
            )}
          </Section>
        ) : null}

        <Section title="Payment">
          {!facility || !catalogue ? (
            <p className="text-sm text-muted">Payment options appear once your order has a total.</p>
          ) : (
            <div className="space-y-6">
              {options.membership ? (
                <p className="rounded-md border border-border bg-surface px-3 py-2.5 text-sm">
                  <span className="font-medium">{options.membership.planName} member.</span>{" "}
                  {!catalogue.membership
                    ? "Memberships are not used at facilities in this region."
                    : quote?.applied.membership
                      ? "Your membership is applied to this order."
                    : usingCode
                      ? "Your producer code pays for this order, so your membership is not used."
                      : options.membership.covered
                        ? "Your membership is applied automatically to the tests it covers."
                        : options.membership.paymentFailed
                          ? "Your renewal payment failed, so your membership does not cover an order right now."
                          : "Your membership does not cover an order right now."}
                  <MembershipDetail membership={options.membership} />
                </p>
              ) : null}

              <div className="grid gap-5 sm:grid-cols-2">
                {quote?.applied.membership || usingCode ? null : (
                  <CodeField
                    id="coupon"
                    label="Coupon code"
                    applied={
                      quote?.applied.coupon
                        ? `${quote.applied.coupon.code}: ${money(-quote.applied.coupon.amountCents, currency)}`
                        : undefined
                    }
                    error={codeErrors.coupon}
                    pending={updating}
                    onApply={(code) => {
                      setCodeErrors((errors) => ({ ...errors, coupon: undefined }));
                      setCouponCode(code);
                    }}
                    onRemove={() => setCouponCode(undefined)}
                  />
                )}
                {catalogue.producerCodes ? (
                  <CodeField
                    id="producer-code"
                    label="Producer code"
                    hint="A 16-digit prepaid code from your producer."
                    applied={
                      quote?.applied.producerCode
                        ? `Code ending ${quote.applied.producerCode.last4}`
                        : undefined
                    }
                    error={codeErrors.producerCode}
                    pending={updating}
                    onApply={(code) => {
                      setCodeErrors((errors) => ({ ...errors, producerCode: undefined }));
                      setProducerCode(code);
                    }}
                    onRemove={() => setProducerCode(undefined)}
                  />
                ) : null}
                {catalogue.referralCodes ? (
                  <div>
                    <p className="mb-1.5 text-sm font-medium">Referral code</p>
                    {options.referralCode ? (
                      <>
                        <p className="flex items-center gap-2 rounded-md border border-border bg-surface px-3 py-2 text-sm">
                          <CheckCircleIcon size={18} weight="fill" aria-hidden />
                          <span className="font-medium">{options.referralCode}</span>
                        </p>
                        <p className="mt-1.5 text-sm text-muted">
                          From your ambassador. It is recorded with this order.
                        </p>
                      </>
                    ) : (
                      <p className="text-sm text-muted">
                        None on your account. A referral code comes from the link or QR code of
                        the ambassador you signed up with.
                      </p>
                    )}
                  </div>
                ) : null}
              </div>

              {!quote || quote.itemIds.length === 0 ? null : !needsPayment ? (
                <p className="text-sm">
                  Nothing to pay online for this order.
                </p>
              ) : !pay?.available ? (
                <FormMessage tone="error">
                  Online payment is not available right now, so this order cannot be placed yet.
                </FormMessage>
              ) : pay.provider === "fake" ? (
                <fieldset className="rounded-lg border border-dashed border-border p-4">
                  <legend className="px-1 text-sm font-medium">Test payment</legend>
                  <p className="text-sm text-muted">
                    No payment provider is connected in this environment, and no money moves.
                    Choose how the payment should turn out.
                  </p>
                  <div className="mt-3 space-y-2">
                    {TEST_PAYMENTS.map((choice) => (
                      <label key={choice.token} className="flex cursor-pointer items-center gap-3 text-sm">
                        <input
                          type="radio"
                          name="test-payment"
                          className="size-4 accent-(--brand)"
                          checked={paymentToken === choice.token}
                          onChange={() => setPaymentToken(choice.token)}
                        />
                        {choice.label}
                      </label>
                    ))}
                  </div>
                </fieldset>
              ) : cardConfig ? (
                <div className="space-y-5">
                  {methods.length > 1 ? (
                    <MethodPicker
                      methods={methods}
                      value={activeMethod}
                      onChange={(next) => {
                        setMethod(next);
                        setError("");
                      }}
                      disabled={placing}
                    />
                  ) : null}
                  {activeMethod === "card" ? (
                    <CardFields
                      card={card}
                      errors={cardProblems}
                      disabled={placing}
                      onChange={(next) => {
                        // An edited field loses its error; the others keep theirs.
                        setCardProblems((old) =>
                          Object.fromEntries(
                            Object.entries(old).filter(
                              ([field]) => next[field as keyof CardEntry] === card[field as keyof CardEntry],
                            ),
                          ),
                        );
                        setCard(next);
                        setError("");
                      }}
                    />
                  ) : (
                    <p className="text-sm">
                      Press the {WALLET_NAMES[activeMethod]} button in your order summary. You
                      will confirm {money(quote.totalCents, currency)} in the{" "}
                      {WALLET_NAMES[activeMethod]} window, and your order is placed as soon as you
                      do.
                    </p>
                  )}
                </div>
              ) : (
                <FormMessage tone="error">
                  This page does not have the card fields for this payment provider yet.
                </FormMessage>
              )}
            </div>
          )}
        </Section>

        <Section title="Your preferences" hint="Saved for your next order.">
          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <label htmlFor="reminder" className="mb-1.5 block text-sm font-medium">
                Email/SMS Testing Reminder
              </label>
              <select
                id="reminder"
                value={reminderDays}
                onChange={(event) => setReminderDays(Number(event.target.value))}
                aria-describedby="reminder-hint"
                className={inputClass}
              >
                <option value={0}>No reminder</option>
                <option value={7}>7 days</option>
                <option value={14}>14 days</option>
                <option value={30}>30 days</option>
              </select>
              <p id="reminder-hint" className="mt-1.5 text-sm text-muted">
                How many days before your tests expire we notify you.
              </p>
            </div>
            {options.agents.length > 0 ? (
              <div>
                <label htmlFor="agent" className="mb-1.5 block text-sm font-medium">
                  Agent of Record
                </label>
                <select
                  id="agent"
                  value={agentId ?? ""}
                  onChange={(event) => setAgentId(event.target.value ? Number(event.target.value) : null)}
                  aria-describedby="agent-hint"
                  className={inputClass}
                >
                  <option value="">None</option>
                  {options.agents.map((agent) => (
                    <option key={agent.id} value={agent.id}>
                      {agent.name}
                    </option>
                  ))}
                </select>
                <p id="agent-hint" className="mt-1.5 text-sm text-muted">
                  By selecting one you are providing access to your Agent of Record to view your
                  status and results.
                </p>
              </div>
            ) : null}
          </div>
        </Section>
      </div>

      <aside className="lg:sticky lg:top-24 lg:self-start">
        <div className="rounded-lg border border-border bg-surface p-5">
          <h2 className="font-semibold">Order summary</h2>
          {!facility ? (
            <p className="mt-3 text-sm text-muted">
              Choose a drawing facility, a date and your tests. Your total appears here as you go.
            </p>
          ) : !quote ? (
            failed ? null : (
              <div className="mt-4 space-y-3" aria-hidden>
                <div className="h-4 w-3/4 rounded bg-border/60" />
                <div className="h-4 w-1/2 rounded bg-border/40" />
              </div>
            )
          ) : (
            <div className={updating ? "opacity-60" : ""} aria-busy={updating}>
              <dl className="mt-3 space-y-1 text-sm">
                <dt className="text-muted">Drawing facility</dt>
                <dd className="font-medium">{facility.name}</dd>
                <dt className="pt-2 text-muted">Date of visit</dt>
                <dd className="font-medium">{visitDate ? longDate(visitDate) : "Not chosen yet"}</dd>
              </dl>
              {quote.lines.length > 0 ? (
                <ul className="mt-4 space-y-2 border-t border-border pt-4 text-sm">
                  {quote.lines.map((line, index) => (
                    <li key={index} className="flex justify-between gap-4">
                      <span>{line.label}</span>
                      <span className="shrink-0 tabular-nums">{money(line.amountCents, currency)}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              <p className="mt-4 flex items-baseline justify-between border-t border-border pt-4">
                <span className="font-semibold">Total</span>
                <span className="text-xl font-semibold tabular-nums" aria-live="polite">
                  {money(quote.totalCents, currency)}
                </span>
              </p>
              {quote.drawFeeCents > 0 ? (
                <p className="mt-2 text-sm text-muted">
                  Plus a collection fee of {money(quote.drawFeeCents, currency)}, paid at the
                  facility on the day.
                </p>
              ) : null}
              {quote.notices.map((notice) => (
                <p key={notice} className="mt-3 text-sm">
                  {notice}
                </p>
              ))}
              {problemIn("payment") ? (
                <p role="alert" className="mt-3 text-sm text-brand-strong">
                  {problemIn("payment")}
                </p>
              ) : null}
            </div>
          )}

          {failed ? (
            <div className="mt-4">
              <FormMessage tone="error">
                {failed}{" "}
                <button type="button" className="font-medium underline" onClick={() => setRetry(retry + 1)}>
                  Try again
                </button>
              </FormMessage>
            </div>
          ) : null}

          <label className="mt-5 flex items-start gap-3 border-t border-border pt-5 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-4 shrink-0 accent-(--brand)"
              checked={consent}
              onChange={(event) => {
                setConsent(event.target.checked);
                setError("");
              }}
            />
            <span>
              <span className="font-medium">Consent for Testing.</span> Yes, I have read about HIV
              and STD testing, its benefits and limitations. I understand that some tests require a
              second specimen to be taken from me for further testing. I also understand that if I
              am found to be positive/reactive, my results will be released to the proper health
              authorities and industry-related organizations.
            </span>
          </label>
          <div className="mt-2 pl-7 text-sm">
            <ConsentForm />
          </div>

          <div className="mt-5 space-y-3">
            <FormMessage tone="error">{error}</FormMessage>
            {walletButton === "apple-pay" ? (
              <apple-pay-button
                buttonstyle="black"
                type="pay"
                locale="en-US"
                className="apple-pay-button"
                onClick={handleApplePay}
              />
            ) : walletButton === "google-pay" && googlePay && googleClient ? (
              <GooglePayButton client={googleClient} config={googlePay} onClick={handleGooglePay} />
            ) : (
              <button
                type="submit"
                disabled={!canPlace || placing}
                className="inline-flex w-full items-center justify-center rounded-md bg-brand px-5 py-2.5 text-sm font-semibold text-white transition-transform hover:bg-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {placing ? "Placing your order…" : "Place order"}
              </button>
            )}
            {!canPlace && !placing ? (
              <p className="text-center text-sm text-muted">
                {problems[0]?.message ??
                  (!facility ? "Choose a drawing facility." : failed ? "" : "Updating your total…")}
              </p>
            ) : null}
          </div>
        </div>
      </aside>
    </form>
  );
}
