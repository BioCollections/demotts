"use client";

import {
  ChatCircleTextIcon,
  CheckCircleIcon,
  EnvelopeSimpleIcon,
  type Icon,
} from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { ButtonLink } from "@/components/button-link";
import { Field, FormMessage, SubmitButton } from "@/components/form";
import type { ActivationChannel, ActivationSent, ActivationView } from "@/lib/account-types";
import { ApiError, errorMessage, post } from "@/lib/api";

type Next = { label: string; href: string } | null;

/** Seconds before another text can be asked for (the backend's rule too). */
const TEXT_AGAIN_AFTER = 60;

function Done({ already, next }: { already: boolean; next: Next }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-5 sm:p-7">
      <div className="flex gap-3">
        <CheckCircleIcon size={24} weight="fill" aria-hidden className="mt-0.5 shrink-0 text-emerald-700" />
        <div>
          <h2 className="text-lg font-semibold tracking-tight">
            {already ? "Your account is already activated" : "Your account is activated"}
          </h2>
          <p className="mt-1 text-muted">
            {next ? `Next: ${next.label}.` : "Nothing else is needed to order a test."}
          </p>
        </div>
      </div>
      <div className="mt-6 flex flex-wrap gap-3">
        {next ? <ButtonLink href={next.href}>{next.label}</ButtonLink> : null}
        <ButtonLink href="/account" variant={next ? "secondary" : "primary"}>
          Back to My Account
        </ButtonLink>
      </div>
    </div>
  );
}

function ChannelOption({
  channel,
  icon: OptionIcon,
  title,
  detail,
  unavailable,
  checked,
  onChoose,
}: {
  channel: ActivationChannel;
  icon: Icon;
  title: string;
  detail: string;
  /** Why this way cannot be used now; null when it can. */
  unavailable: string | null;
  checked: boolean;
  onChoose: (channel: ActivationChannel) => void;
}) {
  return (
    <label
      className={
        "flex gap-3 rounded-lg border p-4 transition-colors " +
        (unavailable
          ? "cursor-not-allowed border-border bg-background opacity-70"
          : checked
            ? "cursor-pointer border-brand bg-surface ring-2 ring-brand/20"
            : "cursor-pointer border-border bg-surface hover:border-muted")
      }
    >
      <input
        type="radio"
        name="channel"
        value={channel}
        checked={checked}
        disabled={!!unavailable}
        onChange={() => onChoose(channel)}
        className="mt-1 size-4 shrink-0 accent-brand"
      />
      <span className="min-w-0 text-sm">
        <span className="flex items-center gap-2 font-semibold">
          <OptionIcon size={18} aria-hidden className="shrink-0 text-muted" />
          {title}
        </span>
        <span className="mt-1 block break-words text-muted">{unavailable ?? detail}</span>
      </span>
    </label>
  );
}

/**
 * Classic accact.asp. Sign-up emails a code; it can be emailed again (the same
 * code) or a new one texted to the mobile number on file. Either one activates.
 */
export function ActivationForm({ view: initial, next }: { view: ActivationView; next: Next }) {
  const router = useRouter();
  const [view, setView] = useState(initial);
  const [channel, setChannel] = useState<ActivationChannel>(
    initial.channels.email || !initial.channels.phone ? "email" : "phone",
  );
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [textWait, setTextWait] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [codeError, setCodeError] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  // Counts down to when another text can be asked for.
  useEffect(() => {
    if (textWait <= 0) return;
    const timer = setTimeout(() => setTextWait((seconds) => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [textWait]);

  if (view.activated && !done) return <Done already next={next} />;
  if (done) return <Done already={false} next={next} />;

  const emailUnavailable = view.channels.email
    ? null
    : view.emailsLeft === 0
      ? "We cannot email you more codes. Text it to your phone instead."
      : "Email is not available right now.";
  const phoneUnavailable = view.channels.phone
    ? null
    : view.phone
      ? "Text messages are not available right now."
      : "There is no mobile phone number on your account.";
  const nothingToSend = !view.channels.email && !view.channels.phone;
  const waiting = channel === "phone" && textWait > 0;

  async function send() {
    setSendError(null);
    setSent(null);
    setSending(true);
    try {
      const result = await post<ActivationSent>("/account/activation/send", { channel });
      if (result.activated) {
        setDone(true);
        router.refresh();
        return;
      }
      setView(result.view);
      setSent(
        channel === "email"
          ? `We emailed your activation code to ${result.sentTo}. It can take a few minutes to arrive; check your spam folder too.`
          : `We texted a 6-digit code to ${result.sentTo}. It expires in 10 minutes.`,
      );
      if (channel === "phone") setTextWait(TEXT_AGAIN_AFTER);
    } catch (caught) {
      setSendError(errorMessage(caught));
      const wait =
        caught instanceof ApiError
          ? (caught.body as { retryAfterSeconds?: number } | null)?.retryAfterSeconds
          : undefined;
      if (channel === "phone" && wait && wait <= TEXT_AGAIN_AFTER) setTextWait(wait);
    } finally {
      setSending(false);
    }
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("code") ?? "").trim();
    setError(null);
    setCodeError(undefined);
    if (!code) {
      setCodeError("Enter the code we sent you.");
      return;
    }
    setConfirming(true);
    try {
      await post<{ activated: true }>("/account/activation/confirm", { code });
      setDone(true);
      // The banner, the dashboard and the order page read this again.
      router.refresh();
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "WRONG_CODE") setCodeError(caught.message);
      else setError(errorMessage(caught));
      setConfirming(false);
    }
  }

  return (
    <div className="grid gap-6">
      <p className="max-w-[65ch] text-muted">
        Activating confirms that the email address or phone number on your account is yours. You
        can use your dashboard in the meantime; ordering a test opens once your account is
        activated and complete.
      </p>

      <section
        aria-labelledby="send-title"
        className="rounded-lg border border-border bg-surface p-5 sm:p-7"
      >
        <h2 id="send-title" className="text-lg font-semibold tracking-tight">
          1. Get a code
        </h2>
        <p className="mt-1 max-w-[65ch] text-sm text-muted">
          We emailed a code when you signed up. If you cannot find it, choose where to send one.
        </p>
        <fieldset className="mt-5" disabled={sending}>
          <legend className="sr-only">Send the code by</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <ChannelOption
              channel="email"
              icon={EnvelopeSimpleIcon}
              title="Email"
              detail={view.email}
              unavailable={emailUnavailable}
              checked={channel === "email"}
              onChoose={setChannel}
            />
            <ChannelOption
              channel="phone"
              icon={ChatCircleTextIcon}
              title="Text message"
              detail={view.phone ?? ""}
              unavailable={phoneUnavailable}
              checked={channel === "phone"}
              onChoose={setChannel}
            />
          </div>
        </fieldset>
        <div className="mt-5 grid gap-3 sm:max-w-sm">
          {sent ? <FormMessage tone="notice">{sent}</FormMessage> : null}
          <FormMessage tone="error">{sendError}</FormMessage>
          <button
            type="button"
            onClick={send}
            disabled={sending || nothingToSend || waiting}
            className="inline-flex items-center justify-center rounded-md border border-border bg-surface px-5 py-2.5 text-sm font-semibold text-foreground transition-transform hover:border-brand hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-border disabled:hover:text-foreground"
          >
            {sending
              ? "Sending…"
              : waiting
                ? `Text again in ${textWait} s`
                : sent
                  ? channel === "email"
                    ? "Email the Code Again"
                    : "Text a New Code"
                  : channel === "email"
                    ? "Email Me the Code"
                    : "Text Me a Code"}
          </button>
          {nothingToSend ? (
            <p className="text-sm text-muted">
              Please <Link href="/contact" className="underline hover:text-brand">contact us</Link> to
              activate your account.
            </p>
          ) : null}
        </div>
      </section>

      <form
        onSubmit={confirm}
        noValidate
        aria-labelledby="confirm-title"
        className="rounded-lg border border-border bg-surface p-5 sm:p-7"
      >
        <h2 id="confirm-title" className="text-lg font-semibold tracking-tight">
          2. Enter the code
        </h2>
        <div className="mt-5 grid gap-4 sm:max-w-sm">
          <Field
            label="Activation code"
            name="code"
            type="text"
            inputMode="text"
            autoComplete="one-time-code"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={20}
            required
            error={codeError}
            hint="The code from the email, or the 6 digits we texted."
            className="block w-full rounded-md border border-border bg-surface px-3 py-2 font-mono text-base tracking-widest text-foreground outline-none focus:border-brand focus:ring-2 focus:ring-brand/25 aria-[invalid=true]:border-brand disabled:opacity-60"
          />
          <FormMessage tone="error">{error}</FormMessage>
          <SubmitButton pending={confirming} pendingLabel="Activating…">
            Activate Account
          </SubmitButton>
        </div>
      </form>
    </div>
  );
}
