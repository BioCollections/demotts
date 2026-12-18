import { canonicalRegion, REGIONS } from './regions';

describe('canonicalRegion', () => {
  it('returns the state table spelling of a real state or province', () => {
    expect(canonicalRegion('3', 'florida')).toBe('Florida');
    expect(canonicalRegion('3', '  New   York ')).toBe('New York');
    expect(canonicalRegion('46', 'Québec')).toBe('Quebec');
    expect(canonicalRegion('46', 'Yukon')).toBe('Yukon Territory');
  });

  it('refuses junk and other countries', () => {
    for (const junk of ['1037', 'Floridly', 'Flor', 'XGafsTItZ5Sj', ''])
      expect(canonicalRegion('3', junk)).toBeNull();
    expect(canonicalRegion('3', 'Ontario')).toBeNull();
    expect(canonicalRegion('44', 'Florida')).toBeNull();
  });

  it('lists each region once', () => {
    for (const list of Object.values(REGIONS))
      expect(new Set(list).size).toBe(list.length);
    expect(REGIONS['3']).toHaveLength(59);
    expect(REGIONS['46']).toHaveLength(13);
  });
});
