import { prisma } from './db';

/**
 * Typed access to the AppSetting key/value table. Keys are namespaced by
 * subsystem so it stays legible as it grows.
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

export async function getSetting(key: SettingKey): Promise<string | null> {
  const row = await prisma.appSetting.findUnique({ where: { key } });
  return row?.value ?? null;
}

export async function getSettings(): Promise<Partial<Record<SettingKey, string>>> {
  const rows = await prisma.appSetting.findMany();
  return Object.fromEntries(rows.map((r) => [r.key, r.value])) as Partial<
    Record<SettingKey, string>
  >;
}

export async function setSetting(key: SettingKey, value: string | null): Promise<void> {
  if (value === null || value === '') {
    await prisma.appSetting.deleteMany({ where: { key } });
    return;
  }
  await prisma.appSetting.upsert({
    where: { key },
    create: { key, value },
    update: { value },
  });
}
