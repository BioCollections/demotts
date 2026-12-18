import type { Metadata } from "next";
import { Suspense } from "react";
import { DashboardSkeleton, DashboardUnavailable, PersonalInformation } from "../../dashboard";
import { requireTalent } from "../data";

export const metadata: Metadata = { title: "Personal Information", robots: { index: false } };

async function Information() {
  const view = await requireTalent("/account/personal-information");
  return view ? <PersonalInformation view={view} /> : <DashboardUnavailable />;
}

export default function PersonalInformationPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <Information />
    </Suspense>
  );
}
