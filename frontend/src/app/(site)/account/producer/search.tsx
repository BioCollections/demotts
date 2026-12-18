"use client";

import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { FormMessage } from "@/components/form";
import { ApiError, errorMessage, get } from "@/lib/api";
import { shortDate } from "@/lib/dashboard-types";
import { fullName, type TalentMatch } from "@/lib/producer-types";

/** A search is sent when asked for, and not again for this long. */
const COOLDOWN_MS = 2000;

function Matches({ people }: { people: TalentMatch[] }) {
  return (
    <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
      {people.map((person) => (
        <li key={person.id}>
          <Link
            href={`/account/producer/talents/${person.id}`}
            className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-5 py-3.5 hover:bg-background focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
          >
            <span>
              <span className="font-medium">{fullName(person)}</span>
              {person.stageNames.length ? (
                <span className="block text-sm text-muted">{person.stageNames.join(", ")}</span>
              ) : null}
            </span>
            <span className="text-sm text-muted tabular-nums">
              {person.birthDate ? `Born ${shortDate(person.birthDate)}` : null}
              <span className="ml-3">ID {person.id}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/**
 * The search of classic pdash.asp. It looked people up on every key press;
 * this one asks once, when the form is sent, which also keeps an honest
 * producer far from the limit on searches the server enforces.
 */
export function TalentSearch({
  minLength,
  recent,
}: {
  minLength: number;
  recent: TalentMatch[];
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; people: TalentMatch[] } | null>(null);
  const [pending, setPending] = useState(false);
  const [cooling, setCooling] = useState(false);
  const [error, setError] = useState("");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = query.trim();
    if (pending || cooling) return;
    if (text.length < minLength) {
      setError(`Enter at least ${minLength} characters.`);
      return;
    }
    setError("");
    setPending(true);
    setCooling(true);
    timer.current = window.setTimeout(() => setCooling(false), COOLDOWN_MS);
    try {
      const answer = await get<{ matches: TalentMatch[] }>(
        `/producer/search?q=${encodeURIComponent(text)}`,
      );
      setFound({ query: text, people: answer.matches });
    } catch (failure) {
      setFound(null);
      setError(errorMessage(failure));
      // A disabled account has no session any more: the next page asks to sign in.
      if (failure instanceof ApiError && (failure.status === 401 || failure.code === "ACCOUNT_DISABLED")) {
        window.setTimeout(() => router.refresh(), 6000);
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid gap-6">
      <form onSubmit={search} noValidate role="search">
        <label htmlFor="talent-search" className="mb-1.5 block text-sm font-medium">
          Name, stage name, date of birth or TTS ID
        </label>
        <div className="flex gap-2">
          <input
            id="talent-search"
            type="search"
            autoComplete="off"
            spellCheck={false}
            maxLength={50}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setError("");
            }}
            aria-describedby="talent-search-hint"
            className="block w-full rounded-md border border-border bg-surface px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand focus:ring-2 focus:ring-brand/25"
          />
          <button
            type="submit"
            disabled={pending}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-md bg-brand px-5 py-2.5 text-sm font-semibold text-white transition-transform hover:bg-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand active:scale-[0.98] disabled:cursor-wait disabled:opacity-70"
          >
            <MagnifyingGlassIcon size={18} aria-hidden />
            {pending ? "Searching…" : "Search"}
          </button>
        </div>
        <p id="talent-search-hint" className="mt-1.5 text-sm text-muted">
          Enter a date of birth as MM/DD/YYYY. Only talents who share their status with you are
          listed.
        </p>
      </form>

      <FormMessage tone="error">{error}</FormMessage>

      {found ? (
        <section aria-live="polite" aria-labelledby="matches-title">
          <h3 id="matches-title" className="mb-3 text-sm font-medium text-muted">
            {found.people.length === 0
              ? `Nobody found for “${found.query}”.`
              : `${found.people.length} found for “${found.query}”`}
          </h3>
          {found.people.length ? <Matches people={found.people} /> : null}
        </section>
      ) : recent.length ? (
        <section aria-labelledby="recent-title">
          <h3 id="recent-title" className="mb-3 text-sm font-medium text-muted">
            Recently viewed
          </h3>
          <Matches people={recent} />
        </section>
      ) : null}
    </div>
  );
}
