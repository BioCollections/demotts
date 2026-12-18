import { NextResponse, type NextRequest } from "next/server";
import { brand } from "@/brand";
import { BACKEND_URL, SESSION_COOKIE, SITE_HEADER } from "@/lib/backend";

/**
 * Two jobs.
 *
 * 1. /api/*: forward to the backend, stamped with this site's id. The stamp
 *    replaces anything the browser sent, so a visitor cannot pick the site.
 *    Browsers only ever talk to their own site, which keeps the session cookie
 *    first-party and means the backend needs no CORS.
 *
 * 2. /account/*: no session cookie means go to the login page. This is only a
 *    fast path. The cookie is httpOnly and the backend checks it on every
 *    call, so a stale or made-up cookie gets no data (see lib/session.ts).
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (pathname.startsWith("/api/")) {
    const headers = new Headers(request.headers);
    headers.set(SITE_HEADER, brand.id);
    return NextResponse.rewrite(new URL(`${pathname}${search}`, BACKEND_URL), {
      request: { headers },
    });
  }

  if (!request.cookies.has(SESSION_COOKIE)) {
    const login = new URL("/login", request.url);
    login.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(login);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/api/:path*", "/account/:path*"],
};
