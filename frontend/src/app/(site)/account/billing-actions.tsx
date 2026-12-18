"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { FormMessage } from "@/components/form";
import { del, errorMessage, post } from "@/lib/api";
import {
  cardBrand,
  TEST_CARDS,
  type BillingCard,
  type BillingOutcome,
  type BillingPlan,
  type BillingView,
  type CancelReason,
  type TermsContext,
} from "@/lib/billing-types";
import { money } from "@/lib/order-types";
import {
  cardErrors,
  EMPTY_CARD,
  PaymentError,
  prepareCard,
  tokenizeCard,
  type CardEntry,
  type CardErrors,
} from "@/lib/payments";
import { CardFields } from "./order/payment-fields";

/*
 * What the Billing page does (classic membership.asp): agree to the terms,
 * keep or remove a card, choose the default card, join a plan, pay a failed
 * renewal again, cancel. Each action asks first in a dialog, with the words
 * of the classic page, then shows what the server answered and reloads the
 * page's figures. Card numbers go from here to the payment processor only.
 */

const usd = (cents: number) => money(cents, "USD");

const primaryButton =
  "inline-flex items-center justify-center rounded-md bg-brand px-4 py-2 text-sm font-semibold text-white transition-transform hover:bg-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60";
const quietButton =
  "inline-flex items-center justify-center rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium hover:border-brand hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-60";
const textButton =
  "rounded-sm text-sm font-medium underline underline-offset-2 hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-60";

type Billing = {
  cards: BillingCard[];
  payment: BillingView["payment"];
  /** Runs `next` once the terms are agreed to, asking first when they are not. */
  withTerms(context: TermsContext, next: () => void): void;
  /** Shows what an action did and reloads the page's figures. */
  done(outcome: BillingOutcome): void;
  addCard(): void;
};

const BillingContext = createContext<Billing | null>(null);

function useBilling(): Billing {
  const billing = useContext(BillingContext);
  if (!billing) throw new Error("Billing actions need <BillingActions>");
  return billing;
}

const cardName = (card: BillingCard) =>
  `${cardBrand(card.brand)} ending in ${card.last4}`;

/** A modal dialog, open for as long as it is on the page. */
function Modal({
  title,
  onClose,
  locked,
  wide,
  children,
}: {
  title: string;
  onClose: () => void;
  /** An answer is awaited: Escape does not close it. */
  locked?: boolean;
  wide?: boolean;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // Closed before it leaves the page, so focus goes back to the button that opened it.
  useLayoutEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!locked) onClose();
      }}
      className={`m-auto max-h-[90dvh] rounded-lg border border-border bg-surface p-0 text-foreground backdrop:bg-foreground/40 ${
        wide
          ? "w-[min(42rem,calc(100vw-2rem))]"
          : "w-[min(30rem,calc(100vw-2rem))]"
      }`}
    >
      <div className="max-h-[90dvh] overflow-y-auto p-6">
        <h2 id={titleId} className="text-lg font-semibold tracking-tight">
          {title}
        </h2>
        {children}
      </div>
    </dialog>
  );
}

/** One request at a time, with what went wrong when it did. */
function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (failure) {
      setError(
        failure instanceof PaymentError
          ? failure.message
          : errorMessage(failure),
      );
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}

function DialogButtons({ children }: { children: ReactNode }) {
  return (
    <div className="mt-6 flex flex-wrap justify-end gap-3">{children}</div>
  );
}

/** Asks, then does it. Stays open with the reason when the server refuses. */
function Confirm({
  title,
  confirm,
  cancel = "Not now",
  action,
  onClose,
  children,
}: {
  title: string;
  confirm: string;
  cancel?: string;
  action: () => Promise<BillingOutcome>;
  onClose: () => void;
  children: ReactNode;
}) {
  const billing = useBilling();
  const { busy, error, run } = useAction();
  return (
    <Modal title={title} onClose={onClose} locked={busy}>
      <div className="mt-3 space-y-3 text-sm leading-relaxed">{children}</div>
      {error ? (
        <div className="mt-4">
          <FormMessage tone="error">{error}</FormMessage>
        </div>
      ) : null}
      <DialogButtons>
        <button
          type="button"
          className={quietButton}
          disabled={busy}
          onClick={onClose}
        >
          {cancel}
        </button>
        <button
          type="button"
          className={primaryButton}
          disabled={busy}
          onClick={() =>
            run(async () => {
              const outcome = await action();
              onClose();
              billing.done(outcome);
            })
          }
        >
          {busy ? "Please wait…" : confirm}
        </button>
      </DialogButtons>
    </Modal>
  );
}

/**
 * The membership terms, as staff wrote them. They are HTML from the database,
 * so they are shown in a frame that can run nothing and reach nothing.
 */
function TermsDialog({
  content,
  context,
  onAgreed,
  onClose,
}: {
  content: string;
  context: TermsContext;
  onAgreed: () => void;
  onClose: () => void;
}) {
  const { busy, error, run } = useAction();
  const page = useMemo(
    () =>
      '<!doctype html><meta charset="utf-8"><style>' +
      'body{margin:16px;font:14px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;color:#1c1917;background:#fff}' +
      "h1,h2,h3{line-height:1.25}a{color:inherit}</style>" +
      content,
    [content],
  );
  return (
    <Modal title="Terms & Conditions" onClose={onClose} locked={busy} wide>
      <p className="mt-1 text-sm text-muted">
        Please review and accept the terms to continue.
      </p>
      <iframe
        title="Terms and Conditions"
        sandbox=""
        srcDoc={page}
        className="mt-4 h-[50dvh] w-full rounded-md border border-border bg-white"
      />
      {error ? (
        <div className="mt-4">
          <FormMessage tone="error">{error}</FormMessage>
        </div>
      ) : null}
      <DialogButtons>
        <button
          type="button"
          className={quietButton}
          disabled={busy}
          onClick={onClose}
        >
          I Do Not Agree
        </button>
        <button
          type="button"
          className={primaryButton}
          disabled={busy}
          onClick={() =>
            run(async () => {
              await post("/billing/terms/accept", { context });
              onAgreed();
            })
          }
        >
          {busy ? "Please wait…" : "I Agree"}
        </button>
      </DialogButtons>
    </Modal>
  );
}

function AddCardDialog({ onClose }: { onClose: () => void }) {
  const billing = useBilling();
  const pay = billing.payment;
  const [card, setCard] = useState<CardEntry>(EMPTY_CARD);
  const [problems, setProblems] = useState<CardErrors>({});
  const [testCard, setTestCard] = useState(TEST_CARDS[0].token);
  const { busy, error, run } = useAction();
  const cardConfig = pay.card;
  const fake = pay.provider === "fake";

  // Authorize.net's script is fetched while the card is being typed.
  useEffect(() => {
    if (cardConfig) prepareCard(cardConfig).catch(() => undefined);
  }, [cardConfig]);

  const save = () =>
    run(async () => {
      let body: unknown;
      if (fake) {
        body = {
          paymentToken: testCard,
          billing: {
            firstName: "Sample",
            lastName: "Person",
            address: "1 Sample Street",
            zip: "33101",
            country: "US",
          },
        };
      } else if (cardConfig) {
        const found = cardErrors(card);
        setProblems(found);
        if (Object.keys(found).length > 0)
          throw new PaymentError("Check your card details.");
        try {
          const details = await tokenizeCard(cardConfig, card);
          body = {
            paymentToken: details.token,
            billing: details.billing,
            last4: card.number.replace(/\D/g, "").slice(-4),
          };
        } catch (failure) {
          if (failure instanceof PaymentError && failure.field) {
            setProblems({ [failure.field]: failure.message });
          }
          throw failure;
        }
      } else {
        throw new PaymentError("Cards cannot be added right now.");
      }
      const outcome = await post<BillingOutcome>("/billing/cards", body);
      onClose();
      billing.done(outcome);
    });

  return (
    <Modal title="Add a card" onClose={onClose} locked={busy} wide>
      <p className="mt-1 text-sm text-muted">
        The card is checked and kept by our payment processor for your
        membership payments. It is not charged when you add it.
      </p>
      <form
        className="mt-5"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {fake ? (
          <fieldset
            disabled={busy}
            className="rounded-lg border border-dashed border-border p-4"
          >
            <legend className="px-1 text-sm font-medium">Test card</legend>
            <p className="text-sm text-muted">
              No payment provider is connected in this environment, and no card
              is kept. Choose how the card should behave.
            </p>
            <div className="mt-3 space-y-2">
              {TEST_CARDS.map((choice) => (
                <label
                  key={choice.token}
                  className="flex cursor-pointer items-center gap-3 text-sm"
                >
                  <input
                    type="radio"
                    name="test-card"
                    className="size-4 accent-(--brand)"
                    checked={testCard === choice.token}
                    onChange={() => setTestCard(choice.token)}
                  />
                  {choice.label}
                </label>
              ))}
            </div>
          </fieldset>
        ) : cardConfig ? (
          <CardFields
            card={card}
            errors={problems}
            onChange={setCard}
            disabled={busy}
          />
        ) : (
          <FormMessage tone="error">
            Cards cannot be added right now.
          </FormMessage>
        )}
        {error ? (
          <div className="mt-4">
            <FormMessage tone="error">{error}</FormMessage>
          </div>
        ) : null}
        <DialogButtons>
          <button
            type="button"
            className={quietButton}
            disabled={busy}
            onClick={onClose}
          >
            Not now
          </button>
          <button
            type="submit"
            className={primaryButton}
            disabled={busy || (!fake && !cardConfig)}
          >
            {busy ? "Saving…" : "Save card"}
          </button>
        </DialogButtons>
      </form>
    </Modal>
  );
}

/**
 * Around the Billing page: holds what the last action answered, and the two
 * dialogs any part of the page can ask for (the terms, the card form).
 */
export function BillingActions({
  view,
  children,
}: {
  view: Pick<BillingView, "cards" | "payment" | "terms">;
  children: ReactNode;
}) {
  const router = useRouter();
  const [notice, setNotice] = useState<BillingOutcome | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [asking, setAsking] = useState<{
    context: TermsContext;
    next: () => void;
  } | null>(null);
  const [addingCard, setAddingCard] = useState(false);
  const noticeRef = useRef<HTMLDivElement>(null);
  const terms = agreed ? null : view.terms;

  useEffect(() => {
    if (notice)
      noticeRef.current?.scrollIntoView({
        block: "nearest",
        behavior: "smooth",
      });
  }, [notice]);

  const billing: Billing = {
    cards: view.cards,
    payment: view.payment,
    withTerms(context, next) {
      if (terms) setAsking({ context, next });
      else next();
    },
    done(outcome) {
      setNotice(outcome);
      router.refresh();
    },
    addCard() {
      billing.withTerms("add_payment_method", () => setAddingCard(true));
    },
  };

  return (
    <BillingContext.Provider value={billing}>
      <div ref={noticeRef} className="scroll-mt-24">
        {notice ? (
          <div className="mb-8 max-w-[75ch]">
            <FormMessage tone="notice">{notice.message}</FormMessage>
          </div>
        ) : null}
      </div>
      {children}
      {asking && terms ? (
        <TermsDialog
          content={terms.content}
          context={asking.context}
          onClose={() => setAsking(null)}
          onAgreed={() => {
            const { next } = asking;
            setAgreed(true);
            setAsking(null);
            next();
          }}
        />
      ) : null}
      {addingCard ? (
        <AddCardDialog onClose={() => setAddingCard(false)} />
      ) : null}
    </BillingContext.Provider>
  );
}

export function AddCardButton({ first }: { first: boolean }) {
  const billing = useBilling();
  return (
    <button type="button" className={quietButton} onClick={billing.addCard}>
      {first ? "Add a card" : "Add another card"}
    </button>
  );
}

/** "Make default" and "Remove" beside a card on file. */
export function CardButtons({ card }: { card: BillingCard }) {
  const billing = useBilling();
  const [asking, setAsking] = useState<"default" | "remove" | null>(null);
  return (
    <span className="flex flex-wrap gap-x-4 gap-y-1">
      {card.isDefault ? null : (
        <button
          type="button"
          className={textButton}
          onClick={() =>
            billing.withTerms("set_default_payment_method", () =>
              setAsking("default"),
            )
          }
        >
          Make default
          <span className="sr-only">: {cardName(card)}</span>
        </button>
      )}
      <button
        type="button"
        className={textButton}
        onClick={() => setAsking("remove")}
      >
        Remove
        <span className="sr-only">: {cardName(card)}</span>
      </button>
      {asking === "default" ? (
        <Confirm
          title="Make this card your default?"
          confirm="Make default"
          onClose={() => setAsking(null)}
          action={() =>
            post<BillingOutcome>(`/billing/cards/${card.id}/default`)
          }
        >
          <p>{cardName(card)} will be used for your membership renewals.</p>
        </Confirm>
      ) : null}
      {asking === "remove" ? (
        <Confirm
          title={`Remove card ending in ${card.last4}?`}
          confirm="Remove card"
          cancel="Keep card"
          onClose={() => setAsking(null)}
          action={() => del<BillingOutcome>(`/billing/cards/${card.id}`)}
        >
          <p>You can always add the card again later.</p>
        </Confirm>
      ) : null}
    </span>
  );
}

/** "Join" beside a plan: the default card is charged for the first month. */
export function JoinButton({ plan }: { plan: BillingPlan }) {
  const billing = useBilling();
  const [asking, setAsking] = useState(false);
  const card = billing.cards.find((each) => each.isDefault);
  return (
    <>
      <button
        type="button"
        className={primaryButton}
        onClick={() => billing.withTerms("signup", () => setAsking(true))}
      >
        Join
        <span className="sr-only">: {plan.name}</span>
      </button>
      {asking && !card ? (
        <Modal
          title="Add a payment method first"
          onClose={() => setAsking(false)}
        >
          <p className="mt-3 text-sm leading-relaxed">
            To join {plan.name}, add the card your membership will be charged
            to. You can then join the plan.
          </p>
          <DialogButtons>
            <button
              type="button"
              className={quietButton}
              onClick={() => setAsking(false)}
            >
              Not now
            </button>
            <button
              type="button"
              className={primaryButton}
              onClick={() => {
                setAsking(false);
                billing.addCard();
              }}
            >
              Add a card
            </button>
          </DialogButtons>
        </Modal>
      ) : null}
      {asking && card ? (
        <Confirm
          title={`Join ${plan.name}?`}
          confirm={`Join and pay ${usd(plan.priceCents)}`}
          onClose={() => setAsking(false)}
          action={() =>
            post<BillingOutcome>("/billing/membership", {
              planId: plan.id,
              expectedPriceCents: plan.priceCents,
            })
          }
        >
          <p>
            Your default card ({cardName(card)}) will be charged{" "}
            <strong className="font-semibold tabular-nums">
              {usd(plan.priceCents)}
            </strong>{" "}
            now and then every month until you cancel.
          </p>
          <p className="text-muted">
            Membership payments are final and non-refundable.
          </p>
        </Confirm>
      ) : null}
    </>
  );
}

/** Pays the failed renewal again with the default card. */
export function RetryButton({ amountCents }: { amountCents: number | null }) {
  const billing = useBilling();
  const [asking, setAsking] = useState(false);
  const card = billing.cards.find((each) => each.isDefault);
  const amount = amountCents === null ? null : usd(amountCents);
  return (
    <>
      <button
        type="button"
        className={primaryButton}
        onClick={() => billing.withTerms("renewal", () => setAsking(true))}
      >
        Retry payment
      </button>
      {asking && !card ? (
        <Modal
          title="Add a payment method first"
          onClose={() => setAsking(false)}
        >
          <p className="mt-3 text-sm leading-relaxed">
            You have no default card to charge. Add a card, then retry the
            payment.
          </p>
          <DialogButtons>
            <button
              type="button"
              className={quietButton}
              onClick={() => setAsking(false)}
            >
              Not now
            </button>
            <button
              type="button"
              className={primaryButton}
              onClick={() => {
                setAsking(false);
                billing.addCard();
              }}
            >
              Add a card
            </button>
          </DialogButtons>
        </Modal>
      ) : null}
      {asking && card ? (
        <Confirm
          title="Retry your membership payment?"
          confirm={amount ? `Pay ${amount}` : "Pay now"}
          onClose={() => setAsking(false)}
          action={() => post<BillingOutcome>("/billing/membership/retry")}
        >
          <p>
            Your default card ({cardName(card)}) will be charged
            {amount ? (
              <>
                {" "}
                <strong className="font-semibold tabular-nums">{amount}</strong>
              </>
            ) : null}{" "}
            now. To use another card, make it your default first.
          </p>
        </Confirm>
      ) : null}
    </>
  );
}

export function CancelButton({ reasons }: { reasons: CancelReason[] }) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <button
        type="button"
        className={textButton}
        onClick={() => setAsking(true)}
      >
        Cancel membership
      </button>
      {asking ? (
        <CancelDialog reasons={reasons} onClose={() => setAsking(false)} />
      ) : null}
    </>
  );
}

function CancelDialog({
  reasons,
  onClose,
}: {
  reasons: CancelReason[];
  onClose: () => void;
}) {
  const billing = useBilling();
  const { busy, error, run } = useAction();
  const [reasonId, setReasonId] = useState<number | null>(null);
  const [notes, setNotes] = useState("");
  const [missing, setMissing] = useState(false);
  const reason = reasons.find((each) => each.id === reasonId);
  const notesId = useId();
  return (
    <Modal title="Cancel your membership?" onClose={onClose} locked={busy}>
      <p className="mt-3 text-sm leading-relaxed">
        We&rsquo;re sorry to see you go. You will keep your membership benefits
        until the end of your current paid period, after which your membership
        will end.
      </p>
      <form
        className="mt-5"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (reasonId === null) return setMissing(true);
          void run(async () => {
            const outcome = await post<BillingOutcome>(
              "/billing/membership/cancel",
              {
                reasonId,
                ...(reason?.freeText && notes.trim()
                  ? { notes: notes.trim() }
                  : {}),
              },
            );
            onClose();
            billing.done(outcome);
          });
        }}
      >
        <fieldset disabled={busy}>
          <legend className="text-sm font-medium">
            Why are you canceling?
          </legend>
          <div className="mt-2 space-y-2">
            {reasons.map((each) => (
              <label
                key={each.id}
                className="flex cursor-pointer items-center gap-3 text-sm"
              >
                <input
                  type="radio"
                  name="cancel-reason"
                  className="size-4 accent-(--brand)"
                  checked={reasonId === each.id}
                  onChange={() => {
                    setReasonId(each.id);
                    setMissing(false);
                  }}
                />
                {each.description}
              </label>
            ))}
          </div>
          {reason?.freeText ? (
            <div className="mt-4">
              <label
                htmlFor={notesId}
                className="mb-1.5 block text-sm font-medium"
              >
                Tell us more{" "}
                <span className="font-normal text-muted">(optional)</span>
              </label>
              <textarea
                id={notesId}
                rows={3}
                maxLength={500}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                className="block w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground outline-none focus:border-brand focus:ring-2 focus:ring-brand/25"
              />
            </div>
          ) : null}
        </fieldset>
        {missing || error ? (
          <div className="mt-4">
            <FormMessage tone="error">
              {error ?? "Please select a cancellation reason."}
            </FormMessage>
          </div>
        ) : null}
        <DialogButtons>
          <button
            type="button"
            className={primaryButton}
            disabled={busy}
            onClick={onClose}
          >
            Keep My Membership
          </button>
          <button type="submit" className={quietButton} disabled={busy}>
            {busy ? "Please wait…" : "Cancel Membership"}
          </button>
        </DialogButtons>
      </form>
    </Modal>
  );
}
