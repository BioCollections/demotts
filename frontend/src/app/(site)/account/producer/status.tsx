import { CheckCircleIcon, XCircleIcon } from "@phosphor-icons/react/ssr";
import { shortDate, type ClearanceWindow } from "@/lib/dashboard-types";

/** "Cleared" or "Not Cleared", as the talent's own dashboard words it. */
export function ClearedMark({ window, compact }: { window?: ClearanceWindow; compact?: boolean }) {
  const cleared = !!window?.cleared;
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap font-semibold ${
        cleared ? "text-emerald-700" : "text-foreground"
      }`}
    >
      {cleared ? (
        <CheckCircleIcon size={compact ? 18 : 20} weight="fill" aria-hidden />
      ) : (
        <XCircleIcon size={compact ? 18 : 20} weight="fill" aria-hidden className="text-brand" />
      )}
      {cleared ? "Cleared" : "Not Cleared"}
    </span>
  );
}

export const regionsOf = (window: ClearanceWindow) =>
  window.regions.map((region) => (region === "us" ? "US panel" : "EU panel"));

/** The 7, 14 and 30 day rows of one talent. */
export function StatusRows({ windows }: { windows: ClearanceWindow[] }) {
  return (
    <dl className="divide-y divide-border rounded-lg border border-border bg-surface">
      {windows.map((window) => {
        const regions = regionsOf(window);
        return (
          <div
            key={window.days}
            className="grid grid-cols-[5.5rem_1fr] items-center gap-x-4 gap-y-1 px-5 py-4 sm:grid-cols-[7rem_10rem_1fr]"
          >
            <dt className="font-medium tabular-nums">{window.days} days</dt>
            <dd>
              <ClearedMark window={window} />
            </dd>
            <dd className="col-start-2 text-sm text-muted sm:col-start-3">
              {window.cleared && window.expiresOn ? (
                <>
                  Expires on {shortDate(window.expiresOn)}
                  {regions.length ? ` (${regions.join(", ")})` : null}
                </>
              ) : null}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
