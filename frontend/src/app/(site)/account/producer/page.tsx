import { CaretRightIcon } from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { labTime } from "@/lib/dashboard-types";
import { fullName, type ProducerDashboardView } from "@/lib/producer-types";
import { backendGet } from "@/lib/server-api";
import { LogoutButton } from "../logout-button";
import { PageSkeleton, ProducerPage, PRODUCER_HOME, requireProducer, Unavailable } from "./frame";
import { TalentSearch } from "./search";

export const metadata: Metadata = {
  title: "Producer/Agent Dashboard",
  robots: { index: false },
};

function Counter({
  href,
  label,
  count,
  hint,
}: {
  href: string;
  label: string;
  count: number;
  hint: string;
}) {
  return (
    <Link
      href={href}
      className="group flex items-center justify-between gap-4 rounded-lg border border-border bg-surface p-5 transition-colors hover:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
    >
      <span>
        <span className="block text-sm text-muted">{label}</span>
        <span className="mt-1 block text-2xl font-semibold tabular-nums tracking-tight">
          {count}
        </span>
        <span className="mt-1 block text-sm text-muted">{hint}</span>
      </span>
      <CaretRightIcon
        size={20}
        aria-hidden
        className="shrink-0 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-brand"
      />
    </Link>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="mt-0.5 break-words">{children}</dd>
    </div>
  );
}

// Classic pdash.asp: look a talent up, and the doors to the producer's other
// pages with the number waiting behind each.
async function Dashboard() {
  await requireProducer(PRODUCER_HOME);
  const view = await backendGet<ProducerDashboardView>("/producer/dashboard").catch(() => null);
  if (!view) {
    return (
      <>
        <Unavailable>
          Your dashboard is not available right now. Please try again in a few minutes.
        </Unavailable>
        <div className="mt-4">
          <LogoutButton />
        </div>
      </>
    );
  }
  const { profile, counts, previousSignIn } = view;
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
      <div className="grid gap-10">
        <section aria-labelledby="search-title">
          <h2 id="search-title" className="text-lg font-semibold tracking-tight">
            Find a Talent
          </h2>
          <div className="mt-4">
            <TalentSearch minLength={view.searchMinLength} recent={view.recent} />
          </div>
        </section>

        <section aria-labelledby="pages-title">
          <h2 id="pages-title" className="sr-only">
            Your pages
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Counter
              href={`${PRODUCER_HOME}/credits`}
              label="Testing Credits"
              count={counts.creditsAvailable}
              hint="Available to hand to talents"
            />
            <Counter
              href={`${PRODUCER_HOME}/tests-ordered`}
              label="Tests Ordered"
              count={counts.testsOrdered}
              hint="Orders you placed for talents"
            />
            {view.agency ? (
              <>
                <Counter
                  href={`${PRODUCER_HOME}/agency`}
                  label="Agency Talents"
                  count={counts.agencyTalents}
                  hint="Tested in the last six months"
                />
                <Counter
                  href={`${PRODUCER_HOME}/agency/queue`}
                  label="Results in Queue"
                  count={counts.agencyQueued}
                  hint="Orders still on their way"
                />
              </>
            ) : null}
          </div>
          {view.agency ? (
            <p className="mt-4 text-sm">
              <Link
                href={`${PRODUCER_HOME}/report-schedule`}
                className="font-medium underline hover:text-brand"
              >
                Choose the days your agency report is emailed
              </Link>
            </p>
          ) : null}
        </section>
      </div>

      <aside className="rounded-lg border border-border bg-surface p-5 sm:p-6">
        <h2 className="text-lg font-semibold tracking-tight">{fullName(profile)}</h2>
        {profile.company ? <p className="mt-1 text-sm text-muted">{profile.company}</p> : null}
        <dl className="mt-5 grid gap-4">
          {profile.addressLines.length ? (
            <Fact label="Address">
              {profile.addressLines.map((line) => (
                <span key={line} className="block">
                  {line}
                </span>
              ))}
            </Fact>
          ) : null}
          {profile.phone ? <Fact label="Phone">{profile.phone}</Fact> : null}
          {profile.fax ? <Fact label="Fax">{profile.fax}</Fact> : null}
          <Fact label="Email address">{profile.email}</Fact>
          {previousSignIn ? (
            <Fact label="Last login">
              {labTime(previousSignIn.at)} EST
              {previousSignIn.ip ? (
                <span className="block text-sm text-muted">from {previousSignIn.ip}</span>
              ) : null}
            </Fact>
          ) : null}
        </dl>
        <div className="mt-6">
          <LogoutButton />
        </div>
      </aside>
    </div>
  );
}

export default function ProducerDashboardPage() {
  return (
    <ProducerPage title="Producer/Agent Dashboard" back={false}>
      <Suspense fallback={<PageSkeleton />}>
        <Dashboard />
      </Suspense>
    </ProducerPage>
  );
}
