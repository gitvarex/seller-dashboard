import { prisma } from './db';
import { SETTING_KEYS, type SettingKey } from './setting-keys';

/**
 * Server-side access to the AppSetting key/value table.
 *
 * The key names themselves live in ./setting-keys so client components can
 * import them without pulling the database client into the browser bundle.
 */

export { SETTING_KEYS };
export type { SettingKey };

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
