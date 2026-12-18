import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Database } from '../db/database';
import { Mailer } from '../mail/mailer';
import type { Order } from '../orders/order';

/** Sites run by TTS itself, which the internal fax job also skips. */
const OWN_SITES = new Set([
  4, 83, 562, 676, 775, 864, 867, 1048, 1142, 1143, 1153, 1166,
]);

interface Row {
  iddp: number;
  company: string | null;
  visitdate: unknown;
  dptitletext: string | null;
  firstname: string | null;
  lastname: string | null;
  contacttitletext: string | null;
  contactname: string | null;
  contactemail: string | null;
  contactemail2: string | null;
  contactemail3: string | null;
  docsemail: number | null;
  standby: number | null;
}
const text = (v: string | null | undefined) => (v ?? '').trim();
const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function visit(value: unknown) {
  if (value instanceof Date)
    return `${value.getUTCMonth() + 1}/${value.getUTCDate()}/${value.getUTCFullYear()}`;
  return text(typeof value === 'string' ? value : '');
}

/**
 * The emails classic faxtatese.asp sends when an order is booked (sovienedect=1),
 * minus the collection packet itself, which only DPMSS can render:
 *  - alerts: "Talent ID # … Appointment to …"
 *  - alerts: "Standby Drawing Station Selected …" when ctfac.status = 2
 *  - the facility (docsemail = 1): "D/P Appointment Notification" to the
 *    contact and both notification addresses, with a copy to alerts
 * Held payments are not announced, as in requestproc.asp.
 */
@Injectable()
export class BookingNotices {
  private readonly logger = new Logger('BookingNotices');
  constructor(
    private readonly db: Database,
    private readonly mailer: Mailer,
    private readonly config: ConfigService,
  ) {}

  private get enabled() {
    return (
      this.config.get<string>('ORDER_DATA_DRIVER')?.trim() === 'database' &&
      this.db.writable
    );
  }
  private get alerts() {
    return (
      this.config.get<string>('ADF_ALERTS_TO')?.trim() ||
      'alerts@example.com'
    )
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean);
  }

  async send(order: Order): Promise<void> {
    if (
      !this.enabled ||
      order.status !== 'confirmed' ||
      OWN_SITES.has(order.facility.id)
    )
      return;
    const [r] = await this.db.query<Row>(
      `SELECT v.iddp, v.company, v.visitdate, v.dptitletext, v.firstname, v.lastname,
              v.contacttitletext, v.contactname, v.contactemail, v.contactemail2, v.contactemail3,
              CAST(v.docsemail AS int) AS docsemail,
              (SELECT TOP 1 CASE WHEN f.status = 2 THEN 1 ELSE 0 END FROM ctfac f WHERE f.idctfac = v.idctfac) AS standby
       FROM vct v WHERE v.idct = @id`,
      { id: order.id },
    );
    if (!r) return;
    const company = text(r.company) || order.facility.name;
    const mails: { to: string; subject: string; text: string }[] = [];
    const toAlerts = (subject: string, body: string) =>
      this.alerts.forEach((to) => mails.push({ to, subject, text: body }));

    const appointment = `Talent ID # ${r.iddp} Appointment to ${company}`;
    toAlerts(appointment, `${appointment} (CT-${order.id}).`);
    if (r.standby === 1)
      toAlerts(
        'Standby Drawing Station Selected ' + company,
        `${company} has been selected as Drawing Station, please activate it.`,
      );
    const recipients = [r.contactemail, r.contactemail2, r.contactemail3]
      .map(text)
      .filter((a) => email.test(a));
    if (r.docsemail === 1 && recipients.length) {
      const who = [r.dptitletext, r.firstname, r.lastname]
        .map(text)
        .filter(Boolean)
        .join(' ');
      const dear = [r.contacttitletext, r.contactname]
        .map(text)
        .filter(Boolean)
        .join(' ');
      const body =
        `Dear ${dear || company},\n\n` +
        `This is to advise you that ${who} (D/P ID # ${r.iddp}) has requested samples to be collected at this facility on ${visit(r.visitdate) || order.visitDate}. ` +
        'Please visit your dashboard for further details.\n\n' +
        'Talent Testing Service, Inc.\ninfo@talenttestingservice.com';
      const subject = 'D/P Appointment Notification';
      for (const to of [...new Set(recipients.map((a) => a.toLowerCase()))])
        mails.push({ to, subject, text: body });
      toAlerts(subject, body);
    }
    const results = await Promise.allSettled(
      mails.map((m) => this.mailer.send({ site: order.site, ...m })),
    );
    const failed = results.filter((x) => x.status === 'rejected').length;
    if (failed)
      this.logger.error(
        `CT-${order.id}: ${failed} of ${mails.length} booking notices not sent`,
      );
  }
}
