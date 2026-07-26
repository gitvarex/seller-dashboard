import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { exchangeCodeForTokens } from '@/lib/ebay/auth';

export const runtime = 'nodejs';

/**
 * eBay redirects here after the seller accepts (or declines) the consent
 * screen. This URL must match EBAY_REDIRECT_URI / the RuName registered on
 * your eBay app.
 */
export async function GET(request: Request) {
  const appUrl = process.env.APP_URL || 'http://localhost:3000';
  const url = new URL(request.url);

  const back = (params: Record<string, string>) =>
    NextResponse.redirect(new URL(`/settings?${new URLSearchParams(params)}`, appUrl));

  const declined = url.searchParams.get('error');
  if (declined) {
    return back({
      ebay_error:
        url.searchParams.get('error_description') || 'You declined the eBay authorization.',
    });
  }

  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!code) return back({ ebay_error: 'eBay did not return an authorization code.' });

  const jar = await cookies();
  const expected = jar.get('ebay_oauth_state')?.value;
  if (!expected || expected !== state) {
    return back({
      ebay_error: 'Authorization state did not match. Start the connection again.',
    });
  }
  jar.delete('ebay_oauth_state');

  try {
    await exchangeCodeForTokens(code);
    return back({ ebay_connected: '1' });
  } catch (err) {
    return back({
      ebay_error: err instanceof Error ? err.message : 'Token exchange failed.',
    });
  }
}
