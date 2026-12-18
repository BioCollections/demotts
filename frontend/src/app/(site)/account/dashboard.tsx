import {
  CheckCircleIcon,
  StarIcon,
  WarningCircleIcon,
  XCircleIcon,
} from "@phosphor-icons/react/ssr";
import Link from "next/link";
import type { ReactNode } from "react";
import { brand } from "@/brand";
import {
  labTime,
  shortDate,
  type ClearanceWindow,
  type DashboardView,
  type ResultEntry,
} from "@/lib/dashboard-types";
import { longDate, money, type Order } from "@/lib/order-types";
import { LogoutButton } from "./logout-button";
import { PhiAuthorization } from "./phi-authorization";
import { ReportButton } from "./report-button";

/*
 * The talent's (IKMS: customer's) dashboard, classic tdash.asp. It is three
 * pages under one profile band (see (dashboard)/layout.tsx): the status and
 * results, the personal information, and the orders.
 */

const isTts = brand.id === "tts";
const statusTitle = isTts ? "Talent Status" : "Customer Status";
const statusReportLabel = isTts ? "Talent Status Report" : "Customer Status Report";

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 rounded-lg border border-border bg-surface p-4">
      <WarningCircleIcon size={22} weight="fill" aria-hidden className="mt-0.5 shrink-0 text-brand" />
      <div className="text-sm">
        <p className="font-semibold">{title}</p>
        <p className="mt-1 text-muted">{children}</p>
      </div>
    </div>
  );
}

/**
 * What else needs saying on the overview. What ordering waits for (activation,
 * questionnaire, photo ID) is in the completion banner above every dashboard
 * page, (dashboard)/completion-banner.tsx.
 */
function Notices({ view }: { view: DashboardView }) {
  const { membership } = view;
  const membershipName = `${brand.shortName} Member`;
  const items: ReactNode[] = [];
  if (view.phi === "revoked") {
    items.push(
      <Notice key="phi" title="PHI authorization revoked">
        {view.person.phiRevokedOn
          ? `You revoked it on ${shortDate(view.person.phiRevokedOn)}. `
          : null}
        Your results cannot be opened online while it is revoked.
      </Notice>,
    );
  }
  if (membership.state === "retry") {
    items.push(
      <Notice key="membership" title="Membership payment failed">
        We were unable to process the renewal payment for your{" "}
        {membership.planName ?? membershipName} membership. Please{" "}
        <Link href="/contact" className="underline">contact us</Link> to update your card.
      </Notice>,
    );
  }
  if (items.length === 0) return null;
  return <div className="grid gap-3">{items}</div>;
}

function StatusRow({ window }: { window: ClearanceWindow }) {
  const regions = window.regions.map((region) => (region === "us" ? "US panel" : "EU panel"));
  return (
    <div className="grid grid-cols-[5.5rem_1fr] items-center gap-x-4 gap-y-1 px-5 py-4 sm:grid-cols-[7rem_10rem_1fr]">
      <dt className="font-medium tabular-nums">{window.days} days</dt>
      <dd
        className={`flex items-center gap-2 font-semibold ${
          window.cleared ? "text-emerald-700" : "text-foreground"
        }`}
      >
        {window.cleared ? (
          <CheckCircleIcon size={20} weight="fill" aria-hidden />
        ) : (
          <XCircleIcon size={20} weight="fill" aria-hidden className="text-brand" />
        )}
        {window.cleared ? "Cleared" : "Not Cleared"}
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
}

function Status({ view }: { view: DashboardView }) {
  const clearance = view.clearance;
  if (!clearance) return null;
  return (
    <section aria-labelledby="status-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="status-title" className="text-lg font-semibold tracking-tight">
          {statusTitle}
        </h2>
        {view.reports ? (
          <ReportButton
            path="/dashboard/status-report"
            label={statusReportLabel}
            fileName="Status Report.pdf"
          />
        ) : null}
      </div>
      <dl className="mt-4 divide-y divide-border rounded-lg border border-border bg-surface">
        {clearance.windows.map((window) => (
          <StatusRow key={window.days} window={window} />
        ))}
      </dl>
      {clearance.tags.length ? (
        <p className="mt-3 text-sm text-muted">
          The 30 day status covers: {clearance.tags.join(", ")}.
        </p>
      ) : null}
    </section>
  );
}

const STATE_TEXT: Record<Exclude<ResultEntry["state"], "ready" | "scanned">, string> = {
  unsuitable: "Unsuitable Samples Received for Testing",
  "in-testing": "In Testing Run",
  collected: "Samples Collected",
  pending: "Pending",
  "refund-processing": "Refund in Processing",
  refunded: "Refund Completed",
};

function ResultRow({ result, reports }: { result: ResultEntry; reports: boolean }) {
  const what = result.panels.length ? result.panels.join(", ") : "Individual Testing";
  let state: ReactNode;
  if (result.state === "ready") {
    state = reports ? (
      <ReportButton
        path={`/dashboard/results/${result.orderId}/report`}
        label="View Results"
        fileName={`Results CT-${result.orderId}.pdf`}
        variant="primary"
      />
    ) : (
      "Results ready"
    );
  } else if (result.state === "scanned") {
    const when = result.scannedAt ? ` ${labTime(result.scannedAt)} EST` : "";
    state = result.trackingNumber ? (
      <a
        href={`https://www.fedex.com/fedextrack/?trknbr=${encodeURIComponent(result.trackingNumber)}`}
        target="_blank"
        rel="noreferrer"
        title="Track on FedEx.com"
        className="underline hover:text-brand"
      >
        QR Code Scanned{when}
      </a>
    ) : (
      `QR Code Scanned${when}`
    );
  } else {
    state = STATE_TEXT[result.state];
  }
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-4">
      <div>
        <p className="font-medium">
          {result.drawDate ? shortDate(result.drawDate) : "No draw date yet"}
        </p>
        <p className="text-sm text-muted">{what}</p>
      </div>
      <div className="text-sm">{state}</div>
    </li>
  );
}

function Results({ view }: { view: DashboardView }) {
  return (
    <section aria-labelledby="results-title">
      <h2 id="results-title" className="text-lg font-semibold tracking-tight">
        Latest Results
      </h2>
      {view.results.length === 0 ? (
        <p className="mt-4 rounded-lg border border-dashed border-border p-5 text-sm text-muted">
          You have no results yet. They appear here after your first visit.
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-border rounded-lg border border-border bg-surface">
          {view.results.map((result) => (
            <ResultRow key={result.orderId} result={result} reports={view.reports} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** The first page: what is missing, the status, the latest results. */
export function Overview({ view }: { view: DashboardView }) {
  return (
    <div className="grid gap-10">
      <Notices view={view} />
      {view.phi === "needed" && view.phiAuthorization ? (
        <PhiAuthorization text={view.phiAuthorization} canAuthorize={view.canAuthorize} />
      ) : (
        <>
          <Status view={view} />
          <Results view={view} />
        </>
      )}
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="mt-4 rounded-lg border border-dashed border-border p-5 text-sm text-muted">
      {children}
    </p>
  );
}

/** The "Your Orders" page. Null when the orders could not be read. */
export function OrderList({ orders }: { orders: Order[] | null }) {
  return (
    <section aria-labelledby="orders-title">
      <h2 id="orders-title" className="text-lg font-semibold tracking-tight">
        Your Orders
      </h2>
      {!orders ? (
        <Empty>Your orders are not available right now. Please try again in a few minutes.</Empty>
      ) : orders.length === 0 ? (
        <Empty>You have no orders yet. They appear here after you order a test.</Empty>
      ) : (
        <ul className="mt-4 divide-y divide-border rounded-lg border border-border bg-surface">
          {orders.map((order) => (
            <li key={order.id}>
              <Link
                href={`/account/orders/${order.id}`}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-6 gap-y-1 px-5 py-4 hover:bg-background focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand md:grid-cols-[9rem_minmax(0,1fr)_11rem_6rem]"
              >
                <span className="font-medium">{order.reference}</span>
                <span className="text-right tabular-nums md:order-last">
                  {money(order.totalCents, order.currency)}
                </span>
                <span className="col-span-2 text-sm text-muted md:col-span-1">
                  {longDate(order.visitDate)}, {order.facility.name}
                </span>
                <span className="col-span-2 text-sm md:col-span-1">
                  {order.status === "held" ? "Payment under review" : "Confirmed"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function InfoCard({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="text-lg font-semibold tracking-tight">
        {title}
      </h2>
      <dl className="mt-4 divide-y divide-border rounded-lg border border-border bg-surface">
        {children}
      </dl>
    </section>
  );
}

/** `attention`: ordering a test waits for this row (the completion banner). */
function InfoRow({
  label,
  attention = false,
  children,
}: {
  label: string;
  attention?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-x-6 gap-y-1 px-5 py-4 sm:grid-cols-[11rem_minmax(0,1fr)]">
      <dt className="flex items-start gap-1.5 text-sm text-muted sm:pt-0.5">
        {attention ? (
          <>
            <WarningCircleIcon
              size={16}
              weight="fill"
              aria-hidden
              className="mt-0.5 shrink-0 text-warning"
            />
            <span className="sr-only">Needs your attention: </span>
          </>
        ) : null}
        {label}
      </dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}

const infoLink = "block text-sm underline hover:text-brand";

/**
 * The "Personal Information" page: everything about the person that is not
 * in the profile band on top.
 */
export function PersonalInformation({ view }: { view: DashboardView }) {
  const { person, membership } = view;
  const cityLine = [
    person.address.city,
    [person.address.state, person.address.postalCode].filter(Boolean).join(" "),
  ]
    .filter(Boolean)
    .join(", ");
  const member = ["covered", "not-covered", "retry"].includes(membership.state);
  const picture =
    person.picture === "approved"
      ? "On file"
      : person.picture === "review"
        ? "A new picture is waiting for approval"
        : "Not on file";
  const mhq =
    person.mhq.status === "valid"
      ? `Completed${person.mhq.date ? `. Expires on ${shortDate(person.mhq.date)}` : ""}`
      : person.mhq.status === "expired"
        ? `Expired${person.mhq.date ? ` on ${shortDate(person.mhq.date)}` : ""}`
        : "Not Completed";
  const idValid = !view.needs.includes("government-id");
  const mhqNeeded = view.needs.includes("mhq") || view.needs.includes("mhq-expired");
  const activationNeeded = view.needs.includes("activation");
  const governmentId = idValid
    ? `On file${person.governmentIdExpiresOn ? `. Expires on ${shortDate(person.governmentIdExpiresOn)}` : ""}`
    : person.governmentIdExpiresOn
      ? `Expired on ${shortDate(person.governmentIdExpiresOn)}`
      : "Not on file";
  return (
    <div className="grid gap-10 lg:grid-cols-2 lg:items-start">
      <InfoCard id="details-title" title="Personal Details">
        {person.birthDate ? (
          <InfoRow label="Date of birth">{shortDate(person.birthDate)}</InfoRow>
        ) : null}
        <InfoRow label="Address">
          {person.address.lines.map((line) => (
            <span key={line} className="block">
              {line}
            </span>
          ))}
          <span className="block">{cityLine}</span>
          <span className="block">{person.address.country}</span>
        </InfoRow>
        {person.phone ? <InfoRow label="Mobile phone">{person.phone}</InfoRow> : null}
        <InfoRow label="Email address">{person.email}</InfoRow>
        <InfoRow label="Account activation" attention={activationNeeded}>
          {activationNeeded ? (
            <>
              Not activated yet
              <Link href="/account/activate" className={infoLink}>
                Activate with a code by email or text
              </Link>
            </>
          ) : (
            "Activated"
          )}
        </InfoRow>
      </InfoCard>
      <div className="grid gap-10">
        <InfoCard id="documents-title" title="Documents">
          <InfoRow label="Profile picture">
            {picture}
            <Link href="/account/picture" className={infoLink}>
              {person.picture === "none" ? "Add a picture" : "Change picture"}
            </Link>
          </InfoRow>
          <InfoRow label="Medical History Questionnaire" attention={mhqNeeded}>
            {mhq}
            <Link href="/account/questionnaire" className={infoLink}>
              {person.mhq.status === "valid" ? "View" : "Complete it"}
            </Link>
          </InfoRow>
          <InfoRow label="Government ID" attention={!idValid}>
            {governmentId}
            <Link href="/account/government-id" className={infoLink}>
              {idValid ? "Replace it" : "Upload your ID"}
            </Link>
          </InfoRow>
        </InfoCard>
        <InfoCard id="account-title" title="Account">
          {member ? (
            <InfoRow label="Membership">
              <span className="flex items-center gap-1.5 font-medium text-brand-strong">
                <StarIcon size={16} weight="fill" aria-hidden />
                {membership.planName ?? `${brand.shortName} Member`}
              </span>
            </InfoRow>
          ) : null}
          <InfoRow label="Expiration reminder">
            {person.reminderDays > 0 ? `${person.reminderDays} days before` : "Off"}
          </InfoRow>
          {isTts ? (
            <InfoRow label="Who can view my status">
              {person.resultsVisibleTo === "all"
                ? "All Producers/Agents"
                : "Only selected Producers/Agents"}
            </InfoRow>
          ) : null}
        </InfoCard>
      </div>
    </div>
  );
}

/** In place of a dashboard page whose data cannot be read (database down). */
export function DashboardUnavailable() {
  return (
    <>
      <p className="max-w-[65ch] rounded-lg border border-border bg-surface p-5">
        Your dashboard is not available right now. Please try again in a few minutes.
      </p>
      <div className="mt-8">
        <LogoutButton />
      </div>
    </>
  );
}

export function DashboardSkeleton() {
  return (
    <div className="grid gap-6" aria-hidden>
      <div className="h-6 w-40 rounded bg-border/60" />
      <div className="h-44 rounded-lg bg-border/40" />
      <div className="h-6 w-40 rounded bg-border/60" />
      <div className="h-64 rounded-lg bg-border/40" />
    </div>
  );
}
