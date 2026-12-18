"use client";

import { CheckCircleIcon, MinusIcon, PlusIcon } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ButtonLink } from "@/components/button-link";
import { FormMessage } from "@/components/form";
import { ApiError, errorMessage, post } from "@/lib/api";
import { money } from "@/lib/order-types";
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
import {
  creditCode,
  type CreditOptionsView,
  type CreditPurchaseView,
} from "@/lib/producer-types";
import { CardFields, MethodPicker } from "../../../order/payment-fields";

/*
 * Buying testing credits (classic testingcreditsbuy.asp). The payment is the
 * one a talent's order uses: the same provider settings from the server, the
 * same card fields and wallet buttons, and a one-time token posted to
 * /api/producer/credits, which charges through the same gateway. No card
 * number passes through this site.
 */

/** The fake payment provider's tokens (backend/src/orders/payment.ts). Development only. */
const TEST_PAYMENTS = [
  { token: "fake-approve", label: "Approve the payment" },
  { token: "fake-decline", label: "Decline the card" },
  { token: "fake-hold", label: "Hold the payment for review" },
];

const WALLET_NAMES = { "apple-pay": "Apple Pay", "google-pay": "Google Pay" } as const;

const payButton =
  "inline-flex w-full items-center justify-center rounded-md bg-brand px-5 py-2.5 text-sm font-semibold text-white transition-transform hover:bg-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60";
const stepButton =
  "inline-flex size-9 items-center justify-center rounded-md border border-border bg-surface hover:border-brand hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-40";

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

function Bought({ purchase }: { purchase: CreditPurchaseView }) {
  return (
    <div className="max-w-3xl">
      <h2 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
        <CheckCircleIcon size={24} weight="fill" aria-hidden className="text-emerald-700" />
        Payment approved
      </h2>
      <p className="mt-2 max-w-[65ch]">
        {purchase.count === 1
          ? "Your testing credit is ready to hand to a talent."
          : `Your ${purchase.count} testing credits are ready to hand to talents.`}{" "}
        They enter a code as a producer credit code when they order.
      </p>
      <dl className="mt-6 flex flex-wrap gap-x-10 gap-y-3 text-sm">
        <div>
          <dt className="text-muted">Total paid</dt>
          <dd className="mt-0.5 font-medium tabular-nums">{money(purchase.totalCents, "USD")}</dd>
        </div>
        <div>
          <dt className="text-muted">Transaction</dt>
          <dd className="mt-0.5 font-medium tabular-nums">{purchase.transactionId}</dd>
        </div>
      </dl>
      <h3 className="mt-8 text-sm font-medium text-muted">
        {purchase.codes.length === 1 ? "Your new code" : "Your new codes"}
      </h3>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {purchase.codes.map((code) => (
          <li
            key={code}
            className="rounded-md border border-border bg-surface px-4 py-2.5 font-mono text-[0.9375rem]"
          >
            {creditCode(code)}
          </li>
        ))}
      </ul>
      <div className="mt-8 flex flex-wrap gap-3">
        <ButtonLink href="/account/producer/credits">All Testing Credits</ButtonLink>
        <ButtonLink href="/account/producer" variant="secondary">
          Back to the Dashboard
        </ButtonLink>
      </div>
    </div>
  );
}

export function BuyCreditsForm({ options }: { options: CreditOptionsView }) {
  const router = useRouter();
  const { products, maxPerPanel, currency, payment: pay } = options;
  const [quantities, setQuantities] = useState<Record<number, number>>({});
  const [paymentToken, setPaymentToken] = useState(TEST_PAYMENTS[0].token);
  const [method, setMethod] = useState<PaymentMethod>("card");
  const [card, setCard] = useState<CardEntry>({
    ...EMPTY_CARD,
    name: `${options.billing.firstName} ${options.billing.lastName}`.trim(),
    address: options.billing.address ?? "",
  });
  const [cardProblems, setCardProblems] = useState<CardErrors>({});
  const [appleReady, setAppleReady] = useState(false);
  const [googleClient, setGoogleClient] = useState<GooglePayClient | null>(null);
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState("");
  const [purchase, setPurchase] = useState<CreditPurchaseView | null>(null);
  // One key for one cart, so a repeated submit cannot charge twice.
  const idempotencyKey = useRef<string | null>(null);

  const cardConfig = pay.card;
  const applePay = pay.applePay;
  const googlePay = pay.googlePay;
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

  const lines = products
    .map((product) => ({ product, quantity: quantities[product.panel] ?? 0 }))
    .filter((line) => line.quantity > 0);
  const totalCents = lines.reduce(
    (sum, line) => sum + line.product.priceCents * line.quantity,
    0,
  );
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  const canPay = pay.available && count > 0;

  // Have the card processor's script on the page before "Pay" is pressed.
  useEffect(() => {
    if (cardConfig && count > 0) prepareCard(cardConfig).catch(() => undefined);
  }, [cardConfig, count]);

  // A wallet's own button stands in for "Pay" once there is something to pay.
  const walletButton =
    canPay && !placing && pay.provider !== "fake" && activeMethod !== "card" ? activeMethod : null;

  function setQuantity(panel: number, value: number) {
    const quantity = Number.isFinite(value) ? Math.min(maxPerPanel, Math.max(0, Math.trunc(value))) : 0;
    setQuantities((current) => ({ ...current, [panel]: quantity }));
    // A different cart is a different purchase.
    idempotencyKey.current = null;
    setError("");
  }

  /** Buys the credits. The server prices them again and takes the payment. */
  async function place(payment: PaymentDetails) {
    idempotencyKey.current ??= crypto.randomUUID();
    const bought = await post<CreditPurchaseView>("/producer/credits", {
      quantities: lines.map(({ product, quantity }) => ({ panel: product.panel, quantity })),
      expectedTotalCents: totalCents,
      idempotencyKey: idempotencyKey.current,
      paymentMethod: payment.method,
      paymentToken: payment.token,
      ...(payment.billing ? { billing: tidyBilling(payment.billing) } : {}),
    });
    setPurchase(bought);
    window.scrollTo({ top: 0 });
  }

  function showFailure(failure: unknown) {
    if (failure instanceof PaymentError) {
      if (failure.field) setCardProblems({ [failure.field]: failure.message });
      setError(failure.message);
    } else if (failure instanceof ApiError && failure.code === "NETWORK") {
      // The answer was lost, not necessarily the purchase.
      setError(
        "We could not confirm your purchase. Before trying again, check your Testing Credits page: if the new codes are there, you were charged once and need do nothing more.",
      );
    } else {
      setError(errorMessage(failure));
      // New prices are on the server: show them before the next try.
      if (failure instanceof ApiError && failure.code === "PRICE_CHANGED") router.refresh();
    }
    setPlacing(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canPay || placing) return;
    setError("");
    let payment: PaymentDetails;
    if (pay.provider === "fake") {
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
    setPlacing(true);
    try {
      await place(payment);
    } catch (failure) {
      showFailure(failure);
    }
  }

  // The wallet sheets only open straight from a click, so nothing is awaited first.
  function handleApplePay() {
    if (!canPay || placing || !applePay) return;
    setError("");
    setPlacing(true);
    payWithApplePay(
      applePay,
      totalCents,
      currency,
      (validationUrl) => post("/producer/credits/apple-pay/session", { validationUrl }),
      place,
    ).then((paid) => {
      if (!paid) setPlacing(false);
    }, showFailure);
  }

  function handleGooglePay() {
    if (!canPay || placing || !googlePay || !googleClient) return;
    setError("");
    setPlacing(true);
    payWithGooglePay(googleClient, googlePay, totalCents, currency)
      .then((payment) => (payment ? place(payment) : setPlacing(false)))
      .catch(showFailure);
  }

  if (purchase) return <Bought purchase={purchase} />;

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start"
    >
      <div className="space-y-8">
        <section>
          <h2 className="text-lg font-semibold tracking-tight">Testing credits</h2>
          <p className="mt-1 text-sm text-muted">
            Each credit is a code that pays for one talent&apos;s panel and the next business day
            shipping of their samples.
          </p>
          <ul className="mt-4 divide-y divide-border rounded-lg border border-border bg-surface">
            {products.map((product) => {
              const quantity = quantities[product.panel] ?? 0;
              const id = `credit-${product.panel}`;
              return (
                <li
                  key={product.panel}
                  className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-4"
                >
                  <label htmlFor={id} className="min-w-0 flex-1 basis-64">
                    <span className="block font-medium">{product.name}</span>
                    <span className="mt-0.5 block text-sm text-muted tabular-nums">
                      {money(product.priceCents, currency)} each
                    </span>
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className={stepButton}
                      disabled={placing || quantity <= 0}
                      onClick={() => setQuantity(product.panel, quantity - 1)}
                      aria-label={`One fewer ${product.short}`}
                    >
                      <MinusIcon size={16} aria-hidden />
                    </button>
                    <input
                      id={id}
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={maxPerPanel}
                      step={1}
                      disabled={placing}
                      value={quantity}
                      onFocus={(event) => event.target.select()}
                      onChange={(event) => setQuantity(product.panel, Number(event.target.value))}
                      className="block w-16 rounded-md border border-border bg-surface px-2 py-2 text-center text-sm tabular-nums outline-none [appearance:textfield] focus:border-brand focus:ring-2 focus:ring-brand/25 disabled:opacity-60 [&::-webkit-inner-spin-button]:appearance-none"
                    />
                    <button
                      type="button"
                      className={stepButton}
                      disabled={placing || quantity >= maxPerPanel}
                      onClick={() => setQuantity(product.panel, quantity + 1)}
                      aria-label={`One more ${product.short}`}
                    >
                      <PlusIcon size={16} aria-hidden />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="border-t border-border pt-8">
          <h2 className="text-lg font-semibold tracking-tight">Payment</h2>
          <div className="mt-4">
            {!pay.available ? (
              <FormMessage tone="error">
                Online payment is not available right now, so testing credits cannot be bought
                yet.
              </FormMessage>
            ) : count === 0 ? (
              <p className="text-sm text-muted">
                Payment options appear once you choose a testing credit.
              </p>
            ) : pay.provider === "fake" ? (
              <fieldset className="rounded-lg border border-dashed border-border p-4">
                <legend className="px-1 text-sm font-medium">Test payment</legend>
                <p className="text-sm text-muted">
                  No payment provider is connected in this environment, and no money moves.
                  Choose how the payment should turn out.
                </p>
                <div className="mt-3 space-y-2">
                  {TEST_PAYMENTS.map((choice) => (
                    <label
                      key={choice.token}
                      className="flex cursor-pointer items-center gap-3 text-sm"
                    >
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
                            ([field]) =>
                              next[field as keyof CardEntry] === card[field as keyof CardEntry],
                          ),
                        ),
                      );
                      setCard(next);
                      setError("");
                    }}
                  />
                ) : (
                  <p className="text-sm">
                    Press the {WALLET_NAMES[activeMethod]} button in your summary. You will
                    confirm {money(totalCents, currency)} in the {WALLET_NAMES[activeMethod]}{" "}
                    window, and your credits are added as soon as you do.
                  </p>
                )}
              </div>
            ) : (
              <FormMessage tone="error">
                This page does not have the card fields for this payment provider yet.
              </FormMessage>
            )}
          </div>
        </section>
      </div>

      <aside className="rounded-lg border border-border bg-surface p-5 sm:p-6 lg:sticky lg:top-24">
        <h2 className="text-lg font-semibold tracking-tight">Summary</h2>
        {lines.length === 0 ? (
          <p className="mt-3 text-sm text-muted">No testing credits chosen yet.</p>
        ) : (
          <ul className="mt-4 space-y-3 text-sm">
            {lines.map(({ product, quantity }) => (
              <li key={product.panel} className="flex items-baseline justify-between gap-4">
                <span>
                  {quantity} × {product.short}
                </span>
                <span className="tabular-nums">
                  {money(product.priceCents * quantity, currency)}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-4 flex items-baseline justify-between gap-4 border-t border-border pt-4 font-semibold">
          <span>Total</span>
          <span className="text-lg tabular-nums">{money(totalCents, currency)}</span>
        </p>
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
            <button type="submit" disabled={!canPay || placing} className={payButton}>
              {placing
                ? "Processing your payment…"
                : count > 0
                  ? `Pay ${money(totalCents, currency)}`
                  : "Pay"}
            </button>
          )}
          <p className="text-center text-sm text-muted">
            {placing
              ? "Please keep this page open."
              : "Your codes appear on this page right after payment."}
          </p>
        </div>
      </aside>
    </form>
  );
}
