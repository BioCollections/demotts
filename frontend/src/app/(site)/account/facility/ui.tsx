"use client";
import {
  CheckCircleIcon,
  SpinnerGapIcon,
  WarningCircleIcon,
  XIcon,
} from "@phosphor-icons/react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import Link from "next/link";
import { ApiError } from "@/lib/api";

export const card = "rounded-xl border border-border bg-surface";
export const input =
  "block w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/25 disabled:bg-background disabled:text-muted";

const buttons = {
  primary: "bg-brand text-white hover:bg-brand-strong",
  secondary: "border border-border bg-surface text-foreground hover:border-brand hover:text-brand",
  ghost: "text-brand hover:bg-brand/5",
};
export function Button({
  variant = "primary",
  busy = false,
  className = "",
  children,
  disabled,
  ...props
}: ComponentProps<"button"> & { variant?: keyof typeof buttons; busy?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={`inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md px-4 py-2 text-sm font-semibold transition active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-60 ${buttons[variant]} ${className}`}
    >
      {busy && <SpinnerGapIcon size={16} className="animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

const tones = {
  neutral: "bg-background text-muted border-border",
  good: "bg-emerald-50 text-emerald-800 border-emerald-200",
  warn: "bg-amber-50 text-amber-900 border-amber-200",
  bad: "bg-red-50 text-red-800 border-red-200",
  brand: "bg-brand/10 text-brand-strong border-brand/20",
};
export function Badge({ tone = "neutral", children }: { tone?: keyof typeof tones; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${tones[tone]}`}>
      {children}
    </span>
  );
}

export function Section({
  title,
  description,
  action,
  children,
  className = "",
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`${card} p-5 sm:p-6 ${className}`}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold tracking-tight">{title}</h2>
          {description && <p className="mt-1 text-sm text-muted">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Notice({
  tone = "warn",
  title,
  children,
}: {
  tone?: "warn" | "info";
  title: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={`flex gap-3 rounded-xl border p-4 text-sm ${
        tone === "warn" ? "border-amber-200 bg-amber-50" : "border-border bg-surface"
      }`}
    >
      <WarningCircleIcon
        size={20}
        weight="fill"
        aria-hidden
        className={`mt-0.5 shrink-0 ${tone === "warn" ? "text-amber-600" : "text-brand"}`}
      />
      <div>
        <p className="font-semibold">{title}</p>
        {children && <div className="mt-1 text-muted">{children}</div>}
      </div>
    </div>
  );
}

/** A modal confirmation built on <dialog>: focus trap and Escape for free. */
export function useConfirm() {
  const ref = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<{
    title: string;
    body: ReactNode;
    action: string;
    resolve: (ok: boolean) => void;
  } | null>(null);
  const ask = useCallback(
    (title: string, body: ReactNode, action: string) =>
      new Promise<boolean>((resolve) => setState({ title, body, action, resolve })),
    [],
  );
  useEffect(() => {
    if (state && !ref.current?.open) ref.current?.showModal();
  }, [state]);
  const close = (ok: boolean) => {
    state?.resolve(ok);
    ref.current?.close();
    setState(null);
  };
  const dialog = (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close(false);
      }}
      className="m-auto w-[min(28rem,calc(100%-2rem))] rounded-xl border border-border bg-surface p-0 text-foreground shadow-xl backdrop:bg-black/40"
    >
      {state && (
        <div className="p-6">
          <h2 className="text-lg font-semibold tracking-tight">{state.title}</h2>
          <div className="mt-2 text-sm text-muted">{state.body}</div>
          <div className="mt-6 flex justify-end gap-3">
            <Button variant="secondary" onClick={() => close(false)}>
              Cancel
            </Button>
            <Button autoFocus onClick={() => close(true)}>
              {state.action}
            </Button>
          </div>
        </div>
      )}
    </dialog>
  );
  return { ask, dialog };
}

type Toast = { tone: "ok" | "error"; text: string } | null;
export function ToastView({ toast, onClose }: { toast: Toast; onClose: () => void }) {
  useEffect(() => {
    if (toast?.tone !== "ok") return;
    const t = setTimeout(onClose, 6000);
    return () => clearTimeout(t);
  }, [toast, onClose]);
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex justify-center sm:inset-x-auto sm:right-6">
      {toast && (
        <div
          role={toast.tone === "error" ? "alert" : "status"}
          className={`pointer-events-auto flex max-w-md items-start gap-3 rounded-lg border p-4 text-sm shadow-lg ${
            toast.tone === "error" ? "border-red-200 bg-red-50 text-red-900" : "border-emerald-200 bg-emerald-50 text-emerald-900"
          }`}
        >
          {toast.tone === "error" ? (
            <WarningCircleIcon size={20} weight="fill" className="shrink-0" aria-hidden />
          ) : (
            <CheckCircleIcon size={20} weight="fill" className="shrink-0" aria-hidden />
          )}
          <p className="flex-1">{toast.text}</p>
          <button onClick={onClose} aria-label="Dismiss" className="shrink-0 opacity-70 hover:opacity-100">
            <XIcon size={16} />
          </button>
        </div>
      )}
    </div>
  );
}

const message = (e: unknown) =>
  e instanceof ApiError || e instanceof Error ? e.message : "Something went wrong. Please try again.";

/** Busy state per action key, plus a toast for the outcome. */
export function useActions() {
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast>(null);
  const clear = useCallback(() => setToast(null), []);
  const run = useCallback(
    async (key: string, fn: () => Promise<string | void>) => {
      if (busy) return false;
      setBusy(key);
      setToast(null);
      try {
        const text = await fn();
        if (text) setToast({ tone: "ok", text });
        return true;
      } catch (e) {
        setToast({ tone: "error", text: message(e) });
        return false;
      } finally {
        setBusy(null);
      }
    },
    [busy],
  );
  return { busy, run, toast: <ToastView toast={toast} onClose={clear} /> };
}

/** POSTs to /api/facility/{path} and saves the PDF it returns. */
export async function downloadPdf(path: string, body: object, name: string) {
  let res: Response;
  try {
    res = await fetch("/api/facility/" + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("We could not reach the server. Check your connection and try again.");
  }
  if (!res.ok || !res.headers.get("content-type")?.includes("application/pdf")) {
    const data = (await res.json().catch(() => null)) as { message?: unknown } | null;
    throw new Error(
      typeof data?.message === "string" ? data.message : "PDF unavailable. Please contact TTS.",
    );
  }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = name + ".pdf";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function Pages({ page, more, base = "" }: { page: number; more: boolean; base?: string }) {
  if (!page && !more) return null;
  const href = (n: number) => `${base}?page=${n}`;
  return (
    <nav className="mt-4 flex items-center justify-between text-sm" aria-label="Pages">
      {page > 0 ? (
        <Link className="font-semibold text-brand hover:underline" href={href(page - 1)}>
          ← Previous
        </Link>
      ) : (
        <span />
      )}
      <span className="text-muted">Page {page + 1}</span>
      {more ? (
        <Link className="font-semibold text-brand hover:underline" href={href(page + 1)}>
          Next →
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}
