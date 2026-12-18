"use client";

import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { errorMessage, get } from "@/lib/api";
import { longDate, type DayAvailability } from "@/lib/order-types";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const monthOf = (date: string) => date.slice(0, 7);
const monthLabel = (month: string) =>
  new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${month}-01T00:00:00Z`),
  );
function shiftMonth(month: string, by: number) {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + by);
  return date.toISOString().slice(0, 7);
}
const daysIn = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();

type Loaded = { key: string; days: DayAvailability[] } | { key: string; error: string };

/**
 * A month of open and closed days, straight from the backend, so a day that
 * can be clicked is a day the order will accept. Closed days say why.
 */
export function VisitCalendar({
  facilityId,
  today,
  lastDate,
  producerCode,
  value,
  onChange,
}: {
  facilityId: number;
  today: string;
  lastDate: string;
  /** A producer code is on the order: some Fridays are not available with one. */
  producerCode: boolean;
  value: string | undefined;
  onChange: (date: string) => void;
}) {
  const [month, setMonth] = useState(monthOf(value ?? today));
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [asked, setAsked] = useState<DayAvailability | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = `${facilityId}:${month}:${producerCode}:${attempt}`;

  useEffect(() => {
    let current = true;
    const query = `from=${month}-01&days=${daysIn(month)}${producerCode ? "&producerCode=1" : ""}`;
    get<DayAvailability[]>(`/order/facilities/${facilityId}/availability?${query}`).then(
      (days) => current && setLoaded({ key, days }),
      (failure) => current && setLoaded({ key, error: errorMessage(failure) }),
    );
    return () => {
      current = false;
    };
  }, [facilityId, month, producerCode, key]);

  const ready = loaded?.key === key ? loaded : null;
  const days = ready && "days" in ready ? ready.days : null;
  const leading = new Date(`${month}-01T00:00:00Z`).getUTCDay();
  const navButton =
    "rounded-md border border-border p-2 hover:border-brand hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-40 disabled:hover:border-border disabled:hover:text-foreground";

  return (
    <div className="max-w-md">
      <div className="mb-3 flex items-center justify-between">
        <button
          type="button"
          aria-label="Previous month"
          disabled={month <= monthOf(today)}
          onClick={() => setMonth(shiftMonth(month, -1))}
          className={navButton}
        >
          <CaretLeftIcon size={16} aria-hidden />
        </button>
        <p className="font-medium" aria-live="polite">
          {monthLabel(month)}
        </p>
        <button
          type="button"
          aria-label="Next month"
          disabled={month >= monthOf(lastDate)}
          onClick={() => setMonth(shiftMonth(month, 1))}
          className={navButton}
        >
          <CaretRightIcon size={16} aria-hidden />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted" aria-hidden>
        {WEEKDAYS.map((day) => (
          <span key={day} className="py-1">
            {day}
          </span>
        ))}
      </div>

      {ready && "error" in ready ? (
        <div role="alert" className="mt-2 rounded-md border border-brand/40 bg-brand/5 px-3 py-2.5 text-sm text-brand-strong">
          {ready.error}{" "}
          <button type="button" className="font-medium underline" onClick={() => setAttempt(attempt + 1)}>
            Try again
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-7 gap-1">
          {Array.from({ length: leading }, (_, i) => (
            <span key={`pad-${i}`} />
          ))}
          {days
            ? days.map((day) => {
                const selected = day.date === value;
                return (
                  <button
                    key={day.date}
                    type="button"
                    // Closed days stay focusable so their reason can be read.
                    aria-disabled={!day.open}
                    aria-pressed={selected}
                    aria-label={`${longDate(day.date)}${day.open ? "" : `, not available: ${day.reason}`}`}
                    onClick={() => {
                      setAsked(day.open ? null : day);
                      if (day.open) onChange(day.date);
                    }}
                    className={
                      "aspect-square rounded-md text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand " +
                      (selected
                        ? "bg-brand font-semibold text-white"
                        : day.open
                          ? "border border-border bg-surface font-medium hover:border-brand hover:text-brand"
                          : "cursor-not-allowed text-muted/60 line-through decoration-muted/40")
                    }
                  >
                    {Number(day.date.slice(8))}
                  </button>
                );
              })
            : Array.from({ length: daysIn(month) }, (_, i) => (
                <span key={i} className="aspect-square rounded-md bg-border/40" aria-hidden />
              ))}
        </div>
      )}

      <p className="mt-3 min-h-10 text-sm text-muted" role="status">
        {asked
          ? `${longDate(asked.date)} is not available: ${asked.reason}.`
          : days && !days.some((day) => day.open)
            ? "No open days this month. Try the next one."
            : "Crossed-out days are not available. Select one to see why."}
      </p>
    </div>
  );
}
