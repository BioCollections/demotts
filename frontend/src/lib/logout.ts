import { post } from "@/lib/api";

/**
 * Ends the session and leaves with a full page load, never a client-side
 * navigation. Next.js keeps pages visited earlier alive in memory with their
 * state (the login form as it was submitted, dashboard data); a full load
 * throws all of that away, so nothing of the signed-in person stays in the tab.
 * `replace` also drops the signed-in page from this tab's history.
 */
export async function endSession(destination = "/login"): Promise<void> {
  // Leave either way: if the call failed the session still expires by itself.
  await post("/auth/logout").catch(() => undefined);
  window.location.replace(destination);
}
