import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { brand } from "@/brand";
import { AuthCard, FormSkeleton } from "@/components/form";
import { destinationFor } from "@/lib/destination";
import { getCurrentUser, safeNext } from "@/lib/session";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Login" };

type Search = Promise<{ as?: string | string[]; next?: string | string[] }>;

// The card is static; only this part waits for the request (query string and
// session cookie). Someone already signed in goes straight on.
async function Gate({ searchParams }: { searchParams: Search }) {
  const { as, next } = await searchParams;
  const destination = safeNext(next);
  const user = await getCurrentUser();
  if (user) redirect(destinationFor(user.kind, destination));
  const initialKind = brand.loginKinds.find(({ kind }) => kind === as)?.kind;
  return <LoginForm initialKind={initialKind ?? brand.loginKinds[0].kind} next={destination} />;
}

export default function LoginPage({ searchParams }: { searchParams: Search }) {
  return (
    <AuthCard title={brand.loginKinds.length > 1 ? "Login" : `${brand.loginKinds[0].label} Login`}>
      <Suspense fallback={<FormSkeleton />}>
        <Gate searchParams={searchParams} />
      </Suspense>
    </AuthCard>
  );
}
