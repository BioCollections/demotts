import type { AccountKind } from "@/brand/types";

/** Each kind's own dashboard; talent and crew use the shared account page. */
const HOME: Record<AccountKind, string> = {
  talent: "/account",
  crew: "/account",
  producer: "/account/producer",
  facility: "/account/facility",
};

const under = (path: string, root: string) =>
  path === root || path.startsWith(root + "/") || path.startsWith(root + "?");

/**
 * Where to go after signing in. A page left for another kind of account
 * (a facility coming from "Order a Test", say) is swapped for this kind's
 * dashboard, as the classic facility.asp always opened fdash.asp.
 */
export function destinationFor(kind: AccountKind, next: string): string {
  const home = HOME[kind];
  if (kind === "facility" || kind === "producer") return under(next, home) ? next : home;
  return under(next, HOME.facility) || under(next, HOME.producer) ? home : next;
}
