import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { HipaaStatement } from "@/components/hipaa-statement";
import type { QuestionnaireView } from "@/lib/account-types";
import { backendGet } from "@/lib/server-api";
import { getCurrentUser } from "@/lib/session";
import { AccountStep, StepSkeleton, StepUnavailable } from "../account-step";
import { QuestionnaireForm } from "./questionnaire-form";

const title = "Medical History Questionnaire";

export const metadata: Metadata = { title, robots: { index: false } };

// Classic mhq.asp (and mhq_eu.asp). The dashboard stays open without a
// questionnaire; only ordering a test waits for it.
async function Questionnaire() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/account/questionnaire");
  if (user.kind !== "talent") {
    return (
      <StepUnavailable>The questionnaire is not used for this type of account.</StepUnavailable>
    );
  }
  const view = await backendGet<QuestionnaireView>("/questionnaire").catch(() => null);
  if (!view || view.questions.length === 0) {
    return (
      <StepUnavailable>
        The questionnaire is not available right now. Please try again in a few minutes.
      </StepUnavailable>
    );
  }
  return (
    <QuestionnaireForm view={view} statement={<HipaaStatement language={view.language} />} />
  );
}

export default function QuestionnairePage() {
  return (
    <AccountStep title={title}>
      <Suspense fallback={<StepSkeleton />}>
        <Questionnaire />
      </Suspense>
    </AccountStep>
  );
}
