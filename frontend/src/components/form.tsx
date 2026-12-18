import type { ComponentProps, ReactNode } from "react";

const inputClass =
  "block w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground " +
  "outline-none focus:border-brand focus:ring-2 focus:ring-brand/25 " +
  "aria-[invalid=true]:border-brand disabled:opacity-60";

type FieldProps = ComponentProps<"input"> & {
  label: string;
  name: string;
  /** Shown under the input and announced with it. */
  error?: string;
  hint?: string;
  /** Sits on the label row, e.g. a "Forgot password?" link. */
  aside?: ReactNode;
};

/** Label above, input, then hint or error below. */
export function Field({ label, name, error, hint, aside, ...input }: FieldProps) {
  const describedBy = error ? `${name}-error` : hint ? `${name}-hint` : undefined;
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <label htmlFor={name} className="text-sm font-medium">
          {label}
        </label>
        {aside}
      </div>
      <input
        id={name}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={inputClass}
        {...input}
      />
      {error ? (
        <p id={`${name}-error`} className="mt-1.5 text-sm text-brand-strong">
          {error}
        </p>
      ) : hint ? (
        <p id={`${name}-hint`} className="mt-1.5 text-sm text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** Same shape as ButtonLink's primary variant. */
export function SubmitButton({
  pending,
  pendingLabel,
  children,
}: {
  pending: boolean;
  pendingLabel: string;
  children: ReactNode;
}) {
  return (
    <button
      type="submit"
      disabled={pending}
      className="inline-flex w-full items-center justify-center rounded-md bg-brand px-5 py-2.5 text-sm font-semibold text-white transition-transform hover:bg-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand active:scale-[0.98] disabled:cursor-wait disabled:opacity-70"
    >
      {pending ? pendingLabel : children}
    </button>
  );
}

/** A form-level message. Errors are announced at once, notices politely. */
export function FormMessage({ tone, children }: { tone: "error" | "notice"; children: ReactNode }) {
  if (!children) return null;
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={
        "rounded-md border px-3 py-2.5 text-sm " +
        (tone === "error"
          ? "border-brand/40 bg-brand/5 text-brand-strong"
          : "border-border bg-background text-foreground")
      }
    >
      {children}
    </p>
  );
}

/** The centered card the sign-in pages share. */
export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-4 py-14">
      <div className="w-full max-w-md rounded-lg border border-border bg-surface p-6 sm:p-8">
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {children}
      </div>
    </div>
  );
}

/** Placeholder with the form's shape while the session check runs. */
export function FormSkeleton({ rows = 2 }: { rows?: number }) {
  return (
    <div className="mt-6 space-y-5" aria-hidden>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i}>
          <div className="mb-1.5 h-4 w-24 rounded bg-border/60" />
          <div className="h-[38px] rounded-md bg-border/40" />
        </div>
      ))}
      <div className="h-10 rounded-md bg-border/60" />
    </div>
  );
}
