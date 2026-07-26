'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { SETTING_KEYS, setSetting, type SettingKey } from '@/lib/settings';
import { disconnectEbay } from '@/lib/ebay/auth';

const settingsSchema = z.object({
  [SETTING_KEYS.ebayFulfillmentPolicyId]: z.string().max(80).optional(),
  [SETTING_KEYS.ebayPaymentPolicyId]: z.string().max(80).optional(),
  [SETTING_KEYS.ebayReturnPolicyId]: z.string().max(80).optional(),
  [SETTING_KEYS.ebayMerchantLocationKey]: z.string().max(80).optional(),
  [SETTING_KEYS.defaultShipFromPostalCode]: z.string().max(16).optional(),
  [SETTING_KEYS.businessName]: z.string().max(120).optional(),
});

export type SettingsFormState = { error?: string; saved?: boolean };

export async function saveSettings(
  _prev: SettingsFormState,
  formData: FormData,
): Promise<SettingsFormState> {
  const parsed = settingsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Those values could not be saved.' };
  }

  await Promise.all(
    Object.entries(parsed.data).map(([key, value]) =>
      setSetting(key as SettingKey, (value ?? '').trim() || null),
    ),
  );

  revalidatePath('/settings');
  revalidatePath('/inventory');
  return { saved: true };
}

export async function disconnectEbayAccount(): Promise<{ ok: boolean; error?: string }> {
  try {
    await disconnectEbay();
    revalidatePath('/settings');
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Disconnect failed.' };
  }
}
