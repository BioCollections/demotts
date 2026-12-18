import type { ReactNode } from "react";
import { brand } from "@/brand";
import { ButtonLink } from "@/components/button-link";
import { PageTitle } from "@/components/content-page";
import type { ClearIdView } from "@/lib/account-types";
import type { DashboardView } from "@/lib/dashboard-types";
import { backendGet } from "@/lib/server-api";
import { ClearId } from "../clear-id";
import { LogoutButton } from "../logout-button";
import { ProfilePicture } from "../profile-picture";
import { AccountTabs } from "./account-tabs";
import { loadAccount } from "./data";

const isTts = brand.id === "tts";

function Fact({
  label,
  className = "",
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={className}>
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="mt-0.5 break-words font-medium">{children}</dd>
    </div>
  );
}

/** Who the dashboard belongs to: picture, name and the things asked for at a visit. */
function ProfileHeader({ view, clearId }: { view: DashboardView; clearId: ClearIdView | null }) {
  const { person } = view;
  const name = [person.title, person.firstName, person.lastName].filter(Boolean).join(" ");
  const agent =
    person.agent.state === "named"
      ? (person.agent.name ?? "")
      : person.agent.state === "none"
        ? "None"
        : "Not Specified";
  return (
    <div className="border-b border-border bg-surface">
      <div className="mx-auto max-w-6xl px-4 pt-8 sm:px-6 md:pt-10">
        {/* Phone: picture and name, then the facts, then the buttons.
            Desktop: the picture beside all of it, the buttons at the right of the name. */}
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-5 gap-y-5 sm:gap-x-6 lg:grid-cols-[auto_minmax(0,1fr)_auto]">
          <div className="lg:row-span-2 lg:self-start">
            <ProfilePicture size={96} expected={person.picture !== "none"} />
          </div>
          <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">{name}</h1>
          <dl className="col-span-2 grid grid-cols-2 gap-x-8 gap-y-4 sm:flex sm:flex-wrap sm:gap-x-12 lg:col-start-2 lg:row-start-2">
            {person.stageNames.length ? (
              <Fact label={person.stageNames.length > 1 ? "Stage names" : "Stage name"}>
                {person.stageNames.join(", ")}
              </Fact>
            ) : null}
            {isTts ? <Fact label="Agent">{agent}</Fact> : null}
            {person.referralCode ? (
              <Fact label="Referral code">
                <span className="font-mono">{person.referralCode}</span>
              </Fact>
            ) : null}
            <Fact label={`${brand.shortName} Clear ID`} className="col-span-2">
              <ClearId view={clearId} fallback={person.clearId} />
            </Fact>
          </dl>
          <div className="col-span-2 flex flex-wrap gap-3 lg:col-span-1 lg:col-start-3 lg:row-start-1">
            <ButtonLink href="/account/order">Order a Test</ButtonLink>
            <LogoutButton />
          </div>
        </div>
        <AccountTabs
          billing={view.membership.state !== "not-offered"}
          incomplete={view.needs.length > 0}
        />
      </div>
    </div>
  );
}

/**
 * The band on top of /account and the pages beside it. A talent (IKMS: a
 * customer) gets their profile and the submenu; anyone else, and a talent
 * whose dashboard cannot be read, gets the plain title.
 */
export async function AccountHeader() {
  const { user, view } = await loadAccount();
  // Nobody signed in: the page under this is about to redirect to the login.
  if (!user) return null;
  if (!view) return <PageTitle title="My Account" />;
  // Null when it could not be read: the header falls back to the status alone.
  const clearId = await backendGet<ClearIdView>("/identity/clear-id").catch(() => null);
  return <ProfileHeader view={view} clearId={clearId} />;
}

export function AccountHeaderSkeleton() {
  return (
    <div className="border-b border-border bg-surface" aria-hidden>
      <div className="mx-auto max-w-6xl px-4 pt-8 sm:px-6 md:pt-10">
        <div className="flex items-center gap-5 sm:gap-6">
          <div className="size-24 shrink-0 rounded-lg bg-border/40" />
          <div className="grid flex-1 gap-4">
            <div className="h-9 w-64 max-w-full rounded bg-border/60" />
            <div className="h-10 w-96 max-w-full rounded bg-border/40" />
          </div>
        </div>
        <div className="mt-8 h-9 w-80 max-w-full rounded-t bg-border/40" />
      </div>
    </div>
  );
}
