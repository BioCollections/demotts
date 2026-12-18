import "server-only";
import { cookies } from "next/headers";
import { brand } from "@/brand";
import type { AccountKind } from "@/brand/types";
import { BACKEND_URL, SESSION_COOKIE, SITE_HEADER } from "./backend";

export type SessionUser = {
  kind: AccountKind;
  accountId: number;
  email: string;
  firstName: string;
  lastName: string;
  company?: string;
};

/**
 * Who is signed in, asked of the backend on every call: the cookie's presence
 * proves nothing. Null when nobody is. Reads cookies, so call it inside
 * <Suspense>.
 */
export async function getCurrentUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const response = await fetch(`${BACKEND_URL}/api/auth/me`, {
    headers: {
      [SITE_HEADER]: brand.id,
      cookie: `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    },
    cache: "no-store",
  });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error(`Backend answered ${response.status} to /api/auth/me`);
  return ((await response.json()) as { user: SessionUser }).user;
}

/** Only same-site paths are accepted as a place to go after signing in. */
export function safeNext(next: string | string[] | undefined): string {
  return typeof next === "string" && /^\/(?![/\\])/.test(next) ? next : "/account";
}

export const displayName = (user: SessionUser) =>
  [user.firstName, user.lastName].filter(Boolean).join(" ") || user.company || user.email;
