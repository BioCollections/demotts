import { createTransport } from 'nodemailer';
import { stripCarriageReturns } from '../env-line-endings';
import { SmtpMailer } from './mailer';

jest.mock('nodemailer', () => ({ createTransport: jest.fn() }));

const sendMail = jest.fn();
const senders = {
  tts: 'Talent Testing Service <alerts@talenttestingservice.com>',
  ikms: 'I Know My Status <alerts@iknowmystatus.net>',
};

beforeEach(() => {
  sendMail.mockReset().mockResolvedValue({});
  (createTransport as jest.Mock).mockReset().mockReturnValue({ sendMail });
});

describe('SmtpMailer', () => {
  it('connects like the internal mail relay and sends from the site sender', async () => {
    const mailer = new SmtpMailer(
      { host: 'relay.test', port: 25, secure: false, user: 'u', password: 'p' },
      senders,
    );
    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'relay.test',
        port: 25,
        secure: false,
        auth: { user: 'u', pass: 'p' },
        disableFileAccess: true,
        disableUrlAccess: true,
      }),
    );
    await mailer.send({
      site: 'ikms',
      to: 'a@example.test',
      subject: 'S',
      text: 'T',
      attachment: { filename: 'l.pdf', content: 'JVBERi0=' },
    });
    expect(sendMail).toHaveBeenCalledWith({
      from: senders.ikms,
      to: 'a@example.test',
      subject: 'S',
      text: 'T',
      attachments: [
        { filename: 'l.pdf', content: 'JVBERi0=', encoding: 'base64' },
      ],
    });
  });

  it('omits auth for an open relay', () => {
    new SmtpMailer({ host: 'relay.test', port: 25, secure: false }, senders);
    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({ auth: undefined }),
    );
  });

  it('hides the relay reply, which can echo addresses', async () => {
    sendMail.mockRejectedValue(new Error('550 rejected a@example.test'));
    const mailer = new SmtpMailer(
      { host: 'relay.test', port: 25, secure: false },
      senders,
    );
    await expect(
      mailer.send({
        site: 'tts',
        to: 'a@example.test',
        subject: 'S',
        text: 'T',
      }),
    ).rejects.toThrow(/^Email delivery failed$/);
  });
});

describe('stripCarriageReturns', () => {
  it('removes the trailing \\r a CRLF env file leaves', () => {
    const env: NodeJS.ProcessEnv = { A: 'on\r', B: 'secret\r\r', C: 'a\rb' };
    stripCarriageReturns(env);
    expect(env).toEqual({ A: 'on', B: 'secret', C: 'a\rb' });
  });
});
