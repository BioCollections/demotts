"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import type { AccountKind } from "@/brand/types";
import { AccountKindPicker } from "@/components/account-kind-picker";
import { Field, FormMessage, SubmitButton } from "@/components/form";
import { errorMessage, post } from "@/lib/api";

export function ForgotPasswordForm({ initialKind }: { initialKind: AccountKind }) {
  const [kind, setKind] = useState(initialKind);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [sentTo, setSentTo] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email") ?? "");
    setPending(true);
    setError("");
    try {
      await post("/auth/password/forgot", { kind, email });
      setSentTo(email);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setPending(false);
    }
  }

  if (sentTo) {
    // The same answer whether or not the address has an account.
    return (
      <div className="mt-6 space-y-5">
        <FormMessage tone="notice">
          If <strong className="font-semibold">{sentTo}</strong> has an account, instructions to
          reset the login password have been sent to it. The link in the email works for 60
          minutes.
        </FormMessage>
        <Link href={`/login?as=${kind}`} className="text-sm text-brand underline underline-offset-2">
          Back to login
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="mt-6 space-y-5">
      <p className="text-sm text-muted">
        Enter the email address of your account and we will send you a link to choose a new
        password.
      </p>
      <AccountKindPicker value={kind} onChange={setKind} />
      <Field
        label="Email address"
        name="email"
        type="email"
        autoComplete="username"
        required
        disabled={pending}
      />
      <FormMessage tone="error">{error}</FormMessage>
      <SubmitButton pending={pending} pendingLabel="Sending…">
        Reset Password
      </SubmitButton>
      <Link
        href={`/login?as=${kind}`}
        className="block text-center text-sm text-brand underline-offset-2 hover:underline"
      >
        Back to login
      </Link>
    </form>
  );
}
