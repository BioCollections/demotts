import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import type { PictureView } from "@/lib/account-types";
import { backendGet } from "@/lib/server-api";
import { getCurrentUser } from "@/lib/session";
import { AccountStep, StepSkeleton, StepUnavailable } from "../account-step";
import { PictureForm } from "./picture-form";

const title = "Profile Picture";

export const metadata: Metadata = { title, robots: { index: false } };

// Classic picture.asp: the picture on the profile, which the Clear ID uses.
async function Picture() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/account/picture");
  if (user.kind !== "talent") {
    return (
      <StepUnavailable>A profile picture cannot be changed here for this type of account.</StepUnavailable>
    );
  }
  const view = await backendGet<PictureView>("/identity/picture").catch(() => null);
  if (!view) {
    return (
      <StepUnavailable>
        This page is not available right now. Please try again in a few minutes.
      </StepUnavailable>
    );
  }
  return <PictureForm view={view} />;
}

export default function PicturePage() {
  return (
    <AccountStep title={title}>
      <Suspense fallback={<StepSkeleton />}>
        <Picture />
      </Suspense>
    </AccountStep>
  );
}
