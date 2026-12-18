"use client";

import {
  CheckCircleIcon,
  ClockIcon,
  MinusCircleIcon,
  WalletIcon,
} from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import type { ClearIdView } from "@/lib/account-types";
import { errorMessage, post } from "@/lib/api";

type Status = ClearIdView["status"];

/** Where wallet passes are handed out. Nothing else is opened from here. */
const PASS_HOST = "https://pub1.pskt.io/";

const STATUS: Record<Status, { label: string; icon: ReactNode }> = {
  none: {
    label: "Not requested",
    icon: <MinusCircleIcon size={18} aria-hidden className="text-muted" />,
  },
  requested: {
    label: "Requested",
    icon: <ClockIcon size={18} aria-hidden className="text-muted" />,
  },
  ready: {
    label: "Ready",
    icon: <WalletIcon size={18} weight="fill" aria-hidden className="text-brand" />,
  },
  installed: {
    label: "Installed",
    icon: <CheckCircleIcon size={18} weight="fill" aria-hidden className="text-emerald-700" />,
  },
};

const button =
  "inline-flex items-center justify-center whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-semibold transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand active:scale-[0.98] disabled:cursor-wait disabled:opacity-70";
const link = "underline hover:text-brand";

/**
 * Where the Clear ID wallet pass stands, with the next step beside it
 * (classic tdash.asp, ttsid.asp, install_passkit.asp): request it, wait for
 * it to be prepared, then add it to a phone's wallet. Shown in the profile
 * band, as the value of its "Clear ID" entry.
 */
export function ClearId({
  view,
  fallback,
}: {
  /** Null when it could not be read: the status alone shows, with nothing to press. */
  view: ClearIdView | null;
  /** The status the dashboard itself knows, used while `view` is null. */
  fallback: Status;
}) {
  const router = useRouter();
  const [status, setStatus] = useState(view?.status ?? fallback);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function request() {
    setBusy(true);
    setError(null);
    try {
      const answer = await post<ClearIdView>("/identity/clear-id/request");
      setStatus(answer.status);
      router.refresh();
    } catch (caught) {
      setError(errorMessage(caught));
    }
    setBusy(false);
  }

  async function install() {
    setBusy(true);
    setError(null);
    try {
      const { url } = await post<{ url: string }>("/identity/clear-id/install");
      if (!url.startsWith(PASS_HOST)) throw new Error("Unexpected address");
      window.location.assign(url);
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  }

  let action: ReactNode = null;
  let hint: ReactNode = null;
  if (!view) {
    // Nothing to offer: what can be done next is not known.
  } else if (status === "requested") {
    hint = "We will email you when it is ready for your iPhone/Android Wallet app.";
  } else if (status === "ready") {
    action = (
      <button
        type="button"
        onClick={install}
        disabled={busy}
        className={`${button} bg-brand text-white hover:bg-brand-strong`}
      >
        {busy ? "Opening…" : "Add to Wallet"}
      </button>
    );
  } else if (status === "installed") {
    hint = "On your iPhone/Android Wallet app.";
  } else if (view.canRequest) {
    action = (
      <button
        type="button"
        onClick={request}
        disabled={busy}
        className={`${button} border border-border bg-surface hover:border-brand hover:text-brand`}
      >
        {busy ? "Requesting…" : "Request"}
      </button>
    );
    hint = "A pass for your iPhone/Android Wallet app that shows who you are at your visit.";
  } else if (view.problem === "picture-too-small" && view.picture) {
    hint = (
      <>
        Needs a picture of at least {view.minPixels} by {view.minPixels} pixels. Yours is{" "}
        {view.picture.width} by {view.picture.height}.{" "}
        <Link href="/account/picture" className={link}>
          Change your picture
        </Link>
      </>
    );
  } else if (view.problem === "no-picture") {
    hint = (
      <>
        Can be requested once you have an approved picture.{" "}
        <Link href="/account/picture" className={link}>
          Upload your picture
        </Link>
      </>
    );
  } else {
    hint = "It cannot be requested right now.";
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex items-center gap-1.5">
          {STATUS[status].icon}
          {STATUS[status].label}
        </span>
        {action}
      </div>
      {hint ? <p className="mt-1 max-w-[40ch] text-xs font-normal text-muted">{hint}</p> : null}
      {error ? (
        <p role="alert" className="mt-1 max-w-[40ch] text-xs font-normal text-brand-strong">
          {error}
        </p>
      ) : null}
    </>
  );
}
