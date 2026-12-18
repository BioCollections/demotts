/** Shapes returned by the backend's /facility routes (backend/src/adf). */

export type Profile = {
  contactId: number | null;
  company: string;
  contact: string;
  street: string;
  street2: string;
  city: string;
  state: string;
  region: string;
  zip: string;
  country: string;
  phone: string;
  fax: string;
  email: string;
  email2: string;
  email3: string;
  draw: number;
  throat: boolean;
  throatFee: number;
  rectal: boolean;
  rectalFee: number;
  handle: string;
  first: boolean;
  reminder: boolean;
  requested: string | null;
  updatedBy: string | null;
  updatedAt: string | null;
};

export type Hours = { day: string; start: string; end: string; closed: boolean };

export type Appointment = {
  id: number;
  talent: number;
  name: string;
  date: string | null;
  saturday: boolean;
};

export type View = {
  sample: boolean;
  first: boolean;
  passwords: boolean;
  shipping: boolean;
  today: string;
  /** Classic shipment date, e.g. 17/DEC/2026. */
  shipDate: string;
  profile: Profile;
  hours?: Hours[];
  summary?: {
    count: number;
    kits: number;
    saturday: boolean;
    previous: { at: string | null; ip: string } | null;
  };
  saturdayToday?: boolean;
  more?: boolean;
  rows?: Appointment[];
};

export type KitStatus = "ok" | "expired" | "used" | "used-expired";
export type Kit = {
  id: number;
  lot: string;
  expires: string | null;
  used: boolean;
  orderId: number | null;
  drawn: string | null;
  status: KitStatus;
};
export type Kits = { more: boolean; rows: Kit[] };

export const root = "/account/facility";

export const sections = {
  home: "Overview",
  kits: "Kit inventory",
  shipment: "Shipping",
  profile: "Facility information",
  password: "Password",
  social: "X / Twitter",
  training: "Training",
} as const;
export type Section = keyof typeof sections;

/** 2026-12-17 -> 12/17/2026, as the classic dashboard prints dates. */
export function usDate(value: string | null | undefined) {
  if (!value) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return m ? `${m[2]}/${m[3]}/${m[1]}` : value;
}

export const money = (n: number) =>
  "$" + (Number.isFinite(Number(n)) ? Number(n) : 0).toFixed(2);

export const kitId = (n: number | string) => String(n).padStart(6, "0");
