import { describeError } from './errors';

describe('describeError', () => {
  it('keeps the reason fetch() hides in its cause', () => {
    const tls = Object.assign(new Error('SSL alert number 80'), {
      code: 'ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR',
    });
    const failed = new TypeError('fetch failed', { cause: tls });
    expect(describeError(failed)).toBe(
      'TypeError: fetch failed <- Error: SSL alert number 80 (ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR)',
    );
  });

  it('is plain for an error without a cause, or for something else thrown', () => {
    expect(describeError(new Error('db down'))).toBe('Error: db down');
    expect(describeError('nope')).toBe('nope');
  });

  it('does not repeat a code the message already carries', () => {
    const dns = Object.assign(new Error('getaddrinfo ENOTFOUND example.test'), {
      code: 'ENOTFOUND',
    });
    expect(describeError(dns)).toBe(
      'Error: getaddrinfo ENOTFOUND example.test',
    );
  });
});
