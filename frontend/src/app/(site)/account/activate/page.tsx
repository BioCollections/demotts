import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import type { ActivationView } from "@/lib/account-types";
import type { DashboardView } from "@/lib/dashboard-types";
import { backendGet } from "@/lib/server-api";
import { getCurrentUser } from "@/lib/session";
import { completionSteps } from "../(dashboard)/completion-banner";
import { AccountStep, StepSkeleton, StepUnavailable } from "../account-step";
import { ActivationForm } from "./activation-form";

const title = "Activate Your Account";

export const metadata: Metadata = { title, robots: { index: false } };

// Classic accact.asp, which classic shows at every sign-in until the account
// is activated. Here the dashboard stays open; only ordering a test waits.
// The code can be emailed (the sign-up code, as classic) or texted.
async function Activate() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/account/activate");
  if (user.kind !== "talent") {
    return <StepUnavailable>This type of account is activated by our staff.</StepUnavailable>;
  }
  const [view, dashboard] = await Promise.all([
    backendGet<ActivationView>("/account/activation").catch(() => null),
    backendGet<DashboardView>("/dashboard").catch(() => null),
  ]);
  if (!view) {
    return (
      <StepUnavailable>
        Account activation is not available right now. Please try again in a few minutes.
      </StepUnavailable>
    );
  }
  // What to do after activating: the next step the account is missing.
  const next =
    completionSteps(dashboard?.needs ?? []).find(
      (step) => !step.done && step.href !== "/account/activate",
    ) ?? null;
  return <ActivationForm view={view} next={next && { label: next.label, href: next.href }} />;
}

export default function ActivatePage() {
  return (
    <AccountStep title={title}>
      <Suspense fallback={<StepSkeleton />}>
        <Activate />
      </Suspense>
    </AccountStep>
  );
}
