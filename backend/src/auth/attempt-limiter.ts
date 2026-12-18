import { Injectable } from '@nestjs/common';

interface Bucket {
  count: number;
  resetAt: number;
}

/**
 * Counts attempts per key in fixed windows, in memory. Enough for one backend
 * process; behind several, move the buckets to a shared store.
 */
@Injectable()
export class AttemptLimiter {
  private readonly buckets = new Map<string, Bucket>();

  /** Milliseconds until `key` may try again; 0 when it is under `limit`. */
  retryAfterMs(key: string, limit: number, now = Date.now()): number {
    const bucket = this.live(key, now);
    return bucket && bucket.count >= limit ? bucket.resetAt - now : 0;
  }

  /** Records one attempt. The window starts at the first attempt. */
  hit(key: string, windowMs: number, now = Date.now()): void {
    const bucket = this.live(key, now);
    if (bucket) bucket.count += 1;
    else this.buckets.set(key, { count: 1, resetAt: now + windowMs });
    if (this.buckets.size > 50_000) this.sweep(now);
  }

  clear(key: string): void {
    this.buckets.delete(key);
  }

  private live(key: string, now: number): Bucket | undefined {
    const bucket = this.buckets.get(key);
    if (bucket && bucket.resetAt <= now) {
      this.buckets.delete(key);
      return undefined;
    }
    return bucket;
  }

  private sweep(now: number): void {
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key);
    }
  }
}
