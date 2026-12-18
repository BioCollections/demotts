import type { Metadata } from "next";
import { Suspense } from "react";
import { brand } from "@/brand";
import { AuthCard, FormSkeleton } from "@/components/form";
import { ForgotPasswordForm } from "./forgot-password-form";

export const metadata: Metadata = { title: "Forgot Password" };

type Search = Promise<{ as?: string | string[] }>;

async function Form({ searchParams }: { searchParams: Search }) {
  const { as } = await searchParams;
  const initialKind = brand.loginKinds.find(({ kind }) => kind === as)?.kind;
  return <ForgotPasswordForm initialKind={initialKind ?? brand.loginKinds[0].kind} />;
}

export default function ForgotPasswordPage({ searchParams }: { searchParams: Search }) {
  return (
    <AuthCard title="Forgot Password">
      <Suspense fallback={<FormSkeleton rows={1} />}>
        <Form searchParams={searchParams} />
      </Suspense>
    </AuthCard>
  );
}
