import type { Metadata } from "next";
import { Suspense } from "react";
import { brand } from "@/brand";
import { ButtonLink } from "@/components/button-link";
import type { CreditOptionsView } from "@/lib/producer-types";
import { backendGet } from "@/lib/server-api";
import { ProducerPage, PRODUCER_HOME, requireProducer } from "../../frame";
import { BuyCreditsForm } from "./buy-form";

export const metadata: Metadata = { title: "Buy Testing Credits", robots: { index: false } };

// Classic testingcreditsbuy.asp. Prices and the ways to pay come from the
// server; the form only chooses how many.
async function Buy() {
  await requireProducer(`${PRODUCER_HOME}/credits/buy`);
  const options = await backendGet<CreditOptionsView>("/producer/credits/options").catch(
    () => null,
  );
  if (!options || options.products.length === 0) {
    return (
      <div className="max-w-[65ch]">
        <p className="rounded-lg border border-border bg-surface p-5">
          Testing credits cannot be bought online right now. Please try again in a few minutes, or
          contact {brand.shortName}.
        </p>
        <div className="mt-6">
          <ButtonLink href={`${PRODUCER_HOME}/credits`} variant="secondary">
            Back to Testing Credits
          </ButtonLink>
        </div>
      </div>
    );
  }
  return <BuyCreditsForm options={options} />;
}

function BuySkeleton() {
  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_22rem]" aria-hidden>
      <div className="space-y-4">
        <div className="h-6 w-48 rounded bg-border/60" />
        <div className="h-20 rounded-lg bg-border/40" />
        <div className="h-20 rounded-lg bg-border/40" />
        <div className="h-20 rounded-lg bg-border/40" />
      </div>
      <div className="h-56 rounded-lg bg-border/40" />
    </div>
  );
}

export default function BuyCreditsPage() {
  return (
    <ProducerPage title="Buy Testing Credits">
      <Suspense fallback={<BuySkeleton />}>
        <Buy />
      </Suspense>
    </ProducerPage>
  );
}
