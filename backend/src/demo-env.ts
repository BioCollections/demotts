/**
 * Demo build: runs before any module reads its settings and pins every data
 * source to the invented sample data in dev-*.json. Whatever the host's
 * environment says, nothing here talks to a database, a payment processor, a
 * mail or SMS service, the classic sites or any other outside system.
 * (.env files are not read at all: see app.module.ts.)
 *
 * Sample data stays in memory and starts over whenever the server restarts.
 */

const forced: Record<string, string> = {
  // The sample drivers refuse to run under NODE_ENV=production.
  NODE_ENV: 'demo',
  ACCOUNTS_DRIVER: 'memory',
  ORDER_DATA_DRIVER: 'memory',
  CLASSIC_BRIDGE_DRIVER: 'sample',
  PAYMENT_PROVIDER: 'fake',
  MAIL_DRIVER: 'log',
  SMS_DRIVER: 'log',
  IP_LOCATOR: 'none',
  CAPTCHA_PROVIDER: 'none',
  PASSWORD_REHASH: 'off',
  ADF_PASSWORD_CUTOVER: 'off',
  DB_WRITES: 'off',
};

// Connection details for real services. Cleared so none can be used even if set.
const cleared = [
  'DB_HOST',
  'DB_USERNAME',
  'DB_PASSWORD',
  'MEMBERSHIP_STATUS_URL',
  'CLASSIC_BRIDGE_TTS_URL',
  'CLASSIC_BRIDGE_IKMS_URL',
  'CLASSIC_BRIDGE_ADDRESS',
  'CLASSIC_BRIDGE_KEY',
  'AUTHORIZENET_API_LOGIN_ID',
  'AUTHORIZENET_TRANSACTION_KEY',
  'AUTHORIZENET_CLIENT_KEY',
  'GOOGLE_PAY_GATEWAY_MERCHANT_ID',
  'GOOGLE_PAY_MERCHANT_ID',
  'APPLE_PAY_MERCHANT_ID',
  'APPLE_PAY_CERTIFICATE_FILE',
  'APPLE_PAY_CERTIFICATE_PASSWORD',
  'APPLE_PAY_KEY_FILE',
  'MAIL_HOST',
  'MAIL_USER',
  'MAIL_PASSWORD',
  'RESEND_API_KEY',
  'SMS_SERVICE_URL',
  'SMS_SERVICE_API_KEY',
  'FTP_HOST',
  'FTP_USER',
  'FTP_PASSWORD',
  'ADF_FEDEX_SANDBOX_KEY',
  'ADF_FEDEX_SANDBOX_SECRET',
  'ADF_FEDEX_SANDBOX_ACCOUNT',
  'IPSTACK_ACCESS_KEY',
  'RECAPTCHA_SECRET',
  'SIGNUP_RECAPTCHA_SITE_KEY',
  'SIGNUP_RECAPTCHA_SECRET',
  'GEONAMES_USERNAME',
];

for (const [key, value] of Object.entries(forced)) process.env[key] = value;
for (const key of cleared) delete process.env[key];
