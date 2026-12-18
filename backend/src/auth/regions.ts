/**
 * The real states and provinces for the two countries whose address is tied
 * to a postal lookup (classic idcountry 3 and 46).
 *
 * The classic `state` and `city` tables cannot be trusted for this: classic
 * signup inserted whatever people typed, so dpmss has 475 "US states" (e.g.
 * "1037", "Floridly ", "Flor") and junk city spellings under real ZIP codes.
 * Every name below exists once in `state` with the classic low id (Florida 4,
 * Ontario 565; checked 2026-12-18), spelled as the table spells it.
 */
export const REGIONS: Readonly<Record<'3' | '46', readonly string[]>> = {
  '3': [
    'Alabama',
    'Alaska',
    'American Samoa',
    'Arizona',
    'Arkansas',
    'Armed Forces - Americas',
    'Armed Forces - Europe',
    'Armed Forces - Pacific',
    'California',
    'Colorado',
    'Connecticut',
    'Delaware',
    'District of Columbia',
    'Florida',
    'Georgia',
    'Guam',
    'Hawaii',
    'Idaho',
    'Illinois',
    'Indiana',
    'Iowa',
    'Kansas',
    'Kentucky',
    'Louisiana',
    'Maine',
    'Maryland',
    'Massachusetts',
    'Michigan',
    'Minnesota',
    'Mississippi',
    'Missouri',
    'Montana',
    'Nebraska',
    'Nevada',
    'New Hampshire',
    'New Jersey',
    'New Mexico',
    'New York',
    'North Carolina',
    'North Dakota',
    'Northern Mariana Islands',
    'Ohio',
    'Oklahoma',
    'Oregon',
    'Pennsylvania',
    'Puerto Rico',
    'Rhode Island',
    'South Carolina',
    'South Dakota',
    'Tennessee',
    'Texas',
    'Utah',
    'Vermont',
    'Virgin Islands',
    'Virginia',
    'Washington',
    'West Virginia',
    'Wisconsin',
    'Wyoming',
  ],
  '46': [
    'Alberta',
    'British Columbia',
    'Manitoba',
    'New Brunswick',
    'Newfoundland and Labrador',
    'Northwest Territories',
    'Nova Scotia',
    'Nunavut',
    'Ontario',
    'Prince Edward Island',
    'Quebec',
    'Saskatchewan',
    'Yukon Territory',
  ],
};

/** GeoNames (and people) spell a few of them differently from the table. */
const ALIASES: Record<string, string> = {
  québec: 'Quebec',
  yukon: 'Yukon Territory',
  'u.s. virgin islands': 'Virgin Islands',
  'washington, d.c.': 'District of Columbia',
};

export const hasRegions = (country: string): country is '3' | '46' =>
  country === '3' || country === '46';

/**
 * The table's spelling of a real state or province, or null when `name` is
 * not one (case and surrounding spaces ignored).
 */
export function canonicalRegion(country: string, name: string): string | null {
  if (!hasRegions(country)) return null;
  const wanted = name.trim().replace(/\s+/g, ' ').toLowerCase();
  const alias = ALIASES[wanted];
  return (
    REGIONS[country].find(
      (region) => region.toLowerCase() === (alias?.toLowerCase() ?? wanted),
    ) ?? null
  );
}
