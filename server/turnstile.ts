/**
 * Cloudflare Turnstile server-side verification module.
 *
 * Configuration (via server-side environment variables only):
 * - TURNSTILE_SITE_KEY   Public site key delivered to the web client via GET /api/auth/providers
 * - TURNSTILE_SECRET_KEY Private secret key used exclusively on the server to verify tokens
 * - TURNSTILE_ENABLED    Optional kill-switch ("false" disables enforcement even if keys are set)
 *
 * When both keys are present (and TURNSTILE_ENABLED !== "false"), verification fails closed.
 */

export type TurnstileAction = 'login' | 'register' | 'forgot_password' | 'guest';

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const MAX_TOKEN_LENGTH = 2048;
const VERIFY_TIMEOUT_MS = 5000;

export interface TurnstilePublicConfig {
  enabled: boolean;
  siteKey: string | null;
}

export interface TurnstileVerifyResult {
  ok: boolean;
  status: number;
  error?: string;
  code?:
    | 'TURNSTILE_MISSING'
    | 'TURNSTILE_INVALID'
    | 'TURNSTILE_ACTION_MISMATCH'
    | 'TURNSTILE_TIMEOUT'
    | 'TURNSTILE_UNAVAILABLE';
  errorCodes?: string[];
  skipped?: boolean;
}

function getSiteKey(): string {
  return String(process.env.TURNSTILE_SITE_KEY || '').trim();
}

function getSecretKey(): string {
  return String(process.env.TURNSTILE_SECRET_KEY || '').trim();
}

export function isTurnstileEnabled(): boolean {
  const flag = String(process.env.TURNSTILE_ENABLED || '').trim().toLowerCase();
  if (flag === 'false' || flag === '0' || flag === 'off') {
    return false;
  }
  return Boolean(getSiteKey() && getSecretKey());
}

/**
 * Safe public configuration object suitable for browser responses.
 * Never includes the secret key.
 */
export function getTurnstilePublicConfig(): TurnstilePublicConfig {
  if (!isTurnstileEnabled()) {
    return { enabled: false, siteKey: null };
  }
  return { enabled: true, siteKey: getSiteKey() };
}

/**
 * Extracts a Turnstile response token from a JSON request body.
 */
export function extractTurnstileToken(body: unknown): string {
  if (!body || typeof body !== 'object') return '';
  const record = body as Record<string, unknown>;
  const raw =
    typeof record.turnstileToken === 'string'
      ? record.turnstileToken
      : typeof record['cf-turnstile-response'] === 'string'
        ? record['cf-turnstile-response']
        : '';
  return raw.trim();
}

interface SiteverifyPayload {
  success?: boolean;
  'error-codes'?: string[];
  action?: string;
  hostname?: string;
  challenge_ts?: string;
}

export interface VerifyTurnstileOptions {
  token: string;
  remoteIp?: string;
  expectedAction?: TurnstileAction;
  fetchImpl?: typeof fetch;
}

export async function verifyTurnstileToken(
  options: VerifyTurnstileOptions
): Promise<TurnstileVerifyResult> {
  if (!isTurnstileEnabled()) {
    return { ok: true, status: 200, skipped: true };
  }

  const token = typeof options.token === 'string' ? options.token.trim() : '';
  if (!token || token.length > MAX_TOKEN_LENGTH) {
    return {
      ok: false,
      status: 400,
      code: 'TURNSTILE_MISSING',
      error: 'Please complete the human verification check and try again.',
    };
  }

  const secret = getSecretKey();
  const form = new URLSearchParams();
  form.set('secret', secret);
  form.set('response', token);
  if (options.remoteIp && options.remoteIp !== 'unknown') {
    form.set('remoteip', options.remoteIp);
  }

  const fetcher = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), VERIFY_TIMEOUT_MS);

  try {
    const response = await fetcher(SITEVERIFY_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        ok: false,
        status: 503,
        code: 'TURNSTILE_UNAVAILABLE',
        error: 'Verification could not be completed right now. Please try again.',
      };
    }

    const data = (await response.json()) as SiteverifyPayload;
    if (!data || data.success !== true) {
      const errorCodes = Array.isArray(data?.['error-codes'])
        ? data['error-codes'].map(String)
        : [];
      return {
        ok: false,
        status: 403,
        code: 'TURNSTILE_INVALID',
        error: 'Verification expired or failed. Please try the check again.',
        errorCodes,
      };
    }

    // Bind verification token to the intended auth action when Cloudflare reports it
    // (Official test keys omit `action`, so only enforce mismatch when present).
    if (
      options.expectedAction &&
      typeof data.action === 'string' &&
      data.action.length > 0 &&
      data.action !== options.expectedAction
    ) {
      return {
        ok: false,
        status: 403,
        code: 'TURNSTILE_ACTION_MISMATCH',
        error: 'Verification check did not match this action. Please try again.',
      };
    }

    return { ok: true, status: 200 };
  } catch (err: unknown) {
    const isAbort =
      err instanceof Error && (err.name === 'AbortError' || err.message.includes('aborted'));
    return {
      ok: false,
      status: 503,
      code: isAbort ? 'TURNSTILE_TIMEOUT' : 'TURNSTILE_UNAVAILABLE',
      error: isAbort
        ? 'Verification timed out. Please try again.'
        : 'Verification could not be completed right now. Please try again.',
    };
  } finally {
    clearTimeout(timer);
  }
}
