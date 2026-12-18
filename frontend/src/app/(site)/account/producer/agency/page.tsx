import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ButtonLink } from "@/components/button-link";
import { shortDate } from "@/lib/dashboard-types";
import type { AgencyView } from "@/lib/producer-types";
import { backendGet } from "@/lib/server-api";
import { Definitions } from "../../definitions";
import { ReportButton } from "../../report-button";
import {
  cell,
  DataTable,
  Empty,
  NotAnAgency,
  PageSkeleton,
  ProducerPage,
  PRODUCER_HOME,
  requireProducer,
  textLink,
  Unavailable,
} from "../frame";
import { ClearedMark } from "../status";
import { RemoveTalentButton } from "./remove-button";

export const metadata: Metadata = { title: "Agency Talents", robots: { index: false } };

// Classic agentlist.asp: the talents who named this agency as their agent and
// ordered in the last six months, with their status.
async function Agency() {
  await requireProducer(`${PRODUCER_HOME}/agency`);
  const view = await backendGet<AgencyView>("/producer/agency").catch(() => "failed" as const);
  if (view === "failed") {
    return (
      <Unavailable>
        Your talents are not available right now. Please try again in a few minutes.
      </Unavailable>
    );
  }
  if (!view) return <NotAnAgency />;
  const window = (windows: AgencyView["talents"][number]["windows"], days: number) =>
    windows.find((each) => each.days === days);
  return (
    <div className="grid gap-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-[65ch] text-sm text-muted">
          Talents who chose you as their agent and ordered a test in the last six months.
        </p>
        <div className="flex flex-wrap gap-3">
          <ButtonLink href={`${PRODUCER_HOME}/agency/queue`} variant="secondary">
            Results in Queue
          </ButtonLink>
          <ButtonLink href={`${PRODUCER_HOME}/report-schedule`} variant="secondary">
            Report Schedule
          </ButtonLink>
        </div>
      </div>
      {view.talents.length === 0 ? (
        <Empty>No talent who chose you as their agent has ordered in the last six months.</Empty>
      ) : (
        <DataTable
          caption="Your agency's talents and their status"
          head={["Talent", "7 days", "14 days", "30 days", "Latest results", ""]}
        >
          {view.talents.map((talent) => {
            const name = `${talent.firstName} ${talent.lastName}`;
            return (
              <tr key={talent.id}>
                <td className={cell}>
                  <Link href={`${PRODUCER_HOME}/talents/${talent.id}`} className={textLink}>
                    {name}
                  </Link>
                  {talent.stageNames.length ? (
                    <span className="block text-muted">{talent.stageNames.join(", ")}</span>
                  ) : null}
                </td>
                {[7, 14, 30].map((days) => {
                  const each = window(talent.windows, days);
                  return (
                    <td key={days} className={cell}>
                      <ClearedMark window={each} compact />
                      {each?.cleared && each.expiresOn ? (
                        <span className="block whitespace-nowrap text-muted">
                          until {shortDate(each.expiresOn)}
                        </span>
                      ) : null}
                    </td>
                  );
                })}
                <td className={cell}>
                  {talent.latest ? (
                    <span className="inline-flex flex-col items-start gap-1.5">
                      {talent.latest.drawDate ? (
                        <span className="whitespace-nowrap">
                          Drawn {shortDate(talent.latest.drawDate)}
                        </span>
                      ) : null}
                      {view.reports ? (
                        <ReportButton
                          path={`/producer/talents/${talent.id}/results/${talent.latest.orderId}/report`}
                          label="View Results"
                          fileName={`Results CT-${talent.latest.orderId}.pdf`}
                        />
                      ) : null}
                    </span>
                  ) : (
                    <span className="text-muted">None to show</span>
                  )}
                </td>
                <td className={`${cell} text-right`}>
                  {view.canRemove ? <RemoveTalentButton talentId={talent.id} name={name} /> : null}
                </td>
              </tr>
            );
          })}
        </DataTable>
      )}
      <Definitions />
    </div>
  );
}

export default function AgencyPage() {
  return (
    <ProducerPage title="Agency Talents">
      <Suspense fallback={<PageSkeleton />}>
        <Agency />
      </Suspense>
    </ProducerPage>
  );
}
