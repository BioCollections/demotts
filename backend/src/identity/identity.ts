import type { SampleState } from '../common/sample-state';
import type { Database } from '../db/database';
import type { SiteId } from '../site/sites';

/*
 * What the ID and Clear ID pages read and write directly. The uploads
 * themselves go to the classic server (classic/account-bridge.ts).
 */

/** A kind of document the ID reader knows (classic view vsidreader). */
export interface DocumentType {
  id: number;
  label: string;
}

export abstract class IdentitySource {
  abstract readonly available: boolean;
  /** False when the Clear ID's "installed" mark cannot be recorded here. */
  abstract readonly writable: boolean;
  /** The list on the classic upload form (govidpicture.asp), in its order. */
  abstract documentTypes(): Promise<DocumentType[]>;
  /** The wallet pass issued for this person on this site, when there is one. */
  abstract clearIdPass(site: SiteId, accountId: number): Promise<string | null>;
  /** Classic install_passkit.asp: the pass was opened to be added to a wallet. */
  abstract markClearIdInstalled(site: SiteId, accountId: number): Promise<void>;
}

export class NoIdentitySource extends IdentitySource {
  readonly available = false;
  readonly writable = false;
  documentTypes(): Promise<DocumentType[]> {
    return Promise.resolve([]);
  }
  clearIdPass(): Promise<string | null> {
    return Promise.resolve(null);
  }
  markClearIdInstalled(): Promise<void> {
    return Promise.reject(new Error('No identity data source is configured'));
  }
}

const text = (value: string | null | undefined) => (value ?? '').trim();

/**
 * Classic govidpicture.asp: "<country> <identification>", where the two
 * generic entries (6 and 34) say "Any" instead of a country.
 */
export function documentLabel(row: {
  idsidreader: number;
  country: string | null;
  identification: string | null;
}): string {
  const country = [6, 34].includes(row.idsidreader) ? 'Any' : text(row.country);
  return `${country} ${text(row.identification)}`.trim();
}

/** Each site keeps its own pass (classic passkitid_tts, passkitid_ikms). */
const PASS_COLUMNS: Record<SiteId, { id: string; status: string }> = {
  tts: { id: 'passkitid_tts', status: 'passkitstatus_tts' },
  ikms: { id: 'passkitid_ikms', status: 'passkitstatus_ikms' },
};

/** ORDER_DATA_DRIVER=database. */
export class DbIdentity extends IdentitySource {
  readonly available = true;

  constructor(private readonly db: Database) {
    super();
  }

  get writable(): boolean {
    return this.db.writable;
  }

  async documentTypes(): Promise<DocumentType[]> {
    const rows = await this.db.query<{
      idsidreader: number;
      country: string | null;
      identification: string | null;
    }>(
      `SELECT s.idsidreader, s.country, s.identification
         FROM vsidreader s ORDER BY s.orden, s.country, s.type`,
    );
    return rows.map((row) => ({
      id: row.idsidreader,
      label: documentLabel(row),
    }));
  }

  async clearIdPass(site: SiteId, accountId: number): Promise<string | null> {
    // The column name comes from the table above, never from a request.
    const [row] = await this.db.query<{ pass: string | null }>(
      `SELECT d.${PASS_COLUMNS[site].id} AS pass FROM dp d WHERE d.iddp = @id`,
      { id: accountId },
    );
    return text(row?.pass) || null;
  }

  /** Classic install_passkit.asp: "UPDATE dp SET passkitstatus_tts=3". */
  async markClearIdInstalled(site: SiteId, accountId: number): Promise<void> {
    const column = PASS_COLUMNS[site].status;
    await this.db.write((tx) =>
      tx.execute(
        `UPDATE dp SET ${column} = 3 WHERE iddp = @id AND ${column} IN (2, 22)`,
        { id: accountId },
      ),
    );
  }
}

export interface IdentitySeed {
  documentTypes: DocumentType[];
  passes: { accountId: number; passId: string }[];
}

export const EMPTY_IDENTITY_SEED: IdentitySeed = {
  documentTypes: [],
  passes: [],
};

/** Sample data (ORDER_DATA_DRIVER=memory). */
export class MemoryIdentity extends IdentitySource {
  readonly available = true;
  readonly writable = true;

  constructor(
    private readonly seed: IdentitySeed,
    private readonly state: SampleState,
  ) {
    super();
  }

  documentTypes(): Promise<DocumentType[]> {
    return Promise.resolve(
      this.seed.documentTypes.map((type) => ({ ...type })),
    );
  }

  clearIdPass(_site: SiteId, accountId: number): Promise<string | null> {
    return Promise.resolve(
      this.seed.passes.find((pass) => pass.accountId === accountId)?.passId ??
        null,
    );
  }

  markClearIdInstalled(_site: SiteId, accountId: number): Promise<void> {
    this.state.note(accountId, { clearId: 'installed' });
    return Promise.resolve();
  }
}
