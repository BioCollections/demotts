import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { DashboardView } from "@/lib/dashboard-types";
import { backendGet } from "@/lib/server-api";
import { getCurrentUser, type SessionUser } from "@/lib/session";

/**
 * Who is signed in and, for a talent (IKMS: a customer), their dashboard.
 * The header in the layout and the page under it both need this; cache()
 * makes it one read per request. Reads cookies, so call it inside <Suspense>.
 *
 * A dashboard that cannot be read (database down) comes back as null: the
 * page says so, with a way out, instead of showing the site's error page.
 */
export const loadAccount = cache(
  async (): Promise<{ user: SessionUser | null; view: DashboardView | null }> => {
    const user = await getCurrentUser();
    if (user?.kind !== "talent") return { user, view: null };
    const view = await backendGet<DashboardView>("/dashboard").catch(() => null);
    return { user, view };
  },
);

/**
 * For the pages only a talent has. Anyone else is sent where they belong:
 * nobody to the login page, other account types to their own dashboard.
 */
export async function requireTalent(path: string): Promise<DashboardView | null> {
  const { user, view } = await loadAccount();
  if (!user) redirect(`/login?next=${encodeURIComponent(path)}`);
  if (user.kind !== "talent") redirect("/account");
  return view;
}
