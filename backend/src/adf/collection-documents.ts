import {
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Client, FTPError } from 'basic-ftp';
import { Writable } from 'node:stream';
import { samplePdf } from '../common/sample-pdf';
import { FacilityData, type DocumentRecord } from './data';

const MAX_BYTES = 16 * 1024 * 1024;
const MAX_ACTIVE = 4;
const MAX_WAITING = 16;
const unavailable = () =>
  new ServiceUnavailableException(
    'Collection documents could not be loaded. Please try again later.',
  );

/** The appointment exists but no packet has been issued for it yet. */
export class PacketMissing extends NotFoundException {
  constructor(readonly record: DocumentRecord) {
    super({
      code: 'DOCUMENTS_PENDING',
      message:
        'The collection documents for this appointment are being prepared. TTS has been notified; please try again later or contact TTS.',
    });
  }
}

// Database values are used as single path components, never as paths.
const component = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * Where a packet may live, most specific first:
 *  - the internal fax job uploads attachments/{attachmentfolder}/{fid}.PDF
 *  - classic faxtatese.asp writes attachments/ct/{fid}.PDF (ffax.asp serves it)
 */
export function packetPaths(base: string, order: number, r: DocumentRecord) {
  const fid = r.fid?.trim();
  if (!fid) return [];
  if (!component.test(fid)) throw unavailable();
  const root = base.replace(/\/+$/, '') + '/attachments/';
  const paths: string[] = [];
  const folder = r.attachmentfolder?.trim();
  // A generated folder name ends in the order number; anything else is ignored.
  const generated = folder ? /^att\d+_(\d+)$/i.exec(folder) : null;
  if (
    folder &&
    component.test(folder) &&
    folder.toLowerCase() !== 'ct' &&
    (!generated || generated[1] === String(order))
  )
    paths.push(root + folder + '/' + fid + '.PDF');
  paths.push(root + 'ct/' + fid + '.PDF');
  return paths;
}

@Injectable()
export class CollectionDocuments {
  private active = 0;
  private readonly waiting: (() => void)[] = [];
  constructor(
    private readonly config: ConfigService,
    private readonly data: FacilityData,
  ) {}

  private settings() {
    const base = this.config.get<string>('FTP_BASE_PATH')?.trim();
    const host = this.config.get<string>('FTP_HOST')?.trim();
    const user = this.config.get<string>('FTP_USER');
    const password = this.config.get<string>('FTP_PASSWORD');
    const mode =
      this.config.get<string>('FTP_SECURE')?.trim().toLowerCase() || 'true';
    const port = Number(
      this.config.get<string>('FTP_PORT') || (mode === 'implicit' ? 990 : 21),
    );
    if (
      !host ||
      !user ||
      !password ||
      !base ||
      /[\r\n]/.test(base + host + user + password) ||
      base.split('/').includes('..') ||
      !['true', 'false', 'implicit'].includes(mode) ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535
    )
      throw unavailable();
    return {
      base,
      access: {
        host,
        user,
        password,
        port,
        secure: mode === 'implicit' ? ('implicit' as const) : mode === 'true',
      },
    };
  }

  /** Bounded FTP sessions: queue briefly instead of failing a burst of clicks. */
  private async slot() {
    if (this.active < MAX_ACTIVE) {
      this.active++;
      return;
    }
    if (this.waiting.length >= MAX_WAITING) throw unavailable();
    await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.active++;
  }
  private release() {
    this.active--;
    this.waiting.shift()?.();
  }

  async download(facility: number, order: number): Promise<Buffer> {
    const record = await this.data.documentRecord(facility, order);
    if (!record) throw new NotFoundException();
    if (this.data.sample) {
      if (!record.fid) throw new PacketMissing(record);
      return samplePdf(['SAMPLE - NOT FOR COLLECTION', 'Appointment ' + order]);
    }
    if (!record.fid?.trim()) throw new PacketMissing(record);
    const { base, access } = this.settings();
    const paths = packetPaths(base, order, record);
    await this.slot();
    const client = new Client(10000, { allowSeparateTransferHost: false });
    const timer = setTimeout(() => client.close(), 30000);
    try {
      await client.access(access);
      for (const remote of paths) {
        const pdf = await this.fetch(client, remote);
        if (pdf) return pdf;
      }
      throw new PacketMissing(record);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      throw unavailable();
    } finally {
      clearTimeout(timer);
      client.close();
      this.release();
    }
  }

  /** The PDF at `remote`, or null when the server has no such file. */
  private async fetch(client: Client, remote: string) {
    const chunks: Buffer[] = [];
    let size = 0;
    const sink = new Writable({
      write(chunk: Buffer, _encoding, done) {
        size += chunk.length;
        if (size > MAX_BYTES) return done(new Error('PDF exceeds limit'));
        chunks.push(chunk);
        done();
      },
    });
    try {
      await client.downloadTo(sink, remote);
    } catch (error) {
      if (error instanceof FTPError && error.code === 550) return null;
      throw error;
    }
    const pdf = Buffer.concat(chunks);
    if (
      pdf.subarray(0, 5).toString() !== '%PDF-' ||
      !pdf.subarray(-1024).includes('%%EOF')
    )
      throw unavailable();
    return pdf;
  }
}
