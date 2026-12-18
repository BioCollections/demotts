import type { Region } from '../facilities/facility';
import type { SiteId } from '../site/sites';
import {
  CatalogueSource,
  type CatalogueItem,
  type RegionCatalogue,
} from './catalogue';

/*
 * Prices and combinations as the classic sites had them in December 2026
 * (wwwroot_tts/request.asp, datevisit.asp, request_eu.asp, datevisit_eu.asp,
 * wwwroot_ikms/request.asp). Item ids are new; the classic form values are in
 * the comments for whoever writes the database driver, which has to turn an
 * item into cttest and cttp rows (requestproc.asp 936-1045).
 */

const HBV_VIRAL_LOAD = (currency: string) => ({
  when: 'hbsag-reactive' as const,
  extraCents: 3500,
  label: 'HBV Viral Load',
  note: `Due to a previous result, HBV Viral Load testing is required (${currency}35.00).`,
});

/** Classic Required_Testing 0, or 2 for the modified panel. */
const gsp = (name: string, brandShort: string): CatalogueItem => ({
  id: 'gsp',
  name,
  kind: 'panel',
  priceCents: 15500,
  conflicts: ['ctgc-urine'],
  adjustments: [
    {
      when: 'hcv-reactive',
      extraCents: 3500,
      rename: 'Modified Gold Standard Panel (GSPm)',
      note: `Due to a previous result, ${brandShort} will be performing a Modified Gold Standard Panel (GSPm). The price has been adjusted for the same.`,
    },
    HBV_VIRAL_LOAD('$'),
  ],
});

/** Classic 66. */
const SWABS: CatalogueItem = {
  id: 'ctgc-swabs',
  name: 'Chlamydia/Gonorrhea (Throat & Rectal Swabs)',
  kind: 'test',
  priceCents: 5000,
  requiresSwabs: true,
  conflicts: ['ctgc-throat', 'ctgc-rectal'],
};
/** Classic 77. */
const MGEN: CatalogueItem = {
  id: 'mgen',
  name: 'MGEN - Mycoplasma genitalium (Urine)',
  kind: 'test',
  priceCents: 2500,
};
/** Classic 88. */
const THROAT: CatalogueItem = {
  id: 'ctgc-throat',
  name: 'CT/GC throat swab',
  description: 'Standalone',
  kind: 'test',
  priceCents: 2500,
  requiresSwabs: true,
  conflicts: ['ctgc-swabs', 'ctgc-rectal', 'ctgc-urine'],
};
/** Classic 99. */
const RECTAL: CatalogueItem = {
  id: 'ctgc-rectal',
  name: 'CT/GC rectal swab',
  description: 'Standalone',
  kind: 'test',
  priceCents: 2500,
  requiresSwabs: true,
  conflicts: ['ctgc-swabs', 'ctgc-throat', 'ctgc-urine'],
};
/** Classic 1. Already part of every panel, so it cannot be added to one. */
const URINE: CatalogueItem = {
  id: 'ctgc-urine',
  name: 'Chlamydia/Gonorrhea (Urine)',
  description: 'Standalone',
  kind: 'test',
  priceCents: 5000,
  conflicts: ['gsp', 'ctgc-throat', 'ctgc-rectal'],
};

const TTS_US: RegionCatalogue = {
  site: 'tts',
  region: 'us',
  currency: 'USD',
  items: [
    gsp('Gold Standard Panel (GSP)', 'TTS'),
    SWABS,
    MGEN,
    THROAT,
    RECTAL,
    URINE,
  ],
  bundles: [
    {
      id: 'gsp-swabs',
      name: 'GSP + Swabs',
      description: 'Gold Standard Panel with throat and rectal swabs',
      itemIds: ['gsp', 'ctgc-swabs'],
    },
    {
      id: 'gsp-swabs-mgen',
      name: 'GSP + Swabs + MGEN',
      description: 'Gold Standard Panel, throat and rectal swabs, and MGEN',
      itemIds: ['gsp', 'ctgc-swabs', 'mgen'],
    },
  ],
  producerCodes: true,
  referralCodes: false,
  membership: true,
  couponsRequireClearId: true,
};

/**
 * IKMS differences: the Bliss Panel (classic 33), which only combines with
 * the rectal swab; the standalone urine test also excludes the swab pair; no
 * producer codes on the form; a referral code instead. Coupons need a Clear
 * ID on both sites (decided 2026-12-16; classic IKMS did not ask for one).
 */
const IKMS_US: RegionCatalogue = {
  site: 'ikms',
  region: 'us',
  currency: 'USD',
  items: [
    {
      ...gsp('IKMS Gold Standard Panel (GSP)', 'IKMS'),
      conflicts: ['ctgc-urine', 'bliss'],
    },
    {
      id: 'bliss',
      name: 'Bliss Panel',
      description: 'For Bliss Cruise Members Only',
      kind: 'panel',
      priceCents: 20500,
      conflicts: ['gsp', 'ctgc-swabs', 'mgen', 'ctgc-throat', 'ctgc-urine'],
    },
    {
      ...SWABS,
      conflicts: ['ctgc-throat', 'ctgc-rectal', 'ctgc-urine', 'bliss'],
    },
    { ...MGEN, conflicts: ['bliss'] },
    { ...THROAT, conflicts: [...(THROAT.conflicts ?? []), 'bliss'] },
    RECTAL,
    {
      ...URINE,
      conflicts: ['gsp', 'ctgc-swabs', 'ctgc-throat', 'ctgc-rectal', 'bliss'],
    },
  ],
  bundles: [
    {
      id: 'gsp-swabs',
      name: 'GSP + Swabs',
      description: 'Gold Standard Panel with throat and rectal swabs',
      itemIds: ['gsp', 'ctgc-swabs'],
    },
    {
      id: 'gsp-swabs-mgen',
      name: 'GSP + Swabs + MGEN',
      description: 'Gold Standard Panel, throat and rectal swabs, and MGEN',
      itemIds: ['gsp', 'ctgc-swabs', 'mgen'],
    },
  ],
  producerCodes: false,
  referralCodes: true,
  membership: true,
  couponsRequireClearId: true,
};

/**
 * Europe (classic request_eu.asp): two items, euros, no shipping, no
 * producer codes, no automatic discounts. Facility-specific prices live on
 * the facility. The classic form shows pounds at UK sites but always charges
 * euros; this catalogue charges and shows euros.
 */
const TTS_EU: RegionCatalogue = {
  site: 'tts',
  region: 'eu',
  currency: 'EUR',
  items: [
    {
      // Classic 0 on the European form. Includes MGEN.
      id: 'eu-gsp',
      name: 'European Gold Standard Panel (EUGSP)',
      description: 'Includes MGEN',
      kind: 'panel',
      priceCents: 10000,
      conflicts: ['mgen'],
      adjustments: [HBV_VIRAL_LOAD('€')],
    },
    { ...MGEN, priceCents: 3000, conflicts: ['eu-gsp'] },
  ],
  bundles: [],
  producerCodes: false,
  referralCodes: false,
  // The classic European form only checks membership for two test accounts.
  membership: false,
  couponsRequireClearId: true,
  minimumChargeCents: 2000,
};

const ALL = [TTS_US, IKMS_US, TTS_EU];

export class StaticCatalogue extends CatalogueSource {
  get(site: SiteId, region: Region): RegionCatalogue | null {
    return (
      ALL.find(
        (catalogue) => catalogue.site === site && catalogue.region === region,
      ) ?? null
    );
  }
}
