/** What an uploaded file really is, from its first bytes, never from its name. */
export type FileKind = 'jpg' | 'png' | 'gif' | 'pdf';

export const CONTENT_TYPE: Record<FileKind, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  pdf: 'application/pdf',
};

export function sniff(bytes: Buffer): FileKind | null {
  const starts = (hex: string) =>
    bytes.length >= hex.length / 2 &&
    bytes.subarray(0, hex.length / 2).toString('hex') === hex;
  if (starts('ffd8ff')) return 'jpg';
  if (starts('89504e470d0a1a0a')) return 'png';
  if (starts('474946383961') || starts('474946383761')) return 'gif';
  if (starts('255044462d')) return 'pdf';
  return null;
}

/** A file whose kind was checked: the bridge is only ever handed these. */
export interface CheckedFile {
  kind: FileKind;
  bytes: Buffer;
}
