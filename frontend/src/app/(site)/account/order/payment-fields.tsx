"use client";

import { AppleLogoIcon, CreditCardIcon, GoogleLogoIcon, LockSimpleIcon } from "@phosphor-icons/react";
import type { ComponentProps } from "react";
import {
  BILLING_COUNTRIES,
  type CardEntry,
  type CardErrors,
  type PaymentMethod,
} from "@/lib/payments";

const inputClass =
  "block w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground outline-none " +
  "focus:border-brand focus:ring-2 focus:ring-brand/25 aria-[invalid=true]:border-brand disabled:opacity-60";

const METHODS: Record<PaymentMethod, { label: string; Icon: typeof CreditCardIcon }> = {
  card: { label: "Card", Icon: CreditCardIcon },
  "apple-pay": { label: "Apple Pay", Icon: AppleLogoIcon },
  "google-pay": { label: "Google Pay", Icon: GoogleLogoIcon },
};

/** Card, Apple Pay or Google Pay. Only the ways this browser can use are listed. */
export function MethodPicker({
  methods,
  value,
  onChange,
  disabled,
}: {
  methods: PaymentMethod[];
  value: PaymentMethod;
  onChange: (method: PaymentMethod) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset disabled={disabled}>
      <legend className="mb-2 text-sm font-medium">Pay with</legend>
      <div className="grid gap-2 sm:grid-cols-3">
        {methods.map((method) => {
          const { label, Icon } = METHODS[method];
          return (
            <label
              key={method}
              className="flex cursor-pointer items-center gap-2.5 rounded-md border border-border bg-surface px-3 py-2.5 text-sm font-medium transition-colors hover:border-brand has-checked:border-brand has-checked:ring-2 has-checked:ring-brand/25 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand has-disabled:cursor-not-allowed has-disabled:opacity-60"
            >
              <input
                type="radio"
                name="payment-method"
                className="size-4 accent-(--brand)"
                checked={value === method}
                onChange={() => onChange(method)}
              />
              <Icon size={20} aria-hidden />
              {label}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/**
 * One card input. It has no `name`, so the browser can never put what is
 * typed here into a form post or a URL: it only ever goes to the processor.
 */
function CardInput({
  id,
  label,
  error,
  hint,
  className,
  ...input
}: ComponentProps<"input"> & { id: string; label: string; error?: string; hint?: string }) {
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        className={inputClass}
        {...input}
      />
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

/** Groups the digits in fours as they are typed. */
const groupDigits = (value: string) =>
  value
    .replace(/\D/g, "")
    .slice(0, 16)
    .replace(/(.{4})(?=.)/g, "$1 ");

/** Puts the slash in "MM/YY" as it is typed. */
function expiryText(value: string, previous: string): string {
  const typed = value.replace(/[^\d/]/g, "").slice(0, 7);
  // Deleting the slash must not put it straight back.
  if (typed.length < previous.length) return typed;
  return /^\d{2}$/.test(typed) ? `${typed}/` : typed;
}

/** The card and its billing address. */
export function CardFields({
  card,
  errors,
  onChange,
  disabled,
}: {
  card: CardEntry;
  errors: CardErrors;
  onChange: (card: CardEntry) => void;
  disabled?: boolean;
}) {
  const set = (field: keyof CardEntry, value: string) => onChange({ ...card, [field]: value });
  return (
    <fieldset disabled={disabled} className="space-y-4">
      <legend className="sr-only">Card details</legend>
      <div className="grid gap-4 sm:grid-cols-4">
        <CardInput
          id="card-name"
          label="Name on card"
          className="sm:col-span-4"
          autoComplete="cc-name"
          maxLength={64}
          value={card.name}
          error={errors.name}
          onChange={(event) => set("name", event.target.value)}
        />
        <CardInput
          id="card-number"
          label="Card number"
          className="sm:col-span-4"
          inputMode="numeric"
          autoComplete="cc-number"
          hint="Visa, Mastercard, American Express or Discover."
          value={card.number}
          error={errors.number}
          onChange={(event) => set("number", groupDigits(event.target.value))}
        />
        <CardInput
          id="card-expiry"
          label="Expiration date"
          className="sm:col-span-2"
          inputMode="numeric"
          autoComplete="cc-exp"
          placeholder="MM/YY"
          value={card.expiry}
          error={errors.expiry}
          onChange={(event) => set("expiry", expiryText(event.target.value, card.expiry))}
        />
        <CardInput
          id="card-code"
          label="Security code"
          className="sm:col-span-2"
          inputMode="numeric"
          autoComplete="cc-csc"
          maxLength={4}
          hint="3 digits on the back, or 4 on the front for American Express."
          value={card.code}
          error={errors.code}
          onChange={(event) => set("code", event.target.value.replace(/\D/g, ""))}
        />
        <CardInput
          id="card-address"
          label="Billing address"
          className="sm:col-span-4"
          autoComplete="billing street-address"
          maxLength={60}
          value={card.address}
          error={errors.address}
          onChange={(event) => set("address", event.target.value)}
        />
        <CardInput
          id="card-zip"
          label="ZIP or postal code"
          className="sm:col-span-2"
          autoComplete="billing postal-code"
          maxLength={20}
          value={card.zip}
          error={errors.zip}
          onChange={(event) => set("zip", event.target.value)}
        />
        <div className="sm:col-span-2">
          <label htmlFor="card-country" className="mb-1.5 block text-sm font-medium">
            Country
          </label>
          <select
            id="card-country"
            autoComplete="billing country"
            className={inputClass}
            value={card.country}
            onChange={(event) => set("country", event.target.value)}
          >
            {BILLING_COUNTRIES.map((country) => (
              <option key={country.code} value={country.code}>
                {country.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="flex items-start gap-2 text-sm text-muted">
        <LockSimpleIcon size={18} className="mt-0.5 shrink-0" aria-hidden />
        <span>
          Your card details go straight from this page to Authorize.net, our payment processor.
          They are not stored here.
        </span>
      </p>
    </fieldset>
  );
}
