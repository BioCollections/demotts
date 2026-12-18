import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { brand } from "@/brand";
import { FormSkeleton } from "@/components/form";
import { getCurrentUser } from "@/lib/session";
import { destinationFor } from "@/lib/destination";
import { RegistrationForm } from "./signup-form";

export const metadata = { title: "Talent sign up" };

async function Registration() {
  const user = await getCurrentUser();
  if (user) redirect(destinationFor(user.kind, "/account"));
  return <RegistrationForm />;
}

export default function SignupPage() {
  if (brand.id !== "tts") notFound();
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10 sm:py-14">
      <h1 className="mb-6 text-3xl font-semibold tracking-tight">Create a Talent account</h1>
      <Suspense fallback={<FormSkeleton rows={8} />}>
        <Registration />
      </Suspense>
    </div>
  );
}
