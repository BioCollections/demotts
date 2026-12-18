import type { SiteId } from '../site/sites';

/*
 * The authorization a customer gives before any result is shown to them
 * online (classic tdash.asp, the "PHI Authorization" dialog; TTS 298-333,
 * IKMS 166-198). The wording is the classic one, word for word: it is a
 * legal text, so it changes only when the company changes it. It is kept in
 * one place because the page shows it and the confirmation email repeats it.
 */

export interface PhiAuthorizationText {
  title: string;
  paragraphs: string[];
  noticeTitle: string;
  notice: string[];
  revocationTitle: string;
  revocation: string[];
}

const COMPANY: Record<SiteId, string> = {
  tts: 'Talent Testing Service, Inc.',
  ikms: 'I Know My Status',
};
const DASHBOARD: Record<SiteId, string> = {
  tts: 'TTS Dashboard',
  ikms: 'IKMS Dashboard',
};

export function phiAuthorizationText(site: SiteId): PhiAuthorizationText {
  const company = COMPANY[site];
  const dashboard = DASHBOARD[site];
  return {
    title:
      'PATIENT AUTHORIZATION TO SEND PROTECTED HEALTH INFORMATION (PHI) ELECTRONICALLY TO A PERSONAL HEALTH RECORD OR E-MAIL ACCOUNT',
    paragraphs: [
      `I hereby authorize ${company} to electronically send the results of laboratory tests performed on me by ${company} from this date forward to my Electronic Account, which is either a Personal Health Record (PHR) or e-mail account (the PHR or e-mail account being referred to as an Electronic Account) which I have identified to ${company} when I set up my ${company} account. In addition, I understand that upon submitting this Authorization, any of my laboratory test results issued by ${company} up to 60 days prior to the date of this Authorization may be sent to my Electronic Account.`,
      'I also understand that laboratory test results are considered, under the Health Insurance Portability and Accountability Act (HIPAA), to be "protected health information".',
      'This authorization is for purposes of submitting these laboratory test results to my Electronic Account.',
      `I understand that this Authorization will remain in effect for all new testing I receive from ${company}, and it will expire when I notify ${company} to stop sending my results to my Electronic Account in accordance with the "Revoke Authorization" terms provided below.`,
      'I acknowledge that I have read the "Notice to the Patient" information included with this authorization.',
    ],
    noticeTitle: 'NOTICE TO THE PATIENT:',
    notice: [
      `The purpose of this Authorization is to allow ${company} to disclose information to your Electronic Account, as set forth above.`,
      `${company} cannot condition its provision of services to you on the receipt of this Authorization, however if you do not complete this Authorization ${company} will not honor your request that we send your information to the Electronic Account identified by you in this Authorization;`,
      'After authorizing release of your health information, a copy of this authorization will be emailed to you for your records.',
      'The information used or disclosed pursuant to this Authorization may be subject to re-disclosure by the party controlling the Electronic Account to whom the protected health information will be sent, and to the extent it has been disclosed to such party, your protected health information may no longer be protected by the privacy and security regulations of HIPAA, and you understand that you are relying on the privacy policy of such party with regard to how your protected health information is maintained by them; and',
      'You have the right to revoke this Authorization at any time, in accordance with the "Revoke Authorization" terms provided below.',
      `You understand that ${company} can only send test results to you based on the ordering health care provider's inclusion of appropriate identifying information about you on the test order, and that if such information is missing, or not accurate, those test results will not be sent to your Electronic Account. State law requirements may also limit the electronic transmission of certain test results.`,
    ],
    revocationTitle: 'PATIENT AUTHORIZATION REVOCATION PROCESS:',
    revocation: [
      `If you no longer wish to receive your protected health information in your ${dashboard}, you must login to your ${dashboard} and revoke your authorization.`,
      `Revocation requests will be effective 10 days after they have been submitted to ${company}, and ${company} may not send your protected health information in accordance with this authorization after that date, except that after revocation if there is an amended test result of a prior test sent to you the amended test result will be sent to your Account. You further understand that any disclosure requests that are in process when you submit this revocation request may not be revoked.`,
    ],
  };
}

/** The copy emailed to the customer once they authorize. */
export function phiAuthorizationEmail(
  site: SiteId,
  name: string,
  when: string,
): { subject: string; text: string } {
  const body = phiAuthorizationText(site);
  return {
    subject: `PHI Authorization to Electronically Transfer Health Records - ${when} - ${name}`,
    text: [
      `Dear ${name},`,
      `On ${when} you authorized the following:`,
      body.title,
      ...body.paragraphs,
      body.noticeTitle,
      ...body.notice.map((line) => `- ${line}`),
      body.revocationTitle,
      ...body.revocation,
    ].join('\n\n'),
  };
}
