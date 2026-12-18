"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { errorMessage, post } from "@/lib/api";
import type { PhiAuthorizationText } from "@/lib/dashboard-types";
import { endSession } from "@/lib/logout";

const button =
  "inline-flex items-center justify-center whitespace-nowrap rounded-md px-5 py-2.5 text-sm font-semibold transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand active:scale-[0.98] disabled:cursor-wait disabled:opacity-70";

/**
 * The authorization the classic dashboard asks for in a dialog before it
 * shows any result. Declining signs the visitor out, as it does there.
 */
export function PhiAuthorization({
  text,
  canAuthorize,
}: {
  text: PhiAuthorizationText;
  canAuthorize: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState<"authorize" | "decline" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function authorize() {
    setPending("authorize");
    setError(null);
    try {
      await post("/dashboard/phi-authorization");
      router.refresh();
    } catch (caught) {
      setError(errorMessage(caught));
      setPending(null);
    }
  }

  async function decline() {
    setPending("decline");
    await endSession();
  }

  return (
    <section
      aria-labelledby="phi-title"
      className="rounded-lg border border-border bg-surface p-5 sm:p-7"
    >
      <h2 id="phi-title" className="text-lg font-semibold tracking-tight">
        Authorize receiving your results online
      </h2>
      <p className="mt-2 max-w-[65ch] text-muted">
        Your results are shown here once you agree to the authorization below. A copy is emailed
        to you.
      </p>
      <div
        tabIndex={0}
        className="mt-5 max-h-[26rem] overflow-y-auto rounded-md border border-border bg-background p-4 text-sm leading-relaxed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:p-5"
      >
        <h3 className="font-semibold">{text.title}</h3>
        {text.paragraphs.map((paragraph) => (
          <p key={paragraph} className="mt-3">
            {paragraph}
          </p>
        ))}
        <h3 className="mt-5 font-semibold">{text.noticeTitle}</h3>
        <ul className="mt-3 list-disc space-y-2 pl-5">
          {text.notice.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <h3 className="mt-5 font-semibold">{text.revocationTitle}</h3>
        {text.revocation.map((paragraph, index) => (
          <p key={paragraph} className={`mt-3 ${index === 0 ? "font-semibold" : ""}`}>
            {paragraph}
          </p>
        ))}
      </div>
      {canAuthorize ? null : (
        <p className="mt-4 text-sm text-brand-strong">
          Your authorization cannot be recorded right now. Please try again later.
        </p>
      )}
      <div className="mt-5 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={authorize}
          disabled={pending !== null || !canAuthorize}
          className={`${button} bg-brand text-white hover:bg-brand-strong`}
        >
          {pending === "authorize" ? "Saving…" : "I Authorize"}
        </button>
        <button
          type="button"
          onClick={decline}
          disabled={pending !== null}
          className={`${button} border border-border bg-surface hover:border-brand hover:text-brand`}
        >
          {pending === "decline" ? "Logging out…" : "Decline and Log Out"}
        </button>
      </div>
      {error ? (
        <p role="alert" className="mt-3 text-sm text-brand-strong">
          {error}
        </p>
      ) : null}
    </section>
  );
}
