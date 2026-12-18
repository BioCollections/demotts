"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import { Field, FormMessage, FormSkeleton, SubmitButton } from "@/components/form";
import { ApiError, errorMessage, post } from "@/lib/api";

const MIN_LENGTH = 8;
const linkClass = "text-sm text-brand underline underline-offset-2";

// The token is the part of the emailed link after "#". Browsers do not send
// that part to servers, so it never reaches access logs. Null on the server
// and until the page has loaded in the browser.
const noChanges = () => () => {};
const readToken = () => window.location.hash.slice(1);

export function ResetPasswordForm() {
  const token = useSyncExternalStore(noChanges, readToken, () => null);
  const [validity, setValidity] = useState<"checking" | "valid" | "invalid">("checking");
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const [fieldError, setFieldError] = useState<{ password?: string; confirm?: string }>({});

  useEffect(() => {
    if (token === null) return;
    let current = true;
    const check = token
      ? post<{ valid: boolean }>("/auth/password/reset/check", { token }).then(
          (answer) => answer.valid,
          () => false,
        )
      : Promise.resolve(false);
    void check.then((valid) => {
      if (current) setValidity(valid ? "valid" : "invalid");
    });
    return () => {
      current = false;
    };
  }, [token]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") ?? "");
    const confirm = String(form.get("confirm") ?? "");
    if (password.length < MIN_LENGTH) {
      return setFieldError({ password: `Use at least ${MIN_LENGTH} characters.` });
    }
    if (password !== confirm) {
      return setFieldError({ confirm: "The two passwords do not match." });
    }
    setFieldError({});
    setPending(true);
    setError("");
    try {
      await post("/auth/password/reset", { token, password });
      setDone(true);
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === "RESET_LINK_INVALID") {
        setValidity("invalid");
      } else {
        setError(errorMessage(failure));
      }
    } finally {
      setPending(false);
    }
  }

  if (done) {
    return (
      <div className="mt-6 space-y-5">
        <FormMessage tone="notice">
          Your password has been changed. You have been signed out everywhere and can log in with
          the new password.
        </FormMessage>
        <Link href="/login" className={linkClass}>
          Go to login
        </Link>
      </div>
    );
  }

  if (validity === "checking") return <FormSkeleton />;

  if (validity === "invalid") {
    return (
      <div className="mt-6 space-y-5">
        <FormMessage tone="error">
          This reset link is invalid or has expired. Links work once, for 60 minutes.
        </FormMessage>
        <Link href="/forgot-password" className={linkClass}>
          Request a new link
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="mt-6 space-y-5" noValidate>
      <Field
        label="New password"
        name="password"
        type="password"
        autoComplete="new-password"
        hint={`At least ${MIN_LENGTH} characters.`}
        error={fieldError.password}
        disabled={pending}
      />
      <Field
        label="Confirm new password"
        name="confirm"
        type="password"
        autoComplete="new-password"
        error={fieldError.confirm}
        disabled={pending}
      />
      <FormMessage tone="error">{error}</FormMessage>
      <SubmitButton pending={pending} pendingLabel="Saving…">
        Change Password
      </SubmitButton>
    </form>
  );
}
