"use client";

import { CrosshairIcon, MapPinIcon } from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import { brand } from "@/brand";
import { addressLine, money, type Catalogue, type Facility } from "@/lib/order-types";

const REGION_LABELS = { us: "America", eu: "Europe" } as const;
const PAGE = 6;

/** Great-circle distance in miles. */
function miles(a: { latitude: number; longitude: number }, b: Facility) {
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(h));
}

export function FacilityDetails({ facility, catalogue }: { facility: Facility; catalogue?: Catalogue }) {
  const currency = catalogue?.currency ?? "USD";
  return (
    <div className="min-w-0">
      <p className="font-medium">{facility.name}</p>
      <p className="mt-0.5 text-sm text-muted">
        {[...facility.addressLines, addressLine(facility)].join(", ")}
      </p>
      {facility.hours ? <p className="mt-0.5 text-sm text-muted">{facility.hours}</p> : null}
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <li>{facility.owned ? `${brand.shortName} location` : "Associated drawing facility"}</li>
        <li>
          {facility.drawFeeCents > 0
            ? `Collection fee of ${money(facility.drawFeeCents, currency)}, paid at the facility`
            : "No collection fee"}
        </li>
        {facility.region === "us" ? (
          <li>{facility.collectsSwabs ? "Collects swabs" : "Does not collect swabs"}</li>
        ) : null}
      </ul>
    </div>
  );
}

export function FacilityPicker({
  facilities,
  catalogues,
  lastFacilityId,
  selected,
  onSelect,
}: {
  facilities: Facility[];
  catalogues: Catalogue[];
  lastFacilityId: number | null;
  selected: Facility | null;
  onSelect: (facility: Facility | null) => void;
}) {
  const regions = catalogues.map((catalogue) => catalogue.region);
  const last = facilities.find((facility) => facility.id === lastFacilityId) ?? null;
  const [region, setRegion] = useState(last?.region ?? regions[0]);
  const [search, setSearch] = useState("");
  const [here, setHere] = useState<{ latitude: number; longitude: number } | null>(null);
  const [locating, setLocating] = useState<"idle" | "pending" | "failed">("idle");
  const [shown, setShown] = useState(PAGE);
  const catalogueFor = (facility: Facility) =>
    catalogues.find((catalogue) => catalogue.region === facility.region);

  const matches = useMemo(() => {
    const words = search.toLowerCase().split(/[\s,]+/).filter(Boolean);
    const list = facilities
      .filter((facility) => facility.region === region)
      .filter((facility) => {
        const text = [
          facility.name,
          ...facility.addressLines,
          facility.city,
          facility.state,
          facility.postalCode,
          facility.country,
        ]
          .join(" ")
          .toLowerCase();
        return words.every((word) => text.includes(word));
      })
      .map((facility) => ({ facility, distance: here ? miles(here, facility) : null }));
    // Nearest first when we know where the customer is; otherwise their last
    // facility, then our own locations.
    return list.sort((a, b) =>
      a.distance !== null && b.distance !== null
        ? a.distance - b.distance
        : Number(b.facility.id === lastFacilityId) - Number(a.facility.id === lastFacilityId) ||
          Number(b.facility.owned) - Number(a.facility.owned) ||
          a.facility.name.localeCompare(b.facility.name),
    );
  }, [facilities, region, search, here, lastFacilityId]);

  function locate() {
    if (!navigator.geolocation) return setLocating("failed");
    setLocating("pending");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setHere({ latitude: coords.latitude, longitude: coords.longitude });
        setLocating("idle");
      },
      () => setLocating("failed"),
      { timeout: 10_000 },
    );
  }

  if (selected) {
    return (
      <div>
        <div className="flex items-start justify-between gap-4 rounded-lg border border-brand bg-surface p-4">
          <FacilityDetails facility={selected} catalogue={catalogueFor(selected)} />
          <button
            type="button"
            onClick={() => onSelect(null)}
            className="shrink-0 rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:border-brand hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            Change
          </button>
        </div>
        {selected.notice ? <p className="mt-3 text-sm">{selected.notice}</p> : null}
        {!selected.kitsOnSite ? (
          <p className="mt-3 text-sm">
            This facility has no collection kits on site. We send them after you order, so the
            earliest visit is three working days from today.
          </p>
        ) : null}
        {selected.appointment ? (
          <p className="mt-3 text-sm">
            <span className="font-medium">Appointment required.</span> {selected.appointment.note}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div>
      {regions.length > 1 ? (
        <div role="radiogroup" aria-label="Region" className="mb-4 inline-flex rounded-md border border-border p-0.5">
          {regions.map((each) => (
            <button
              key={each}
              type="button"
              role="radio"
              aria-checked={region === each}
              onClick={() => {
                setRegion(each);
                setShown(PAGE);
              }}
              className={
                "rounded px-4 py-1.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand " +
                (region === each ? "bg-brand text-white" : "text-foreground hover:text-brand")
              }
            >
              {REGION_LABELS[each]}
            </button>
          ))}
        </div>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <label htmlFor="facility-search" className="mb-1.5 block text-sm font-medium">
            Search by city, state or ZIP code
          </label>
          <input
            id="facility-search"
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setShown(PAGE);
            }}
            autoComplete="off"
            className="block w-full rounded-md border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/25"
          />
        </div>
        <button
          type="button"
          onClick={locate}
          disabled={locating === "pending"}
          className="inline-flex items-center justify-center gap-2 rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium hover:border-brand hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-60"
        >
          <CrosshairIcon size={18} aria-hidden />
          {locating === "pending" ? "Finding you…" : "Show locations near me"}
        </button>
      </div>
      {locating === "failed" ? (
        <p role="status" className="mt-2 text-sm text-muted">
          We could not get your location. Search by city, state or ZIP code instead.
        </p>
      ) : null}

      {matches.length === 0 ? (
        <p className="mt-5 rounded-lg border border-dashed border-border p-5 text-sm text-muted">
          No drawing facility matches “{search}”. Try a nearby city or just the state.
        </p>
      ) : (
        <ul className="mt-5 space-y-3">
          {matches.slice(0, shown).map(({ facility, distance }) => (
            <li key={facility.id}>
              <button
                type="button"
                onClick={() => onSelect(facility)}
                className="flex w-full items-start gap-3 rounded-lg border border-border bg-surface p-4 text-left hover:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                <MapPinIcon size={20} className="mt-0.5 shrink-0 text-brand" aria-hidden />
                <FacilityDetails facility={facility} catalogue={catalogueFor(facility)} />
                <span className="ml-auto shrink-0 text-right text-sm text-muted">
                  {distance !== null ? `${distance < 10 ? distance.toFixed(1) : Math.round(distance)} mi` : null}
                  {facility.id === lastFacilityId ? (
                    <span className="block font-medium text-foreground">Your last facility</span>
                  ) : null}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {matches.length > shown ? (
        <button
          type="button"
          onClick={() => setShown(shown + PAGE)}
          className="mt-4 text-sm font-medium text-brand underline-offset-2 hover:underline"
        >
          Show more facilities ({matches.length - shown} more)
        </button>
      ) : null}
    </div>
  );
}
