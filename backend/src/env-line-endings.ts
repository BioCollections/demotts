/**
 * An env file saved with Windows (CRLF) line endings can hand every value a
 * trailing carriage return through docker-compose env_file: "on\r" is not
 * "on", and a password with "\r" fails to sign in. Strip it from the whole
 * environment before any module reads it. Imported first by main.ts.
 */
export function stripCarriageReturns(env: NodeJS.ProcessEnv = process.env) {
  for (const [name, value] of Object.entries(env))
    if (value?.endsWith('\r')) env[name] = value.replace(/\r+$/, '');
}

stripCarriageReturns();
