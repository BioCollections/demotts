import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Client, FTPError } from 'basic-ftp';
import { finished } from 'node:stream/promises';
import { NoDatabase } from '../db/database';
import { samplePdf } from '../common/sample-pdf';
import { FacilityData } from './data';
import {
  CollectionDocuments,
  PacketMissing,
  packetPaths,
} from './collection-documents';

describe('ADF attachment downloads', () => {
  const config = new ConfigService({
    ACCOUNTS_DRIVER: 'database',
    FTP_HOST: 'storage.example.test',
    FTP_USER: 'reader',
    FTP_PASSWORD: 'dummy',
    FTP_PORT: '21',
    FTP_BASE_PATH: '/dpmss/',
    FTP_SECURE: 'true',
  });
  const record = {
    attachmentfolder: 'att12345_47',
    fid: 'ABCDE1234567',
    talent: 9,
    name: 'Sample Talent',
  };
  const response = { code: 226, message: 'OK' };
  const notFound = () => new FTPError({ code: 550, message: 'not found' });
  function setup() {
    const db = new NoDatabase();
    const query = jest.spyOn(db, 'query').mockResolvedValue([record]);
    const data = new FacilityData(db, config);
    const service = new CollectionDocuments(config, data);
    const access = jest
      .spyOn(Client.prototype, 'access')
      .mockResolvedValue(response);
    const download = jest
      .spyOn(Client.prototype, 'downloadTo')
      .mockRejectedValue(new Error('Unexpected download'));
    const close = jest.spyOn(Client.prototype, 'close');
    function send(bytes: Buffer) {
      download.mockImplementationOnce(async (sink) => {
        if (typeof sink === 'string') throw new Error('Must not write to disk');
        const complete = finished(sink);
        sink.end(bytes);
        await complete;
        return response;
      });
    }
    return { service, query, access, download, close, send };
  }
  afterEach(() => jest.restoreAllMocks());

  it('reads the attachment-store folder first, scoped to the session facility', async () => {
    const { service, query, access, download, close, send } = setup();
    const bytes = samplePdf(['Test']);
    send(bytes);
    await expect(service.download(12, 47)).resolves.toEqual(bytes);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('idctfac=@id'), {
      id: 12,
      order: 47,
    });
    expect(access).toHaveBeenCalledWith(
      expect.objectContaining({ secure: true, port: 21 }),
    );
    expect(download).toHaveBeenCalledTimes(1);
    expect(download.mock.calls[0][1]).toBe(
      '/dpmss/attachments/att12345_47/ABCDE1234567.PDF',
    );
    expect(close).toHaveBeenCalled();
  });

  it('falls back to the classic attachments/ct packet on one connection', async () => {
    const { service, access, download, send } = setup();
    download.mockRejectedValueOnce(notFound());
    const bytes = samplePdf(['Classic']);
    send(bytes);
    await expect(service.download(12, 47)).resolves.toEqual(bytes);
    expect(access).toHaveBeenCalledTimes(1);
    expect(download.mock.calls.map((c) => c[1])).toEqual([
      '/dpmss/attachments/att12345_47/ABCDE1234567.PDF',
      '/dpmss/attachments/ct/ABCDE1234567.PDF',
    ]);
  });

  it('reports a missing packet without contacting storage when no file ID exists', async () => {
    const { service, access, query } = setup();
    query.mockResolvedValueOnce([]);
    await expect(service.download(15, 47)).rejects.toThrow(NotFoundException);
    query.mockResolvedValueOnce([{ ...record, fid: null }]);
    await expect(service.download(12, 47)).rejects.toBeInstanceOf(
      PacketMissing,
    );
    for (const fid of ['../other', 'x\r\nQUIT']) {
      query.mockResolvedValueOnce([{ ...record, fid }]);
      await expect(service.download(12, 47)).rejects.toThrow(
        ServiceUnavailableException,
      );
    }
    expect(access).not.toHaveBeenCalled();
  });

  it('raises PacketMissing when neither location has the file', async () => {
    const { service, download } = setup();
    download.mockRejectedValueOnce(notFound());
    download.mockRejectedValueOnce(notFound());
    await expect(service.download(12, 47)).rejects.toBeInstanceOf(
      PacketMissing,
    );
  });

  it('returns safe errors and releases connections on failure', async () => {
    const { service, send, close } = setup();
    for (const bytes of [
      Buffer.from('HTML error'),
      Buffer.from('%PDF-truncated'),
      Buffer.alloc(16777217),
    ]) {
      send(bytes);
      await expect(service.download(12, 47)).rejects.toThrow(
        ServiceUnavailableException,
      );
    }
    await expect(service.download(12, 47)).rejects.toThrow(
      ServiceUnavailableException,
    );
    expect(close).toHaveBeenCalledTimes(4);
  });
});

describe('packetPaths', () => {
  const r = (attachmentfolder: string | null) => ({
    attachmentfolder,
    fid: 'F1',
    talent: 1,
    name: '',
  });
  it('ignores folders that belong to another order or are not plain names', () => {
    expect(packetPaths('/b', 47, r('att1_55'))).toEqual([
      '/b/attachments/ct/F1.PDF',
    ]);
    expect(packetPaths('/b', 47, r('../ct'))).toEqual([
      '/b/attachments/ct/F1.PDF',
    ]);
    expect(packetPaths('/b/', 47, r(null))).toEqual([
      '/b/attachments/ct/F1.PDF',
    ]);
    expect(packetPaths('/b', 47, r('legacy_folder'))).toEqual([
      '/b/attachments/legacy_folder/F1.PDF',
      '/b/attachments/ct/F1.PDF',
    ]);
  });
});
