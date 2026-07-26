/**
 * Setting keys live apart from the accessors in lib/settings.ts.
 *
 * Client components need the key names to build form fields, but importing
 * them from the accessor module would drag the Prisma client — and through it
 * better-sqlite3's `fs` require — into the browser bundle.
 */

export const SETTING_KEYS = {
  ebayFulfillmentPolicyId: 'ebay.fulfillmentPolicyId',
  ebayPaymentPolicyId: 'ebay.paymentPolicyId',
  ebayReturnPolicyId: 'ebay.returnPolicyId',
  ebayMerchantLocationKey: 'ebay.merchantLocationKey',
  defaultShipFromPostalCode: 'shipping.fromPostalCode',
  businessName: 'business.name',
} as const;

export type SettingKey = (typeof SETTING_KEYS)[keyof typeof SETTING_KEYS];
