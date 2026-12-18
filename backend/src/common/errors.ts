/**
 * An error for the log, with its causes. fetch() fails with only
 * "TypeError: fetch failed"; the reason (a refused TLS handshake, an unknown
 * host, a timeout) is in `cause`, and String(error) leaves it out.
 */
export function describeError(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  for (
    let depth = 0;
    current !== undefined && current !== null && depth < 5;
    depth++
  ) {
    if (current instanceof Error) {
      const code = (current as { code?: unknown }).code;
      parts.push(
        `${String(current)}${typeof code === 'string' && !current.message.includes(code) ? ` (${code})` : ''}`,
      );
      current = (current as { cause?: unknown }).cause;
    } else {
      // Something other than an Error was thrown: a string, usually.
      parts.push(
        typeof current === 'string'
          ? current
          : (JSON.stringify(current) ?? typeof current),
      );
      break;
    }
  }
  return parts.join(' <- ');
}
