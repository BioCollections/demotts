import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { brand } from "@/brand";
import { displayName } from "@/lib/session";
import { DashboardSkeleton, DashboardUnavailable, Overview } from "../dashboard";
import { LogoutButton } from "../logout-button";
import { loadAccount } from "./data";

export const metadata: Metadata = { title: "My Account", robots: { index: false } };

// The proxy turns away requests with no cookie; this asks the backend who the
// cookie belongs to before selecting the dashboard. Talents (IKMS: customers)
// get the dashboard, classic tdash.asp: this is its first page, under the
// profile band of the layout. Producers and TTS facilities are sent to their
// own dashboards; crew (cdash.asp) is not rebuilt yet, so they see who they
// are signed in as.
async function Account() {
  const { user, view } = await loadAccount();
  if (!user) redirect("/login?next=/account");

  if (user.kind === "talent") {
    return view ? <Overview view={view} /> : <DashboardUnavailable />;
  }

  // Producers and agents have their own dashboard (classic pdash.asp).
  if (user.kind === "producer") redirect("/account/producer");
  if (user.kind === "facility" && brand.id === "tts") redirect("/account/facility");

  const type = brand.loginKinds.find(({ kind }) => kind === user.kind)?.label ?? user.kind;
  return (
    <>
      <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-[auto_1fr]">
        <dt className="text-sm text-muted">Signed in as</dt>
        <dd className="font-medium">{displayName(user)}</dd>
        <dt className="text-sm text-muted">Email address</dt>
        <dd>{user.email}</dd>
        <dt className="text-sm text-muted">Account type</dt>
        <dd>{type}</dd>
      </dl>
      <p className="mt-8 max-w-[65ch] text-muted">
        The dashboard for this type of account is not available here yet.
      </p>
      <div className="mt-8">
        <LogoutButton />
      </div>
    </>
  );
}

export default function AccountPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <Account />
    </Suspense>
  );
}
