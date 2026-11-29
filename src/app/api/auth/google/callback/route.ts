import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth/session';
import {
  exchangeCodeForTokens,
  resolveGoogleRedirectUri,
  resolveRequestOrigin,
} from '@/lib/drive/oauth';
import { updateDriveConnection } from '@/lib/data/college-store';
import { createAdminClient } from '@/lib/supabase/admin';

export async function GET(req: NextRequest) {
  const searchParams = req.nextUrl.searchParams;
  const code = searchParams.get('code');
  const error = searchParams.get('error');

  const appBaseUrl = resolveRequestOrigin(req.headers, req.nextUrl.origin);

  const session = await getSession();
  if (!session || session.role !== 'administrator') {
    return NextResponse.redirect(new URL('/login?error=unauthorized', appBaseUrl));
  }

  if (error) {
    return NextResponse.redirect(
      new URL(`/settings/drive?error=${encodeURIComponent(error)}`, appBaseUrl)
    );
  }

  if (!code) {
    return NextResponse.redirect(
      new URL('/settings/drive?error=No+authorization+code+received', appBaseUrl)
    );
  }

  try {
    const redirectUri = resolveGoogleRedirectUri(appBaseUrl);
    const { encryptedRefreshToken, idToken } = await exchangeCodeForTokens(code, redirectUri);

    let connectedEmail: string | undefined = undefined;

    // Decode idToken payload if present to extract email
    if (idToken) {
      try {
        const parts = idToken.split('.');
        if (parts.length >= 2) {
          const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
          connectedEmail = payload.email;
        }
      } catch {
        // Fallback if token payload decoding fails
      }
    }

    const emailToSave = connectedEmail || 'superiorcollegemianchannu@gmail.com';

    // Update in college-store
    await updateDriveConnection({
      connection_status: 'connected',
      ...(encryptedRefreshToken ? { encrypted_refresh_token: encryptedRefreshToken } : {}),
      connected_email: emailToSave,
      last_error_message: null,
    });

    // If Supabase is connected, persist to drive_connections table
    const supabase = createAdminClient();
    if (supabase) {
      const dbUpdates: {
        connection_status: 'connected';
        connected_email: string;
        last_error_message: null;
        updated_at: string;
        encrypted_refresh_token?: string;
      } = {
        connection_status: 'connected',
        connected_email: emailToSave,
        last_error_message: null,
        updated_at: new Date().toISOString(),
      };

      if (encryptedRefreshToken) {
        dbUpdates.encrypted_refresh_token = encryptedRefreshToken;
      }

      const { error: dbErr } = await supabase
        .from('drive_connections')
        .update(dbUpdates)
        .eq('id', '00000000-0000-0000-0000-000000000001');

      if (dbErr) {
        throw new Error(`Failed to persist Drive connection: ${dbErr.message}`);
      }
    }

    return NextResponse.redirect(
      new URL('/settings/drive?status=connected', appBaseUrl)
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Token exchange failed';
    return NextResponse.redirect(
      new URL(`/settings/drive?error=${encodeURIComponent(message)}`, appBaseUrl)
    );
  }
}
