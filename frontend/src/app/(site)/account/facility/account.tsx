"use client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  ArrowSquareOutIcon,
  EyeIcon,
  EyeSlashIcon,
  PlayCircleIcon,
  TruckIcon,
} from "@phosphor-icons/react";
import { post } from "@/lib/api";
import { root, type View } from "./types";
import { Badge, Button, Notice, Section, downloadPdf, input, useActions, useConfirm } from "./ui";

function Secret({
  name,
  label,
  autoComplete,
  onValue,
}: {
  name: string;
  label: string;
  autoComplete: string;
  onValue?: (value: string) => void;
}) {
  const [shown, setShown] = useState(false);
  return (
    <label className="block text-sm">
      <span className="font-medium">{label}</span>
      <span className="relative mt-1.5 block">
        <input
          className={input + " pr-10"}
          name={name}
          type={shown ? "text" : "password"}
          required
          maxLength={72}
          autoComplete={autoComplete}
          onChange={onValue && ((e) => onValue(e.target.value))}
        />
        <button
          type="button"
          onClick={() => setShown(!shown)}
          aria-label={shown ? "Hide password" : "Show password"}
          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted hover:text-foreground"
        >
          {shown ? <EyeSlashIcon size={18} /> : <EyeIcon size={18} />}
        </button>
      </span>
    </label>
  );
}

export function PasswordForm({ view }: { view: View }) {
  const router = useRouter();
  const { busy, run, toast } = useActions();
  const [length, setLength] = useState(0);
  if (!view.passwords)
    return (
      <Notice tone="info" title="Password changes are unavailable right now">
        Please contact TTS for help with your password.
      </Notice>
    );
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void run("password", async () => {
      if (f.get("password") !== f.get("repeat")) throw new Error("The new passwords do not match.");
      await post("/facility/password", { current: f.get("current"), password: f.get("password") });
      window.location.replace("/login?as=facility");
      return "Password changed. Please sign in again.";
    });
  }
  return (
    <div className="grid max-w-lg gap-5">
      {view.first && (
        <Notice tone="info" title="Welcome to your facility dashboard">
          We recommend choosing your own password now.{" "}
          <button
            className="font-medium text-foreground underline hover:text-brand"
            disabled={!!busy}
            onClick={() =>
              run("skip", async () => {
                await post("/facility/welcome");
                router.replace(root);
                router.refresh();
              })
            }
          >
            Skip for now
          </button>
        </Notice>
      )}
      <Section title="Change login password" description="Use at least 8 characters. You will be signed out on every device afterwards.">
        <form onSubmit={submit} className="grid gap-4">
          <Secret name="current" label="Current password" autoComplete="current-password" />
          <div>
            <Secret name="password" label="New password" autoComplete="new-password" onValue={(v) => setLength(v.length)} />
            <div className="mt-2 flex gap-1" aria-hidden>
              {[8, 12, 16].map((n) => (
                <span key={n} className={`h-1 flex-1 rounded-full ${length >= n ? "bg-emerald-500" : "bg-border"}`} />
              ))}
            </div>
          </div>
          <Secret name="repeat" label="Retype new password" autoComplete="new-password" />
          <Button type="submit" busy={busy === "password"} className="justify-self-start">
            Change login password
          </Button>
        </form>
      </Section>
      {toast}
    </div>
  );
}

export function SocialForm({ handle }: { handle: string }) {
  const router = useRouter();
  const { busy, run, toast } = useActions();
  const [value, setValue] = useState(handle);
  function submit(e: FormEvent) {
    e.preventDefault();
    void run("social", async () => {
      await post("/facility/social", { handle: value.trim() });
      router.refresh();
      return value.trim() ? "X handle saved." : "X handle removed.";
    });
  }
  return (
    <Section
      title="X / Twitter settings"
      description="Your handle is used when TTS mentions your facility on X."
      className="max-w-lg"
      action={handle ? <Badge tone="good">{handle}</Badge> : <Badge tone="bad">None</Badge>}
    >
      <form onSubmit={submit} className="grid gap-4">
        <label className="block text-sm">
          <span className="font-medium">X handle</span>
          <input
            className={input + " mt-1.5"}
            value={value}
            maxLength={16}
            placeholder="@yourfacility"
            pattern="@[A-Za-z0-9_]{1,15}"
            title="@ followed by up to 15 letters, numbers or underscores"
            onChange={(e) => {
              const v = e.target.value.replace(/[^A-Za-z0-9_@]/g, "").replace(/(?!^)@/g, "");
              setValue(v && !v.startsWith("@") ? "@" + v : v);
            }}
          />
          <span className="mt-1 block text-xs text-muted">Leave blank to remove it.</span>
        </label>
        <Button type="submit" busy={busy === "social"} className="justify-self-start">
          Save
        </Button>
      </form>
      {toast}
    </Section>
  );
}

export function Shipping({ view }: { view: View }) {
  const { busy, run, toast } = useActions();
  const { ask, dialog } = useConfirm();
  const [sent, setSent] = useState<string | null>(null);
  async function label(saturday: boolean) {
    const kind = saturday ? "Saturday FedEx airway bill" : "FedEx airway bill";
    if (
      await ask(
        `Generate ${kind}?`,
        <>
          A FedEx Priority Overnight return label to the TTS receiving laboratory in Miami will be created
          {saturday || view.saturdayToday ? " with Saturday delivery" : ""}. Only create one label per shipment.
        </>,
        "Generate label",
      )
    )
      void run(saturday ? "sat" : "label", async () => {
        await downloadPdf("labels", { saturday }, "fedex-return-label");
        return "FedEx label downloaded. Print it and attach it to the package.";
      });
  }
  function advise(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const waybill = String(new FormData(form).get("waybill") ?? "");
    void run("advice", async () => {
      const res = await post<{ waybill?: string }>("/facility/advice", { waybill });
      form.reset();
      setSent(res.waybill ?? waybill);
      return "Shipment advice sent to TTS.";
    });
  }
  return (
    <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
      <Section title="FedEx return label" description="Create the airway bill for today's samples shipment.">
        {view.saturdayToday && (
          <p className="mb-4 text-sm">
            <Badge tone="warn">Today is Saturday</Badge> Labels created today include Saturday delivery.
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <Button busy={busy === "label"} disabled={!!busy} onClick={() => label(false)}>
            <TruckIcon size={18} aria-hidden /> Generate FedEx airway bill
          </Button>
          {view.summary?.saturday && (
            <Button variant="secondary" busy={busy === "sat"} disabled={!!busy} onClick={() => label(true)}>
              Generate Saturday airway bill
            </Button>
          )}
        </div>
        <p className="mt-4 text-xs text-muted">
          If label creation fails, contact TTS before trying again so a duplicate shipment is not created.
        </p>
      </Section>
      <Section title="Shipment advice" description="Tell TTS a shipment is on its way.">
        <form onSubmit={advise} className="grid gap-4">
          <div className="grid gap-1 text-sm">
            <span className="font-medium">Shipment date</span>
            <span className="rounded-md border border-border bg-background px-3 py-2 tabular-nums">{view.shipDate}</span>
          </div>
          <label className="block text-sm">
            <span className="font-medium">Air waybill #</span>
            <input
              className={input + " mt-1.5 tabular-nums"}
              name="waybill"
              required
              inputMode="numeric"
              maxLength={40}
              pattern="[A-Za-z0-9 \-]{6,40}"
              placeholder="e.g. 7712 3456 7890"
            />
          </label>
          <Button type="submit" busy={busy === "advice"} className="justify-self-start">
            Send shipment advice
          </Button>
          {sent && <p className="text-sm text-muted">Last advice sent for waybill {sent}.</p>}
        </form>
      </Section>
      {dialog}
      {toast}
    </div>
  );
}

export function Training() {
  return (
    <Section title="Training videos" description="Watch on YouTube." className="max-w-2xl">
      <a
        href="https://www.youtube.com/watch?v=u3BeKHBhSjg"
        target="_blank"
        rel="noopener noreferrer"
        className="group flex items-center gap-4 rounded-lg border border-border p-4 transition hover:border-brand"
      >
        <span className="rounded-lg bg-brand/10 p-3 text-brand">
          <PlayCircleIcon size={28} weight="fill" aria-hidden />
        </span>
        <span className="flex-1">
          <span className="block font-semibold group-hover:text-brand">Draw site instructions and Techni-Ice pack preparation</span>
          <span className="text-sm text-muted">YouTube</span>
        </span>
        <ArrowSquareOutIcon size={18} className="text-muted" aria-hidden />
      </a>
    </Section>
  );
}
