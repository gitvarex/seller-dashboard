/**
 * eBay API configuration.
 *
 * Two different auth flows are in play:
 *
 *  - **Application token** (client credentials). Enough for the Browse API,
 *    which is how we research comparable listings. Needs only the app keys.
 *  - **User token** (authorization code + refresh). Required by the Sell APIs
 *    to create and publish listings on your behalf. Needs you to click through
 *    the consent screen once; the refresh token then lasts ~18 months.
 */

export type EbayEnv = 'SANDBOX' | 'PRODUCTION';

export function ebayEnv(): EbayEnv {
  return process.env.EBAY_ENV === 'PRODUCTION' ? 'PRODUCTION' : 'SANDBOX';
}

export function ebayApiBase(env: EbayEnv = ebayEnv()): string {
  return env === 'PRODUCTION' ? 'https://api.ebay.com' : 'https://api.sandbox.ebay.com';
}

export function ebayAuthBase(env: EbayEnv = ebayEnv()): string {
  return env === 'PRODUCTION' ? 'https://auth.ebay.com' : 'https://auth.sandbox.ebay.com';
}

export function ebayMarketplaceId(): string {
  return process.env.EBAY_MARKETPLACE_ID || 'EBAY_US';
}

export function ebayCredentials(): { clientId: string; clientSecret: string } | null {
  const clientId = process.env.EBAY_CLIENT_ID;
  const clientSecret = process.env.EBAY_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

export function isEbayConfigured(): boolean {
  return ebayCredentials() !== null;
}

/**
 * Scopes needed to create, publish, and manage listings, plus read orders so
 * sales can be imported. Requested as one consent.
 */
export const EBAY_SELL_SCOPES = [
  'https://api.ebay.com/oauth/api_scope',
  'https://api.ebay.com/oauth/api_scope/sell.inventory',
  'https://api.ebay.com/oauth/api_scope/sell.account',
  'https://api.ebay.com/oauth/api_scope/sell.fulfillment',
] as const;

/** Scope for the application token used by Browse. */
export const EBAY_BUY_SCOPES = ['https://api.ebay.com/oauth/api_scope'] as const;

export class EbayNotConfiguredError extends Error {
  constructor(detail = '') {
    super(
      'eBay API credentials are not set. Add EBAY_CLIENT_ID and EBAY_CLIENT_SECRET to .env ' +
        '(create an app at https://developer.ebay.com/my/keys).' +
        (detail ? ` ${detail}` : ''),
    );
    this.name = 'EbayNotConfiguredError';
  }
}

export class EbayApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly errors: unknown = null,
  ) {
    super(message);
    this.name = 'EbayApiError';
  }
}

/** Pull a readable message out of eBay's error envelope. */
export async function toEbayError(res: Response): Promise<EbayApiError> {
  let body: unknown = null;
  let message = `eBay returned ${res.status} ${res.statusText}`;

  try {
    body = await res.json();
    const errors = (body as { errors?: { message?: string; longMessage?: string }[] })?.errors;
    if (Array.isArray(errors) && errors.length > 0) {
      message = errors
        .map((e) => e.longMessage || e.message)
        .filter(Boolean)
        .join('; ');
    }
  } catch {
    // Non-JSON error body; keep the status-line message.
  }

  return new EbayApiError(message, res.status, body);
}
