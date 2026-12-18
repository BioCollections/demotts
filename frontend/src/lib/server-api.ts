import "server-only";
import { cookies } from "next/headers";
import { brand } from "@/brand";
import { BACKEND_URL, SESSION_COOKIE, SITE_HEADER } from "./backend";

/**
 * GETs a backend route as the signed-in visitor, from a server component.
 * Reads cookies, so call it inside <Suspense>. Returns null for 401, 403 and
 * 404, which pages turn into a redirect or "not found"; anything else throws.
 */
export async function backendGet<T>(path: string): Promise<T | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const response = await fetch(`${BACKEND_URL}/api${path}`, {
    headers: {
      [SITE_HEADER]: brand.id,
      cookie: `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    },
    cache: "no-store",
  });
  if ([401, 403, 404].includes(response.status)) return null;
  if (!response.ok) throw new Error(`Backend answered ${response.status} to ${path}`);
  return (await response.json()) as T;
}
