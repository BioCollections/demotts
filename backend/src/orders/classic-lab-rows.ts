import type { Region } from '../facilities/facility';
import type { SiteId } from '../site/sites';
import type { ItemId } from './catalogue';
import type { MedicalFlags } from './db-order-data';

/*
 * What the lab needs for each thing a customer can order: the panels and
 * tests to run (classic cttest) and the tubes to collect (classic cttp), as
 * requestproc.asp 936-1045, IKMS requestproc.asp 914-1106 and
 * requestproc_eu.asp 504-533 build them. The numbers are ids in the DPMSS
 * panel, test and tube tables.
 */
export interface LabRows {
  panels: number[];
  tests: number[];
  /** Tube type and how many. */
  tubes: { idtp: number; amount: number }[];
  /** Classic ct.gsp: 1 for a Gold Standard Panel, 3 for the Bliss Panel. */
  gsp: 0 | 1 | 3;
}

export interface LabRowsInput {
  site: SiteId;
  region: Region;
  itemIds: ItemId[];
  flags: MedicalFlags;
  /** Classic dp.gender; '1' picks the Bliss Panel variant with a urine sample. */
  gender: string | null;
  facilityId: number;
}

/** Facilities where the Bliss Panel takes two swab tubes of type 18. */
const BLISS_DOUBLE_TUBE = [1142, 1143, 1166];

/** The reverse, for showing an order that is already in the database. */
export function itemsFromLabRows(
  rows: { idpanel: number | null; idtest: number | null }[],
  gsp: number,
): ItemId[] {
  const panels = new Set(rows.map((row) => row.idpanel).filter(Boolean));
  const tests = new Set(rows.map((row) => row.idtest).filter(Boolean));
  if (panels.has(81)) return ['eu-gsp'];
  if (gsp === 3) return panels.has(45) ? ['bliss', 'ctgc-rectal'] : ['bliss'];
  const items: ItemId[] = [];
  const panel = panels.has(44) || panels.has(65) || panels.has(75);
  if (panel) items.push('gsp');
  else if (panels.has(7)) items.push('ctgc-urine');
  if (panels.has(45) && panels.has(46)) items.push('ctgc-swabs');
  else if (panels.has(45)) items.push('ctgc-rectal');
  else if (panels.has(46)) items.push('ctgc-throat');
  if (tests.has(302) || panels.has(101)) items.push('mgen');
  return items;
}

export function labRows(input: LabRowsInput): LabRows {
  const { site, region, itemIds, flags, facilityId } = input;
  const has = (id: ItemId) => itemIds.includes(id);
  const out: LabRows = { panels: [], tests: [], tubes: [], gsp: 0 };
  const tube = (idtp: number, amount = 1) => out.tubes.push({ idtp, amount });

  if (region === 'eu') {
    if (has('eu-gsp')) {
      out.gsp = 1;
      out.panels.push(81, 78, 83, 140);
      tube(33);
      tube(34);
      tube(35);
      tube(36, 2);
    } else if (has('mgen')) {
      // The European panel already includes MGEN.
      out.panels.push(101);
      tube(50);
    }
    return out;
  }

  // The HIV line of a panel: 119, or 20 for people being followed up.
  const hiv = flags.hivFollowUp ? 20 : 119;
  // IKMS uses tube 12 where TTS uses tube 6 for a urine sample on its own.
  const urineTube = site === 'ikms' ? 12 : 6;
  let urine = false;

  if (has('gsp')) {
    out.gsp = 1;
    out.tests.push(hiv, 13, 222, 227);
    if (flags.hbsagReactive) out.tests.push(115);
    // 44 is the standard panel, 65 the modified one after a reactive HCV result.
    out.panels.push(7, flags.hcvReactive ? 65 : 44);
    tube(12);
    tube(15, 2);
    urine = true;
  }
  if (has('bliss')) {
    out.gsp = 3;
    if (String(input.gender ?? '').trim() === '1') {
      // The classic page drops MGEN (302) here for people on HIV follow-up,
      // which looks like an oversight; it is kept.
      out.tests.push(hiv, 13, 222, 227, 302);
      out.panels.push(7, 44, 46);
      tube(15, 2);
      tube(20);
      tube(12);
      urine = true;
    } else {
      out.tests.push(hiv, 13, 222, 232, 507);
      out.panels.push(44, 46, 49);
      tube(15, 2);
      tube(20);
      tube(18, BLISS_DOUBLE_TUBE.includes(facilityId) ? 2 : 1);
    }
    if (flags.hbsagReactive) out.tests.push(115);
  }
  if (has('ctgc-urine')) {
    out.panels.push(7);
    tube(urineTube);
    urine = true;
  }
  if (has('ctgc-swabs')) {
    out.panels.push(45, 46);
    tube(19);
    tube(20);
  }
  if (has('mgen')) {
    out.tests.push(302);
    // MGEN shares the urine sample when one is already being collected.
    if (!urine) tube(urineTube);
  }
  if (has('ctgc-rectal')) {
    out.panels.push(45);
    tube(19);
  }
  if (has('ctgc-throat')) {
    out.panels.push(46);
    tube(20);
  }
  return out;
}
