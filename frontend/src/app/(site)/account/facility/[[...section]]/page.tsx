import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  BuildingsIcon,
  HouseIcon,
  LockKeyIcon,
  PackageIcon,
  PlayCircleIcon,
  TruckIcon,
  XLogoIcon,
} from "@phosphor-icons/react/ssr";
import { brand } from "@/brand";
import { getCurrentUser } from "@/lib/session";
import { backendGet } from "@/lib/server-api";
import { LogoutButton } from "../../logout-button";
import { PasswordForm, Shipping, SocialForm, Training } from "../account";
import { Inventory } from "../kits";
import { Overview } from "../overview";
import { ProfileForm } from "../profile-form";
import { root, sections, type Kits, type Section, type View } from "../types";

export const metadata = { title: "Associated Draw Facility Dashboard", robots: { index: false } };

const icons: Record<Section, typeof HouseIcon> = {
  home: HouseIcon,
  kits: PackageIcon,
  shipment: TruckIcon,
  profile: BuildingsIcon,
  password: LockKeyIcon,
  social: XLogoIcon,
  training: PlayCircleIcon,
};

type Props = { params: Promise<{ section?: string[] }>; searchParams: Promise<{ page?: string }> };

function Nav({ current, shipping }: { current: Section; shipping: boolean }) {
  const items = (Object.keys(sections) as Section[]).filter((s) => s !== "shipment" || shipping);
  return (
    <nav aria-label="Facility dashboard">
      <ul className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
        {items.map((s) => {
          const Icon = icons[s];
          const active = s === current;
          return (
            <li key={s} className="shrink-0">
              <Link
                href={s === "home" ? root : `${root}/${s}`}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
                  active ? "bg-brand text-white" : "text-foreground/80 hover:bg-surface hover:text-brand"
                }`}
              >
                <Icon size={18} weight={active ? "fill" : "regular"} aria-hidden />
                {sections[s]}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

async function Content({ params, searchParams }: Props) {
  const user = await getCurrentUser();
  if (!user) redirect("/login?as=facility&next=/account/facility");
  if (user.kind !== "facility" || brand.id !== "tts") redirect("/account");
  const parts = (await params).section ?? [];
  const section = (parts[0] ?? "home") as Section;
  if (parts.length > 1 || !Object.hasOwn(sections, section)) notFound();
  const raw = (await searchParams).page ?? "0";
  if (typeof raw !== "string" || !/^\d{1,4}$/.test(raw)) notFound();
  const page = Number(raw);
  // null: the backend refused (403/404); undefined: it could not be reached.
  const view = await backendGet<View>(`/facility?section=${section}&page=${page}`).catch(
    () => undefined,
  );
  // Shipping is facility 468's alone (fdash.asp); others get "not found".
  if (section === "shipment" && (view === null || (view && !view.first && !view.shipping)))
    notFound();
  // facility.asp sends a first-time user to the password page first.
  if (view?.first && section !== "password") redirect(`${root}/password`);
  const kits =
    view && !view.first && section === "kits"
      ? await backendGet<Kits>(`/facility/kits?page=${page}`).catch(() => null)
      : null;
  const previous = view?.summary?.previous;

  let body: ReactNode = null;
  if (view && !(section === "kits" && !kits)) {
    if (section === "home") body = <Overview view={view} page={page} />;
    else if (section === "kits") body = <Inventory kits={kits!} page={page} />;
    else if (section === "profile") body = <ProfileForm profile={view.profile} hours={view.hours ?? []} />;
    else if (section === "password") body = <PasswordForm view={view} />;
    else if (section === "social") body = <SocialForm handle={view.profile?.handle ?? ""} />;
    else if (section === "shipment") body = <Shipping view={view} />;
    else body = <Training />;
  }

  return (
    <>
      <div className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-7xl flex-wrap items-end justify-between gap-4 px-4 py-7 sm:px-6">
          <div>
            <p className="text-sm font-medium text-brand">Associated Draw Facility Dashboard</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight md:text-3xl">
              {section === "home" ? `Welcome ${user.firstName || user.company || ""}!` : sections[section]}
            </h1>
            <p className="mt-1 text-sm text-muted">
              {user.company}
              {previous?.at && (
                <>
                  {" · "}Last login{" "}
                  {new Date(previous.at).toLocaleString("en-US", {
                    timeZone: "America/New_York",
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}{" "}
                  (EST) from {previous.ip}
                </>
              )}
            </p>
          </div>
          <LogoutButton />
        </div>
      </div>
      <div className="mx-auto grid w-full max-w-7xl gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-8 lg:py-10">
        {!view?.first && (
          <aside className="lg:sticky lg:top-6 lg:self-start">
            <Nav current={section} shipping={!!view?.shipping} />
          </aside>
        )}
        <main className={view?.first ? "lg:col-span-2" : "min-w-0"}>
          {view?.sample && (
            <p className="mb-5 rounded-lg border border-dashed border-border px-3 py-2 text-sm text-muted">
              Sample facility · No live emails, labels or text messages are sent.
            </p>
          )}
          {body ?? (
            <p role="alert" className="rounded-xl border border-border bg-surface p-6">
              We couldn’t load your facility information. Please try again in a few minutes.
            </p>
          )}
        </main>
      </div>
    </>
  );
}

export default function FacilityPage(props: Props) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto grid max-w-7xl gap-4 p-6" role="status" aria-label="Loading facility dashboard">
          <div className="h-8 w-72 animate-pulse rounded bg-border/60" />
          <div className="grid gap-4 sm:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-32 animate-pulse rounded-xl bg-border/40" />
            ))}
          </div>
          <div className="h-64 animate-pulse rounded-xl bg-border/40" />
        </div>
      }
    >
      <Content {...props} />
    </Suspense>
  );
}
