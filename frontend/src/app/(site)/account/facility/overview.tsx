"use client";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import {
  ArrowRightIcon,
  CalendarBlankIcon,
  EnvelopeSimpleIcon,
  FilePdfIcon,
  MagnifyingGlassIcon,
  MapPinIcon,
  PackageIcon,
  PhoneIcon,
  TruckIcon,
} from "@phosphor-icons/react";
import { post } from "@/lib/api";
import { money, root, usDate, type View } from "./types";
import { Badge, Button, /* Notice, */ Pages, Section, card, downloadPdf, input, useActions, useConfirm } from "./ui";

function Stat({
  icon,
  label,
  value,
  tone,
  children,
}: {
  icon: ReactNode;
  label: string;
  value: number | string;
  tone?: "bad";
  children?: ReactNode;
}) {
  return (
    <div className={`${card} flex flex-col p-5`}>
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-muted">{label}</span>
        <span className="rounded-lg bg-brand/10 p-2 text-brand">{icon}</span>
      </div>
      <strong className={`mt-2 text-3xl font-semibold tabular-nums ${tone === "bad" ? "text-red-700" : ""}`}>
        {value}
      </strong>
      {children && <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">{children}</div>}
    </div>
  );
}

export function Overview({ view, page }: { view: View; page: number }) {
  const { busy, run, toast } = useActions();
  const { ask, dialog } = useConfirm();
  const [query, setQuery] = useState("");
  // const [reminder, setReminder] = useState(view.profile.reminder);
  const p = view.profile;
  const s = view.summary!;
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = view.rows ?? [];
    return q
      ? all.filter((r) => r.name.toLowerCase().includes(q) || String(r.talent).includes(q))
      : all;
  }, [query, view.rows]);
  const lowKits = s.kits < 5;

  async function requestKits() {
    if (await ask("Request kits", "Are you sure you want to request more collection kits?", "Yes, request kits"))
      void run("kits", async () => {
        await post("/facility/kits/request");
        return "Kit request sent. TTS will contact you shortly.";
      });
  }

  return (
    <div className="grid gap-6">
      {/* Password age reminder: hidden for now. To restore, uncomment this and
          the `reminder` state above (and the Notice import).
      {reminder && (
        <Notice title="Your password is over 60 days old">
          For your security, please change it.{" "}
          <Link href={root + "/password"} className="font-medium text-foreground underline hover:text-brand">
            Change password
          </Link>
          <button className="ml-4 text-foreground/70 underline hover:text-brand" onClick={() => setReminder(false)}>
            Remind me later
          </button>
        </Notice>
      )}
      */}

      {/* The third card (shipping) is facility 468's only: otherwise two columns fill the row. */}
      <div className={"grid gap-4 sm:grid-cols-2 " + (view.shipping ? "xl:grid-cols-3" : "")}>
        <Stat icon={<CalendarBlankIcon size={20} />} label="Pending appointments (90 days)" value={s.count} />
        <Stat
          icon={<PackageIcon size={20} />}
          label="Kits left at site"
          value={s.kits}
          tone={lowKits ? "bad" : undefined}
        >
          {lowKits && <Badge tone="bad">Low stock</Badge>}
          <Button variant="secondary" className="py-1.5" busy={busy === "kits"} onClick={requestKits}>
            Request kits
          </Button>
          <Link href={root + "/kits"} className="font-semibold text-brand hover:underline">
            View inventory
          </Link>
        </Stat>
        {view.shipping && (
          <Stat icon={<TruckIcon size={20} />} label="Saturday shipping pending" value={s.saturday ? "Yes" : "No"}>
            <Link href={root + "/shipment"} className="inline-flex items-center gap-1 font-semibold text-brand hover:underline">
              Labels & shipment advice <ArrowRightIcon size={14} />
            </Link>
          </Stat>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <Section
          title="Pending appointments"
          description="Open appointments booked at your site in the last 90 days."
          action={
            (view.rows?.length ?? 0) > 5 && (
              <label className="relative block w-full sm:w-64">
                <span className="sr-only">Search appointments</span>
                <MagnifyingGlassIcon size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
                <input
                  className={input + " pl-9"}
                  placeholder="Search name or Talent ID"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
            )
          }
        >
          {!view.rows?.length ? (
            <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted">
              There are no pending appointments for the last 90 days.
            </div>
          ) : (
            <div className="-mx-5 overflow-x-auto sm:-mx-6">
              <table className="w-full min-w-[34rem] text-left text-sm">
                <thead className="border-y border-border bg-background text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-5 py-2.5 font-medium sm:px-6">Date</th>
                    <th className="px-3 py-2.5 font-medium">Talent ID #</th>
                    <th className="px-3 py-2.5 font-medium">Talent name</th>
                    {view.shipping && <th className="px-3 py-2.5 font-medium">Saturday</th>}
                    <th className="px-5 py-2.5 text-right font-medium sm:px-6">Documents</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((r) => (
                    <tr key={r.id} className="hover:bg-background/60">
                      <td className="whitespace-nowrap px-5 py-3 tabular-nums sm:px-6">{usDate(r.date)}</td>
                      <td className="px-3 py-3 tabular-nums">{r.talent}</td>
                      <td className="px-3 py-3 font-medium">{r.name}</td>
                      {view.shipping && (
                        <td className="px-3 py-3">{r.saturday ? <Badge tone="warn">Yes</Badge> : <span className="text-muted">No</span>}</td>
                      )}
                      <td className="px-5 py-2 text-right sm:px-6">
                        <Button
                          variant="ghost"
                          className="px-2 py-1"
                          busy={busy === "doc" + r.id}
                          disabled={!!busy}
                          onClick={() =>
                            run("doc" + r.id, async () => {
                              await downloadPdf("documents/" + r.id, {}, "collection-" + r.id);
                              return "Documents downloaded.";
                            })
                          }
                        >
                          <FilePdfIcon size={16} aria-hidden /> View documents
                        </Button>
                      </td>
                    </tr>
                  ))}
                  {!rows.length && (
                    <tr>
                      <td colSpan={5} className="px-6 py-6 text-center text-muted">
                        No appointments match “{query}”.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
          <Pages page={page} more={!!view.more} />
        </Section>

        <aside className="grid gap-6">
          <Section
            title="Facility information"
            action={
              <Link href={root + "/profile"} className="text-sm font-semibold text-brand hover:underline">
                Request changes
              </Link>
            }
          >
            <div className="grid gap-3 text-sm">
              <div>
                <p className="font-semibold">{p.company}</p>
                <p className="text-muted">{p.contact}</p>
                {p.contactId != null && <p className="text-xs text-muted">Contact ID # {p.contactId}</p>}
              </div>
              <p className="flex gap-2">
                <MapPinIcon size={16} className="mt-0.5 shrink-0 text-muted" aria-hidden />
                <span>
                  {[p.street, p.street2].filter(Boolean).join(", ")}
                  <br />
                  {[p.city, p.state, p.zip].filter(Boolean).join(", ")} {p.country}
                </span>
              </p>
              <p className="flex gap-2">
                <PhoneIcon size={16} className="mt-0.5 shrink-0 text-muted" aria-hidden />
                <span>
                  {p.phone || "—"}
                  {p.fax && <span className="text-muted"> · Fax {p.fax}</span>}
                </span>
              </p>
              <p className="flex gap-2 break-all">
                <EnvelopeSimpleIcon size={16} className="mt-0.5 shrink-0 text-muted" aria-hidden />
                {p.email}
              </p>
              <dl className="mt-1 grid gap-2 border-t border-border pt-3">
                {(
                  [
                    ["Draw fee", true, p.draw],
                    ["Throat swabs", p.throat, p.throatFee],
                    ["Rectal swabs", p.rectal, p.rectalFee],
                  ] as const
                ).map(([name, on, fee]) => (
                  <div key={name} className="flex items-center justify-between gap-3">
                    <dt className="text-muted">{name}</dt>
                    <dd className="flex items-center gap-2 font-medium tabular-nums">
                      {name !== "Draw fee" && <Badge tone={on ? "good" : "neutral"}>{on ? "Yes" : "No"}</Badge>}
                      {money(fee)}
                    </dd>
                  </div>
                ))}
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted">Docs by email</dt>
                  <dd><Badge tone="good">Yes, default</Badge></dd>
                </div>
              </dl>
            </div>
          </Section>
          <Section
            title="X / Twitter"
            action={
              <Link href={root + "/social"} className="text-sm font-semibold text-brand hover:underline">
                Manage
              </Link>
            }
          >
            <p className="text-sm">{p.handle ? <Badge tone="good">{p.handle}</Badge> : <Badge tone="bad">None</Badge>}</p>
          </Section>
        </aside>
      </div>
      {dialog}
      {toast}
    </div>
  );
}
