"use client";

import Link from "next/link";
// TEMP(captcha): unused while the widget is commented out below.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
import Script from "next/script";
import { useState, useEffect, useRef, type FormEvent, type ReactNode } from "react";
import { Field, FormMessage, FormSkeleton, SubmitButton } from "@/components/form";
import { ApiError, get, post, errorMessage } from "@/lib/api";
import { Address, Select, type Choice, type Country, type Regions } from "./address";

type Options = {
  countries: Country[];
  languages: Choice[];
  agents: Choice[];
  titles: Choice[];
  min: string;
  max: string;
  siteKey: string;
  regions: Regions;
};
type Captcha = {
  ready: (fn: () => void) => void;
  render: (
    node: HTMLElement,
    options: { sitekey: string; size: string; "error-callback": () => void },
  ) => number;
  getResponse: (id: number) => string;
  reset: (id: number) => void;
};
function captcha() {
  return (window as Window & { grecaptcha?: Captcha }).grecaptcha;
}

export function RegistrationForm() {
  const [options, setOptions] = useState<Options>();
  const [error, setError] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    get<Options>("/auth/signup/options", abort.signal)
      .then(setOptions)
      .catch((e) => {
        if (!abort.signal.aborted) setError(errorMessage(e));
      });
    return () => abort.abort();
  }, []);
  if (error) return <FormMessage tone="error">{error}</FormMessage>;
  return options ? <SignupForm options={options} /> : <FormSkeleton rows={8} />;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0 rounded-xl border border-border bg-surface p-5 sm:p-7">
      <legend className="px-2 text-lg font-semibold">{title}</legend>
      <div className="grid gap-5 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

function passwordChecks(password: string) {
  return [
    ["At least 8 characters", password.length >= 8],
    ["One uppercase letter", /[A-Z]/.test(password)],
    ["One lowercase letter", /[a-z]/.test(password)],
    ["One number", /[0-9]/.test(password)],
    ["One symbol", /[^A-Za-z0-9\s]/.test(password)],
    ["Avoid { } & $ ? ` ~", !/[{}&$?`~\p{Cc}]/u.test(password)],
    ["Up to 72 bytes", new TextEncoder().encode(password).length <= 72],
  ] as const;
}

function Strength({ password }: { password: string }) {
  const checks = passwordChecks(password);
  const score = password ? checks.filter(([, ok]) => ok).length : 0;
  const strong = score === checks.length;
  return (
    <div aria-live="polite" className="sm:col-span-2 text-sm">
      <div className="flex justify-between">
        Password strength{" "}
        <strong>{!password ? "" : strong ? "Strong" : score >= 5 ? "Good" : "Weak"}</strong>
      </div>
      <div className="my-2 h-2 overflow-hidden rounded-full bg-border">
        <div
          className={`h-full transition-all ${strong ? "bg-emerald-600" : score >= 5 ? "bg-amber-500" : "bg-red-500"}`}
          style={{ width: (score / checks.length) * 100 + "%" }}
        />
      </div>
      <ul className="grid gap-1 sm:grid-cols-2">
        {checks.map(([label, met]) => (
          <li key={label} className={password && met ? "text-emerald-700" : "text-muted"}>
            {password && met ? "✓" : "○"} {label}
          </li>
        ))}
      </ul>
    </div>
  );
}

function SignupForm({ options: o }: { options: Options }) {
  const [pending, setPending] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [show, setShow] = useState(false);
  // Set when the backend finds these details already registered (409).
  const [registered, setRegistered] = useState<"email" | "person">();
  const node = useRef<HTMLDivElement>(null);
  const widget = useRef<number | undefined>(undefined);
  const unavailable = () => setError("Verification failed to load. Refresh the page to try again.");
  // TEMP(captcha): unused while the widget is commented out below.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  function renderCaptcha() {
    if (node.current && widget.current === undefined) {
      widget.current = captcha()?.render(node.current, {
        sitekey: o.siteKey,
        size: window.innerWidth < 390 ? "compact" : "normal",
        "error-callback": unavailable,
      });
    }
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    setRegistered(undefined);
    const form = new FormData(e.currentTarget);
    const value = (key: string) => String(form.get(key) ?? "");
    if (!value("city") || !value("state"))
      return setError("Complete the postal code lookup and select your city and state.");
    const number = value("phone").replace(/[ ().-]/g, "");
    const dial = o.countries.find((c) => c.id === value("phoneCountry"))?.dial ?? "";
    const phone = number.startsWith("+") ? number : dial + number;
    form.delete("phoneCountry");
    if (!/^\+[1-9]\d{7,14}$/.test(phone))
      return setError("Check the dialing code and mobile number.");
    if (value("email").trim().toLowerCase() !== value("confirmEmail").trim().toLowerCase())
      return setError("Email addresses do not match.");
    if (!passwordChecks(value("password")).every(([, ok]) => ok))
      return setError("Meet all password requirements before continuing.");
    if (value("password") !== value("confirmPassword")) return setError("Passwords do not match.");
    // TEMP(captcha): disabled while localhost is not an allowed reCAPTCHA
    // domain. Restore these lines, captchaToken below, api.reset(id) in the
    // catch, and the widget and siteKey checks in the JSX.
    // const api = captcha();
    // const id = widget.current;
    // if (!api || id === undefined || !api.getResponse(id))
    //   return setError("Please complete the CAPTCHA.");
    setPending(true);
    setError("");
    form.delete("g-recaptcha-response");
    try {
      await post("/auth/signup", {
        ...Object.fromEntries(form),
        phone,
        consent: form.has("consent"),
        // captchaToken: api.getResponse(id),
      });
      window.location.replace("/account");
    } catch (e) {
      setPending(false);
      setError(errorMessage(e));
      if (e instanceof ApiError && e.status === 409)
        setRegistered(e.code === "PERSON_REGISTERED" ? "person" : "email");
      // api.reset(id);
    }
  }
  return (
    <form method="post" onSubmit={submit} className="space-y-7">
      <p className="text-sm">
        Already registered?{" "}
        <Link className="text-brand underline" href="/login">
          Log in
        </Link>
      </p>
      {/* TEMP(captcha): restore when reCAPTCHA is back.
      {!o.siteKey && (
        <FormMessage tone="error">
          Account creation is unavailable until verification is configured.
        </FormMessage>
      )} */}
      <Section title="Personal details">
        <Select name="title" label="Title" items={o.titles} />
        <Select
          name="gender"
          label="Gender"
          items={[
            { id: "1", name: "Male" },
            { id: "2", name: "Female" },
          ]}
        />
        <Field
          name="firstName"
          label="First name"
          autoComplete="given-name"
          required
          maxLength={50}
        />
        <Field
          name="lastName"
          label="Last name"
          autoComplete="family-name"
          required
          maxLength={50}
        />
        <Field
          name="middleName"
          label="Middle name (optional)"
          autoComplete="additional-name"
          maxLength={50}
        />
        <Field
          name="birthDate"
          type="date"
          label="Date of birth"
          hint="Ages 18–80"
          autoComplete="bday"
          min={o.min}
          max={o.max}
          required
        />
        <Select name="language" label="Preferred language" items={o.languages} />
      </Section>
      <Section title="Talent profile">
        <Field name="stageName" label="Stage name" required maxLength={50} />
        <Select name="agent" label="Agent" items={o.agents} />
        <Field name="stageName2" label="Second stage name (optional)" maxLength={50} />
        <Field name="stageName3" label="Third stage name (optional)" maxLength={50} />
        <Field name="twitter" label="X / Twitter (optional)" maxLength={50} />
      </Section>
      <Section title="Address and phone">
        <Address countries={o.countries} regions={o.regions} />
      </Section>
      <Section title="Sign-in details">
        <Field
          name="email"
          label="Email address"
          type="email"
          autoComplete="username"
          required
          maxLength={50}
        />
        <Field
          name="confirmEmail"
          label="Confirm email address"
          type="email"
          required
          maxLength={50}
          autoComplete="off"
          hint="Type it again; pasting is turned off."
          // Classic signup.asp blocks copy, paste, drag and drop here so the address is retyped.
          onPaste={(e) => e.preventDefault()}
          onDrop={(e) => e.preventDefault()}
          onCopy={(e) => e.preventDefault()}
          onDragStart={(e) => e.preventDefault()}
        />
        <Field
          name="password"
          label="Password"
          type={show ? "text" : "password"}
          autoComplete="new-password"
          required
          maxLength={72}
          onChange={(e) => setPassword(e.target.value)}
          aside={
            <button type="button" className="text-sm text-brand" onClick={() => setShow(!show)}>
              {show ? "Hide" : "Show"} passwords
            </button>
          }
        />
        <Field
          name="confirmPassword"
          label="Confirm password"
          type={show ? "text" : "password"}
          autoComplete="new-password"
          required
          maxLength={72}
        />
        <Strength password={password} />
      </Section>
      <label className="block text-sm">
        <input type="checkbox" required name="consent" /> I agree to the{" "}
        <Link className="text-brand underline" href="/terms-of-use" target="_blank">
          Terms of Use
        </Link>{" "}
        and{" "}
        <Link className="text-brand underline" href="/privacy-policy" target="_blank">
          Privacy Policy
        </Link>
        .
      </label>
      {/* TEMP(captcha): widget disabled while localhost is not an allowed domain.
      {o.siteKey ? (
        <>
          <div ref={node} />
          <Script
            src="https://www.google.com/recaptcha/api.js?render=explicit"
            onReady={() => captcha()?.ready(renderCaptcha)}
            onError={unavailable}
          />
        </>
      ) : null} */}
      <FormMessage tone="error">{error}</FormMessage>
      {registered && (
        <p className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <Link className="text-brand underline" href="/login">
            Sign in instead
          </Link>
          {registered === "email" ? (
            <Link className="text-brand underline" href="/forgot-password">
              Reset your password
            </Link>
          ) : (
            <Link className="text-brand underline" href="/contact">
              Contact us
            </Link>
          )}
        </p>
      )}
      {/* TEMP(captcha): restore the `o.siteKey &&` condition around the button. */}
      <SubmitButton pending={pending} pendingLabel="Creating account…">
        Create account
      </SubmitButton>
    </form>
  );
}
