import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { ButtonLink } from "@/components/button-link";
import { labTime, shortDate, type ResultEntry } from "@/lib/dashboard-types";
import { fedexTracking, fullName, type TalentView } from "@/lib/producer-types";
import { backendGet } from "@/lib/server-api";
import { Definitions } from "../../../definitions";
import { ReportButton } from "../../../report-button";
import { Empty, PageSkeleton, ProducerPage, PRODUCER_HOME, requireProducer } from "../../frame";
import { StatusRows } from "../../status";

export const metadata: Metadata = { title: "Talent Status", robots: { index: false } };

// A producer is not shown refunds or unsuitable samples (the server leaves
// those orders out), so only these states reach this page.
const STATE_TEXT: Partial<Record<ResultEntry["state"], string>> = {
  "in-testing": "In Testing Run",
  collected: "Samples Collected",
  pending: "Pending",
};

function ResultRow({
  talentId,
  result,
  reports,
}: {
  talentId: number;
  result: ResultEntry;
  reports: boolean;
}) {
  let state: ReactNode;
  if (result.state === "ready") {
    state = reports ? (
      <ReportButton
        path={`/producer/talents/${talentId}/results/${result.orderId}/report`}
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
        href={fedexTracking(result.trackingNumber)}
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
    state = STATE_TEXT[result.state] ?? "Pending";
  }
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-4">
      <div>
        <p className="font-medium">
          {result.drawDate ? shortDate(result.drawDate) : "No draw date yet"}
        </p>
        <p className="text-sm text-muted">
          {result.panels.length ? result.panels.join(", ") : "Individual Testing"}
        </p>
      </div>
      <div className="text-sm">{state}</div>
    </li>
  );
}

// What classic pdash.asp shows once a talent is picked from the search: who
// they are, cleared or not for 7, 14 and 30 days, and their latest results.
async function Talent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireProducer(`${PRODUCER_HOME}/talents/${encodeURIComponent(id)}`);
  const view = /^\d{1,9}$/.test(id)
    ? await backendGet<TalentView>(`/producer/talents/${id}`).catch(() => null)
    : null;
  if (!view) {
    // The same words for someone who does not exist and someone who has not
    // picked this producer, as the server answers both alike.
    return (
      <div className="max-w-[65ch]">
        <p className="rounded-lg border border-border bg-surface p-5">
          This talent or crew member was not found, or has not selected you to view their status
          and results. Please contact them to enable access for you.
        </p>
        <div className="mt-6">
          <ButtonLink href={PRODUCER_HOME} variant="secondary">
            Search again
          </ButtonLink>
        </div>
      </div>
    );
  }
  const { talent, clearance } = view;
  const names = talent.crew ? (talent.nickname ? [talent.nickname] : []) : talent.stageNames;
  return (
    <div className="grid max-w-3xl gap-10">
      <section aria-labelledby="who-title">
        <h2 id="who-title" className="text-2xl font-semibold tracking-tight">
          {fullName(talent)}
        </h2>
        <dl className="mt-4 flex flex-wrap gap-x-10 gap-y-3 text-sm">
          <div>
            <dt className="text-muted">{talent.crew ? "Crew ID" : "TTS ID"}</dt>
            <dd className="mt-0.5 font-medium tabular-nums">{talent.id}</dd>
          </div>
          {talent.birthDate ? (
            <div>
              <dt className="text-muted">Date of birth</dt>
              <dd className="mt-0.5 font-medium">{shortDate(talent.birthDate)}</dd>
            </div>
          ) : null}
          {names.length ? (
            <div>
              <dt className="text-muted">
                {talent.crew ? "Nickname" : names.length > 1 ? "Stage names" : "Stage name"}
              </dt>
              <dd className="mt-0.5 font-medium">{names.join(", ")}</dd>
            </div>
          ) : null}
        </dl>
      </section>

      {talent.crew ? (
        <Empty>This person is registered as crew. Crew members have no testing status.</Empty>
      ) : (
        <>
          {clearance ? (
            <section aria-labelledby="status-title">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id="status-title" className="text-lg font-semibold tracking-tight">
                  Talent Status
                </h2>
                {view.reports ? (
                  <ReportButton
                    path={`/producer/talents/${talent.id}/status-report`}
                    label="Talent Status Report"
                    fileName={`Status Report ${talent.id}.pdf`}
                  />
                ) : null}
              </div>
              <div className="mt-4">
                <StatusRows windows={clearance.windows} />
              </div>
              {clearance.tags.length ? (
                <p className="mt-3 text-sm text-muted">
                  The 30 day status covers: {clearance.tags.join(", ")}.
                </p>
              ) : null}
            </section>
          ) : null}

          <section aria-labelledby="results-title">
            <h2 id="results-title" className="text-lg font-semibold tracking-tight">
              Latest Results
            </h2>
            <div className="mt-4">
              {view.results.length === 0 ? (
                <Empty>No results to show for this talent yet.</Empty>
              ) : (
                <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
                  {view.results.map((result) => (
                    <ResultRow
                      key={result.orderId}
                      talentId={talent.id}
                      result={result}
                      reports={view.reports}
                    />
                  ))}
                </ul>
              )}
            </div>
          </section>

          <Definitions />
        </>
      )}
    </div>
  );
}

export default function ProducerTalentPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <ProducerPage title="Talent Status">
      <Suspense fallback={<PageSkeleton />}>
        <Talent params={params} />
      </Suspense>
    </ProducerPage>
  );
}
