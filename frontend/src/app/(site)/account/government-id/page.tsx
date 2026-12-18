import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import type { GovernmentIdView } from "@/lib/account-types";
import { backendGet } from "@/lib/server-api";
import { getCurrentUser } from "@/lib/session";
import { AccountStep, StepSkeleton, StepUnavailable } from "../account-step";
import { GovernmentIdForm } from "./government-id-form";

const title = "Government ID";

export const metadata: Metadata = { title, robots: { index: false } };

// Classic govidpicture.asp and govidconfirm.asp. The dashboard stays open
// without a valid ID; only ordering a test waits for it.
async function GovernmentId() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/account/government-id");
  if (user.kind !== "talent") {
    return <StepUnavailable>A government ID is not used for this type of account.</StepUnavailable>;
  }
  const view = await backendGet<GovernmentIdView>("/identity/government-id").catch(() => null);
  if (!view) {
    return (
      <StepUnavailable>
        This page is not available right now. Please try again in a few minutes.
      </StepUnavailable>
    );
  }
  return <GovernmentIdForm view={view} />;
}

export default function GovernmentIdPage() {
  return (
    <AccountStep title={title}>
      <Suspense fallback={<StepSkeleton />}>
        <GovernmentId />
      </Suspense>
    </AccountStep>
  );
}
