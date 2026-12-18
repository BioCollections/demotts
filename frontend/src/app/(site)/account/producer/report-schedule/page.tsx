import type { Metadata } from "next";
import { Suspense } from "react";
import type { ReportScheduleView } from "@/lib/producer-types";
import { backendGet } from "@/lib/server-api";
import {
  NotAnAgency,
  PageSkeleton,
  ProducerPage,
  PRODUCER_HOME,
  requireProducer,
  Unavailable,
} from "../frame";
import { ScheduleForm } from "./schedule-form";

export const metadata: Metadata = { title: "Report Schedule", robots: { index: false } };

// Classic pdays.asp: the weekdays the agency's status report is emailed.
async function Schedule() {
  await requireProducer(`${PRODUCER_HOME}/report-schedule`);
  const view = await backendGet<ReportScheduleView>("/producer/report-schedule").catch(
    () => "failed" as const,
  );
  if (view === "failed") {
    return (
      <Unavailable>
        The report schedule is not available right now. Please try again in a few minutes.
      </Unavailable>
    );
  }
  if (!view) return <NotAnAgency />;
  return <ScheduleForm view={view} />;
}

export default function ReportSchedulePage() {
  return (
    <ProducerPage title="Report Schedule">
      <Suspense fallback={<PageSkeleton />}>
        <Schedule />
      </Suspense>
    </ProducerPage>
  );
}
