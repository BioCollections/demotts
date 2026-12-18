import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { Public } from '../auth/session.guard';
import { Database } from '../db/database';

@Controller('health')
export class HealthController {
  constructor(private readonly database: Database) {}

  /** The process is up. Used by Docker and Caddy. */
  @Public()
  @Get()
  check(): { status: 'ok' } {
    return { status: 'ok' };
  }

  /** The process can reach what it depends on. Says nothing about which server or login. */
  @Public()
  @Get('ready')
  async ready(): Promise<{ status: 'ok'; database: string }> {
    if (!this.database.available) {
      return { status: 'ok', database: 'not configured' };
    }
    try {
      await this.database.ping();
    } catch {
      throw new ServiceUnavailableException({
        status: 'unavailable',
        database: 'unreachable',
      });
    }
    return {
      status: 'ok',
      database: this.database.writable ? 'connected' : 'connected read-only',
    };
  }
}
