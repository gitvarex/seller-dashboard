import { prisma } from '../db';
import { encryptSecret, tryDecryptSecret } from '../crypto';
import {
  EBAY_BUY_SCOPES,
  EBAY_SELL_SCOPES,
  EbayNotConfiguredError,
  ebayApiBase,
  ebayAuthBase,
  ebayCredentials,
  ebayEnv,
  toEbayError,
} from './config';

/* -------------------------------------------------------------------------- */
/* Application token (client credentials) — used by Browse for comps research  */
/* -------------------------------------------------------------------------- */

let appTokenCache: { token: string; expiresAt: number } | null = null;

export async function getApplicationToken(): Promise<string> {
  const creds = ebayCredentials();
  if (!creds) throw new EbayNotConfiguredError();

  // Refresh a minute early so an in-flight request never uses a dead token.
  if (appTokenCache && appTokenCache.expiresAt > Date.now() + 60_000) {
    return appTokenCache.token;
  }

  const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64');
  const res = await fetch(`${ebayApiBase()}/identity/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${basic}`,
    },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      scope: EBAY_BUY_SCOPES.join(' '),
    }),
  });

  if (!res.ok) throw await toEbayError(res);

  const json = (await res.json()) as { access_token: string; expires_in: number };
  appTokenCache = {
    token: json.access_token,
    expiresAt: Date.now() + json.expires_in * 1000,
  };
  return json.access_token;
}

/* -------------------------------------------------------------------------- */
/* User token (authorization code) — required to actually create listings      */
/* -------------------------------------------------------------------------- */

export function ebayConsentUrl(state: string): string {
  const creds = ebayCredentials();
  if (!creds) throw new EbayNotConfiguredError();

  const redirectUri = process.env.EBAY_REDIRECT_URI;
  if (!redirectUri) {
    throw new EbayNotConfiguredError(
      'EBAY_REDIRECT_URI must be set to the RuName from your eBay app configuration.',
    );
  }

  const params = new URLSearchParams({
    client_id: creds.clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    scope: EBAY_SELL_SCOPES.join(' '),
    state,
  });

  return `${ebayAuthBase()}/oauth2/authorize?${params}`;
}

interface TokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  refresh_token_expires_in?: number;
  token_type: string;
}

async function requestUserToken(body: URLSearchParams): Promise<TokenResponse> {
  const creds = ebayCredentials();
  if (!creds) throw new EbayNotConfiguredError();

  const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64');
  const res = await fetch(`${ebayApiBase()}/identity/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${basic}`,
    },
    body,
  });

  if (!res.ok) throw await toEbayError(res);
  return (await res.json()) as TokenResponse;
}

/** Exchange the ?code= from the consent redirect for a refresh token. */
export async function exchangeCodeForTokens(code: string): Promise<void> {
  const redirectUri = process.env.EBAY_REDIRECT_URI;
  if (!redirectUri) throw new EbayNotConfiguredError('EBAY_REDIRECT_URI is not set.');

  const tokens = await requestUserToken(
    new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
    }),
  );

  await prisma.marketplaceConnection.upsert({
    where: { marketplace: 'EBAY' },
    create: {
      marketplace: 'EBAY',
      status: 'CONNECTED',
      environment: ebayEnv(),
      accessTokenEnc: encryptSecret(tokens.access_token),
      refreshTokenEnc: tokens.refresh_token ? encryptSecret(tokens.refresh_token) : null,
      expiresAt: new Date(Date.now() + tokens.expires_in * 1000),
      refreshExpiresAt: tokens.refresh_token_expires_in
        ? new Date(Date.now() + tokens.refresh_token_expires_in * 1000)
        : null,
      scopes: EBAY_SELL_SCOPES.join(' '),
      lastError: null,
    },
    update: {
      status: 'CONNECTED',
      environment: ebayEnv(),
      accessTokenEnc: encryptSecret(tokens.access_token),
      ...(tokens.refresh_token ? { refreshTokenEnc: encryptSecret(tokens.refresh_token) } : {}),
      expiresAt: new Date(Date.now() + tokens.expires_in * 1000),
      ...(tokens.refresh_token_expires_in
        ? { refreshExpiresAt: new Date(Date.now() + tokens.refresh_token_expires_in * 1000) }
        : {}),
      scopes: EBAY_SELL_SCOPES.join(' '),
      lastError: null,
    },
  });
}

export class EbayNotConnectedError extends Error {
  constructor(message = 'eBay account is not connected. Connect it from Settings.') {
    super(message);
    this.name = 'EbayNotConnectedError';
  }
}

/**
 * A valid user access token, refreshing it if it is within two minutes of
 * expiry. Throws EbayNotConnectedError when the seller needs to reconnect.
 */
export async function getUserAccessToken(): Promise<string> {
  const conn = await prisma.marketplaceConnection.findUnique({
    where: { marketplace: 'EBAY' },
  });

  if (!conn || conn.status === 'DISCONNECTED') throw new EbayNotConnectedError();

  const current = tryDecryptSecret(conn.accessTokenEnc);
  if (current && conn.expiresAt && conn.expiresAt.getTime() > Date.now() + 120_000) {
    return current;
  }

  const refresh = tryDecryptSecret(conn.refreshTokenEnc);
  if (!refresh) {
    await prisma.marketplaceConnection.update({
      where: { marketplace: 'EBAY' },
      data: {
        status: 'EXPIRED',
        lastError:
          'Stored eBay token could not be read. If you rotated APP_SECRET, reconnect the account.',
      },
    });
    throw new EbayNotConnectedError(
      'Stored eBay token could not be read. Reconnect the account from Settings.',
    );
  }

  if (conn.refreshExpiresAt && conn.refreshExpiresAt.getTime() < Date.now()) {
    await prisma.marketplaceConnection.update({
      where: { marketplace: 'EBAY' },
      data: { status: 'EXPIRED', lastError: 'eBay refresh token expired.' },
    });
    throw new EbayNotConnectedError('Your eBay authorization expired. Reconnect from Settings.');
  }

  try {
    const tokens = await requestUserToken(
      new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refresh,
        scope: EBAY_SELL_SCOPES.join(' '),
      }),
    );

    await prisma.marketplaceConnection.update({
      where: { marketplace: 'EBAY' },
      data: {
        status: 'CONNECTED',
        accessTokenEnc: encryptSecret(tokens.access_token),
        expiresAt: new Date(Date.now() + tokens.expires_in * 1000),
        lastError: null,
      },
    });

    return tokens.access_token;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error refreshing eBay token.';
    await prisma.marketplaceConnection.update({
      where: { marketplace: 'EBAY' },
      data: { status: 'ERROR', lastError: message },
    });
    throw err;
  }
}

export async function disconnectEbay(): Promise<void> {
  await prisma.marketplaceConnection.updateMany({
    where: { marketplace: 'EBAY' },
    data: {
      status: 'DISCONNECTED',
      accessTokenEnc: null,
      refreshTokenEnc: null,
      expiresAt: null,
      refreshExpiresAt: null,
      lastError: null,
    },
  });
}
