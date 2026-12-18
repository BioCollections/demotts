"use client";

import { useState, type FormEvent } from "react";
import { FormMessage } from "@/components/form";
import { errorMessage, post } from "@/lib/api";
import type { ReportScheduleView } from "@/lib/producer-types";

/** Classic weekday numbers: 1 is Sunday, 7 is Saturday. */
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const same = (a: number[], b: number[]) =>
  a.length === b.length && [...a].sort().join() === [...b].sort().join();

export function ScheduleForm({ view }: { view: ReportScheduleView }) {
  const [saved, setSaved] = useState(view.days);
  const [days, setDays] = useState(view.days);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    setDone(false);
    try {
      const answer = await post<ReportScheduleView>("/producer/report-schedule", {
        days: [...days].sort((a, b) => a - b),
      });
      setSaved(answer.days);
      setDays(answer.days);
      setDone(true);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={save} className="max-w-md space-y-5">
      <fieldset disabled={!view.canChange || pending}>
        <legend className="mb-3 text-sm font-medium">Email the report on</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {DAYS.map((label, index) => {
            const day = index + 1;
            return (
              <label
                key={day}
                className="flex cursor-pointer items-center gap-3 rounded-md border border-border bg-surface px-3 py-2.5 text-sm font-medium transition-colors hover:border-brand has-checked:border-brand has-checked:ring-2 has-checked:ring-brand/25 has-disabled:cursor-not-allowed has-disabled:opacity-60"
              >
                <input
                  type="checkbox"
                  className="size-4 accent-(--brand)"
                  checked={days.includes(day)}
                  onChange={(event) => {
                    setDone(false);
                    setDays((current) =>
                      event.target.checked
                        ? [...current, day]
                        : current.filter((each) => each !== day),
                    );
                  }}
                />
                {label}
              </label>
            );
          })}
        </div>
      </fieldset>
      <p className="text-sm text-muted">
        {days.length === 0
          ? "With no day chosen, the report is not emailed."
          : "The report lists your talents and their status on each chosen day."}
      </p>
      <FormMessage tone="error">{error}</FormMessage>
      <FormMessage tone="notice">{done ? "Your report days were saved." : null}</FormMessage>
      {view.canChange ? (
        <button
          type="submit"
          disabled={pending || same(days, saved)}
          className="inline-flex items-center justify-center rounded-md bg-brand px-6 py-2.5 text-sm font-semibold text-white transition-transform hover:bg-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {pending ? "Saving…" : "Save"}
        </button>
      ) : (
        <FormMessage tone="notice">The days cannot be changed here right now.</FormMessage>
      )}
    </form>
  );
}
