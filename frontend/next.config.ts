import type { NextConfig } from "next";
import { BRAND_IDS, isBrandId } from "./src/brand/ids";

// One codebase, one build per site. The brand is chosen when the build (or
// dev server) starts and cannot change afterwards; there is no default, so a
// build can never ship the wrong site's branding by accident.
const brand = process.env.NEXT_PUBLIC_BRAND;
if (!isBrandId(brand)) {
  throw new Error(
    `NEXT_PUBLIC_BRAND must be one of ${BRAND_IDS.join(", ")} (got "${brand ?? ""}"). ` +
      "Use npm run dev:tts / dev:ikms, or set it before next build / next start.",
  );
}

// Classic .asp URLs of pages that have been rebuilt, so bookmarks, emailed
// links and search results keep working. Add a line when a page is ported.
const classicPages: Record<string, string> = {
  "default.asp": "/",
  "faq.asp": "/faq",
  "videos.asp": "/how-to-videos",
  "ra_schedule.asp": "/results-availability-schedule",
  "tests.asp": "/tests-and-prices",
  "refundpolicy.asp": "/refund-policy",
  "delayedandpositiveresultspolicy.asp": "/delayed-and-positive-results-policy",
  "privacypolicy.asp": "/privacy-policy",
  "termsofuse.asp": "/terms-of-use",
  "hipaastatement.asp": "/hipaa-statement",
  "contactus.asp": "/contact",
  "locations.asp": "/locations",
  "forgot.asp": "/forgot-password",
  "logout.asp": "/login",
  "nosession.asp": "/login",
  "tdash.asp": "/account",
  "mhq.asp": "/account/questionnaire",
  "govidpicture.asp": "/account/government-id",
  "accact.asp": "/account/activate",
  "govidconfirm.asp": "/account/government-id",
  "picture.asp": "/account/picture",
  "request.asp": "/account/order",
  "requestend.asp": "/account",
  ...(brand === "tts"
    ? {
        "signup.asp": "/signup",
        "whytts.asp": "/service-comparison",
        "request_eu.asp": "/account/order",
        "mhq_eu.asp": "/account/questionnaire",
        "talent.asp": "/login",
        "producer.asp": "/login?as=producer",
        "crew.asp": "/login",
        "facility.asp": "/login?as=facility",
        "pdash.asp": "/account/producer",
        "testingcredits.asp": "/account/producer/credits",
        "testingcreditsbuy.asp": "/account/producer/credits/buy",
        "testingpurchases.asp": "/account/producer/tests-ordered",
        "agentlist.asp": "/account/producer/agency",
        "agentqlist.asp": "/account/producer/agency/queue",
        "pdays.asp": "/account/producer/report-schedule",
        "cdash.asp": "/account",
        "fdash.asp": "/account/facility",
        "finfo.asp": "/account/facility/profile",
        "fkits.asp": "/account/facility/kits",
        "fpassword.asp": "/account/facility/password",
        "ftwitter.asp": "/account/facility/social",
        "fvideos.asp": "/account/facility/training",
        "fshipment.asp": "/account/facility/shipment",
      }
    : { "customer.asp": "/login" }),
};

const nextConfig: NextConfig = {
  async redirects() {
    return Object.entries(classicPages).map(([page, destination]) => ({
      source: `/${page}`,
      destination,
      permanent: true,
    }));
  },
  // Apple Pay: Apple fetches this file from each registered domain to confirm
  // the site belongs to the merchant, and checks again before the domain's
  // certificate expires. Each site has its own file (public/brands/<site>),
  // taken from the classic site it replaces.
  async rewrites() {
    const file = "apple-developer-merchantid-domain-association";
    return ["", ".txt"].map((extension) => ({
      source: `/.well-known/${file}${extension}`,
      destination: `/brands/${brand}/${file}`,
    }));
  },
  // Each brand gets its own output folder so both dev servers (and both
  // builds) can exist side by side in this directory.
  // NEXT_DIST_DIR lets a second dev server of the same brand run beside the first.
  distDir: process.env.NEXT_DIST_DIR || `.next-${brand}`,
  // Generated route types live in the brand's output folder, so each brand
  // type-checks with its own tsconfig (see tsconfig.tts.json / tsconfig.ikms.json).
  typescript: { tsconfigPath: `tsconfig.${brand}.json` },
  // /api/* is forwarded to the backend (src/proxy.ts), 30 seconds at most by
  // default. The PDF reports are produced by the classic site when asked for
  // and can take minutes (the backend waits up to 610 seconds for one).
  // Uploads pass through the same forward: an ID photo can be 10 MB, which
  // with its form wrapping is just over the default limit for a request body.
  experimental: { proxyTimeout: 620_000, proxyClientMaxBodySize: "12mb" },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
