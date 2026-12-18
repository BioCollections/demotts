// The company's own collection offices, as listed in the classic sites'
// footer and Contact Us page. Both sites show the same offices.

export type Office = {
  id: string;
  name: string;
  addressLines: string[];
  phone: string;
  fax?: string;
  /** Not every office had hours on the classic Contact Us page. */
  hours?: { days: string; time: string }[];
};

const weekdaysOnly = (time: string) => [
  { days: "Monday - Friday", time },
  { days: "Saturday", time: "Closed" },
  { days: "Sunday", time: "Closed" },
];

export const offices: Office[] = [
  {
    id: "miami",
    name: "Miami HQ",
    addressLines: ["5735 NE 2nd Ave.", "Miami, FL 33137"],
    phone: "+1 (305) 792 2090",
    fax: "+1 (305) 468 6324",
    hours: [
      { days: "Monday - Friday", time: "8:30am to 5pm" },
      { days: "Saturday", time: "9am to 12pm" },
      { days: "Sunday", time: "Closed" },
    ],
  },
  {
    id: "los-angeles",
    name: "Los Angeles",
    addressLines: ["8444 Reseda Blvd.", "Suite A & D", "Northridge, CA 91324"],
    phone: "+1 (818) 885 0812",
    hours: [
      { days: "Monday - Friday", time: "7:30am to 4:30pm" },
      { days: "Saturday", time: "9am to 12pm" },
      { days: "Sunday", time: "Closed" },
    ],
  },
  {
    id: "las-vegas",
    name: "Las Vegas",
    addressLines: ["2121 E. Flamingo Rd.", "Suite 106", "Las Vegas, NV 89119"],
    phone: "+1 (702) 868-8900",
    hours: weekdaysOnly("7:30am to 4pm"),
  },
  {
    id: "fort-lauderdale",
    name: "Fort Lauderdale",
    addressLines: ["5253 NW 33rd Avenue", "Fort Lauderdale, FL 33309"],
    phone: "+1 (954) 799-8840",
    // The classic sites disagree: TTS says 8am, IKMS says 9am. Using TTS's.
    hours: weekdaysOnly("8am to 4pm"),
  },
  {
    id: "tampa",
    name: "Tampa",
    addressLines: ["4505 N Armenia Ave Suite 102", "Tampa, FL 33603"],
    phone: "+1 (813) 822-0077",
    hours: weekdaysOnly("9am to 4pm"),
  },
  {
    id: "orlando",
    name: "Orlando",
    addressLines: ["915 Lucerne Terrace.", "Suite 2", "Orlando, FL 32806"],
    phone: "+1 (407) 768-4215",
    hours: weekdaysOnly("9am to 4:30pm"),
  },
  {
    id: "budapest",
    name: "Budapest",
    addressLines: ["1085 Budapest Baross utca 3.", "1st floor Apt. 14.", "Hungary"],
    phone: "+36 70 904 9005",
    hours: weekdaysOnly("8am to 4pm"),
  },
  {
    id: "hollywood",
    name: "Hollywood",
    addressLines: ["3487 Cahuenga Blvd W, Unit A", "Los Angeles, CA 90068"],
    phone: "+1 (818) 927-0812",
  },
];

export function mapsUrl(office: Office): string {
  const query = encodeURIComponent(office.addressLines.join(", "));
  return `https://maps.google.com/?q=${query}`;
}

export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^+\d]/g, "")}`;
}
