"use client";

import { FilePdfIcon } from "@phosphor-icons/react";
import { useState } from "react";

const styles = {
  primary: "bg-brand text-white hover:bg-brand-strong",
  secondary: "border border-border bg-surface text-foreground hover:border-brand hover:text-brand",
};

const FALLBACK = "The report could not be created. Please try again in a few minutes.";

async function problem(response: Response): Promise<string> {
  const body: unknown = await response.json().catch(() => null);
  const message =
    typeof body === "object" && body !== null ? (body as { message?: unknown }).message : null;
  return typeof message === "string" && message ? message : FALLBACK;
}

/**
 * Opens one of the PDF reports (/api/dashboard/...). Reports are produced
 * when asked for and can take a minute, so the button says it is working, and
 * a failure is shown here instead of as an error page in a new tab.
 */
export function ReportButton({
  path,
  label,
  fileName,
  variant = "secondary",
}: {
  /** Under /api, e.g. /dashboard/status-report */
  path: string;
  label: string;
  fileName: string;
  variant?: keyof typeof styles;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function open() {
    setPending(true);
    setError(null);
    // Opened now, while the click still counts as the visitor's own action;
    // browsers block a tab opened after the wait.
    const tab = window.open("", "_blank");
    if (tab) tab.document.title = "Preparing your report";
    try {
      const response = await fetch(`/api${path}`, { headers: { accept: "application/pdf" } });
      if (!response.ok) throw new Error(await problem(response));
      const url = URL.createObjectURL(await response.blob());
      if (tab) {
        tab.location.replace(url);
      } else {
        const link = document.createElement("a");
        link.href = url;
        link.download = fileName;
        link.click();
      }
      // The tab keeps the file it has loaded; this only frees our reference.
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (caught) {
      tab?.close();
      setError(caught instanceof Error && caught.message !== "Failed to fetch" ? caught.message : FALLBACK);
    } finally {
      setPending(false);
    }
  }

  return (
    <span className="inline-flex flex-col items-start gap-1.5">
      <button
        type="button"
        onClick={open}
        disabled={pending}
        className={`inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md px-4 py-2 text-sm font-semibold transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand active:scale-[0.98] disabled:cursor-wait disabled:opacity-70 ${styles[variant]}`}
      >
        <FilePdfIcon size={18} aria-hidden />
        {pending ? "Preparing…" : label}
      </button>
      {error ? (
        <span role="alert" className="max-w-[40ch] text-sm text-brand-strong">
          {error}
        </span>
      ) : null}
    </span>
  );
}
