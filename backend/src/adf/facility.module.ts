import {
  BadRequestException,
  Body,
  CanActivate,
  Controller,
  ExecutionContext,
  ForbiddenException,
  Get,
  HttpException,
  Injectable,
  Logger,
  Module,
  Param,
  Post,
  Query,
  ServiceUnavailableException,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { ConfigService } from '@nestjs/config';
import { AccountsModule } from '../accounts/accounts.module';
import { AccountDirectory } from '../accounts/account-directory';
import { AuthModule } from '../auth/auth.module';
import { AttemptLimiter } from '../auth/attempt-limiter';
import { CurrentSession } from '../auth/session.guard';
import { SessionService } from '../auth/session.service';
import type { SessionRecord } from '../auth/session.types';
import { ResetTokenStore } from '../auth/reset-tokens';
import {
  hashPassword,
  passwordProblem,
  verifyPassword,
} from '../auth/password';
import { MailModule } from '../mail/mail.module';
import { LogMailer, Mailer, NoMailer } from '../mail/mailer';
import type { SiteRequest } from '../site/site.guard';
import { toClassicDateTime } from '../db/classic-dates';
import { FacilityData } from './data';
import { Advice, Changes, Credentials, Label, Missing, Social } from './dto';
import { CollectionDocuments, PacketMissing } from './collection-documents';
import { FacilityFiles, LabelFailure, type LabelResult } from './files';

const unavailable = () =>
  new ServiceUnavailableException(
    'This service is unavailable. Please contact TTS.',
  );
function page(value = '0') {
  if (typeof value !== 'string' || !/^\d{1,4}$/.test(value))
    throw new BadRequestException();
  return Number(value);
}
const pdf = (bytes: Buffer, name: string) =>
  new StreamableFile(bytes, {
    type: 'application/pdf',
    disposition: 'attachment; filename="' + name + '.pdf"',
    length: bytes.length,
  });
const limited = () =>
  new HttpException('Please wait before trying again.', 429);
const SECTIONS = [
  'kits',
  'training',
  'profile',
  'password',
  'social',
  'shipment',
] as const;
/** Classic shipment-advice SMS destination (fshipment.asp). */
const CLASSIC_SMS_TO = '15555550100';
const money = (v: string | number) => Number(v).toFixed(2);
const yesNo = (v: boolean) => (v ? 'Yes' : 'No');
const list = (value: string | undefined, fallback: string) =>
  (value?.trim() || fallback)
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean);

@Injectable()
export class FacilityGuard implements CanActivate {
  constructor(private limits: AttemptLimiter) {}
  canActivate(ctx: ExecutionContext) {
    const http = ctx.switchToHttp();
    const req = http.getRequest<SiteRequest>();
    http.getResponse<Response>().set({
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
    });
    const s = req.session;
    if (!s || s.site !== 'tts' || s.user.kind !== 'facility')
      throw new ForbiddenException();
    if (req.method === 'POST' && !req.is('application/json'))
      throw new BadRequestException();
    const verb = req.method === 'GET' ? 'read' : 'write';
    const key = 'adf:' + verb + ':' + s.user.accountId;
    if (this.limits.retryAfterMs(key, verb === 'read' ? 90 : 15))
      throw limited();
    this.limits.hit(key, 60000);
    return true;
  }
}
@Controller('facility')
@UseGuards(FacilityGuard)
export class FacilityController {
  private logger = new Logger('Facility');
  constructor(
    private data: FacilityData,
    private accounts: AccountDirectory,
    private sessions: SessionService,
    private resets: ResetTokenStore,
    private mail: Mailer,
    private config: ConfigService,
    private limits: AttemptLimiter,
    private files: FacilityFiles,
    private collections: CollectionDocuments,
  ) {}
  /** 'bcrypt' after the cutover, 'classic' (plaintext, as fpassword.asp) before it. */
  private get passwordMode(): 'bcrypt' | 'classic' | null {
    if (
      this.accounts.canChangePassword?.('facility') ??
      this.accounts.passwordChanges
    )
      return 'bcrypt';
    if (this.accounts.canSetClassicPassword?.('facility')) return 'classic';
    return null;
  }
  private async active(s: SessionRecord, shipping = false) {
    if (shipping && s.user.accountId !== 468) throw new ForbiddenException();
    const p = await this.data.profile(s.user);
    if (p.first) throw new ForbiddenException('Change your password first.');
    return p;
  }
  private writable() {
    if (!this.data.sample && !this.data.db.writable) throw unavailable();
  }
  private throttle(key: string, n = 3, ms = 600000) {
    if (this.limits.retryAfterMs('adf:' + key, n)) throw limited();
    this.limits.hit('adf:' + key, ms);
  }
  private get delivery() {
    return !(this.mail instanceof NoMailer || this.mail instanceof LogMailer);
  }
  /** Operations (info@ + alerts@) and technical alerts (alerts@) as in classic. */
  private get ops() {
    return list(
      this.config.get<string>('ADF_NOTIFY_TO'),
      'info@talenttestingservice.com,alerts@example.com',
    );
  }
  private get alerts() {
    return list(
      this.config.get<string>('ADF_ALERTS_TO'),
      'alerts@example.com',
    );
  }
  /** Sends one message to each address; throws 503 if any cannot be sent. */
  private async notify(
    to: string[],
    subject: string,
    text: string,
    attachment?: { name: string; bytes: Buffer },
  ) {
    if (this.data.sample) return;
    if (!this.delivery || !to.length) throw unavailable();
    try {
      await Promise.all(
        [...new Set(to.map((a) => a.toLowerCase()))].map((address) =>
          this.mail.send({
            site: 'tts',
            to: address,
            subject,
            text,
            attachment: attachment && {
              filename: attachment.name,
              content: attachment.bytes.toString('base64'),
            },
          }),
        ),
      );
    } catch {
      throw unavailable();
    }
  }
  /** Background alert: never fails the user's request. */
  private alert(
    subject: string,
    text: string,
    attachment?: { name: string; bytes: Buffer },
  ) {
    return this.notify(this.alerts, subject, text, attachment).catch(() =>
      this.logger.error('Alert not sent: ' + subject),
    );
  }

  @Get()
  async view(
    @CurrentSession() s: SessionRecord,
    @Query('page') index?: string,
    @Query('section') section = 'home',
  ) {
    const offset = page(index),
      id = s.user.accountId;
    const p = await this.data.profile(s.user);
    const base = {
      passwords: this.passwordMode !== null,
      sample: this.data.sample,
      first: !!p.first,
    };
    if (p.first) return base;
    const shipping = id === 468;
    const common = {
      ...base,
      shipping,
      today: this.data.today(),
      shipDate: this.data.shipDate(),
    };
    if (section !== 'home') {
      if (!(SECTIONS as readonly string[]).includes(section))
        throw new BadRequestException();
      if (section === 'shipment' && !shipping) throw new ForbiddenException();
      return {
        ...common,
        profile:
          section === 'profile'
            ? p
            : section === 'social'
              ? { handle: p.handle }
              : undefined,
        hours: section === 'profile' ? await this.data.hours(id) : undefined,
        ...(section === 'shipment'
          ? {
              summary: {
                saturday: !!(await this.data.summary(id)).saturday,
              },
              saturdayToday: this.data.isSaturday(),
            }
          : {}),
      };
    }
    const [summary, rows] = await Promise.all([
      this.data.summary(id),
      this.data.appointments(id, offset),
    ]);
    return {
      ...common,
      profile: p,
      summary: { ...summary, saturday: shipping && !!summary.saturday },
      saturdayToday: shipping && this.data.isSaturday(),
      more: rows.length > 50,
      rows: rows
        .slice(0, 50)
        .map((r) => ({ ...r, saturday: shipping && !!r.saturday })),
    };
  }
  /** facility.asp: the first sign-in offers the password page once, then lets go. */
  @Post('welcome')
  async welcome(@CurrentSession() s: SessionRecord) {
    const p = await this.data.profile(s.user);
    if (p.first) await this.data.welcome(s.user.accountId, p);
    return { ok: true };
  }
  @Get('kits')
  async kits(
    @CurrentSession() s: SessionRecord,
    @Query('page') index?: string,
  ) {
    await this.active(s);
    const rows = await this.data.kits(s.user.accountId, page(index));
    return { more: rows.length > 50, rows: rows.slice(0, 50) };
  }
  @Post('documents/:order')
  async documents(
    @CurrentSession() s: SessionRecord,
    @Param('order') order: string,
  ) {
    if (!/^[1-9]\d{0,9}$/.test(order) || Number(order) > 2147483647)
      throw new BadRequestException();
    const p = await this.active(s);
    const id = s.user.accountId;
    this.throttle('pdf:' + id, 15, 60000);
    try {
      return pdf(
        await this.collections.download(id, +order),
        'collection-' + order,
      );
    } catch (error) {
      if (error instanceof PacketMissing) {
        // Once a day per appointment, so repeated clicks do not flood ops.
        const key = 'adf:packet:' + order;
        if (!this.limits.retryAfterMs(key, 1)) {
          this.limits.hit(key, 86400000);
          void this.alert(
            `ADF documents missing - CT-${order} - ${p.company}`,
            `${p.company} (ADF ID ${id}) tried to open the collection documents for CT-${order}, ` +
              `Talent ID # ${error.record.talent} (${error.record.name}), but no packet was found ` +
              `(fid ${error.record.fid ?? 'not set'}, folder ${error.record.attachmentfolder ?? 'not set'}). ` +
              'Please generate the documents in DPMSS.',
          );
        }
      }
      throw error;
    }
  }
  @Post('kits/request')
  async request(@CurrentSession() s: SessionRecord) {
    const p = await this.active(s);
    const key = 'request:' + s.id;
    this.throttle(key, 1, 86400000);
    try {
      await this.notify(
        this.ops,
        'Kits request from: ' + p.company,
        p.company +
          ' is requesting kits through their dashboard. Please send kits to this associated draw facility.',
      );
    } catch (e) {
      this.limits.clear('adf:' + key);
      throw e;
    }
    return { ok: true };
  }
  @Post('kits/missing')
  async missing(@CurrentSession() s: SessionRecord, @Body() body: Missing) {
    const p = await this.active(s);
    this.throttle('missing:' + s.user.accountId);
    if (!(await this.data.ownsKits(s.user.accountId, body.ids)))
      throw new BadRequestException('Select available kits only.');
    await this.notify(
      [...this.ops, p.email],
      'ADF Non existing kits selection sent - ' + p.company,
      `ADF ${p.company} marked the following kits as non existing:\n\n` +
        body.ids.map((k) => String(k).padStart(6, '0')).join('\n'),
    );
    return { ok: true };
  }
  @Post('profile')
  async change(@CurrentSession() s: SessionRecord, @Body() body: Changes) {
    const p = await this.active(s),
      id = s.user.accountId;
    this.writable();
    const hours = await this.data.hours(id);
    if (hours.length !== body.hours.length)
      throw new BadRequestException('Check your operating hours.');
    this.throttle('changes:' + id);
    const contact = `${p.company} (Contact ID # ${p.contactId ?? id})`;
    const lines: [string, string][] = [
      ['Company', body.company],
      ['Contact name', body.contact],
      ['Address line 1', body.street],
      ['Address line 2', body.street2],
      ['City', body.city],
      ['State', body.state],
      ['ZIP', body.zip],
      ['Country', body.country],
      ['Telephone', body.phone],
      ['Fax', body.fax],
      ['E-mail (Primary/Username)', body.email],
      ['E-mail 2 (Receiving Docs and Notifications Only)', body.email2],
      ['E-mail 3 (Receiving Docs and Notifications Only)', body.email3],
      ['Draw fee ($)', money(body.draw)],
      ['Collect throat swabs?', yesNo(body.throat)],
      ['Throat Swab collection fee ($)', money(body.throatFee)],
      ['Collect rectal swabs?', yesNo(body.rectal)],
      ['Rectal Swab collection fee ($)', money(body.rectalFee)],
      ['By appointment only?', yesNo(body.appointment)],
    ];
    const text =
      `ADF ${contact} is requesting changes in their information as follows:\n\n` +
      lines.map(([k, v]) => `${k}: ${v}`).join('\n') +
      '\n\nOperating hours:\n\n' +
      hours
        .map((row, i) => {
          const h = body.hours[i];
          return `${row.day}: ${h === 'N/A' ? '00:00 to 00:00 (closed)' : h.replace('-', ' to ')}`;
        })
        .join('\n');
    await this.notify(
      this.ops,
      'ADF Information change request from: ' + contact,
      text,
    );
    const at = this.data.stamp();
    if (this.data.sample) p.requested = at;
    else
      await this.data.db.write((tx) =>
        tx.execute(
          'UPDATE ctfac SET requestdatetime=@at WHERE idctfac=@id AND tts=1',
          { id, at },
        ),
      );
    return { ok: true, requested: at };
  }
  @Post('social')
  async social(@CurrentSession() s: SessionRecord, @Body() body: Social) {
    const p = await this.active(s);
    this.writable();
    if (this.data.sample) p.handle = body.handle;
    else
      await this.data.db.write((tx) =>
        tx.execute(
          'UPDATE ctfac SET ttstwitter=@handle WHERE idctfac=@id AND tts=1',
          { handle: body.handle, id: s.user.accountId },
        ),
      );
    return { ok: true };
  }
  @Post('password')
  async password(
    @CurrentSession() s: SessionRecord,
    @Body() body: Credentials,
  ) {
    const id = s.user.accountId;
    const mode = this.passwordMode;
    if (!mode) throw unavailable();
    this.throttle('password:' + id, 5);
    const problem = passwordProblem(body.password);
    if (problem) throw new BadRequestException(problem);
    const account = await this.accounts.findByEmail(
      'facility',
      s.user.email,
      'tts',
    );
    if (
      account?.id !== id ||
      !(await verifyPassword(body.current, account.password))
    )
      throw new BadRequestException('Check your current password.');
    if (body.password === body.current)
      throw new BadRequestException('Choose a different password.');
    if (mode === 'bcrypt')
      await this.accounts.setPassword(
        'facility',
        id,
        await hashPassword(body.password),
      );
    else await this.accounts.setClassicPassword!('facility', id, body.password);
    await this.sessions.endAllFor(s.user);
    await this.resets.deleteForAccount('facility', id);
    // Unlike fpassword.asp, the new password is never emailed.
    if (this.delivery && !this.data.sample)
      await this.mail
        .send({
          site: 'tts',
          to: account.email,
          subject: 'Your Talent Testing Service account',
          text:
            `Dear ${account.firstName || account.company || 'customer'},\n\n` +
            'Your password has been changed successfully. If you did not make this change, contact TTS immediately.\n\n' +
            'Thank you for using our services!',
        })
        .catch(() => this.logger.error('Password notification failed'));
    return { ok: true };
  }
  @Post('advice')
  async advice(@CurrentSession() s: SessionRecord, @Body() body: Advice) {
    const p = await this.active(s, true);
    this.writable();
    this.throttle('advice:' + s.user.accountId);
    const waybill = body.waybill.replace(/[\s-]/g, '');
    if (!this.data.sample) {
      const phone =
        this.config.get<string>('ADF_SMS_TO')?.trim() || CLASSIC_SMS_TO;
      if (!/^\d{10,15}$/.test(phone)) throw unavailable();
      await this.data.db.write((tx) =>
        tx.execute(
          `INSERT INTO sms (idsmsto,cellularphone,message,smsdatetime,username)
   VALUES (2,@phone,@message,@at,'DPMSS')`,
          {
            phone,
            message: `A shipment from ${p.company} is being executed for ${this.data.shipDate()}. Waybill is ${waybill}`,
            at: toClassicDateTime(new Date(), this.data.zone),
          },
        ),
      );
    }
    return { ok: true, waybill };
  }
  @Post('labels')
  async labels(@CurrentSession() s: SessionRecord, @Body() body: Label) {
    const p = await this.active(s, true);
    const id = s.user.accountId;
    this.writable();
    if (!this.data.sample && !this.delivery) throw unavailable();
    if (body.saturday && !(await this.data.summary(id)).saturday)
      throw new ForbiddenException();
    this.throttle('label:' + id, 1, 60000);
    let result: LabelResult;
    try {
      result = await this.files.label(p, id, body.saturday);
    } catch (error) {
      if (error instanceof LabelFailure) {
        this.logger.error(`FedEx label for ADF ${id} failed: ${error.detail}`);
        void this.alert(
          'TTS FEDEX RETURN LABEL CREATION ERROR - ' + p.company,
          error.detail,
        );
      }
      throw error;
    }
    const file = {
      name: `Label_${id}_0_${result.tracking}.PDF`,
      bytes: result.bytes,
    };
    void this.notify(
      this.ops,
      `FedEx Airway Bill generated by ${p.company} - Tracking # ${result.tracking}`,
      `${p.company} generated a FedEx Airway Bill through their dashboard. Tracking # ${result.tracking}`,
    ).catch(() => this.logger.error('Return label notification failed'));
    void this.alert(
      'TTS FEDEX RETURN LABEL CREATED - ' + p.company,
      'ALERTS: ' + (result.alerts.join('\n') || 'none'),
      file,
    );
    return pdf(result.bytes, 'fedex-' + result.tracking);
  }
}
@Module({
  imports: [AccountsModule, AuthModule, MailModule],
  providers: [FacilityGuard, FacilityData, FacilityFiles, CollectionDocuments],
  controllers: [FacilityController],
})
export class FacilityModule {}
