import { attachmentFolder } from '../orders/db-orders';
import { toHours, type Profile } from './data';
import { shipmentRequest } from './files';

describe('ADF classic rules', () => {
  it('treats 00:00 to 00:00 (finfo.asp N/A) and unreadable times as closed', () => {
    expect(toHours('Monday', '8:00', '16:30')).toEqual({
      day: 'Monday',
      start: '08:00',
      end: '16:30',
      closed: false,
    });
    expect(toHours('Sunday', '00:00', '00:00').closed).toBe(true);
    expect(toHours('Sunday', null, '10:00').closed).toBe(true);
    expect(
      toHours('Friday', new Date(Date.UTC(1970, 0, 1, 7, 5)), '12:00'),
    ).toMatchObject({ start: '07:05', closed: false });
  });

  it('names attachment folders like requestproc.asp (no zero padding)', () => {
    const at = new Date('2026-03-05T14:07:09Z'); // 09:07:09 in New York
    // D=5 M=3 YYYY=2026 H=9 m=7 s=9
    expect(attachmentFolder(812, 'America/New_York', at)).toBe(
      'att532026979_812',
    );
  });

  const profile: Profile = {
    contactId: 5,
    company: 'A very long draw facility company name, Inc.',
    contact: 'Pat Lee',
    street: '1 Main St',
    street2: '',
    city: 'Austin',
    state: 'TX',
    region: 'Texas',
    zip: '78701-1234',
    country: 'US',
    phone: '+1 (512) 555-0100',
    fax: '',
    email: 'a@example.test',
    email2: '',
    email3: '',
    draw: 0,
    throat: false,
    throatFee: 0,
    rectal: false,
    rectalFee: 0,
    handle: '',
    first: false,
    reminder: false,
    requested: null,
    updatedBy: null,
    updatedAt: null,
  };

  it('builds the fdash.asp FedEx request for a US facility', () => {
    const body = shipmentRequest(
      profile,
      468,
      '999',
      '2026-12-17',
      false,
      'PAPER_4X6',
    );
    const s = body.requestedShipment;
    expect(s.serviceType).toBe('PRIORITY_OVERNIGHT');
    expect(s.shipper.contact.phoneNumber).toBe('5125550100');
    expect(s.shipper.contact.companyName).toHaveLength(35);
    expect(s.shipper.address).toMatchObject({
      streetLines: ['1 Main St'],
      stateOrProvinceCode: 'TX',
      postalCode: '78701',
    });
    expect(s.emailNotificationDetail.personalMessage).toBe(
      'DF468-FEDEXSHIPMENT',
    );
    expect(s.requestedPackageLineItems[0]).toMatchObject({
      customerReferences: [{ value: 'Samples Shipment - ADF ID 468' }],
      declaredValue: { amount: 5, currency: 'USD' },
    });
    expect(s).not.toHaveProperty('shipmentSpecialServices');
    expect(s).not.toHaveProperty('customsClearanceDetail');
  });

  it('adds Saturday delivery and customs details when needed', () => {
    const abroad = { ...profile, country: 'ca', zip: 'M5V 2T6', region: 'ON' };
    const s = shipmentRequest(
      abroad,
      468,
      '999',
      '2026-12-19',
      true,
      'PAPER_4X6',
    ).requestedShipment;
    expect(s.shipmentSpecialServices?.specialServiceTypes).toEqual([
      'SATURDAY_DELIVERY',
    ]);
    expect(s.serviceType).toBe('INTERNATIONAL_PRIORITY');
    expect(s.shipper.address).toMatchObject({
      stateOrProvinceCode: 'ON',
      postalCode: 'M5V2T6',
      countryCode: 'CA',
    });
    expect(s.customsClearanceDetail?.commodities[0].harmonizedCode).toBe(
      '3002100110',
    );
  });
});
