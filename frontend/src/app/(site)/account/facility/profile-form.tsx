"use client";
import { useState, type FormEvent, type ReactNode } from "react";
import { post } from "@/lib/api";
import type { Hours, Profile } from "./types";
import { Badge, Button, Section, input, useActions } from "./ui";

type Key = "company" | "contact" | "street" | "street2" | "city" | "state" | "zip" | "country" | "phone" | "fax" | "email" | "email2" | "email3";

function Text({
  name,
  label,
  value,
  required = false,
  type = "text",
  hint,
  className = "",
}: {
  name: string;
  label: string;
  value: string | number;
  required?: boolean;
  type?: string;
  hint?: string;
  className?: string;
}) {
  return (
    <label className={`block text-sm ${className}`}>
      <span className="font-medium">
        {label}
        {!required && <span className="font-normal text-muted"> (optional)</span>}
      </span>
      <input
        className={input + " mt-1.5"}
        name={name}
        type={type}
        defaultValue={value ?? ""}
        required={required}
        maxLength={type === "email" ? 100 : 120}
        autoComplete="off"
      />
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

function Fee({ name, label, value, disabled = false }: { name: string; label: string; value: number; disabled?: boolean }) {
  return (
    <label className="block text-sm">
      <span className="font-medium">{label}</span>
      <span className="relative mt-1.5 block">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">$</span>
        <input
          className={input + " pl-7 tabular-nums"}
          name={name}
          type="number"
          inputMode="decimal"
          min={0}
          max={99999.99}
          step="0.01"
          required
          readOnly={disabled}
          defaultValue={Number(value ?? 0).toFixed(2)}
        />
      </span>
    </label>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 text-sm font-medium">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition ${checked ? "bg-brand" : "bg-border"}`}
      >
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${checked ? "left-[22px]" : "left-0.5"}`} />
      </button>
      {label}
    </label>
  );
}

export function ProfileForm({ profile: p, hours: initial }: { profile: Profile; hours: Hours[] }) {
  const { busy, run, toast } = useActions();
  const [throat, setThroat] = useState(p.throat);
  const [rectal, setRectal] = useState(p.rectal);
  const [hours, setHours] = useState(initial);
  const [requested, setRequested] = useState(p.requested);
  const set = (i: number, patch: Partial<Hours>) =>
    setHours((h) => h.map((row, j) => (j === i ? { ...row, ...patch } : row)));

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void run("save", async () => {
      const slots = hours.map((h) => {
        if (h.closed) return "N/A";
        if (!h.start || !h.end) throw new Error(`Set the hours for ${h.day} or mark it closed.`);
        if (h.end <= h.start) throw new Error(`${h.day}: the closing time must be after the opening time.`);
        return `${h.start}-${h.end}`;
      });
      const text = (k: Key) => String(f.get(k) ?? "").trim();
      const res = await post<{ requested?: string }>("/facility/profile", {
        company: text("company"),
        contact: text("contact"),
        street: text("street"),
        street2: text("street2"),
        city: text("city"),
        state: text("state"),
        zip: text("zip"),
        country: text("country").toUpperCase(),
        phone: text("phone"),
        fax: text("fax"),
        email: text("email"),
        email2: text("email2"),
        email3: text("email3"),
        draw: Number(f.get("draw")).toFixed(2),
        throatFee: Number(f.get("throatFee")).toFixed(2),
        rectalFee: Number(f.get("rectalFee")).toFixed(2),
        throat,
        rectal,
        appointment: f.get("appointment") === "Yes",
        hours: slots,
      });
      if (res.requested) setRequested(res.requested);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return "Your change request was sent to TTS for processing.";
    });
  }

  return (
    <form onSubmit={submit} className="grid max-w-4xl gap-6">
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
        <span>Edit the fields that need changing. TTS reviews every request before your facility record is updated.</span>
        {requested && <Badge tone="warn">Last request for changes on {requested}</Badge>}
        {p.updatedAt && (
          <Badge>
            Last updated{p.updatedBy ? ` by ${p.updatedBy}` : ""} on {p.updatedAt}
          </Badge>
        )}
      </div>

      <Section title="Company and contact">
        <div className="grid gap-4 sm:grid-cols-2">
          <Text name="company" label="Company name" value={p.company} required />
          <Text name="contact" label="Contact name" value={p.contact} required />
          <Text name="phone" label="Telephone" value={p.phone} required type="tel" />
          <Text name="fax" label="Fax" value={p.fax} type="tel" />
        </div>
      </Section>

      <Section title="Address">
        <div className="grid gap-4 sm:grid-cols-6">
          <Text name="street" label="Address line 1" value={p.street} required className="sm:col-span-6" />
          <Text name="street2" label="Address line 2" value={p.street2} className="sm:col-span-6" />
          <Text name="city" label="City" value={p.city} required className="sm:col-span-3" />
          <Text name="state" label="State" value={p.state} className="sm:col-span-1" />
          <Text name="zip" label="ZIP code" value={p.zip} className="sm:col-span-2" />
          <Text name="country" label="Country" value={p.country} required hint="Two-letter code, e.g. US" className="sm:col-span-2" />
        </div>
      </Section>

      <Section title="Email" description="The primary email is your username. Emails 2 and 3 receive documents and notifications only.">
        <div className="grid gap-4 sm:grid-cols-3">
          <Text name="email" label="Email (primary / username)" value={p.email} required type="email" />
          <Text name="email2" label="Email 2" value={p.email2} type="email" />
          <Text name="email3" label="Email 3" value={p.email3} type="email" />
        </div>
      </Section>

      <Section title="Services and fees">
        <div className="grid gap-5 sm:grid-cols-3">
          <div className="grid content-start gap-3">
            <span className="text-sm font-medium">Blood draw</span>
            <Fee name="draw" label="Draw fee" value={p.draw} />
          </div>
          <div className="grid content-start gap-3">
            <Toggle checked={throat} onChange={setThroat} label="Collect throat swabs" />
            <Fee name="throatFee" label="Throat swab fee" value={p.throatFee} />
          </div>
          <div className="grid content-start gap-3">
            <Toggle checked={rectal} onChange={setRectal} label="Collect rectal swabs" />
            <Fee name="rectalFee" label="Rectal swab fee" value={p.rectalFee} />
          </div>
        </div>
        <fieldset className="mt-6">
          <legend className="text-sm font-medium">By appointment only?</legend>
          <div className="mt-2 flex gap-3">
            {["Yes", "No"].map((v) => (
              <label key={v} className="flex cursor-pointer items-center gap-2 rounded-md border border-border px-4 py-2 text-sm has-[:checked]:border-brand has-[:checked]:bg-brand/5">
                <input type="radio" name="appointment" value={v} required /> {v}
              </label>
            ))}
          </div>
        </fieldset>
      </Section>

      <Section title="Operating hours" description="Use the switch to mark a day as closed.">
        <div className="divide-y divide-border rounded-lg border border-border">
          {hours.map((h, i) => (
            <div key={h.day} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <strong className="w-28 text-sm">{h.day}</strong>
              <div className={`flex items-center gap-2 ${h.closed ? "opacity-50" : ""}`}>
                <input
                  aria-label={h.day + " start time"}
                  type="time"
                  className={input + " w-32"}
                  value={h.start}
                  disabled={h.closed}
                  onChange={(e) => set(i, { start: e.target.value })}
                />
                <span className="text-sm text-muted">to</span>
                <input
                  aria-label={h.day + " end time"}
                  type="time"
                  className={input + " w-32"}
                  value={h.end}
                  disabled={h.closed}
                  onChange={(e) => set(i, { end: e.target.value })}
                />
              </div>
              <div className="ml-auto">
                <Toggle
                  checked={!h.closed}
                  onChange={(open) => set(i, open ? { closed: false, start: h.start || "08:00", end: h.end || "17:00" } : { closed: true })}
                  label={<span className="w-12 text-muted">{h.closed ? "Closed" : "Open"}</span>}
                />
              </div>
            </div>
          ))}
        </div>
      </Section>

      <div className="sticky bottom-0 z-10 -mx-4 flex items-center justify-end gap-3 border-t border-border bg-background/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-lg sm:border">
        <span className="mr-auto hidden text-sm text-muted sm:block">Your request will be sent to TTS for processing.</span>
        <Button type="submit" busy={busy === "save"}>
          Request changes
        </Button>
      </div>
      {toast}
    </form>
  );
}
