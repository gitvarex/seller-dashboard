import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { ebayConsentUrl } from '@/lib/ebay/auth';
import { EbayNotConfiguredError } from '@/lib/ebay/config';

export const runtime = 'nodejs';

/** Kick off the eBay consent flow. */
export async function GET() {
  try {
    // CSRF guard: the callback must present the same state we minted here.
    const state = randomBytes(16).toString('hex');
    const jar = await cookies();
    jar.set('ebay_oauth_state', state, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 600,
    });

    return NextResponse.redirect(ebayConsentUrl(state));
  } catch (err) {
    if (err instanceof EbayNotConfiguredError) {
      return NextResponse.redirect(
        new URL(
          `/settings?ebay_error=${encodeURIComponent(err.message)}`,
          process.env.APP_URL || 'http://localhost:3000',
        ),
      );
    }
    throw err;
  }
}
