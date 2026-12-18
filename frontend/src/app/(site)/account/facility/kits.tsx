"use client";
import { useMemo, useState } from "react";
import { post } from "@/lib/api";
import { kitId, usDate, type KitStatus, type Kits } from "./types";
import { Badge, Button, Pages, Section, useActions, useConfirm } from "./ui";

/** fkits.asp "Use/Expiration Status" wording. */
const STATUS: Record<KitStatus, { label: string; tone: "good" | "bad" | "neutral" | "warn" }> = {
  ok: { label: "Not expired", tone: "good" },
  expired: { label: "Expired", tone: "bad" },
  used: { label: "Used before expired", tone: "neutral" },
  "used-expired": { label: "Used expired", tone: "warn" },
};
const FILTERS = {
  all: "All",
  unused: "Unused",
  used: "Used",
  expired: "Expired",
} as const;
type Filter = keyof typeof FILTERS;

export function Inventory({ kits, page }: { kits: Kits; page: number }) {
  const { busy, run, toast } = useActions();
  const { ask, dialog } = useConfirm();
  const [filter, setFilter] = useState<Filter>("all");
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const counts = useMemo(
    () => ({
      all: kits.rows.length,
      unused: kits.rows.filter((k) => !k.used).length,
      used: kits.rows.filter((k) => k.used).length,
      expired: kits.rows.filter((k) => k.status === "expired" || k.status === "used-expired").length,
    }),
    [kits.rows],
  );
  const rows = kits.rows.filter((k) =>
    filter === "unused"
      ? !k.used
      : filter === "used"
        ? k.used
        : filter === "expired"
          ? k.status === "expired" || k.status === "used-expired"
          : true,
  );
  const selectable = rows.filter((k) => !k.used).map((k) => k.id);
  const allPicked = selectable.length > 0 && selectable.every((id) => picked.has(id));
  const toggle = (id: number) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  async function report() {
    const ids = [...picked].sort((a, b) => a - b);
    const ok = await ask(
      `Report ${ids.length} missing kit${ids.length > 1 ? "s" : ""}?`,
      <>
        TTS and your facility email will receive this list: <strong>{ids.map(kitId).join(", ")}</strong>. The kits stay in
        your inventory until TTS reviews them.
      </>,
      "Send report",
    );
    if (ok)
      void run("report", async () => {
        await post("/facility/kits/missing", { ids });
        setPicked(new Set());
        return "Missing kits reported to TTS.";
      });
  }

  return (
    <Section
      title="Kits assigned to your site"
      description="Select any unused kit that is not physically at your site and send the list to TTS."
    >
      {!kits.rows.length ? (
        <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted">
          No kits found.
        </div>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Filter kits">
            {(Object.keys(FILTERS) as Filter[]).map((f) => (
              <button
                key={f}
                role="tab"
                aria-selected={filter === f}
                onClick={() => setFilter(f)}
                className={`rounded-full border px-3 py-1 text-sm font-medium transition ${
                  filter === f ? "border-brand bg-brand text-white" : "border-border bg-surface hover:border-brand hover:text-brand"
                }`}
              >
                {FILTERS[f]} <span className="tabular-nums opacity-75">{counts[f]}</span>
              </button>
            ))}
          </div>
          <div className="-mx-5 overflow-x-auto sm:-mx-6">
            <table className="w-full min-w-[44rem] text-left text-sm">
              <thead className="border-y border-border bg-background text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="w-10 px-5 py-2.5 sm:px-6">
                    <input
                      type="checkbox"
                      aria-label="Select all unused kits on this page"
                      checked={allPicked}
                      disabled={!selectable.length}
                      onChange={() =>
                        setPicked((s) => {
                          const n = new Set(s);
                          selectable.forEach((id) => (allPicked ? n.delete(id) : n.add(id)));
                          return n;
                        })
                      }
                    />
                  </th>
                  <th className="px-3 py-2.5 font-medium">Kit ID #</th>
                  <th className="px-3 py-2.5 font-medium">Lot #</th>
                  <th className="px-3 py-2.5 font-medium">Expiration</th>
                  <th className="px-3 py-2.5 font-medium">Used</th>
                  <th className="px-3 py-2.5 font-medium">CT ID #</th>
                  <th className="px-3 py-2.5 font-medium">Draw date</th>
                  <th className="px-5 py-2.5 font-medium sm:px-6">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((k) => (
                  <tr
                    key={k.id}
                    className={`${picked.has(k.id) ? "bg-brand/5" : "hover:bg-background/60"} ${k.used ? "" : "cursor-pointer"}`}
                    onClick={() => !k.used && toggle(k.id)}
                  >
                    <td className="px-5 py-3 sm:px-6">
                      {!k.used && (
                        <input
                          type="checkbox"
                          aria-label={"Report kit " + kitId(k.id) + " missing"}
                          checked={picked.has(k.id)}
                          onChange={() => toggle(k.id)}
                          onClick={(e) => e.stopPropagation()}
                        />
                      )}
                    </td>
                    <td className="px-3 py-3 font-medium tabular-nums">{kitId(k.id)}</td>
                    <td className="px-3 py-3 tabular-nums">{k.lot}</td>
                    <td className="px-3 py-3 tabular-nums">{usDate(k.expires)}</td>
                    <td className="px-3 py-3">{k.used ? "Yes" : "No"}</td>
                    <td className="px-3 py-3 tabular-nums">{k.orderId ?? "—"}</td>
                    <td className="px-3 py-3 tabular-nums">{usDate(k.drawn)}</td>
                    <td className="px-5 py-3 sm:px-6">
                      <Badge tone={STATUS[k.status].tone}>{STATUS[k.status].label}</Badge>
                    </td>
                  </tr>
                ))}
                {!rows.length && (
                  <tr>
                    <td colSpan={8} className="px-6 py-6 text-center text-muted">
                      No kits in this view.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <Pages page={page} more={kits.more} />
        </>
      )}
      {picked.size > 0 && (
        <div className="sticky bottom-4 z-10 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-brand/30 bg-surface p-3 shadow-lg">
          <span className="text-sm">
            <strong className="tabular-nums">{picked.size}</strong> kit{picked.size > 1 ? "s" : ""} selected
          </span>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setPicked(new Set())}>
              Clear
            </Button>
            <Button busy={busy === "report"} disabled={picked.size > 50} onClick={report}>
              Report missing kits
            </Button>
          </div>
        </div>
      )}
      {dialog}
      {toast}
    </Section>
  );
}
