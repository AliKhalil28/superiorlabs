import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth/session';
import {
  getAuthorizationUrl,
  resolveGoogleRedirectUri,
  resolveRequestOrigin,
} from '@/lib/drive/oauth';

export async function GET(req: NextRequest) {
  const appBaseUrl = resolveRequestOrigin(req.headers, req.nextUrl.origin);
  const session = await getSession();

  if (!session) {
    return NextResponse.redirect(new URL('/login', appBaseUrl));
  }

  if (session.role !== 'administrator') {
    return NextResponse.json(
      { error: 'Forbidden: Only administrators can connect institutional Google Drive' },
      { status: 403 }
    );
  }

  try {
    const redirectUri = resolveGoogleRedirectUri(appBaseUrl);
    const authUrl = getAuthorizationUrl('admin_connect', redirectUri);
    return NextResponse.redirect(authUrl);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Google OAuth configuration missing';
    return NextResponse.redirect(
      new URL(`/settings/drive?error=${encodeURIComponent(message)}`, appBaseUrl)
    );
  }
}
