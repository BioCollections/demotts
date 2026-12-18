import type { AccountKind, SiteId } from '../site/sites';

export interface Account {
  kind: AccountKind;
  id: number;
  email: string;
  firstName: string;
  lastName: string;
  /** Producers and facilities sign in for a company. */
  company?: string;
  /**
   * What the password column holds: a bcrypt hash, or a legacy plaintext
   * password (the classic sites store them as typed). Null = cannot sign in.
   */
  password: string | null;
  /** False until the emailed activation code is confirmed (classic accact.asp). */
  activated: boolean;
  /**
   * True when staff or a security rule switched the login off (producers:
   * users.logindisabled or deactivated). Sign-in is refused, and says why only
   * once the password has been proven, as classic producer.asp does.
   */
  disabled?: boolean;
}

/**
 * Where accounts come from. The auth code depends on this class only, so the
 * database-backed directory can replace the development one without touching
 * sign-in.
 *
 * Classic lookups, for whoever writes the database driver (always with
 * parameters; the classic pages concatenate the email into the SQL):
 *   talent    dp         ttscrew = 0 and ttsblocked = 0, by email
 *   crew      dp         ttscrew = 1 and ttsblocked = 0, by email
 *   producer  vproducer  idusergroup = 7, by email1 (logindisabled or deactivated → disabled)
 *   facility  vctfac     tts = 1, by contactemail (password in contactpassword)
 */
export abstract class AccountDirectory {
  /** False when no account source is configured: sign-in answers 503. */
  abstract readonly available: boolean;

  /**
   * False when passwords cannot be changed through this directory: "forgot
   * password" then answers 503 instead of sending a link that cannot work.
   */
  abstract readonly passwordChanges: boolean;
  canChangePassword?(kind: AccountKind): boolean;

  /**
   * Blocked accounts are not returned. A producer whose login is switched off
   * is returned with `disabled` set. `email` is lower-cased.
   * `site` matters for donors: one record serves both sites.
   */
  abstract findByEmail(
    kind: AccountKind,
    email: string,
    site: SiteId,
  ): Promise<Account | null>;

  /**
   * Stores a new bcrypt hash. Once a row holds a hash, the classic pages (which
   * compare plaintext) can no longer sign that account in.
   */
  abstract setPassword(
    kind: AccountKind,
    id: number,
    passwordHash: string,
  ): Promise<void>;

  /**
   * Silent migration at sign-in: replaces a legacy plaintext password with its
   * bcrypt hash, but only while the row still holds exactly `legacy` (the value
   * just verified), so a password changed meanwhile elsewhere is never
   * overwritten. Resolves false when nothing was changed (turned off, read-only
   * database, column too narrow, row changed). Never called for a hash.
   */
  upgradePassword?(
    kind: AccountKind,
    id: number,
    legacy: string,
    passwordHash: string,
  ): Promise<boolean>;

  /**
   * Classic-compatible change (fpassword.asp): the password is stored as typed
   * so the classic sign-in page keeps working. Only offered for facilities
   * while the bcrypt cutover is off.
   */
  canSetClassicPassword?(kind: AccountKind): boolean;
  setClassicPassword?(
    kind: AccountKind,
    id: number,
    password: string,
  ): Promise<void>;
}
