import type { Metadata } from "next";
import { Suspense } from "react";
import type { BillingView } from "@/lib/billing-types";
import { backendGet } from "@/lib/server-api";
import { Billing, BillingUnavailable } from "../../billing";
import { DashboardSkeleton, DashboardUnavailable } from "../../dashboard";
import { requireTalent } from "../data";

export const metadata: Metadata = { title: "Billing", robots: { index: false } };

async function BillingContent() {
  const view = await requireTalent("/account/billing");
  if (!view) return <DashboardUnavailable />;
  const billing = await backendGet<BillingView>("/billing").catch(() => null);
  return billing ? <Billing view={billing} /> : <BillingUnavailable />;
}

export default function BillingPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <BillingContent />
    </Suspense>
  );
}
