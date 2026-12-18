import { brand } from "@/brand";

/**
 * Where this site's server reaches the backend. Read at run time, so one image
 * works anywhere: http://localhost:3020 in development, the backend
 * container's name under docker compose. Browsers never use it; they call
 * /api on their own site and src/proxy.ts forwards the call.
 */
export const BACKEND_URL = (process.env.API_INTERNAL_URL || "http://localhost:3020").replace(
  /\/+$/,
  "",
);

/** Header that tells the backend which site a call is for. Set only on the server. */
export const SITE_HEADER = "x-site";

/** Keep in step with sessionCookie in backend/src/site/sites.ts. */
export const SESSION_COOKIE = `${brand.id}_session`;
