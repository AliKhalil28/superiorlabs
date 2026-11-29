import { google } from 'googleapis';
import { encryptToken, decryptToken } from '@/lib/security/encryption';

const SCOPES = [
  'https://www.googleapis.com/auth/drive.metadata.readonly',
];

const CALLBACK_PATH = '/api/auth/callback/google';

function isLocalhostUrl(urlOrHost: string): boolean {
  return /(?:^|\/\/)(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/|$)/i.test(urlOrHost);
}

/**
 * Resolves the active public origin (protocol + host) from the incoming request headers,
 * avoiding hardcoded localhost fallbacks in deployed environments like Vercel.
 */
export function resolveRequestOrigin(headers: Headers, fallbackOrigin?: string): string {
  const rawHost =
    headers.get('x-forwarded-host')?.split(',')[0]?.trim() ||
    headers.get('host')?.split(',')[0]?.trim();

  if (rawHost && /^[a-z0-9.-]+(?::\d+)?$/i.test(rawHost)) {
    const rawProto = headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
    const proto =
      rawProto === 'http' || rawProto === 'https'
        ? rawProto
        : isLocalhostUrl(rawHost)
        ? 'http'
        : 'https';
    return `${proto}://${rawHost}`;
  }

  if (fallbackOrigin && !isLocalhostUrl(fallbackOrigin)) {
    return fallbackOrigin.replace(/\/+$/, '');
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (appUrl && !isLocalhostUrl(appUrl)) {
    return appUrl.replace(/\/+$/, '');
  }

  return (fallbackOrigin || appUrl || 'http://localhost:3000').replace(/\/+$/, '');
}

/**
 * Resolves the Google OAuth redirect URI dynamically for live domains while
 * preserving GOOGLE_REDIRECT_URI support for local development.
 */
export function resolveGoogleRedirectUri(requestOrigin?: string): string {
  const cleanOrigin = requestOrigin?.trim().replace(/\/+$/, '');

  // When running on a live (non-localhost) domain, always bind the callback to the active domain.
  if (cleanOrigin && !isLocalhostUrl(cleanOrigin)) {
    return `${cleanOrigin}${CALLBACK_PATH}`;
  }

  const configuredUri = process.env.GOOGLE_REDIRECT_URI?.trim();
  if (configuredUri) {
    return configuredUri;
  }

  if (cleanOrigin) {
    return `${cleanOrigin}${CALLBACK_PATH}`;
  }

  return `http://localhost:3000${CALLBACK_PATH}`;
}

/**
 * Returns an initialized OAuth2 client
 */
export function getOAuth2Client(redirectUriOverride?: string) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = redirectUriOverride || resolveGoogleRedirectUri();

  if (!clientId || !clientSecret) {
    return null;
  }

  return new google.auth.OAuth2(clientId, clientSecret, redirectUri);
}

/**
 * Generates an authorization URL for the administrator to connect their Google Drive
 */
export function getAuthorizationUrl(
  state: string = 'admin_connect',
  redirectUriOverride?: string
): string {
  const oauth2Client = getOAuth2Client(redirectUriOverride);
  if (!oauth2Client) {
    throw new Error('Google OAuth credentials not configured in environment');
  }

  return oauth2Client.generateAuthUrl({
    access_type: 'offline', // Requests refresh_token
    prompt: 'consent',     // Forces consent to ensure refresh_token is returned
    scope: SCOPES,
    state,
  });
}

/**
 * Exchanges the authorization code received from Google for tokens
 */
export async function exchangeCodeForTokens(code: string, redirectUriOverride?: string) {
  const oauth2Client = getOAuth2Client(redirectUriOverride);
  if (!oauth2Client) {
    throw new Error('Google OAuth credentials not configured in environment');
  }

  const { tokens } = await oauth2Client.getToken(code);
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    encryptedRefreshToken: tokens.refresh_token ? encryptToken(tokens.refresh_token) : null,
    expiryDate: tokens.expiry_date,
    idToken: tokens.id_token,
  };
}

/**
 * Returns an authenticated Google Drive client using the stored encrypted refresh token
 */
export function getAuthenticatedDriveClient(encryptedRefreshToken: string) {
  const oauth2Client = getOAuth2Client();
  if (!oauth2Client) {
    throw new Error('Google OAuth credentials not configured');
  }

  const refreshToken = decryptToken(encryptedRefreshToken);
  oauth2Client.setCredentials({
    refresh_token: refreshToken,
  });

  return google.drive({ version: 'v3', auth: oauth2Client });
}
