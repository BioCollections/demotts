import { randomInt } from 'crypto';
import type { Credit, CreditPanel } from './producer';

/*
 * Testing credits (classic testingcredits.asp, testingcreditsbuy.asp). A
 * producer buys codes ahead of time and hands one to a talent, who types it
 * on the order page as a "Producer credit code": it pays for the panel and
 * next-business-day shipping of the samples.
 */

export interface CreditProduct {
  panel: CreditPanel;
  name: string;
  short: string;
  /** What one code costs, shipping of the samples included. */
  priceCents: number;
  /** The part of the price that is the samples' shipping charge. */
  shippingCents: number;
  /** False for the panels that are no longer sold (they included a COVID test). */
  onSale: boolean;
}

/** Prices as testingcreditsbuy.asp has them (sumaamount, line 643). */
export const CREDIT_PRODUCTS: readonly CreditProduct[] = [
  {
    panel: 2,
    name: 'Gold Standard Panel (GSP)',
    short: 'GSP',
    priceCents: 19000,
    shippingCents: 3500,
    onSale: true,
  },
  {
    panel: 6,
    name: 'Gold Standard Panel + CT/GC throat swab & CT/GC rectal swab (GSP+CTGCSwabs)',
    short: 'GSP+CTGCSwabs',
    priceCents: 24000,
    shippingCents: 3500,
    onSale: true,
  },
  {
    panel: 7,
    name: 'Gold Standard Panel + CT/GC throat swab & CT/GC rectal swab + Mgen (GSP+CTGCSwabs+Mgen)',
    short: 'GSP+CTGCSwabs+Mgen',
    priceCents: 26500,
    shippingCents: 3500,
    onSale: true,
  },
  {
    panel: 5,
    name: 'Gold Standard Panel + SARS-CoV-2 RNA Real-Time RT-PCR (GSP+SCoV2)',
    short: 'GSP+SCoV2',
    priceCents: 22500,
    shippingCents: 3500,
    onSale: false,
  },
  {
    panel: 3,
    name: 'TTS Locations SARS-CoV-2 RNA Real-Time RT-PCR',
    short: 'TTS SCoV2',
    priceCents: 3500,
    shippingCents: 0,
    onSale: false,
  },
  {
    panel: 4,
    name: 'ADF SARS-CoV-2 RNA Real-Time RT-PCR',
    short: 'ADF SCoV2',
    priceCents: 7000,
    shippingCents: 3500,
    onSale: false,
  },
];

export const CREDIT_PANELS = CREDIT_PRODUCTS.map((product) => product.panel);
export const isCreditPanel = (value: unknown): value is CreditPanel =>
  CREDIT_PANELS.includes(value as CreditPanel);

/** The classic page offers 0 to 100 of each. */
export const MAX_CREDITS_PER_PANEL = 100;

export interface CreditLine {
  panel: CreditPanel;
  name: string;
  quantity: number;
  unitCents: number;
  totalCents: number;
}

export type CreditQuote =
  | { ok: true; lines: CreditLine[]; totalCents: number; count: number }
  | { ok: false; message: string };

/** Prices a purchase. Never trusts an amount from the browser. */
export function quoteCredits(
  quantities: { panel: number; quantity: number }[],
): CreditQuote {
  const lines: CreditLine[] = [];
  const seen = new Set<number>();
  for (const { panel, quantity } of quantities) {
    const product = CREDIT_PRODUCTS.find((each) => each.panel === panel);
    if (!product || !product.onSale) {
      return { ok: false, message: 'This testing credit is not available.' };
    }
    if (seen.has(panel)) {
      return { ok: false, message: 'Each testing credit can be listed once.' };
    }
    seen.add(panel);
    if (
      !Number.isInteger(quantity) ||
      quantity < 0 ||
      quantity > MAX_CREDITS_PER_PANEL
    ) {
      return {
        ok: false,
        message: `Choose between 0 and ${MAX_CREDITS_PER_PANEL} of each testing credit.`,
      };
    }
    if (quantity === 0) continue;
    lines.push({
      panel: product.panel,
      name: product.name,
      quantity,
      unitCents: product.priceCents,
      totalCents: product.priceCents * quantity,
    });
  }
  if (lines.length === 0) {
    return { ok: false, message: 'Choose at least one testing credit.' };
  }
  return {
    ok: true,
    lines,
    totalCents: lines.reduce((sum, line) => sum + line.totalCents, 0),
    count: lines.reduce((sum, line) => sum + line.quantity, 0),
  };
}

/**
 * A new credit code: 7 and fifteen random digits, as classic numbers them
 * (testingcreditsbuy.asp 340-355). Classic draws the digits with VBScript's
 * Rnd; these come from the system's random source, because a code is worth
 * the price of a panel to whoever guesses one.
 */
export function newCreditCode(): string {
  let code = '7';
  for (let digit = 0; digit < 15; digit += 1) code += String(randomInt(10));
  return code;
}

/** The code in the four groups classic stores (ttspc.code1 to code4). */
export const codeGroups = (code: string): [string, string, string, string] => [
  code.slice(0, 4),
  code.slice(4, 8),
  code.slice(8, 12),
  code.slice(12, 16),
];

export interface CreditTotals {
  panel: CreditPanel;
  name: string;
  available: number;
  used: number;
}

/**
 * The counters at the top of testingcredits.asp. A complimentary code is
 * listed but never counted as available, as in classic.
 */
export function creditTotals(credits: Credit[]): CreditTotals[] {
  return CREDIT_PRODUCTS.map((product) => {
    const own = credits.filter((credit) => credit.panel === product.panel);
    return {
      panel: product.panel,
      name: product.name,
      available: own.filter(
        (credit) => credit.state === 'available' && !credit.free,
      ).length,
      used: own.filter(
        (credit) =>
          credit.state === 'used' || credit.state === 'used-awaiting-samples',
      ).length,
    };
  }).filter((totals) => {
    const product = CREDIT_PRODUCTS.find((each) => each.panel === totals.panel);
    // Panels no longer sold are only shown to a company that still has some.
    return product?.onSale || totals.available > 0 || totals.used > 0;
  });
}
