import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { samplePdf } from '../common/sample-pdf';
import { FacilityData, type Profile } from './data';

function checkPdf(bytes: Buffer) {
  if (bytes.length > 16777216 || bytes.subarray(0, 5).toString() !== '%PDF-')
    throw new Error('Invalid PDF');
  return bytes;
}
interface Shipment {
  output?: {
    transactionShipments?: {
      masterTrackingNumber?: string;
      alerts?: { code?: string; message?: string; alertType?: string }[];
      pieceResponses?: {
        packageDocuments?: { contentType?: string; encodedLabel?: string }[];
      }[];
    }[];
  };
  errors?: { code?: string; message?: string }[];
}
export interface LabelResult {
  tracking: string;
  bytes: Buffer;
  /** FedEx warnings on a successful shipment (classic "ALERTS:" email). */
  alerts: string[];
}
/** FedEx refused or never answered; `detail` goes to the alerts mailbox only. */
export class LabelFailure extends ServiceUnavailableException {
  constructor(readonly detail: string) {
    super(
      'No label received. Check with TTS before retrying to avoid duplicate shipments.',
    );
  }
}

/** Classic receiving lab for ADF return shipments (fdash.asp). */
const RECIPIENT = {
  contact: {
    personName: 'Receiving Laboratory',
    phoneNumber: '3057922090',
    companyName: 'Talent Testing Service, Inc.',
  },
  address: {
    streetLines: ['5735 NE 2nd Ave'],
    city: 'Miami',
    stateOrProvinceCode: 'FL',
    postalCode: '33137',
    countryCode: 'US',
    residential: false,
  },
};
const NOTIFY_EVENTS = [
  'ON_DELIVERY',
  'ON_ESTIMATED_DELIVERY',
  'ON_EXCEPTION',
  'ON_SHIPMENT',
  'ON_TENDER',
  'ON_PICKUP_DRIVER_ARRIVED',
  'ON_PICKUP_DRIVER_ASSIGNED',
  'ON_PICKUP_DRIVER_DEPARTED',
  'ON_PICKUP_DRIVER_EN_ROUTE',
];

/** The FedEx Ship API request fdash.asp sends, built from the facility row. */
export function shipmentRequest(
  p: Profile,
  facility: number,
  account: string,
  shipDatestamp: string,
  saturday: boolean,
  labelStockType: string,
) {
  const us = (p.country || 'US').toUpperCase() === 'US';
  const accountNumber = { value: account };
  const zip = p.zip.replace(/\s/g, '');
  const usd = (amount: number) => ({ amount, currency: 'USD' });
  return {
    accountNumber,
    labelResponseOptions: 'LABEL',
    requestedShipment: {
      shipDatestamp,
      serviceType: us ? 'PRIORITY_OVERNIGHT' : 'INTERNATIONAL_PRIORITY',
      packagingType: 'FEDEX_PAK',
      pickupType: 'USE_SCHEDULED_PICKUP',
      totalWeight: 1,
      totalPackageCount: 1,
      shipper: {
        contact: {
          personName: p.contact.slice(0, 70),
          companyName: p.company.slice(0, 35),
          phoneNumber: p.phone.replace(/\+1|\(|\)|-|\s/g, ''),
        },
        address: {
          streetLines: [p.street, p.street2]
            .map((x) => x.trim().slice(0, 35))
            .filter(Boolean),
          city: p.city,
          stateOrProvinceCode: us ? p.state : p.region,
          postalCode: us ? zip.slice(0, 5) : zip,
          countryCode: us ? 'US' : p.country.toUpperCase(),
          residential: false,
        },
      },
      recipients: [RECIPIENT],
      shippingChargesPayment: {
        paymentType: 'RECIPIENT',
        payor: { responsibleParty: { accountNumber } },
      },
      ...(saturday
        ? {
            shipmentSpecialServices: {
              specialServiceTypes: ['SATURDAY_DELIVERY'],
            },
          }
        : {}),
      emailNotificationDetail: {
        aggregationType: 'PER_PACKAGE',
        emailNotificationRecipients: [
          {
            emailNotificationRecipientType: 'RECIPIENT',
            emailAddress: 'shipping@example.com',
            notificationFormatType: 'TEXT',
            notificationType: 'EMAIL',
            locale: 'en_US',
            notificationEventType: NOTIFY_EVENTS,
          },
        ],
        personalMessage: `DF${facility}-FEDEXSHIPMENT`,
      },
      ...(us
        ? {}
        : {
            customsClearanceDetail: {
              dutiesPayment: {
                paymentType: 'RECIPIENT',
                payor: { responsibleParty: { accountNumber } },
              },
              isDocumentOnly: false,
              commodities: [
                {
                  unitPrice: usd(5),
                  customsValue: usd(5),
                  numberOfPieces: 1,
                  quantity: 1,
                  quantityUnits: 'EA',
                  countryOfManufacture: 'US',
                  harmonizedCode: '3002100110',
                  description:
                    'Non-infectious human blood, rectal swab, oral swab and urine diagnostic samples.',
                  weight: { units: 'LB', value: 1 },
                },
              ],
            },
            shippingDocumentSpecification: {
              shippingDocumentTypes: ['COMMERCIAL_INVOICE'],
              commercialInvoiceDetail: {
                documentFormat: {
                  provideInstructions: true,
                  stockType: 'PAPER_LETTER',
                  docType: 'PDF',
                },
              },
            },
          }),
      labelSpecification: {
        labelFormatType: 'COMMON2D',
        imageType: 'PDF',
        labelStockType,
      },
      requestedPackageLineItems: [
        {
          sequenceNumber: 1,
          customerReferences: [
            {
              customerReferenceType: 'CUSTOMER_REFERENCE',
              value: `Samples Shipment - ADF ID ${facility}`,
            },
          ],
          declaredValue: usd(5),
          weight: { units: 'LB', value: 1 },
        },
      ],
    },
    shipAction: 'CONFIRM',
    processingOptionType: 'SYNCHRONOUS_ONLY',
  };
}

const errorText = (body: Shipment | null) =>
  (body?.errors ?? [])
    .map((e) => `ERROR: ${e.code ?? ''}. ${e.message ?? ''}`)
    .join('\n') || 'ERROR: No details returned.';

@Injectable()
export class FacilityFiles {
  private logger = new Logger('FacilityLabels');
  constructor(
    private config: ConfigService,
    private data: FacilityData,
  ) {}
  async label(
    p: Profile,
    facility: number,
    requestedSaturday: boolean,
  ): Promise<LabelResult> {
    // fdash.asp also asks for Saturday delivery on any label made on a Saturday.
    const saturday = requestedSaturday || this.data.isSaturday();
    if (this.data.sample)
      return {
        tracking: 'SAMPLE',
        alerts: [],
        bytes: samplePdf([
          'SAMPLE - DO NOT SHIP',
          saturday ? 'Saturday delivery' : 'Priority overnight',
        ]),
      };
    const mode = this.config.get<string>('ADF_FEDEX_MODE')?.trim();
    if (
      !['live', 'sandbox'].includes(mode ?? '') ||
      (process.env.NODE_ENV === 'production' && mode !== 'live')
    )
      throw new ServiceUnavailableException('Shipping is not configured.');
    const { key, secret, account } = await this.credentials(mode === 'live');
    const base =
      mode === 'live'
        ? 'https://apis.fedex.com'
        : 'https://apis-sandbox.fedex.com';
    let token: string | undefined;
    try {
      const auth = await fetch(base + '/oauth/token', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: key,
          client_secret: secret,
        }),
      });
      if (auth.ok)
        token = ((await auth.json()) as { access_token?: string }).access_token;
    } catch {
      /* reported below */
    }
    if (!token) throw new LabelFailure('ERROR: FedEx Authentication Error.');
    const body = shipmentRequest(
      p,
      facility,
      account,
      this.data.today(),
      saturday,
      this.config.get<string>('ADF_FEDEX_LABEL_STOCK')?.trim() || 'PAPER_4X6',
    );
    let response: Response;
    try {
      response = await fetch(base + '/ship/v1/shipments', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(20000),
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(body),
      });
    } catch (error) {
      // A timeout may still have created the shipment: say so to ops.
      throw new LabelFailure(
        `ERROR: No answer from FedEx (${String(error)}). The shipment may exist; check the FedEx account before retrying.`,
      );
    }
    const result = (await response.json().catch(() => null)) as Shipment | null;
    if (!response.ok) throw new LabelFailure(errorText(result));
    const shipment = result?.output?.transactionShipments?.[0];
    const docs = (shipment?.pieceResponses ?? []).flatMap(
      (piece) => piece.packageDocuments ?? [],
    );
    const label = (docs.find((d) => d.contentType === 'LABEL') ?? docs[0])
      ?.encodedLabel;
    const tracking = shipment?.masterTrackingNumber ?? '';
    if (!label || !/^\d{8,30}$/.test(tracking))
      throw new LabelFailure(
        `ERROR: FedEx answered without a usable label (tracking "${tracking}").`,
      );
    let bytes: Buffer;
    try {
      bytes = checkPdf(Buffer.from(label, 'base64'));
    } catch {
      throw new LabelFailure(
        `ERROR: FedEx label for tracking ${tracking} is not a PDF.`,
      );
    }
    await this.archive(facility, tracking, bytes);
    return {
      tracking,
      bytes,
      alerts: (shipment?.alerts ?? []).map(
        (a) =>
          `ALERT: ${a.alertType ?? ''}. ${a.code ?? ''}. ${a.message ?? ''}`,
      ),
    };
  }
  /**
   * Live labels use the classic branch 3 credentials, as fdash.asp does.
   * Sandbox keys exist only outside DPMSS, so sandbox mode reads
   * ADF_FEDEX_SANDBOX_KEY, ADF_FEDEX_SANDBOX_SECRET and ADF_FEDEX_SANDBOX_ACCOUNT.
   */
  private async credentials(live: boolean) {
    if (live) {
      const found = await this.data.fedexCredentials().catch((error) => {
        this.logger.error(`FedEx credentials not read: ${String(error)}`);
        return null;
      });
      if (!found)
        throw new ServiceUnavailableException('Shipping is not configured.');
      return found;
    }
    const read = (name: string) => this.config.get<string>(name)?.trim() || '';
    const key = read('ADF_FEDEX_SANDBOX_KEY'),
      secret = read('ADF_FEDEX_SANDBOX_SECRET'),
      account = read('ADF_FEDEX_SANDBOX_ACCOUNT');
    if (!key || !secret || !account)
      throw new ServiceUnavailableException('Shipping is not configured.');
    return { key, secret, account };
  }
  /** fdash.asp kept every label in fedexlabels\ as Label_{id}_0_{tracking}.PDF. */
  private async archive(facility: number, tracking: string, bytes: Buffer) {
    const dir = this.config.get<string>('ADF_LABEL_DIR')?.trim();
    if (!dir) return;
    try {
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, `Label_${facility}_0_${tracking}.PDF`), bytes, {
        flag: 'wx',
      });
    } catch (error) {
      this.logger.error(`Label ${tracking} not archived: ${String(error)}`);
    }
  }
}
