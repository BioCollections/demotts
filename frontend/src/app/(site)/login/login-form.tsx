"use client";

import Link from "next/link";
import { brand } from "@/brand";
import { useState, type FormEvent } from "react";
import type { AccountKind } from "@/brand/types";
import { AccountKindPicker } from "@/components/account-kind-picker";
import { Field, FormMessage, SubmitButton } from "@/components/form";
import { errorMessage, post } from "@/lib/api";
import { destinationFor } from "@/lib/destination";

export function LoginForm({ initialKind, next }: { initialKind: AccountKind; next: string }) {
  const [kind, setKind] = useState(initialKind);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    // The typed password never stays in the page, whatever happens next.
    const clearPassword = () => {
      const field = element.elements.namedItem("password");
      if (field instanceof HTMLInputElement) field.value = "";
    };
    setPending(true);
    setError("");
    try {
      const { user } = await post<{ user: { kind: AccountKind } }>("/auth/login", {
        kind,
        email: form.get("email"),
        password: form.get("password"),
      });
      clearPassword();
      // A full page load, not a client-side navigation: Next.js would keep this
      // form alive in memory (email, "Logging in…") and show it again after
      // logout. The session cookie is set, so the server renders the dashboard.
      window.location.replace(destinationFor(user?.kind ?? kind, next));
    } catch (failure) {
      clearPassword();
      setError(errorMessage(failure));
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-6 space-y-5">
      <AccountKindPicker value={kind} onChange={setKind} />
      <Field
        label="Email address"
        name="email"
        type="email"
        autoComplete="username"
        required
        disabled={pending}
      />
      <Field
        label="Password"
        name="password"
        type="password"
        autoComplete="current-password"
        required
        disabled={pending}
        aside={
          <Link
            href={`/forgot-password?as=${kind}`}
            className="text-sm text-brand underline-offset-2 hover:underline"
          >
            Forgot password?
          </Link>
        }
      />
      <FormMessage tone="error">{error}</FormMessage>
      <SubmitButton pending={pending} pendingLabel="Logging in…">
        Login
      </SubmitButton>
      {brand.id === "tts" && kind === "talent" && (
        <p className="text-center text-sm">New to TTS? <Link href="/signup" className="text-brand underline">Create a Talent account</Link></p>
      )}
    </form>
  );
}
