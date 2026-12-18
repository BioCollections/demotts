/**
 * Demo build: what talent registration reads from the database, as fixed
 * sample lists (ACCOUNTS_DRIVER=memory and ORDER_DATA_DRIVER=memory).
 * New accounts are kept in memory until the backend restarts.
 */

type Choice = { id: string; name: string };

/** Classic idcountry: 3 is the United States, 46 Canada. */
export const SAMPLE_COUNTRIES: (Choice & { dial: string })[] = [
  { id: '46', name: 'Canada', dial: '+1' },
  { id: '3', name: 'United States', dial: '+1' },
];

export const SAMPLE_TITLES: Choice[] = [
  { id: '5', name: 'Dr.' },
  { id: '4', name: 'Miss' },
  { id: '1', name: 'Mr.' },
  { id: '2', name: 'Mrs.' },
  { id: '3', name: 'Ms.' },
  { id: '18', name: 'Mx.' },
];

export const SAMPLE_LANGUAGES: Choice[] = [
  { id: 'en', name: 'English' },
  { id: 'es', name: 'Spanish' },
];

/** The same agencies as "agents" in dev-order-data.json, so ordering knows them. */
export const SAMPLE_AGENTS: Choice[] = [
  { id: '0', name: 'None' },
  { id: '802', name: 'Example Management Group' },
  { id: '801', name: 'Sample Talent Agency' },
];

/**
 * A few postal codes the lookup knows. Any other code is typed in by hand
 * (city, and a state or province from the list), as when the real lookup
 * finds nothing. Canadian codes are matched on their first three characters.
 */
const SAMPLE_PLACES: Record<
  '3' | '46',
  Record<string, { city: string; state: string }[]>
> = {
  '3': {
    '33101': [{ city: 'Miami', state: 'Florida' }],
    '33301': [{ city: 'Fort Lauderdale', state: 'Florida' }],
    '33602': [{ city: 'Tampa', state: 'Florida' }],
    '32801': [{ city: 'Orlando', state: 'Florida' }],
    '90001': [{ city: 'Los Angeles', state: 'California' }],
    '91324': [{ city: 'Northridge', state: 'California' }],
    '89101': [{ city: 'Las Vegas', state: 'Nevada' }],
    '10001': [{ city: 'New York', state: 'New York' }],
  },
  '46': {
    M5V: [{ city: 'Toronto', state: 'Ontario' }],
    H2X: [{ city: 'Montreal', state: 'Quebec' }],
    V6B: [{ city: 'Vancouver', state: 'British Columbia' }],
  },
};

export function samplePlaces(
  country: string,
  zip: string,
): { city: string; state: string }[] {
  if (country === '3') return SAMPLE_PLACES['3'][zip] ?? [];
  if (country === '46') return SAMPLE_PLACES['46'][zip.slice(0, 3)] ?? [];
  return [];
}

/** Account ids for new sign-ups, clear of the ones in dev-accounts.json. */
export const FIRST_SAMPLE_SIGNUP_ID = 910001;
