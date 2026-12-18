"use client";

import { money, type Catalogue, type Facility } from "@/lib/order-types";

const sameItems = (a: string[], b: string[]) =>
  a.length === b.length && a.every((id) => b.includes(id));

/**
 * Tests with their prices for this customer at this facility. A test that
 * cannot be added says why instead of failing after the fact.
 */
export function TestPicker({
  catalogue,
  facility,
  value,
  onChange,
  lockedBy,
}: {
  catalogue: Catalogue;
  facility: Facility;
  value: string[];
  onChange: (items: string[]) => void;
  /** Set when a producer code decides the tests. */
  lockedBy?: string;
}) {
  const priceOf = (id: string) => {
    const item = catalogue.items.find((each) => each.id === id);
    return item ? (facility.prices?.[id] ?? item.priceCents) + item.extraCents : 0;
  };
  const nameOf = (id: string) => catalogue.items.find((item) => item.id === id)?.name ?? id;
  const offered = (id: string) => {
    const item = catalogue.items.find((each) => each.id === id);
    return !!item && (!item.requiresSwabs || facility.collectsSwabs);
  };
  const bundles = catalogue.bundles.filter((bundle) => bundle.itemIds.every(offered));

  return (
    <div>
      {lockedBy ? <p className="mb-4 text-sm">{lockedBy}</p> : null}

      {bundles.length > 0 && !lockedBy ? (
        <div className="mb-5">
          <div role="group" aria-label="Combinations" className="flex flex-wrap gap-2">
            {bundles.map((bundle) => {
              const active = sameItems(bundle.itemIds, value);
              return (
                <button
                  key={bundle.id}
                  type="button"
                  aria-pressed={active}
                  title={bundle.description}
                  onClick={() => onChange(active ? [] : bundle.itemIds)}
                  className={
                    "rounded-md border px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand " +
                    (active
                      ? "border-brand bg-brand text-white"
                      : "border-border bg-surface hover:border-brand hover:text-brand")
                  }
                >
                  {bundle.name}{" "}
                  <span className={active ? "font-normal" : "font-normal text-muted"}>
                    {money(bundle.itemIds.reduce((total, id) => total + priceOf(id), 0), catalogue.currency)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
        {catalogue.items.map((item) => {
          const checked = value.includes(item.id);
          const clash = value.find(
            (id) =>
              id !== item.id &&
              (item.conflicts.includes(id) ||
                catalogue.items.find((each) => each.id === id)?.conflicts.includes(item.id)),
          );
          const reason = !offered(item.id)
            ? "Not collected at this facility"
            : !checked && clash
              ? `Cannot be combined with ${nameOf(clash)}`
              : null;
          const disabled = !!lockedBy || (!!reason && !checked);
          return (
            <li key={item.id}>
              <label
                className={
                  "flex items-start gap-3 p-4 " +
                  (disabled ? "cursor-not-allowed" : "cursor-pointer hover:bg-background")
                }
              >
                <input
                  type="checkbox"
                  className="mt-1 size-4 accent-(--brand)"
                  checked={checked}
                  disabled={disabled}
                  aria-describedby={`item-${item.id}-detail`}
                  onChange={() =>
                    // Kept in the catalogue's order, so the summary reads the same
                    // whichever test was ticked first.
                    onChange(
                      catalogue.items
                        .map((each) => each.id)
                        .filter((id) => (id === item.id ? !checked : value.includes(id))),
                    )
                  }
                />
                <span className="min-w-0 flex-1">
                  <span className={"block font-medium " + (disabled && !checked ? "text-muted" : "")}>
                    {item.name}
                  </span>
                  <span id={`item-${item.id}-detail`} className="block text-sm text-muted">
                    {[item.description, reason].filter(Boolean).join(". ")}
                    {item.notes.map((note) => (
                      <span key={note} className="mt-1 block text-foreground">
                        {note}
                      </span>
                    ))}
                  </span>
                </span>
                <span className={"shrink-0 tabular-nums " + (disabled && !checked ? "text-muted" : "font-medium")}>
                  {money(priceOf(item.id), catalogue.currency)}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
