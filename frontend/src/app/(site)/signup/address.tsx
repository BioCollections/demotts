import { useState, useEffect } from "react";
import { Field } from "@/components/form";
import { post, errorMessage } from "@/lib/api";

type Place = { city: string; state: string };
export type Choice = { id: string; name: string };

export function Select({
  name,
  label,
  items,
  value,
  onChange,
}: {
  name: string;
  label: string;
  items: Choice[];
  value?: string;
  onChange?: (value: string) => void;
}) {
  return (
    <label className="block text-sm font-medium">
      {label}
      <select
        className="mt-1.5 block w-full rounded-md border border-border bg-surface px-3 py-2"
        required
        name={name}
        value={value}
        onChange={onChange ? (e) => onChange(e.target.value) : undefined}
      >
        <option value="">Select…</option>
        {items.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export type Country = Choice & { dial: string };
export type Regions = Record<"3" | "46", string[]>;
export function Address({ countries, regions }: { countries: Country[]; regions: Regions }) {
  const [phoneCountry, setPhoneCountry] = useState("3");
  const [phone, setPhone] = useState("");
  const [country, setCountry] = useState("3");
  const [zip, setZip] = useState("");
  const [result, setResult] = useState<{ places: Place[]; error?: string }>();
  const [state, setState] = useState("");
  const [retry, setRetry] = useState(0);
  const lookup = country === "3" || country === "46";
  const ready =
    !!country &&
    (country === "3"
      ? /^\d{5}$/.test(zip)
      : country === "46"
        ? /^[A-Z]\d[A-Z] ?\d[A-Z]\d$/i.test(zip)
        : !!zip.trim());

  useEffect(() => {
    if (!ready) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const places = await post<Place[]>(
          "/auth/signup/postal",
          { country, postalCode: zip },
          abort.signal,
        );
        if (!abort.signal.aborted) {
          setResult({ places });
          // Outside the US and Canada the state is typed; never overwrite it.
          if (lookup) setState(places[0]?.state ?? "");
        }
      } catch (e) {
        if (!abort.signal.aborted) {
          setResult({ places: [], error: errorMessage(e) });
          if (lookup) setState("");
        }
      }
    }, 400);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [country, zip, ready, retry, lookup]);

  const choices = (values: string[]) => [...new Set(values)].map((name) => ({ id: name, name }));
  const places = result?.places ?? [];
  const cities = choices(places.filter((p) => p.state === state).map((p) => p.city));
  return (
    <>
      <Select
        label="Country"
        name="country"
        items={countries}
        value={country}
        onChange={(v) => {
          setCountry(v);
          if (!phone)
            setPhoneCountry(countries.find((c) => c.id === v)?.dial ? v : "international");
          setZip("");
          setState("");
          setResult(undefined);
        }}
      />
      <Field
        label={country === "3" ? "ZIP code" : "Postal code"}
        name="postalCode"
        required
        autoComplete="postal-code"
        maxLength={country === "3" ? 5 : 15}
        value={zip}
        onChange={(e) => {
          setZip(e.target.value.toUpperCase());
          setResult(undefined);
        }}
        hint={
          country === "3" ? "Enter five digits." : country === "46" ? "Example A1A 1A1" : undefined
        }
      />
      {!lookup ? (
        <>
          {/* Classic lets these be typed freely outside the US and Canada; known places are only suggestions. */}
          <Field
            label="State or region"
            name="state"
            maxLength={60}
            required
            autoComplete="address-level1"
            list="signup-states"
            value={state}
            onChange={(e) => setState(e.target.value)}
          />
          <datalist id="signup-states">
            {choices(places.map((p) => p.state)).map((s) => (
              <option key={s.id} value={s.name} />
            ))}
          </datalist>
          <Field
            label="City"
            name="city"
            maxLength={60}
            required
            autoComplete="address-level2"
            list="signup-cities"
          />
          <datalist id="signup-cities">
            {choices(places.filter((p) => !state || p.state === state).map((p) => p.city)).map(
              (c) => (
                <option key={c.id} value={c.name} />
              ),
            )}
          </datalist>
        </>
      ) : places.length ? (
        <>
          <Select
            label="State or province"
            name="state"
            items={choices(places.map((p) => p.state))}
            value={state}
            onChange={setState}
          />
          <div key={state + zip}>
            <label className="block text-sm font-medium">
              City
              <select
                name="city"
                required
                defaultValue={cities[0]?.id}
                className="mt-1.5 block w-full rounded-md border border-border bg-surface px-3 py-2"
              >
                {cities.map((c) => (
                  <option key={c.id}>{c.name}</option>
                ))}
              </select>
            </label>
          </div>
        </>
      ) : result ? (
        <>
          {/* Lookup found nothing (or could not answer): pick the state, type the city. */}
          <p role="status" className="sm:col-span-2 text-sm text-muted">
            {result.error
              ? "We couldn't look up that code right now. Choose your state and type your city, or "
              : "We couldn't find that code. Check it, or choose your state and type your city."}
            {result.error && (
              <button
                type="button"
                className="underline"
                onClick={() => {
                  setResult(undefined);
                  setRetry(retry + 1);
                }}
              >
                try again
              </button>
            )}
          </p>
          <Select
            label={country === "3" ? "State" : "Province or territory"}
            name="state"
            items={regions[country as "3" | "46"].map((name) => ({ id: name, name }))}
            value={state}
            onChange={setState}
          />
          <Field
            label="City"
            name="city"
            maxLength={60}
            required
            autoComplete="address-level2"
          />
        </>
      ) : (
        <p role="status" className="sm:col-span-2 text-sm text-muted">
          {!ready
            ? "Enter your country and postal code to find your city and state."
            : "Looking up your city and state…"}
        </p>
      )}
      <Field
        label="Street address"
        autoComplete="address-line1"
        name="address"
        maxLength={100}
        required
        hint="PO Boxes not accepted"
      />
      <Field
        label="Apartment or suite (optional)"
        autoComplete="address-line2"
        name="address2"
        maxLength={100}
      />
      <Select
        name="phoneCountry"
        label="Phone country code"
        value={phoneCountry}
        onChange={setPhoneCountry}
        items={[
          ...countries
            .filter((c) => c.dial)
            .map((c) => ({ id: c.id, name: c.name + " (" + c.dial + ")" })),
          { id: "international", name: "Other (include + and country code)" },
        ]}
      />
      <Field
        name="phone"
        label="Mobile phone"
        type="tel"
        autoComplete="tel-national"
        required
        maxLength={25}
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        hint="Use the selected code or enter a full number starting with +."
      />
    </>
  );
}
