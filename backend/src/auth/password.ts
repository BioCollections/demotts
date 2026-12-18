import * as bcrypt from 'bcryptjs';
import { createHash, timingSafeEqual } from 'crypto';

export const PASSWORD_MIN_LENGTH = 8;
/** bcrypt ignores everything after 72 bytes. */
export const PASSWORD_MAX_BYTES = 72;

const cost = () => Number(process.env.BCRYPT_COST ?? 12);

export const isBcryptHash = (value?: string | null) =>
  !!value && /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(value);

export const hashPassword = (password: string) => bcrypt.hash(password, cost());

/** Null when acceptable, otherwise the message to show. */
export function passwordProblem(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Use at least ${PASSWORD_MIN_LENGTH} characters.`;
  }
  if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) {
    return 'That password is too long.';
  }
  return null;
}

let decoy: Promise<string> | undefined;
/** A hash nothing matches, so every check costs one bcrypt comparison. */
const decoyHash = () =>
  (decoy ??= bcrypt.hash(`decoy-${Math.random()}`, cost()));

const sha256 = (value: string) => createHash('sha256').update(value).digest();

/**
 * Checks a submitted password against what the account stores: a bcrypt hash,
 * or a legacy plaintext password (compared in constant time). Takes about as
 * long whether the account exists, is legacy or is hashed, so response time
 * does not reveal which email addresses have accounts.
 */
export async function verifyPassword(
  submitted: string,
  stored: string | null | undefined,
): Promise<boolean> {
  if (isBcryptHash(stored)) return bcrypt.compare(submitted, stored as string);
  await bcrypt.compare(submitted, await decoyHash());
  if (!stored) return false;
  return timingSafeEqual(sha256(submitted), sha256(stored));
}
