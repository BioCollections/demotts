import type { BrandId } from "./ids";

export type NavLink = { label: string; href: string };
export type NavGroup = { label: string; children: NavLink[] };
export type NavItem = NavLink | NavGroup;

/** Matches the backend's account kinds (backend/src/site/sites.ts). */
export type AccountKind = "talent" | "producer" | "crew" | "facility";

export type Brand = {
  id: BrandId;
  /** Name shown to visitors and used in page titles. */
  name: string;
  /** Short name the site's own copy uses, e.g. "TTS Unlimited Pass". */
  shortName: string;
  /** Company name in the copyright line. */
  legalName: string;
  /** Production hostname, without protocol. */
  domain: string;
  email: string;
  social: { facebook: string; twitter: string };
  /** Files live in public/brands/<id>/. Width and height are the image's own. */
  logo: { src: string; width: number; height: number };
  favicon: string;
  /**
   * Who can sign in on this site, with the classic sites' own labels. The first
   * is the default; one entry means the login page shows no selector.
   */
  loginKinds: { kind: AccountKind; label: string }[];
  /** Header navigation, in the order the classic site shows it. */
  nav: NavItem[];
};
