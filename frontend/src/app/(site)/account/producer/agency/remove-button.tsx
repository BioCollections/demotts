"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { errorMessage, post } from "@/lib/api";

const quiet =
  "rounded-md border border-border bg-surface px-3 py-1.5 text-sm font-medium hover:border-brand hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-wait disabled:opacity-60";

/**
 * Takes a talent off the agency's list (classic agentlist_remove.asp). The
 * talent can pick the agency again on their next order, so it asks once, in
 * place, instead of with a dialog.
 */
export function RemoveTalentButton({ talentId, name }: { talentId: number; name: string }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function remove() {
    setPending(true);
    setError("");
    try {
      await post(`/producer/agency/talents/${talentId}/remove`);
      router.refresh();
    } catch (failure) {
      setError(errorMessage(failure));
      setPending(false);
    }
  }

  if (!asking) {
    return (
      <button type="button" className={quiet} onClick={() => setAsking(true)}>
        Remove<span className="sr-only"> {name}</span>
      </button>
    );
  }
  return (
    <span className="inline-flex flex-col items-start gap-1.5">
      <span className="text-sm">Remove {name} from your list?</span>
      <span className="flex gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={remove}
          className="rounded-md bg-brand px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-wait disabled:opacity-70"
        >
          {pending ? "Removing…" : "Yes, remove"}
        </button>
        <button type="button" disabled={pending} className={quiet} onClick={() => setAsking(false)}>
          Keep
        </button>
      </span>
      {error ? (
        <span role="alert" className="max-w-[32ch] text-sm text-brand-strong">
          {error}
        </span>
      ) : null}
    </span>
  );
}
