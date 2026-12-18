import type { Metadata } from "next";
import { AuthCard } from "@/components/form";
import { ResetPasswordForm } from "./reset-password-form";

export const metadata: Metadata = {
  title: "Choose a New Password",
  // The link is personal; keep the page out of search results and referrers.
  robots: { index: false },
  referrer: "no-referrer",
};

export default function ResetPasswordPage() {
  return (
    <AuthCard title="Choose a New Password">
      <ResetPasswordForm />
    </AuthCard>
  );
}
