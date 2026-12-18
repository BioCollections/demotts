import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ButtonLink } from "@/components/button-link";
import { labTime } from "@/lib/dashboard-types";
import { creditCode, type Credit, type CreditsView } from "@/lib/producer-types";
import { backendGet } from "@/lib/server-api";
import {
  cell,
  DataTable,
  Empty,
  PageSkeleton,
  ProducerPage,
  PRODUCER_HOME,
  requireProducer,
  textLink,
  Unavailable,
} from "../frame";

export const metadata: Metadata = { title: "Testing Credits", robots: { index: false } };

const STATE_TEXT: Record<Credit["state"], string> = {
  available: "Available",
  expired: "Expired",
  "used-awaiting-samples": "Used, samples not received yet",
  used: "Used",
  unavailable: "Not available",
};

function State({ credit }: { credit: Credit }) {
  const { usedBy } = credit;
  return (
    <>
      <span className={credit.state === "available" ? "font-semibold text-emerald-700" : ""}>
        {STATE_TEXT[credit.state]}
      </span>
      {credit.free ? <span className="block text-muted">Complimentary</span> : null}
      {usedBy ? (
        <span className="block text-muted">
          by{" "}
          <Link href={`${PRODUCER_HOME}/talents/${usedBy.talentId}`} className={textLink}>
            {usedBy.firstName} {usedBy.lastName}
          </Link>
          {usedBy.at ? ` on ${labTime(usedBy.at)} EST` : null}
        </span>
      ) : null}
    </>
  );
}

// Classic testingcredits.asp: the codes the company bought, and what became
// of each. A talent types a code on the order page to pay for their test.
async function Credits() {
  await requireProducer(`${PRODUCER_HOME}/credits`);
  const view = await backendGet<CreditsView>("/producer/credits").catch(() => null);
  if (!view) {
    return (
      <Unavailable>
        Your testing credits are not available right now. Please try again in a few minutes.
      </Unavailable>
    );
  }
  const owned = view.totals.filter((total) => total.available > 0 || total.used > 0);
  return (
    <div className="grid gap-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <p className="max-w-[65ch] text-sm text-muted">
          Give a code to a talent. They enter it as a producer credit code when they order, and it
          pays for the panel and the shipping of their samples.
        </p>
        {view.canBuy ? (
          <ButtonLink href={`${PRODUCER_HOME}/credits/buy`}>Buy Testing Credits</ButtonLink>
        ) : null}
      </div>

      {owned.length ? (
        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {owned.map((total) => (
            <div key={total.panel} className="rounded-lg border border-border bg-surface p-5">
              <dt className="text-sm text-muted">{total.name}</dt>
              <dd className="mt-2 text-2xl font-semibold tabular-nums tracking-tight">
                {total.available}
                <span className="ml-1.5 text-sm font-normal text-muted">available</span>
              </dd>
              <dd className="mt-1 text-sm text-muted tabular-nums">{total.used} used</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {view.credits.length === 0 ? (
        <Empty>You have no testing credits yet.</Empty>
      ) : (
        <DataTable
          caption="Your testing credits"
          head={["Code", "Panel", "Purchased", "Status"]}
        >
          {view.credits.map((credit) => (
            <tr key={credit.id}>
              <td className={`${cell} whitespace-nowrap font-mono text-[0.9375rem]`}>
                {creditCode(credit.code)}
              </td>
              <td className={cell}>
                {view.totals.find((total) => total.panel === credit.panel)?.name ?? "Testing credit"}
              </td>
              <td className={cell}>
                {credit.purchasedAt ? `${labTime(credit.purchasedAt)} EST` : ""}
                <span className="block text-muted">
                  {[credit.purchasedBy, credit.transactionId ? `Transaction ${credit.transactionId}` : ""]
                    .filter(Boolean)
                    .join(", ")}
                </span>
              </td>
              <td className={cell}>
                <State credit={credit} />
              </td>
            </tr>
          ))}
        </DataTable>
      )}
    </div>
  );
}

export default function CreditsPage() {
  return (
    <ProducerPage title="Testing Credits">
      <Suspense fallback={<PageSkeleton />}>
        <Credits />
      </Suspense>
    </ProducerPage>
  );
}
